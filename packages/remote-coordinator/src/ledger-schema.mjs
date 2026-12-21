// Runtime-neutral ledger schema and shared operation policy.
// Keep this module free of Node.js built-ins so D1Ledger can be bundled for Workerd.
export const SENSITIVE_OPERATIONS = new Set([
  "push", "pr_create", "pr_update", "merge", "release", "deploy",
  "prod_data_change", "secret_change", "paid_ai_enable", "external_mcp_enable",
]);

// Schema version tracked in the database. Every migration bumps this.
// Current canonical schema version. Bump on every schema change.
export const SCHEMA_VERSION = "1";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS workers (
  worker_id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('primary','standby','worker')),
  arch TEXT NOT NULL,
  fencing_epoch INTEGER NOT NULL DEFAULT 0,
  enrolled_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS tasks (
  task_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  repo_owner TEXT NOT NULL, repo_name TEXT NOT NULL, repository_id INTEGER, branch TEXT NOT NULL, base_commit TEXT NOT NULL,
  operation TEXT NOT NULL, data_class TEXT NOT NULL DEFAULT 'code',
  state TEXT NOT NULL CHECK (state IN ('CREATED','VALIDATED','AUTHORIZED','PENDING_APPROVAL','APPROVED',
    'SCHEDULED','LEASED','RUNNING','CHECKPOINTED','SUCCEEDED','FAILED','CANCELLED','DEAD_LETTER','FREE_QUOTA_EXHAUSTED')),
  worker_id TEXT REFERENCES workers(worker_id),
  lease_id TEXT, lease_expires_at INTEGER, heartbeat_at INTEGER,
  fencing_epoch INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
  checkpoint_ref TEXT, result_ref TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tasks_state_expiry ON tasks(state, lease_expires_at);
CREATE TABLE IF NOT EXISTS approvals (
  approval_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  operation TEXT NOT NULL, requested_by TEXT NOT NULL, requested_at INTEGER NOT NULL,
  decision TEXT CHECK (decision IN ('approved','rejected')),
  decided_by TEXT, decided_at INTEGER,
  scope_json TEXT, expires_at INTEGER, consumed_at INTEGER,
  UNIQUE (task_id, operation)
);
CREATE TABLE IF NOT EXISTS writer_epoch (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  epoch INTEGER NOT NULL DEFAULT 0,
  writer_worker_id TEXT REFERENCES workers(worker_id),
  lease_expires_at INTEGER, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL,
  task_id TEXT, worker_id TEXT, fencing_epoch INTEGER, detail_json TEXT
);
CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TABLE IF NOT EXISTS snapshots (
  snapshot_id TEXT PRIMARY KEY, task_id TEXT, writer_worker_id TEXT NOT NULL,
  fencing_epoch INTEGER NOT NULL, object_key TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL,
  taken_at INTEGER NOT NULL, restore_verified INTEGER NOT NULL DEFAULT 0, superseded_at INTEGER
);
CREATE TABLE IF NOT EXISTS quota_records (
  provider_id TEXT NOT NULL, resource TEXT NOT NULL,
  used REAL NOT NULL, limit_value REAL NOT NULL, recorded_at INTEGER NOT NULL,
  PRIMARY KEY (provider_id, resource)
);
CREATE TABLE IF NOT EXISTS schema_versions (
  version TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  description TEXT NOT NULL
);
INSERT OR IGNORE INTO writer_epoch (id, epoch, writer_worker_id, lease_expires_at, updated_at)
VALUES (1, 0, NULL, NULL, 0);
INSERT OR IGNORE INTO schema_versions (version, applied_at, checksum, description)
VALUES ('1', 0, '', 'initial schema');
`;

/** Individual DDL statements (for D1 batch application at G3). */
export const SCHEMA_STATEMENTS = SCHEMA.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s.length > 0);

/**
 * Ordered migration registry. Each migration has a version, a description,
 * and a SHA-256 checksum of its DDL content for integrity verification.
 * Migrations are applied in order; a migration is skipped if its version
 * is already recorded in schema_versions.
 */
export const MIGRATIONS = Object.freeze([
  {
    version: "1",
    description: "initial schema: workers, tasks, approvals, writer_epoch, audit_log, snapshots, quota_records, schema_versions",
    checksum: "pending", // filled in by migration tooling at apply time
  },
]);

/**
 * Migration entry shape. Checksum is computed externally by migration
 * tooling (e.g. SHA-256 of the migration DDL text) and recorded when the
 * migration is applied, so this module stays free of Node.js built-ins.
 */

