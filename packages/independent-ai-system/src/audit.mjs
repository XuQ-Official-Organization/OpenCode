// Tamper-evident audit hash-chain (SHA-256, canonical JSON).
import { canonical, sha256 } from "./db.mjs";

const GENESIS = "0".repeat(64);

export function headHash(db) {
  const row = db.prepare("SELECT hash FROM ioais_audit_log ORDER BY seq DESC LIMIT 1").get();
  return row ? row.hash : GENESIS;
}

// Appends inside caller's transaction if one is open; otherwise its own statement.
export function appendAudit(db, { actor, role, action, targetRef = null, detail = {}, ts = Date.now() }) {
  const prev = headHash(db);
  const detailHash = sha256(canonical(detail));
  const hash = sha256(canonical({ ts, actor, role, action, targetRef, detailHash, prev }));
  const info = db.prepare(
    "INSERT INTO ioais_audit_log(ts,actor,role,action,target_ref,detail_hash,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?)"
  ).run(ts, actor, role, action, targetRef, detailHash, prev, hash);
  return { seq: Number(info.lastInsertRowid), hash, prev };
}

export function verifyChain(db) {
  const rows = db.prepare("SELECT * FROM ioais_audit_log ORDER BY seq ASC").all();
  let prev = GENESIS;
  for (const r of rows) {
    if (r.prev_hash !== prev) return { ok: false, atSeq: r.seq, reason: "prev_hash discontinuity" };
    const recomputed = sha256(canonical({ ts: r.ts, actor: r.actor, role: r.role, action: r.action, targetRef: r.target_ref, detailHash: r.detail_hash, prev: r.prev_hash }));
    if (recomputed !== r.hash) return { ok: false, atSeq: r.seq, reason: "hash mismatch" };
    prev = r.hash;
  }
  return { ok: true, count: rows.length, head: prev };
}
export { GENESIS };
