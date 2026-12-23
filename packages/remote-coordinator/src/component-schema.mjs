// Component Registry schema (OC-CIEP) - runtime-neutral, same pattern as
// ledger-schema.mjs. Pure SQL statements; no Node.js built-ins here so a
// D1 parity adapter could reuse them later.

// Schema version tracked in the database. Every migration bumps this.
export const SCHEMA_VERSION = "1";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS components (
  component_id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('skill','tool','subagent')),
  name TEXT NOT NULL,
  description TEXT,
  version TEXT NOT NULL,
  source TEXT NOT NULL,
  license TEXT NOT NULL,
  category TEXT,
  tags TEXT,
  dependencies TEXT,
  compatibility TEXT,
  securityClass TEXT,
  lifecycleState TEXT NOT NULL DEFAULT 'DRAFT' CHECK (lifecycleState IN ('DRAFT','REGISTERED','ACTIVE','INACTIVE','QUARANTINED','DEPRECATED')),
  provenance TEXT,
  contentHash TEXT,
  contentType TEXT,
  contentSize INTEGER,
  contentMetadata TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL,
  task_id TEXT, worker_id TEXT, fencing_epoch INTEGER, detail_json TEXT
);
CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TABLE IF NOT EXISTS schema_versions (
  version TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  description TEXT NOT NULL
);
INSERT OR IGNORE INTO schema_versions (version, applied_at, checksum, description)
VALUES ('1', 0, '', 'initial component schema');
`;

/** Individual DDL statements (for D1 batch application later). */
export const SCHEMA_STATEMENTS = SCHEMA.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s.length > 0);

/**
 * Ordered migration registry. Checksum is computed externally by migration
 * tooling at apply time (same convention as ledger-schema.mjs).
 */
export const MIGRATIONS = Object.freeze([
  {
    version: "1",
    description: "initial component schema: components, audit_log, schema_versions",
    checksum: "pending",
  },
]);
