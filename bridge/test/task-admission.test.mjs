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

test("admits a valid task only after durable replay record is written", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    const result = await admitTaskEnvelope(signedTask(), { verification, journal, now });
    assert.equal(result.accepted, true);
    assert.equal(result.task.action, "task.plan");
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
    assert.equal((await admitTaskEnvelope(task, { verification, journal, now })).accepted, true);
    assert.deepEqual(await admitTaskEnvelope(task, { verification, journal, now }), {
      accepted: false,
      reason: "replay_detected",
    });
    await journal.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("does not consume replay state for invalid signatures", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-admission-"));
  try {
    const journal = await ReplayJournal.open(directory);
    const task = signedTask();
    task.payload.intent = "tampered";
    const result = await admitTaskEnvelope(task, { verification, journal, now });
    assert.deepEqual(result, { accepted: false, reason: "signature_invalid" });
    await journal.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("fails closed when durable journal is unavailable or cannot persist", async () => {
  assert.deepEqual(await admitTaskEnvelope(signedTask(), { verification, now }), {
    accepted: false,
    reason: "replay_journal_unavailable",
  });
  const journal = { consume: async () => { throw new Error("disk full"); } };
  assert.deepEqual(await admitTaskEnvelope(signedTask(), { verification, journal, now }), {
    accepted: false,
    reason: "replay_journal_write_failed",
  });
});
