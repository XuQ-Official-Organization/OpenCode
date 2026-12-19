// Target v1 storage helpers, transactional boundary, audit chain and clock.
import { randomUUID } from "node:crypto";
import { openDatabase, runMigrations, integrityReport, sha256, canonical } from "./db.mjs";
import { v1Error, redactSafe, scanSecretsV1 } from "./contracts.mjs";

const txDepth = new WeakMap();
export function tx(db, fn) {
  const depth = txDepth.get(db) ?? 0;
  if (depth > 0) {
    txDepth.set(db, depth + 1);
    try { return fn(); } finally { txDepth.set(db, depth); }
  }
  db.exec("BEGIN IMMEDIATE");
  txDepth.set(db, 1);
  try { const r = fn(); db.exec("COMMIT"); txDepth.set(db, 0); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} txDepth.set(db, 0); throw e; }
}

export function newId(prefix = "id") { return `${prefix}-${randomUUID()}`; }
export function parseJson(text, fallback = null) { try { return JSON.parse(text); } catch { return fallback; } }
export function hashText(text) { return sha256(text); }
export function hashJson(v) { return sha256(canonical(v)); }

export function openV1Store({ path = ":memory:", migrationsDir } = {}) {
  const db = openDatabase(path);
  const versions = runMigrations(db, migrationsDir);
  const integrity = integrityReport(db);
  if (!integrity.ok) { try { db.close(); } catch {} throw v1Error("INTEGRITY_FAILED", "store integrity check failed"); }
  return { db, path, versions, close: () => db.close() };
}
export function openV1MemoryStore() { return openV1Store({ path: ":memory:" }); }

export function fakeClock(start = 1_800_000_000_000) {
  let now = start;
  return { now: () => now, set: (v) => { now = v; }, advance: (ms) => { now += ms; return now; } };
}

function sanitizeAuditDetail(detail) {
  if (detail === undefined || detail === null) return {};
  const walk = (v, depth = 0) => {
    if (depth > 6) return "[TRUNCATED]";
    if (typeof v === "string") return redactSafe(v, { maxLen: 300 });
    if (typeof v === "number" || typeof v === "boolean" || v === null) return v;
    if (Array.isArray(v)) return v.slice(0, 50).map((x) => walk(x, depth + 1));
    if (typeof v === "object") {
      const out = {};
      for (const [k, x] of Object.entries(v).slice(0, 40)) out[k] = walk(x, depth + 1);
      return out;
    }
    return String(v);
  };
  let clean;
  try { clean = walk(detail); } catch { clean = {}; }
  // Never persist raw secret-shaped strings. Hashing redacted metadata only.
  let s = null;
  try { s = JSON.stringify(clean); } catch { s = "{}"; }
  if (scanSecretsV1(s).length) return { redacted: true };
  return clean;
}

export function appendAuditV1(db, { actor = "system", role = "system", action, targetRef = null, decision = "recorded", policyVersion = "v1", detail = {}, ts = Date.now() }) {
  if (!action || typeof action !== "string") throw v1Error("VALIDATION_ERROR", "audit action required");
  const clean = sanitizeAuditDetail(detail);
  const detailHash = hashJson(clean);
  const last = db.prepare("SELECT hash FROM ioais_v1_audit ORDER BY seq DESC LIMIT 1").get();
  const prevHash = last ? last.hash : "0".repeat(64);
  const core = { ts, actor: String(actor).slice(0, 200), role: String(role).slice(0, 80), action: String(action).slice(0, 200), targetRef: targetRef ? String(targetRef).slice(0, 300) : null, decision: String(decision).slice(0, 80), policyVersion, detailHash, prevHash };
  const hash = hashJson(core);
  const info = db.prepare(`INSERT INTO ioais_v1_audit(ts,actor,role,action,target_ref,decision,policy_version,detail_hash,prev_hash,hash)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(ts, core.actor, core.role, core.action, core.targetRef, core.decision, core.policyVersion, detailHash, prevHash, hash);
  return { seq: Number(info.lastInsertRowid), hash, prevHash };
}

export function verifyAuditChainV1(db) {
  const rows = db.prepare("SELECT * FROM ioais_v1_audit ORDER BY seq ASC").all();
  let prev = "0".repeat(64);
  for (const r of rows) {
    if (r.prev_hash !== prev) return { ok: false, atSeq: r.seq, reason: "prev_hash discontinuity" };
    const core = { ts: r.ts, actor: r.actor, role: r.role, action: r.action, targetRef: r.target_ref, decision: r.decision, policyVersion: r.policy_version, detailHash: r.detail_hash, prevHash: r.prev_hash };
    const recomputed = hashJson(core);
    if (recomputed !== r.hash) return { ok: false, atSeq: r.seq, reason: "hash mismatch" };
    prev = r.hash;
  }
  return { ok: true, count: rows.length, head: prev };
}

export function seedOwnerPrincipal(db, { ownerScope = "owner", principalId = "principal-owner", now = Date.now(), displayName = "Synthetic Owner" } = {}) {
  tx(db, () => {
    db.prepare("INSERT OR IGNORE INTO ioais_v1_principals(id,principal_kind,owner_scope,display_name,status,created_at) VALUES (?,?,?,?,?,?)")
      .run(principalId, "owner", ownerScope, displayName, "active", now);
    const existing = db.prepare("SELECT id FROM ioais_v1_principal_grants WHERE principal_id=? AND role='owner' AND revoked_at IS NULL").get(principalId);
    if (!existing) {
      db.prepare("INSERT INTO ioais_v1_principal_grants(id,principal_id,role,capabilities_json,resource_scope,policy_version,granted_at) VALUES (?,?,?,?,?,?,?)")
        .run(newId("grant"), principalId, "owner", JSON.stringify(["*"]), "*", "v1", now);
    }
    appendAuditV1(db, { actor: principalId, role: "owner", action: "owner.seed", targetRef: principalId, ts: now });
  });
  return { id: principalId, ownerScope, role: "owner" };
}
