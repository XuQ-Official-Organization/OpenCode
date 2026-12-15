import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { authorizeTaskAction, canonicalTaskBytes, validateTaskEnvelope } from "../src/task-envelope.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
const now = 1_800_000_000_000;

function signedEnvelope(overrides = {}) {
  const envelope = {
    id: "task_1234567890",
    issuedAt: now - 1000,
    expiresAt: now + 60_000,
    nonce: "nonce_1234567890123456",
    action: "task.plan",
    repository: "XuQ-Official-Organization/OpenCode",
    payload: { prompt: "Inspect tests only" },
    ...overrides,
  };
  envelope.signature = sign(null, canonicalTaskBytes(envelope), privateKey).toString("base64");
  return envelope;
}

const options = {
  publicKey: publicKeyPem,
  allowedRepositories: ["XuQ-Official-Organization/OpenCode"],
  now,
};

test("accepts a correctly signed, unexpired, allowlisted task", () => {
  const result = validateTaskEnvelope(signedEnvelope(), options);
  assert.equal(result.ok, true);
  assert.equal(result.task.action, "task.plan");
  assert.equal(result.task.repository, "XuQ-Official-Organization/OpenCode");
  assert.equal("signature" in result.task, false);
});

test("rejects tampered payloads and invalid signatures", () => {
  const envelope = signedEnvelope();
  envelope.payload.prompt = "execute arbitrary shell";
  assert.deepEqual(validateTaskEnvelope(envelope, options), { ok: false, reason: "signature_invalid" });
});

test("rejects expired and future-issued tasks", () => {
  assert.equal(validateTaskEnvelope(signedEnvelope({ expiresAt: now }), options).reason, "expired_or_future_task");
  assert.equal(validateTaskEnvelope(signedEnvelope({ issuedAt: now + 120_000 }), options).reason, "expired_or_future_task");
});

test("rejects excessive task lifetime", () => {
  assert.equal(validateTaskEnvelope(signedEnvelope({ expiresAt: now + 20 * 60_000 }), options).reason, "invalid_task_lifetime");
});

test("rejects repositories not explicitly allowlisted", () => {
  const envelope = signedEnvelope({ repository: "someone-else/private-repo" });
  assert.equal(validateTaskEnvelope(envelope, options).reason, "repository_not_allowlisted");
});

test("rejects malformed fields and unsupported actions", () => {
  const missing = signedEnvelope();
  delete missing.nonce;
  assert.equal(validateTaskEnvelope(missing, options).reason, "invalid_envelope_fields");
  assert.equal(validateTaskEnvelope(signedEnvelope({ action: "shell.exec" }), options).reason, "unsupported_action");
});

test("rejects missing signing key", () => {
  assert.equal(validateTaskEnvelope(signedEnvelope(), { ...options, publicKey: undefined }).reason, "signing_key_not_configured");
});

test("execution remains disabled unless explicitly enabled by policy", () => {
  assert.deepEqual(authorizeTaskAction("task.execute"), { allowed: false, reason: "action_disabled_by_policy" });
  assert.deepEqual(authorizeTaskAction("task.execute", { allowExecution: true }), { allowed: true });
  assert.deepEqual(authorizeTaskAction("shell.exec", { allowExecution: true }), { allowed: false, reason: "unsupported_action" });
});
