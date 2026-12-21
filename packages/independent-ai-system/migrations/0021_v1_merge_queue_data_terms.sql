-- 0021: P4 merge queue (queue+state only; actual git merge/push stays with
-- the katawan executor under owner approval) + provider data-terms registry
-- (supplement #3). See src/v1-merge-queue.mjs and src/v1-data-terms.mjs.
CREATE TABLE ioais_v1_merge_queue(
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES ioais_v1_tasks(id),
  branch TEXT NOT NULL,
  base_sha TEXT,
  head_sha TEXT,
  state TEXT NOT NULL CHECK(state IN ('QUEUED_FOR_MERGE','REBASING','VERIFYING','READY','MERGED','ABORTED')),
  fencing_epoch INTEGER NOT NULL DEFAULT 0,
  lease_id TEXT,
  lease_owner TEXT,
  lease_expires_at INTEGER,
  approval_ref TEXT,
  abort_reason TEXT,
  evidence_refs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(evidence_refs_json)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_mergeq_state ON ioais_v1_merge_queue(state,created_at ASC,id ASC);
CREATE UNIQUE INDEX idx_mergeq_branch_active ON ioais_v1_merge_queue(branch) WHERE state NOT IN ('MERGED','ABORTED');
CREATE TABLE ioais_v1_data_terms(
  provider_id TEXT PRIMARY KEY,
  training_use TEXT NOT NULL DEFAULT 'UNKNOWN_UNVERIFIED',
  retention TEXT NOT NULL DEFAULT 'UNKNOWN_UNVERIFIED',
  data_handling TEXT NOT NULL DEFAULT 'UNKNOWN_UNVERIFIED',
  source TEXT,
  verified_at INTEGER,
  verified_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
