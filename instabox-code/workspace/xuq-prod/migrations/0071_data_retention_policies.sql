PRAGMA foreign_keys = ON;

-- Data Retention Policies (capability #183): owner-scoped register of data
-- retention policies naming a data domain, a retention window in days and an
-- intended action (retain/archive/review_then_delete) with lifecycle
-- (active/paused/retired). This is a policy register only: automatic
-- enforcement, archival or deletion execution remains owner-gated and out of
-- scope — nothing here deletes, archives or purges anything.

CREATE TABLE IF NOT EXISTS data_retention_policies (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  policy_key TEXT NOT NULL CHECK(length(policy_key) BETWEEN 1 AND 60),
  data_domain TEXT NOT NULL CHECK(length(data_domain) BETWEEN 1 AND 80),
  retention_days INTEGER NOT NULL CHECK(retention_days >= 1),
  retention_action TEXT NOT NULL DEFAULT 'retain' CHECK(retention_action IN ('retain','archive','review_then_delete')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','retired')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_data_retention_policies_owner_key
  ON data_retention_policies(owner_id, policy_key);
CREATE INDEX IF NOT EXISTS idx_data_retention_policies_owner_status
  ON data_retention_policies(owner_id, status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS data_retention_policy_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON data_retention_policies
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'data retention policy identity is immutable');
END;

CREATE TABLE IF NOT EXISTS data_retention_policy_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  policy_id TEXT NOT NULL REFERENCES data_retention_policies(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_data_retention_policy_events_owner_policy
  ON data_retention_policy_events(owner_id, policy_id, created_at);

-- Event rows must belong to the same owner as their policy.
CREATE TRIGGER IF NOT EXISTS data_retention_policy_events_owner_insert
BEFORE INSERT ON data_retention_policy_events
WHEN NOT EXISTS (
  SELECT 1 FROM data_retention_policies p
  WHERE p.id = NEW.policy_id AND p.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'data retention policy event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS data_retention_policy_events_no_update
BEFORE UPDATE ON data_retention_policy_events
BEGIN
  SELECT RAISE(ABORT, 'data retention policy events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS data_retention_policy_events_no_delete
BEFORE DELETE ON data_retention_policy_events
BEGIN
  SELECT RAISE(ABORT, 'data retention policy events are append-only');
END;