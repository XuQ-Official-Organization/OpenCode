// v1 session portability: encrypted export/import bundles.
import { test } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { openV1MemoryStore } from "../src/v1-store.mjs";
import { createSession, admitMessage, getTask } from "../src/v1-sessions.mjs";
import { enqueueTask } from "../src/v1-runtime.mjs";
import { exportSessionBundle, verifySessionBundle, importSessionBundle } from "../src/v1-portability.mjs";

const NOW = 1_800_000_000_000;

function setupSession() {
  const { db } = openV1MemoryStore();
  const session = createSession(db, { opencodeSessionId: "oc-portable", now: NOW });
  admitMessage(db, { sessionId: session.id, opencodeMessageId: "msg-portable", idempotencyKey: "idem-portable", text: "portable session content", dataClass: "D1_INTERNAL", taskOptions: { taskId: "task-portable", title: "portable task" }, now: NOW });
  return { db, session };
}

test("portability: export produces encrypted bundle with manifest", () => {
  const { db, session } = setupSession();
  const dir = mkdtempSync(join(tmpdir(), "ioais-bundle-"));
  try {
    const bundle = exportSessionBundle(db, { sessionId: session.id, key: "portable-key-1", outDir: dir, now: NOW });
    assert.ok(bundle.path.endsWith(".enc"));
    assert.ok(bundle.digest && bundle.digest.length === 64);
    assert.ok(bundle.counts.ioais_v1_sessions === 1);
    assert.ok(bundle.counts.ioais_v1_messages === 1);
    assert.ok(bundle.counts.ioais_v1_tasks === 1);
    // Encrypted: plaintext session content must not appear in bundle bytes
    const bytes = readFileSync(bundle.path);
    assert.ok(!bytes.includes(Buffer.from("portable session content")), "bundle must be encrypted");
    // Verification with correct key
    const v = verifySessionBundle({ bundlePath: bundle.path, manifestPath: bundle.manifest_path, key: "portable-key-1", now: NOW });
    assert.equal(v.ok, true);
    assert.equal(v.manifest.session_id, session.id);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("portability: wrong key and tampered bundle rejected", () => {
  const { db, session } = setupSession();
  const dir = mkdtempSync(join(tmpdir(), "ioais-bundle-"));
  try {
    const bundle = exportSessionBundle(db, { sessionId: session.id, key: "portable-key-2", outDir: dir, now: NOW });
    // Wrong key
    const wrong = verifySessionBundle({ bundlePath: bundle.path, manifestPath: bundle.manifest_path, key: "wrong-key-99", now: NOW });
    assert.equal(wrong.ok, false);
    assert.ok(["DECRYPT_AUTH_FAILED", "KEY_INVALID"].includes(wrong.reason));
    // Tampered bundle (digest mismatch)
    const bytes = readFileSync(bundle.path);
    writeFileSync(bundle.path, Buffer.concat([bytes.subarray(0, 40), Buffer.from([bytes[40] ^ 0xff])]));
    const tampered = verifySessionBundle({ bundlePath: bundle.path, manifestPath: bundle.manifest_path, key: "portable-key-2", now: NOW });
    assert.equal(tampered.ok, false);
    assert.equal(tampered.reason, "DIGEST_MISMATCH");
    // Missing bundle
    const missing = verifySessionBundle({ bundlePath: join(dir, "nope.enc"), key: "portable-key-2", now: NOW });
    assert.equal(missing.ok, false);
    assert.equal(missing.reason, "BUNDLE_MISSING");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("portability: import into fresh store restores session state", () => {
  const { db, session } = setupSession();
  const dir = mkdtempSync(join(tmpdir(), "ioais-bundle-"));
  try {
    const bundle = exportSessionBundle(db, { sessionId: session.id, key: "portable-key-3", outDir: dir, now: NOW });
    // Fresh target store
    const { db: target } = openV1MemoryStore();
    const result = importSessionBundle(target, { bundlePath: bundle.path, manifestPath: bundle.manifest_path, key: "portable-key-3", now: NOW + 1 });
    assert.equal(result.imported, true);
    assert.equal(result.session_id, session.id);
    // Session + message + task restored
    const restoredSession = target.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").get(session.id);
    assert.ok(restoredSession, "session restored");
    const restoredTask = getTask(target, { taskId: "task-portable" });
    assert.equal(restoredTask.id, "task-portable");
    const msgCount = Number(target.prepare("SELECT COUNT(*) AS c FROM ioais_v1_messages WHERE session_id=?").get(session.id).c);
    assert.equal(msgCount, 1);
    // Re-import is idempotent (no duplicates)
    const reimport = importSessionBundle(target, { bundlePath: bundle.path, manifestPath: bundle.manifest_path, key: "portable-key-3", now: NOW + 2 });
    assert.equal(reimport.imported, true);
    const msgCount2 = Number(target.prepare("SELECT COUNT(*) AS c FROM ioais_v1_messages WHERE session_id=?").get(session.id).c);
    assert.equal(msgCount2, 1, "re-import does not duplicate");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("portability: import with wrong key blocked, live untouched", () => {
  const { db, session } = setupSession();
  const dir = mkdtempSync(join(tmpdir(), "ioais-bundle-"));
  try {
    const bundle = exportSessionBundle(db, { sessionId: session.id, key: "portable-key-4", outDir: dir, now: NOW });
    const { db: target } = openV1MemoryStore();
    const result = importSessionBundle(target, { bundlePath: bundle.path, manifestPath: bundle.manifest_path, key: "wrong-key-99", now: NOW + 1 });
    assert.equal(result.imported, false);
    assert.equal(result.live_untouched, true);
    // Target store has no trace of the session
    const rows = target.prepare("SELECT COUNT(*) AS c FROM ioais_v1_sessions").get();
    assert.equal(Number(rows.c), 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("portability: export refuses secret-shaped session content", () => {
  const { db } = openV1MemoryStore();
  const session = createSession(db, { opencodeSessionId: "oc-secret-export", now: NOW });
  // Inject secret-shaped content directly into a task title (bypassing admission
  // scanning) to prove the export boundary itself refuses secrets.
  db.prepare("UPDATE ioais_v1_tasks SET title=? WHERE id=?").run("leak sk-live-000000abcdef12345678", "task-portable-x");
  enqueueTask(db, { id: "task-portable-x", sessionId: session.id, title: "placeholder", now: NOW });
  db.prepare("UPDATE ioais_v1_tasks SET title=? WHERE id=?").run("leak sk-live-000000abcdef12345678", "task-portable-x");
  const dir = mkdtempSync(join(tmpdir(), "ioais-bundle-"));
  try {
    assert.throws(() => exportSessionBundle(db, { sessionId: session.id, key: "portable-key-5", outDir: dir, now: NOW }), { code: "SECRET_REJECTED" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});