PRAGMA foreign_keys = ON;

-- Custom Reports (capability #152): owner-scoped register of custom report
-- definitions with lifecycle (active/paused) and append-only history.
-- Report content composition per definition remains a separate future
-- capability; this register tracks the definitions themselves. Nothing here
-- generates, schedules or executes anything automatically.

CREATE TABLE IF NOT EXISTS custom_report_definitions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  report_key TEXT NOT NULL CHECK(length(report_key) BETWEEN 1 AND 60),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
  schedule_hint TEXT NOT NULL DEFAULT '' CHECK(length(schedule_hint) <= 80),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_custom_reports_owner_name
  ON custom_report_definitions(owner_id, name);
CREATE INDEX IF NOT EXISTS idx_custom_reports_owner_key
  ON custom_report_definitions(owner_id, report_key);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS custom_report_definition_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON custom_report_definitions
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'custom report identity is immutable');
END;

CREATE TABLE IF NOT EXISTS custom_report_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  definition_id TEXT NOT NULL REFERENCES custom_report_definitions(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_custom_report_events_owner_definition
  ON custom_report_events(owner_id, definition_id, created_at);

-- Event rows must belong to the same owner as their definition.
CREATE TRIGGER IF NOT EXISTS custom_report_events_owner_insert
BEFORE INSERT ON custom_report_events
WHEN NOT EXISTS (
  SELECT 1 FROM custom_report_definitions d
  WHERE d.id = NEW.definition_id AND d.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'custom report event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS custom_report_events_no_update
BEFORE UPDATE ON custom_report_events
BEGIN
  SELECT RAISE(ABORT, 'custom report events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS custom_report_events_no_delete
BEFORE DELETE ON custom_report_events
BEGIN
  SELECT RAISE(ABORT, 'custom report events are append-only');
END;