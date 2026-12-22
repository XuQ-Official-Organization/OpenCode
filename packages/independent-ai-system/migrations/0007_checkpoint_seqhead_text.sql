-- Forward repair (Phase 0 audit): seq_head was INTEGER, so SQLite affinity
-- coerced the all-zeros genesis audit hash (64 chars) to integer 0, breaking
-- Ed25519 checkpoint verification for empty-audit checkpoints. Rebuild as TEXT.
-- A stored 0 with event_count=0 is the genesis head and is restored to 64 zeros.
CREATE TABLE ioais_checkpoints_new(
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK(scope IN ('task','global')),
  task_id TEXT REFERENCES ioais_tasks(id),
  seq_head TEXT NOT NULL,
  state_hash TEXT NOT NULL,
  event_count INTEGER NOT NULL,
  signing_key_id TEXT,
  signature TEXT,
  created_at INTEGER NOT NULL,
  verified_at INTEGER
);
INSERT INTO ioais_checkpoints_new(id,scope,task_id,seq_head,state_hash,event_count,signing_key_id,signature,created_at,verified_at)
SELECT id,scope,task_id,
  CASE WHEN seq_head=0 AND event_count=0 THEN lower(hex(zeroblob(32))) ELSE CAST(seq_head AS TEXT) END,
  state_hash,event_count,signing_key_id,signature,created_at,verified_at
FROM ioais_checkpoints;
DROP TABLE ioais_checkpoints;
ALTER TABLE ioais_checkpoints_new RENAME TO ioais_checkpoints;
