PRAGMA foreign_keys = ON;

-- Integration Failure Recovery (capability #138): owner-scoped recovery-case
-- register for MCP and external integration failures. External MCP execution
-- remains disabled by policy; failure outcomes and their recovery plans are
-- recorded explicitly by operators. Nothing here dispatches or executes.

CREATE TABLE IF NOT EXISTS integration_recovery_cases (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  mcp_server_id TEXT REFERENCES mcp_servers(id) ON DELETE SET NULL,
  failure_class TEXT NOT NULL DEFAULT 'other' CHECK(failure_class IN ('timeout','error','auth','quota','unavailable','other')),
  recovery_plan TEXT NOT NULL DEFAULT '' CHECK(length(recovery_plan) <= 2000),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','recovered','abandoned')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_integration_recovery_owner_status
  ON integration_recovery_cases(owner_id, status, failure_class);

-- When a server is referenced it must belong to the same owner.
CREATE TRIGGER IF NOT EXISTS integration_recovery_case_server_owner_insert
BEFORE INSERT ON integration_recovery_cases
WHEN NEW.mcp_server_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM mcp_servers s
  WHERE s.id = NEW.mcp_server_id AND s.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'integration recovery case server owner mismatch');
END;

-- Identity and provenance are immutable; lifecycle and plan evolve.
CREATE TRIGGER IF NOT EXISTS integration_recovery_case_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON integration_recovery_cases
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'integration recovery case identity is immutable');
END;

CREATE TABLE IF NOT EXISTS integration_recovery_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  case_id TEXT NOT NULL REFERENCES integration_recovery_cases(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_integration_recovery_events_owner_case
  ON integration_recovery_events(owner_id, case_id, created_at);

-- Event rows must belong to the same owner as their case record.
CREATE TRIGGER IF NOT EXISTS integration_recovery_events_owner_insert
BEFORE INSERT ON integration_recovery_events
WHEN NOT EXISTS (
  SELECT 1 FROM integration_recovery_cases c
  WHERE c.id = NEW.case_id AND c.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'integration recovery event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS integration_recovery_events_no_update
BEFORE UPDATE ON integration_recovery_events
BEGIN
  SELECT RAISE(ABORT, 'integration recovery events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS integration_recovery_events_no_delete
BEFORE DELETE ON integration_recovery_events
BEGIN
  SELECT RAISE(ABORT, 'integration recovery events are append-only');
END;