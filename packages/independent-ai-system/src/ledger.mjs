// Independent deletion ledger — separate SQLite file, survives primary restore.
import { openDatabase, canonical, sha256 } from "./db.mjs";

const GENESIS = "0".repeat(64);

export function openLedger(ledgerPath) {
  const db = openDatabase(ledgerPath);
  db.exec(`CREATE TABLE IF NOT EXISTS deletion_ledger(
    ledger_seq INTEGER PRIMARY KEY AUTOINCREMENT,
    deletion_request_id TEXT NOT NULL UNIQUE,
    memory_id TEXT NOT NULL,
    revision_ids_json TEXT NOT NULL,
    actor TEXT NOT NULL,
    requested_at INTEGER NOT NULL,
    tombstone_state TEXT NOT NULL,
    purge_status TEXT NOT NULL DEFAULT 'pending',
    purge_confirmed_at INTEGER,
    backup_boundary_generation TEXT NOT NULL,
    restore_replay_status TEXT NOT NULL DEFAULT 'pending',
    hash TEXT NOT NULL, prev_hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS ledger_generations(
    generation_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL,
    ledger_seq_max INTEGER NOT NULL, primary_backup_ref TEXT);`);
  return { db, path: ledgerPath, close: () => db.close() };
}

function head(db) {
  const r = db.prepare("SELECT hash FROM deletion_ledger ORDER BY ledger_seq DESC LIMIT 1").get();
  return r ? r.hash : GENESIS;
}

export function recordDeletion(ledger, { deletionRequestId, memoryId, revisionIds = [], actor, backupBoundaryGeneration, now = Date.now() }) {
  const prev = head(ledger.db);
  const core = { deletionRequestId, memoryId, revisionIds, actor, requestedAt: now, tombstoneState: "tombstoned", backupBoundaryGeneration, prev };
  const hash = sha256(canonical(core));
  const info = ledger.db.prepare(`INSERT INTO deletion_ledger(deletion_request_id,memory_id,revision_ids_json,actor,requested_at,tombstone_state,purge_status,backup_boundary_generation,restore_replay_status,hash,prev_hash)
    VALUES (?,?,?,?,?,?, 'pending', ?, 'pending', ?, ?)`).run(deletionRequestId, memoryId, JSON.stringify(revisionIds), actor, now, "tombstoned", backupBoundaryGeneration, hash, prev);
  return ledger.db.prepare("SELECT * FROM deletion_ledger WHERE ledger_seq=?").get(Number(info.lastInsertRowid));
}

export function markPurged(ledger, deletionRequestId, now = Date.now()) {
  ledger.db.prepare("UPDATE deletion_ledger SET purge_status='purged_active', purge_confirmed_at=? WHERE deletion_request_id=?").run(now, deletionRequestId);
}
export function markReplayed(ledger, deletionRequestId) {
  ledger.db.prepare("UPDATE deletion_ledger SET restore_replay_status='verified' WHERE deletion_request_id=?").run(deletionRequestId);
}
export function listDeletions(ledger, { afterSeq = 0 } = {}) {
  return ledger.db.prepare("SELECT * FROM deletion_ledger WHERE ledger_seq>? ORDER BY ledger_seq").all(afterSeq);
}
export function recordGeneration(ledger, { generationId, primaryBackupRef, now = Date.now() }) {
  const max = ledger.db.prepare("SELECT COALESCE(MAX(ledger_seq),0) AS m FROM deletion_ledger").get().m;
  ledger.db.prepare("INSERT OR REPLACE INTO ledger_generations VALUES (?,?,?,?)").run(generationId, now, Number(max), primaryBackupRef);
  return Number(max);
}
export function verifyLedger(ledger) {
  const rows = ledger.db.prepare("SELECT * FROM deletion_ledger ORDER BY ledger_seq").all();
  let prev = GENESIS;
  for (const r of rows) {
    if (r.prev_hash !== prev) return { ok: false, atSeq: r.ledger_seq, reason: "prev_hash discontinuity" };
    const core = { deletionRequestId: r.deletion_request_id, memoryId: r.memory_id, revisionIds: JSON.parse(r.revision_ids_json), actor: r.actor, requestedAt: r.requested_at, tombstoneState: r.tombstone_state, backupBoundaryGeneration: r.backup_boundary_generation, prev: r.prev_hash };
    if (sha256(canonical(core)) !== r.hash) return { ok: false, atSeq: r.ledger_seq, reason: "hash mismatch" };
    prev = r.hash;
  }
  return { ok: true, count: rows.length };
}
export function ledgerAvailable(ledgerPath) {
  try {
    const l = openLedger(ledgerPath);
    const v = verifyLedger(l); l.close();
    return v.ok;
  } catch { return false; }
}
