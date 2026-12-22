// Backup generations + restore with deletion-ledger replay (fail-closed).
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { openDatabase, openStore, integrityReport } from "./db.mjs";
import { listDeletions, markReplayed, recordGeneration, verifyLedger } from "./ledger.mjs";
import { sha256 } from "./db.mjs";

export function createBackup(store, ledger, { generationId, outPath, now = Date.now() }) {
  mkdirSync(dirname(outPath), { recursive: true });
  // VACUUM INTO cannot run inside an explicit transaction; it produces a
  // consistent snapshot copy on its own. Checkpoint WAL first.
  store.db.exec("PRAGMA wal_checkpoint(FULL)");
  store.db.prepare("VACUUM INTO ?").run(outPath);
  const wm = recordGeneration(ledger, { generationId, primaryBackupRef: outPath, now });
  return { generationId, outPath, ledgerSeqMax: wm, createdAt: now };
}

// Restores into a quarantine path, replays deletions newer than the backup
// watermark, and only then reports servable. Ledger missing/corrupt ⇒
// restricted (servable=false); deleted memory is scrubbed before serving.
export function restoreWithReplay({ backupPath, ledger, targetPath, generationId, now = Date.now() }) {
  if (!ledger || !verifyLedger(ledger).ok) {
    return { servable: false, restricted: true, reason: "DELETION_LEDGER_UNAVAILABLE" };
  }
  const gen = ledger.db.prepare("SELECT * FROM ledger_generations WHERE generation_id=?").get(generationId);
  const watermark = gen ? gen.ledger_seq_max : 0;
  mkdirSync(dirname(targetPath), { recursive: true });
  copyFileSync(backupPath, targetPath);
  const restored = openStore({ primaryPath: targetPath });
  const replayed = [];
  try {
    const pending = listDeletions(ledger, { afterSeq: watermark });
    restored.db.exec("BEGIN IMMEDIATE");
    try {
      for (const d of pending) {
        const exists = restored.db.prepare("SELECT id FROM ioais_memory_items WHERE id=?").get(d.memory_id);
        if (exists) {
          restored.db.prepare("UPDATE ioais_memory_items SET tombstoned_at=?, body='', title='(deleted)' WHERE id=?").run(now, d.memory_id);
          restored.db.prepare("INSERT OR IGNORE INTO ioais_memory_revisions(id,memory_id,revision_no,change_kind,actor,summary,payload_hash,prev_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
            .run(`replay-${d.ledger_seq}`, d.memory_id,
              restored.db.prepare("SELECT COALESCE(MAX(revision_no),0)+1 AS n FROM ioais_memory_revisions WHERE memory_id=?").get(d.memory_id).n,
              "restore_replay", "system/restore", "deletion replay", sha256(d.memory_id), "", now);
        }
        replayed.push(d.deletion_request_id);
      }
      restored.db.exec("COMMIT");
    } catch (e) { restored.db.exec("ROLLBACK"); throw e; }
    try { restored.db.exec("INSERT INTO ioais_memory_fts(ioais_memory_fts) VALUES('rebuild')"); } catch {}
    for (const id of replayed) markReplayed(ledger, id);
  } finally {
    const report = integrityReport(restored.db);
    restored.close();
    if (!report.ok) return { servable: false, restricted: true, reason: "INTEGRITY_FAILED", report };
  }
  return { servable: true, restricted: false, replayed, watermark };
}

export function backupHash(path) {
  return sha256(readFileSync(path));
}
export { existsSync, join };
