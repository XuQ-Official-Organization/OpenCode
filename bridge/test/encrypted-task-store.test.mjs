import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EncryptedTaskStore } from "../src/encrypted-task-store.mjs";

const passphrase = "bridge-task-store-passphrase";
const task = {
  id: "task_1234567890",
  action: "task.plan",
  repository: "XuQ-Official-Organization/OpenCode",
  issuedAt: 1_800_000_000_000,
  expiresAt: 1_800_000_060_000,
  payload: { prompt: "private task prompt" },
};
async function withStore(run) {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-task-store-"));
  const path = join(directory, "private", "tasks.enc");
  try { await run(directory, path); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test("stores staged tasks encrypted and restores them after restart", async () => {
  await withStore(async (_directory, path) => {
    let store = await EncryptedTaskStore.open(path, passphrase);
    assert.deepEqual(await store.put(task, 1_800_000_000_001), { stored: true, existing: false, state: "staged" });
    store.close();
    store = await EncryptedTaskStore.open(path, passphrase);
    assert.equal(store.get(task.id).task.payload.prompt, "private task prompt");
    assert.equal(store.listPending(1_800_000_000_002).length, 0);
    await store.transition(task.id, "received", {}, 1_800_000_000_002);
    assert.equal(store.listPending(1_800_000_000_002).length, 1);
    store.close();
  });
});

test("does not write task prompts in plaintext and uses private permissions", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    await store.put(task, 1_800_000_000_001);
    const contents = await readFile(path, "utf8");
    const info = await stat(path);
    const directoryInfo = await stat(join(_directory, "private"));
    assert.equal(contents.includes("private task prompt"), false);
    assert.equal(info.mode & 0o077, 0);
    assert.equal(directoryInfo.mode & 0o077, 0);
    store.close();
  });
});

test("makes task insertion idempotent and rejects conflicting reuse", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    await store.put(task, 1_800_000_000_001);
    assert.deepEqual(await store.put(task, 1_800_000_000_002), { stored: false, existing: true, state: "staged" });
    await assert.rejects(() => store.put({ ...task, payload: { prompt: "changed" } }, 1_800_000_000_002), /task_id_conflict/);
    store.close();
  });
});

test("enforces staged-to-received-to-queued-to-completed lifecycle transitions", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    await store.put(task, 1_800_000_000_001);
    assert.equal(store.listPending(1_800_000_000_002).length, 0);
    await store.transition(task.id, "received", {}, 1_800_000_000_002);
    await assert.rejects(() => store.transition(task.id, "queued"), /queue_reference_invalid/);
    await store.transition(task.id, "queued", { sessionId: "ses_1234567890", messageId: "msg_1234567890" }, 1_800_000_000_003);
    await store.transition(task.id, "completed", { resultCode: "queued_for_user_review" }, 1_800_000_000_004);
    await assert.rejects(() => store.transition(task.id, "received"), /invalid_state_transition/);
    assert.equal(store.get(task.id).state, "completed");
    store.close();
  });
});

test("rejects expired tasks, invalid transitions, and invalid result codes", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    await assert.rejects(() => store.put(task, task.expiresAt), /invalid_or_expired/);
    await store.put(task, 1_800_000_000_001);
    await assert.rejects(() => store.transition(task.id, "failed", { resultCode: "contains spaces" }), /result_code_invalid/);
    store.close();
  });
});

test("rejects wrong passphrase and corrupted encrypted task state", async () => {
  await withStore(async (_directory, path) => {
    let store = await EncryptedTaskStore.open(path, passphrase);
    await store.put(task, 1_800_000_000_001);
    store.close();
    await assert.rejects(() => EncryptedTaskStore.open(path, "wrong-bridge-passphrase"), /task_store_unlock_failed/);
    const { writeFile } = await import("node:fs/promises");
    const record = JSON.parse(await readFile(path, "utf8"));
    record.ciphertext = Buffer.from("tampered").toString("base64");
    await writeFile(path, JSON.stringify(record), { mode: 0o600 });
    await assert.rejects(() => EncryptedTaskStore.open(path, passphrase));
  });
});

test("rejects use after close", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    store.close();
    assert.throws(() => store.listPending(), /task_store_closed/);
  });
});

test("persists the X25519 recipient keypair encrypted across runtime restarts", async () => {
  await withStore(async (_directory, path) => {
    let store = await EncryptedTaskStore.open(path, passphrase);
    const first = await store.getOrCreateTaskKeypair();
    assert.match(first.publicKey, /BEGIN PUBLIC KEY/);
    assert.match(first.privateKey, /BEGIN PRIVATE KEY/);
    store.close();
    store = await EncryptedTaskStore.open(path, passphrase);
    const second = await store.getOrCreateTaskKeypair();
    assert.deepEqual(second, first);
    const contents = await readFile(path, "utf8");
    assert.equal(contents.includes(first.privateKey), false);
    store.close();
  });
});

test("prunes expired pending tasks and old terminal records before admitting new tasks", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    await store.put(task, 1_800_000_000_001);
    await store.transition(task.id, "received", {}, 1_800_000_000_002);
    const nextNow = task.expiresAt + 1;
    const nextTask = { ...task, id: "task_2234567890", issuedAt: nextNow, expiresAt: nextNow + 60_000 };
    await store.put(nextTask, nextNow);
    assert.equal(store.get(task.id), null);
    assert.equal(store.get(nextTask.id).state, "staged");
    store.close();
  });
});

test("bounds the encrypted task store to 48 retained tasks", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    const now = 1_800_000_000_001;
    for (let index = 0; index < 48; index += 1) {
      const id = "task_" + String(index).padStart(12, "0");
      await store.put({ ...task, id, issuedAt: now, expiresAt: now + 60_000 }, now);
    }
    await assert.rejects(
      () => store.put({ ...task, id: "task_999999999999", issuedAt: now, expiresAt: now + 60_000 }, now),
      /task_store_capacity_reached/,
    );
    assert.equal(store.get("task_000000000000").state, "staged");
    store.close();
  });
});

test("removes only staged tasks after replay admission rejection", async () => {
  await withStore(async (_directory, path) => {
    const store = await EncryptedTaskStore.open(path, passphrase);
    await store.put(task, 1_800_000_000_001);
    assert.equal(await store.removeStaged(task.id), true);
    assert.equal(store.get(task.id), null);
    assert.equal(await store.removeStaged(task.id), false);
    store.close();
  });
});

test("repairs permissive task-store file permissions when reopening", async () => {
  await withStore(async (_directory, path) => {
    let store = await EncryptedTaskStore.open(path, passphrase);
    await store.put(task, 1_800_000_000_001);
    store.close();
    const { chmod } = await import("node:fs/promises");
    await chmod(path, 0o644);
    store = await EncryptedTaskStore.open(path, passphrase);
    const info = await stat(path);
    assert.equal(info.mode & 0o077, 0);
    store.close();
  });
});
