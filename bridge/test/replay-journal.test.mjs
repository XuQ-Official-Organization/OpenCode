import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReplayJournal } from "../src/replay-journal.mjs";

async function withDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-journal-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("persists task IDs and nonce hashes across clean restarts", async () => {
  await withDirectory(async (directory) => {
    let journal = await ReplayJournal.open(directory);
    assert.deepEqual(await journal.consume({ id: "task_000000000001", nonce: "nonce_0000000000000001", expiresAt: 5000 }, 1000), { accepted: true });
    await journal.close();

    journal = await ReplayJournal.open(directory);
    assert.deepEqual(await journal.consume({ id: "task_000000000001", nonce: "nonce_0000000000000001", expiresAt: 5000 }, 1000), { accepted: false, reason: "replay_detected" });
    await journal.close();

    const saved = JSON.parse(await readFile(join(directory, "replay-journal.json"), "utf8"));
    assert.equal(saved.entries.length, 1);
    assert.equal(JSON.stringify(saved).includes("nonce_0000000000000001"), false);
  });
});

test("rejects duplicate task IDs even with a different nonce", async () => {
  await withDirectory(async (directory) => {
    const journal = await ReplayJournal.open(directory);
    await journal.consume({ id: "task_000000000002", nonce: "nonce_0000000000000002", expiresAt: 5000 }, 1000);
    assert.deepEqual(await journal.consume({ id: "task_000000000002", nonce: "nonce_0000000000000003", expiresAt: 5000 }, 1000), { accepted: false, reason: "replay_detected" });
    await journal.close();
  });
});

test("rejects nonce reuse across different task IDs", async () => {
  await withDirectory(async (directory) => {
    const journal = await ReplayJournal.open(directory);
    await journal.consume({ id: "task_000000000003", nonce: "nonce_0000000000000004", expiresAt: 5000 }, 1000);
    assert.deepEqual(await journal.consume({ id: "task_000000000004", nonce: "nonce_0000000000000004", expiresAt: 5000 }, 1000), { accepted: false, reason: "replay_detected" });
    await journal.close();
  });
});

test("prunes expired replay records before accepting a new task", async () => {
  await withDirectory(async (directory) => {
    const journal = await ReplayJournal.open(directory);
    await journal.consume({ id: "task_000000000005", nonce: "nonce_0000000000000005", expiresAt: 1500 }, 1000);
    assert.deepEqual(await journal.consume({ id: "task_000000000006", nonce: "nonce_0000000000000006", expiresAt: 5000 }, 2000), { accepted: true });
    await journal.close();
    const saved = JSON.parse(await readFile(join(directory, "replay-journal.json"), "utf8"));
    assert.equal(saved.entries.length, 1);
    assert.equal(saved.entries[0].id, "task_000000000006");
  });
});

test("enforces a single active journal process", async () => {
  await withDirectory(async (directory) => {
    const first = await ReplayJournal.open(directory);
    await assert.rejects(() => ReplayJournal.open(directory), /already in use/);
    await first.close();
    const second = await ReplayJournal.open(directory);
    await second.close();
  });
});

test("rejects malformed replay records and use after close", async () => {
  await withDirectory(async (directory) => {
    const journal = await ReplayJournal.open(directory);
    assert.deepEqual(await journal.consume({ id: "", nonce: "nonce", expiresAt: 5000 }, 1000), { accepted: false, reason: "invalid_replay_record" });
    await journal.close();
    await assert.rejects(() => journal.consume({ id: "task_000000000007", nonce: "nonce_0000000000000007", expiresAt: 5000 }, 1000), /closed/);
  });
});

test("fails closed on corrupt journal state", async () => {
  await withDirectory(async (directory) => {
    const journal = await ReplayJournal.open(directory);
    await journal.close();
    const statePath = join(directory, "replay-journal.json");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(statePath, "{broken", { mode: 0o600 });
    await assert.rejects(() => ReplayJournal.open(directory));
  });
});

test("exposes durable task receipt lookup for idempotent acknowledgements", async () => {
  await withDirectory(async (directory) => {
    const journal = await ReplayJournal.open(directory);
    await journal.consume({ id: "task_000000000008", nonce: "nonce_0000000000000008", expiresAt: 5000 }, 1000);
    assert.equal(journal.hasTaskId("task_000000000008", 1000), true);
    assert.equal(journal.hasTaskId("task_000000000008", 5000), false);
    assert.equal(journal.hasTaskId("task_missing_000"), false);
    await journal.close();
  });
});

test("rejects replay journal files larger than the bounded state limit", async () => {
  await withDirectory(async (directory) => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(directory, "replay-journal.json"), "x".repeat(4 * 1024 * 1024 + 1), { mode: 0o600 });
    await assert.rejects(() => ReplayJournal.open(directory), /too large/);
  });
});

test("rejects replay journal state with more than the maximum entry count", async () => {
  await withDirectory(async (directory) => {
    const { writeFile } = await import("node:fs/promises");
    const entries = Array.from({ length: 20_001 }, (_, index) => ({
      id: "task_" + String(index).padStart(12, "0"),
      nonceHash: "a".repeat(64),
      expiresAt: 5_000,
      acceptedAt: 1_000,
    }));
    await writeFile(join(directory, "replay-journal.json"), JSON.stringify({ version: 1, entries }), { mode: 0o600 });
    await assert.rejects(() => ReplayJournal.open(directory), /invalid/);
  });
});

test("repairs permissive replay state file permissions on reopen", async () => {
  await withDirectory(async (directory) => {
    let journal = await ReplayJournal.open(directory);
    await journal.consume({ id: "task_000000000009", nonce: "nonce_0000000000000009", expiresAt: 5000 }, 1000);
    await journal.close();
    const statePath = join(directory, "replay-journal.json");
    const { chmod, stat } = await import("node:fs/promises");
    await chmod(statePath, 0o644);
    journal = await ReplayJournal.open(directory);
    const info = await stat(statePath);
    assert.equal(info.mode & 0o077, 0);
    await journal.close();
  });
});
