PRAGMA foreign_keys = ON;

-- Integration Version Tracking (capability #139): owner-scoped register of
-- integration/MCP server version records with lifecycle (current, superseded,
-- retired) and append-only history. Version records are metadata observations;
-- nothing here installs, upgrades or executes anything.

CREATE TABLE IF NOT EXISTS integration_version_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  mcp_server_id TEXT REFERENCES mcp_servers(id) ON DELETE SET NULL,
  version_ref TEXT NOT NULL CHECK(length(version_ref) BETWEEN 1 AND 80),
  change_summary TEXT NOT NULL DEFAULT '' CHECK(length(change_summary) <= 500),
  status TEXT NOT NULL DEFAULT 'current' CHECK(status IN ('current','superseded','retired')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_integration_versions_owner_server
  ON integration_version_records(owner_id, mcp_server_id, created_at);

-- When a server is referenced it must belong to the same owner.
CREATE TRIGGER IF NOT EXISTS integration_version_record_server_owner_insert
BEFORE INSERT ON integration_version_records
WHEN NEW.mcp_server_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM mcp_servers s
  WHERE s.id = NEW.mcp_server_id AND s.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'integration version record server owner mismatch');
END;

-- Identity and provenance are immutable; lifecycle and summary evolve.
CREATE TRIGGER IF NOT EXISTS integration_version_record_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON integration_version_records
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'integration version record identity is immutable');
END;

CREATE TABLE IF NOT EXISTS integration_version_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  record_id TEXT NOT NULL REFERENCES integration_version_records(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_integration_version_events_owner_record
  ON integration_version_events(owner_id, record_id, created_at);

-- Event rows must belong to the same owner as their record.
CREATE TRIGGER IF NOT EXISTS integration_version_events_owner_insert
BEFORE INSERT ON integration_version_events
WHEN NOT EXISTS (
  SELECT 1 FROM integration_version_records r
  WHERE r.id = NEW.record_id AND r.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'integration version event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS integration_version_events_no_update
BEFORE UPDATE ON integration_version_events
BEGIN
  SELECT RAISE(ABORT, 'integration version events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS integration_version_events_no_delete
BEFORE DELETE ON integration_version_events
BEGIN
  SELECT RAISE(ABORT, 'integration version events are append-only');
END;