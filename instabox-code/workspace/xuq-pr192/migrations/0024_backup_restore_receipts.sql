PRAGMA foreign_keys = ON;

-- Idempotency receipts for the separately gated v2 backup restore engine.
-- This table stores only owner-scoped request fingerprints and result counts;
-- it never stores backup payloads, credentials, or imported authority.
CREATE TABLE IF NOT EXISTS backup_restore_receipts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 128),
  source_sha256 TEXT NOT NULL CHECK(length(source_sha256) = 64 AND source_sha256 NOT GLOB '*[^a-f0-9]*'),
  result_json TEXT NOT NULL CHECK(json_valid(result_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_backup_restore_receipts_owner_created
  ON backup_restore_receipts(owner_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS backup_restore_receipts_no_update
BEFORE UPDATE ON backup_restore_receipts
BEGIN
  SELECT RAISE(ABORT, 'backup restore receipts are immutable');
END;

CREATE TRIGGER IF NOT EXISTS backup_restore_receipts_no_delete
BEFORE DELETE ON backup_restore_receipts
BEGIN
  SELECT RAISE(ABORT, 'backup restore receipts are immutable');
END;
