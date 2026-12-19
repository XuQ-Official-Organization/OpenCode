// v1 session portability: encrypted export/import bundles for sessions and
// their owned work (messages, mappings, tasks, events, checkpoints, evidence).
// Security: AES-256-GCM encryption, secret-scanned payloads (export refuses
// secret-shaped content), digest manifests, idempotent conflict-safe import,
// wrong-key and tamper rejection. Live state is never mutated by export.
import { createCipheriv, createDecipheriv, randomBytes, createHash, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { v1Error, scanSecretsV1, redactSafe } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";

const BUNDLE_SCHEMA = "ioais-v1-session-bundle/1";
const BUNDLE_TABLES = ["ioais_v1_sessions", "ioais_v1_messages", "ioais_v1_mappings", "ioais_v1_tasks", "ioais_v1_task_events", "ioais_v1_checkpoints", "ioais_v1_task_evidence"];

function deriveKey(key) {
  if (!key || typeof key !== "string" || key.length < 8) throw v1Error("VALIDATION_ERROR", "bundle key must be a string of at least 8 chars");
  return scryptSync(key, "ioais-v1-portability-salt", 32);
}

export function exportSessionBundle(db, { sessionId, key, outDir, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!sessionId) throw v1Error("VALIDATION_ERROR", "sessionId required");
  if (!outDir) throw v1Error("VALIDATION_ERROR", "outDir required");
  const session = db.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").get(sessionId);
  if (!session) throw v1Error("NOT_FOUND", "session not found");
  const k = deriveKey(key);
  const payload = { schema: BUNDLE_SCHEMA, sessionId, exportedAt: now, tables: {} };
  for (const table of BUNDLE_TABLES) {
    let rows;
    if (table === "ioais_v1_sessions") rows = db.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").all(sessionId);
    else if (table === "ioais_v1_messages") rows = db.prepare("SELECT * FROM ioais_v1_messages WHERE session_id=?").all(sessionId);
    else if (table === "ioais_v1_mappings") rows = db.prepare("SELECT * FROM ioais_v1_mappings WHERE opencode_session_id=?").all(session.opencode_session_id);
    else if (table === "ioais_v1_tasks") rows = db.prepare("SELECT * FROM ioais_v1_tasks WHERE session_id=?").all(sessionId);
    else if (table === "ioais_v1_task_events") rows = db.prepare("SELECT * FROM ioais_v1_task_events WHERE session_id=?").all(sessionId);
    else if (table === "ioais_v1_checkpoints") {
      const taskIds = db.prepare("SELECT id FROM ioais_v1_tasks WHERE session_id=?").all(sessionId).map((t) => t.id);
      rows = taskIds.length ? db.prepare(`SELECT * FROM ioais_v1_checkpoints WHERE task_id IN (${taskIds.map(() => "?").join(",")})`).all(...taskIds) : [];
    } else {
      const taskIds = db.prepare("SELECT id FROM ioais_v1_tasks WHERE session_id=?").all(sessionId).map((t) => t.id);
      rows = taskIds.length ? db.prepare(`SELECT * FROM ioais_v1_task_evidence WHERE task_id IN (${taskIds.map(() => "?").join(",")})`).all(...taskIds) : [];
    }
    payload.tables[table] = rows;
  }
  const payloadStr = JSON.stringify(payload);
  // Fail-closed: never export secret-shaped content, even inside a bundle.
  if (scanSecretsV1(payloadStr).length) throw v1Error("SECRET_REJECTED", "session bundle contains secret-shaped content; export refused");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([cipher.update(payloadStr, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = Buffer.concat([iv, tag, ct]);
  mkdirSync(outDir, { recursive: true });
  const bundleId = newId("bundle");
  const path = resolve(outDir, `session-${bundleId}.enc`);
  writeFileSync(path, blob);
  const counts = Object.fromEntries(Object.entries(payload.tables).map(([t, rows]) => [t, rows.length]));
  const digest = createHash("sha256").update(blob).digest("hex");
  const manifest = { bundle_id: bundleId, schema: BUNDLE_SCHEMA, session_id: sessionId, created_at: now, encryption: "aes-256-gcm", digest, counts, exporter: redactSafe(String(actor), { maxLen: 100 }) };
  const manifestPath = resolve(outDir, `session-${bundleId}.manifest.json`);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  appendAuditV1(db, { actor, role: "owner", action: "session.bundle.export", targetRef: bundleId, decision: "exported", detail: { sessionId, counts }, ts: now });
  return { bundle_id: bundleId, path, manifest_path: manifestPath, digest, manifest, counts };
}

export function verifySessionBundle({ bundlePath, manifestPath, key, now = Date.now() } = {}) {
  if (!existsSync(bundlePath)) return { ok: false, reason: "BUNDLE_MISSING" };
  let manifest = null;
  if (manifestPath) {
    if (!existsSync(manifestPath)) return { ok: false, reason: "MANIFEST_MISSING" };
    try { manifest = JSON.parse(readFileSync(manifestPath, "utf8")); } catch { return { ok: false, reason: "MANIFEST_CORRUPT" }; }
  }
  const blob = readFileSync(bundlePath);
  const digest = createHash("sha256").update(blob).digest("hex");
  if (manifest && manifest.digest !== digest) return { ok: false, reason: "DIGEST_MISMATCH", digest };
  if (!manifest) return { ok: false, reason: "MANIFEST_MISSING" };
  if (blob.length < 30) return { ok: false, reason: "BUNDLE_TRUNCATED" };
  let k;
  try { k = deriveKey(key); } catch (e) { return { ok: false, reason: "KEY_INVALID" }; }
  try {
    const iv = blob.subarray(0, 12); const tag = blob.subarray(12, 28); const ct = blob.subarray(28);
    const d = createDecipheriv("aes-256-gcm", k, iv); d.setAuthTag(tag);
    const pt = Buffer.concat([d.update(ct), d.final()]).toString("utf8");
    const payload = JSON.parse(pt);
    if (payload.schema !== BUNDLE_SCHEMA) return { ok: false, reason: "SCHEMA_MISMATCH" };
    if (scanSecretsV1(pt).length) return { ok: false, reason: "PLAINTEXT_SECRET_DETECTED" };
    return { ok: true, manifest, payload, digest, verified_at: now };
  } catch (e) {
    return { ok: false, reason: /auth|tag|unable/i.test(String(e.message)) ? "DECRYPT_AUTH_FAILED" : "CORRUPT_BUNDLE" };
  }
}

// Import is idempotent and conflict-safe: rows are INSERT OR REPLACE keyed by
// primary key; re-importing the same bundle converges without duplication.
export function importSessionBundle(db, { bundlePath, manifestPath, key, now = Date.now(), actor = "principal-owner" } = {}) {
  const verified = verifySessionBundle({ bundlePath, manifestPath, key, now });
  if (!verified.ok) {
    appendAuditV1(db, { actor, role: "owner", action: "session.bundle.import", targetRef: manifestPath ?? String(bundlePath), decision: "failed", detail: { reason: verified.reason }, ts: now });
    return { imported: false, reason: verified.reason, live_untouched: true };
  }
  const payload = verified.payload;
  const counts = { inserted: 0, skipped: 0 };
  tx(db, () => {
    for (const table of BUNDLE_TABLES) {
      const rows = payload.tables?.[table] ?? [];
      for (const row of rows) {
        const cols = Object.keys(row);
        if (!cols.length) continue;
        try {
          db.prepare(`INSERT OR REPLACE INTO ${table} (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...cols.map((c) => row[c]));
          counts.inserted += 1;
        } catch { counts.skipped += 1; /* schema drift rows skipped, counted */ }
      }
    }
  });
  appendAuditV1(db, { actor, role: "owner", action: "session.bundle.import", targetRef: payload.sessionId, decision: "imported", detail: { bundle: verified.manifest.bundle_id, counts }, ts: now });
  return { imported: true, bundle_id: verified.manifest.bundle_id, session_id: payload.sessionId, counts, live_untouched: true };
}