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
  return {
    async put(task) {
      events.push("task_store");
      return { stored: true, taskId: task.id };
    },
  };
}

test("persists encrypted task payload before durable replay receipt", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    const events = [];
    const result = await admitTaskEnvelope(signedTask(), {
      verification, journal, taskStore: fakeTaskStore(events), now,
    });
    events.push("admitted");
    assert.equal(result.accepted, true);
    assert.equal(result.task.action, "task.plan");
    assert.deepEqual(events, ["task_store", "admitted"]);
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
    const taskStore = { async put() { writes += 1; } };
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
  const journal = { consume: async () => { throw new Error("disk full"); } };
  const taskStore = fakeTaskStore();
  assert.deepEqual(await admitTaskEnvelope(signedTask(), { verification, journal, taskStore, now }), {
    accepted: false,
    reason: "replay_journal_write_failed",
  });
  const brokenStore = { put: async () => { throw new Error("disk full"); } };
  assert.deepEqual(await admitTaskEnvelope(signedTask(), {
    verification, journal: { consume: async () => ({ accepted: true }) }, taskStore: brokenStore, now,
  }), {
    accepted: false,
    reason: "task_store_write_failed",
  });
});

test("requires an encrypted task store before admission", async () => {
  const journal = { consume: async () => ({ accepted: true }) };
  assert.deepEqual(await admitTaskEnvelope(signedTask(), { verification, journal, now }), {
    accepted: false,
    reason: "task_store_unavailable",
  });
});
