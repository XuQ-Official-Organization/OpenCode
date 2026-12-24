PRAGMA foreign_keys = ON;

-- Error and Exception Tracking (capability #158): owner-scoped register of
-- explicitly recorded error/exception occurrences with severity, lifecycle
-- (open/acknowledged/resolved) and recurrence counting. Live automatic
-- capture (instrumentation of running services) remains owner-gated; records
-- are recorded explicitly by operators. Identity and provenance are
-- immutable; lifecycle, counts and content evolve through guarded writes.

CREATE TABLE IF NOT EXISTS error_tracking_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  source TEXT NOT NULL CHECK(length(source) BETWEEN 1 AND 80),
  error_type TEXT NOT NULL CHECK(length(error_type) BETWEEN 1 AND 60),
  message TEXT NOT NULL DEFAULT '' CHECK(length(message) <= 500),
  occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK(occurrence_count >= 1),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','acknowledged','resolved')),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_error_tracking_owner_status
  ON error_tracking_records(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_error_tracking_owner_source
  ON error_tracking_records(owner_id, source);

-- Identity and provenance are immutable; lifecycle and counts evolve.
CREATE TRIGGER IF NOT EXISTS error_tracking_record_identity_immutable
BEFORE UPDATE OF owner_id, recorded_by, recorded_at ON error_tracking_records
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.recorded_by <> OLD.recorded_by
  OR NEW.recorded_at <> OLD.recorded_at
BEGIN
  SELECT RAISE(ABORT, 'error tracking identity is immutable');
END;

CREATE TABLE IF NOT EXISTS error_tracking_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  error_id TEXT NOT NULL REFERENCES error_tracking_records(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_error_tracking_events_owner_error
  ON error_tracking_events(owner_id, error_id, created_at);

-- Event rows must belong to the same owner as their record.
CREATE TRIGGER IF NOT EXISTS error_tracking_events_owner_insert
BEFORE INSERT ON error_tracking_events
WHEN NOT EXISTS (
  SELECT 1 FROM error_tracking_records r
  WHERE r.id = NEW.error_id AND r.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'error tracking event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS error_tracking_events_no_update
BEFORE UPDATE ON error_tracking_events
BEGIN
  SELECT RAISE(ABORT, 'error tracking events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS error_tracking_events_no_delete
BEFORE DELETE ON error_tracking_events
BEGIN
  SELECT RAISE(ABORT, 'error tracking events are append-only');
END;