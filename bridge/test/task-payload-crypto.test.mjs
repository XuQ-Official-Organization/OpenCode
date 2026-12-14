import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { generateTaskEncryptionKeypair, encryptTaskPayload, decryptTaskPayload, ENCRYPTED_TASK_SCHEMA } from "../src/task-payload-crypto.mjs";

const metadata = {
  id: "task_1234567890",
  issuedAt: 1_800_000_000_000,
  expiresAt: 1_800_000_060_000,
  nonce: "nonce_1234567890123456",
  action: "task.plan",
  repository: "XuQ-Official-Organization/OpenCode",
};
const payload = { objective: "private task objective", acceptanceCriteria: ["criterion one"] };

test("encrypts task payload so public GitHub issue bodies reveal no task text", () => {
  const pair = generateTaskEncryptionKeypair();
  const encrypted = encryptTaskPayload(metadata, payload, pair.publicKey);
  const body = JSON.stringify({ schema: ENCRYPTED_TASK_SCHEMA, ...metadata, encryption: encrypted });
  assert.equal(body.includes("private task objective"), false);
  assert.equal(body.includes("criterion one"), false);
  assert.deepEqual(decryptTaskPayload(metadata, encrypted, pair.privateKey), payload);
});

test("uses ephemeral X25519 keys and produces distinct ciphertext for repeated tasks", () => {
  const pair = generateTaskEncryptionKeypair();
  const first = encryptTaskPayload(metadata, payload, pair.publicKey);
  const second = encryptTaskPayload(metadata, payload, pair.publicKey);
  assert.notEqual(first.ephemeralPublicKey, second.ephemeralPublicKey);
  assert.notEqual(first.iv, second.iv);
  assert.deepEqual(decryptTaskPayload(metadata, first, pair.privateKey), payload);
  assert.deepEqual(decryptTaskPayload(metadata, second, pair.privateKey), payload);
});

test("rejects wrong recipient keys, tampered metadata, and tampered ciphertext", () => {
  const pair = generateTaskEncryptionKeypair();
  const other = generateTaskEncryptionKeypair();
  const encrypted = encryptTaskPayload(metadata, payload, pair.publicKey);
  assert.throws(() => decryptTaskPayload(metadata, encrypted, other.privateKey), /task_payload_decryption_failed/);
  assert.throws(() => decryptTaskPayload({ ...metadata, action: "task.execute" }, encrypted, pair.privateKey), /task_payload_decryption_failed/);
  const tampered = { ...encrypted, ciphertext: Buffer.from("tampered").toString("base64") };
  assert.throws(() => decryptTaskPayload(metadata, tampered, pair.privateKey), /task_payload_decryption_failed/);
});

test("rejects invalid algorithms, malformed metadata, and oversized payloads", () => {
  const pair = generateTaskEncryptionKeypair();
  assert.throws(() => encryptTaskPayload(metadata, { text: "x".repeat(40_000) }, pair.publicKey), /task_payload_invalid_or_too_large/);
  assert.throws(() => encryptTaskPayload({ ...metadata, id: "x" }, payload, pair.publicKey), /task_payload_metadata_invalid/);
  const encrypted = encryptTaskPayload(metadata, payload, pair.publicKey);
  assert.throws(() => decryptTaskPayload(metadata, { ...encrypted, algorithm: "none" }, pair.privateKey), /task_payload_encryption_invalid/);
});

test("rejects invalid recipient key types", () => {
  assert.throws(() => encryptTaskPayload(metadata, payload, "not-a-key"), /Invalid key|task_payload_recipient_key_invalid/);
});

test("decrypts a Python cryptography X25519/HKDF/AES-GCM interoperability vector", async () => {
  const fixture = JSON.parse(await readFile(new URL("./fixtures/python-task-encryption-vector.json", import.meta.url), "utf8"));
  assert.deepEqual(
    decryptTaskPayload(fixture.metadata, fixture.encryption, fixture.testOnlyRecipientPrivateKey),
    fixture.expectedPayload,
  );
});
