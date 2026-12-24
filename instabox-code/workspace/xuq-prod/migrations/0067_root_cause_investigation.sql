PRAGMA foreign_keys = ON;

-- Root Cause Investigation (capability #161): owner-scoped register of
-- investigation cases opened by operators when errors or incidents need
-- root-cause analysis. Cases optionally link to owner-scoped error records
-- and track lifecycle (investigating/identified/mitigated/closed) with
-- corrective action notes. Automated diagnosis remains owner-gated; cases
-- are opened and progressed explicitly by operators.

CREATE TABLE IF NOT EXISTS root_cause_investigation_cases (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  summary TEXT NOT NULL DEFAULT '' CHECK(length(summary) <= 1000),
  error_id TEXT REFERENCES error_tracking_records(id) ON DELETE SET NULL,
  investigation_status TEXT NOT NULL DEFAULT 'investigating' CHECK(investigation_status IN ('investigating','identified','mitigated','closed')),
  corrective_action TEXT NOT NULL DEFAULT '' CHECK(length(corrective_action) <= 1000),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_root_cause_cases_owner_status
  ON root_cause_investigation_cases(owner_id, investigation_status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS root_cause_case_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON root_cause_investigation_cases
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'root cause case identity is immutable');
END;

CREATE TABLE IF NOT EXISTS root_cause_investigation_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  case_id TEXT NOT NULL REFERENCES root_cause_investigation_cases(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_root_cause_events_owner_case
  ON root_cause_investigation_events(owner_id, case_id, created_at);

-- Event rows must belong to the same owner as their case.
CREATE TRIGGER IF NOT EXISTS root_cause_events_owner_insert
BEFORE INSERT ON root_cause_investigation_events
WHEN NOT EXISTS (
  SELECT 1 FROM root_cause_investigation_cases c
  WHERE c.id = NEW.case_id AND c.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'root cause event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS root_cause_events_no_update
BEFORE UPDATE ON root_cause_investigation_events
BEGIN
  SELECT RAISE(ABORT, 'root cause events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS root_cause_events_no_delete
BEFORE DELETE ON root_cause_investigation_events
BEGIN
  SELECT RAISE(ABORT, 'root cause events are append-only');
END;