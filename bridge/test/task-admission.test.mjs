import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admitTaskEnvelope } from "../src/task-admission.mjs";
import { canonicalTaskBytes } from "../src/task-envelope.mjs";
import { ReplayJournal } from "../src/replay-journal.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
const now = 1_800_000_000_000;
const verification = {
  publicKey: publicKeyPem,
  allowedRepositories: ["XuQ-Official-Organization/OpenCode"],
};

function signedTask(id = "task_1234567890", nonce = "nonce_1234567890123456") {
  const task = {
    id,
    issuedAt: now - 1000,
    expiresAt: now + 60_000,
    nonce,
    action: "task.plan",
    repository: "XuQ-Official-Organization/OpenCode",
    payload: { intent: "plan-only" },
  };
  task.signature = sign(null, canonicalTaskBytes(task), privateKey).toString("base64");
  return task;
}

function fakeTaskStore(events = []) {
  const entries = new Map();
  return {
    async put(task) {
      events.push("task_store_put");
      const existing = entries.get(task.id);
      if (existing && JSON.stringify(existing.task) !== JSON.stringify(task)) throw Error("conflict");
      if (!existing) entries.set(task.id, { task, state: "staged" });
      return { stored: !existing, existing: Boolean(existing) };
    },
    get(id) { return entries.get(id) || null; },
    async transition(id, state) {
      events.push("task_store_transition:" + state);
      const entry = entries.get(id);
      if (!entry) throw Error("missing");
      entry.state = state;
      return entry;
    },
    async removeStaged(id) {
      const entry = entries.get(id);
      if (entry?.state !== "staged") return false;
      entries.delete(id);
      return true;
    },
  };
}

test("persists task payload before replay receipt and exposes it only after finalization", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    const events = [];
    const taskStore = fakeTaskStore(events);
    const result = await admitTaskEnvelope(signedTask(), {
      verification, journal, taskStore, now,
    });
    assert.equal(result.accepted, true);
    assert.equal(result.task.action, "task.plan");
    assert.deepEqual(events, ["task_store_put", "task_store_transition:received"]);
    assert.equal(taskStore.get(result.task.id).state, "received");
    await journal.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("recovers a staged task after replay receipt was committed before a crash", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    const taskStore = fakeTaskStore();
    const task = signedTask();
    await taskStore.put({
      id: task.id,
      action: task.action,
      repository: task.repository,
      issuedAt: task.issuedAt,
      expiresAt: task.expiresAt,
      payload: task.payload,
    }, now);
    await journal.consume({ id: task.id, nonce: task.nonce, expiresAt: task.expiresAt }, now);
    const result = await admitTaskEnvelope(task, { verification, journal, taskStore, now });
    assert.deepEqual(result, { accepted: false, reason: "replay_detected" });
    assert.equal(taskStore.get(task.id).state, "received");
    await journal.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects replayed signed tasks before they can be admitted twice", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    const task = signedTask();
    const taskStore = fakeTaskStore();
    assert.equal((await admitTaskEnvelope(task, { verification, journal, taskStore, now })).accepted, true);
    assert.deepEqual(await admitTaskEnvelope(task, { verification, journal, taskStore, now }), {
      accepted: false,
      reason: "replay_detected",
    });
    await journal.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("does not persist task payload for invalid signatures", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    let writes = 0;
    const taskStore = { async put() { writes += 1; }, get() {}, async transition() {} };
    const task = signedTask();
    task.payload.intent = "tampered";
    const result = await admitTaskEnvelope(task, { verification, journal, taskStore, now });
    assert.deepEqual(result, { accepted: false, reason: "signature_invalid" });
    assert.equal(writes, 0);
    await journal.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("fails closed when either durable store is unavailable or cannot persist", async () => {
  assert.deepEqual(await admitTaskEnvelope(signedTask(), { verification, now }), {
    accepted: false,
    reason: "replay_journal_unavailable",
  });
  const journal = { consume: async () => { throw new Error("disk full"); }, hasTaskId: () => false };
  const taskStore = fakeTaskStore();
  assert.deepEqual(await admitTaskEnvelope(signedTask(), { verification, journal, taskStore, now }), {
    accepted: false,
    reason: "replay_journal_write_failed",
  });
  const brokenStore = { put: async () => { throw new Error("disk full"); }, get() {}, async transition() {} };
  assert.deepEqual(await admitTaskEnvelope(signedTask(), {
    verification, journal: { consume: async () => ({ accepted: true }), hasTaskId: () => false },
    taskStore: brokenStore, now,
  }), {
    accepted: false,
    reason: "task_store_write_failed",
  });
});

test("requires encrypted task store and lifecycle methods before admission", async () => {
  const journal = { consume: async () => ({ accepted: true }), hasTaskId: () => false };
  assert.deepEqual(await admitTaskEnvelope(signedTask(), { verification, journal, now }), {
    accepted: false,
    reason: "task_store_unavailable",
  });
});

test("removes a staged task when its nonce was already used by another task ID", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    const taskStore = fakeTaskStore();
    const first = signedTask("task_1234567890", "nonce_1234567890123456");
    const second = signedTask("task_2234567890", "nonce_1234567890123456");
    assert.equal((await admitTaskEnvelope(first, { verification, journal, taskStore, now })).accepted, true);
    assert.deepEqual(await admitTaskEnvelope(second, { verification, journal, taskStore, now }), {
      accepted: false,
      reason: "replay_detected",
    });
    assert.equal(taskStore.get(second.id), null);
    assert.equal(taskStore.get(first.id).state, "received");
    await journal.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
