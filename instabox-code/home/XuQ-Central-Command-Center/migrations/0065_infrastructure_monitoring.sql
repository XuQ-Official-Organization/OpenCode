PRAGMA foreign_keys = ON;

-- Infrastructure Monitoring (capability #156): owner-scoped register of
-- monitoring watch entries tracking WHICH infrastructure resources are under
-- active monitoring and at what expected severity posture. Complements the
-- existing health/capacity observation registers (which record facts) with
-- the monitoring posture itself. Nothing here probes or measures anything.

CREATE TABLE IF NOT EXISTS infrastructure_watch_entries (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  watch_label TEXT NOT NULL CHECK(length(watch_label) BETWEEN 1 AND 80),
  resource_id TEXT REFERENCES resource_inventory(id) ON DELETE SET NULL,
  watch_reason TEXT NOT NULL DEFAULT '' CHECK(length(watch_reason) <= 500),
  expected_severity TEXT NOT NULL DEFAULT 'normal' CHECK(expected_severity IN ('normal','elevated','critical')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_infrastructure_watches_owner_label
  ON infrastructure_watch_entries(owner_id, watch_label);
CREATE INDEX IF NOT EXISTS idx_infrastructure_watches_owner_status
  ON infrastructure_watch_entries(owner_id, status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS infrastructure_watch_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON infrastructure_watch_entries
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'infrastructure watch identity is immutable');
END;

CREATE TABLE IF NOT EXISTS infrastructure_watch_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  watch_id TEXT NOT NULL REFERENCES infrastructure_watch_entries(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infrastructure_watch_events_owner_watch
  ON infrastructure_watch_events(owner_id, watch_id, created_at);

-- Event rows must belong to the same owner as their watch entry.
CREATE TRIGGER IF NOT EXISTS infrastructure_watch_events_owner_insert
BEFORE INSERT ON infrastructure_watch_events
WHEN NOT EXISTS (
  SELECT 1 FROM infrastructure_watch_entries w
  WHERE w.id = NEW.watch_id AND w.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'infrastructure watch event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_watch_events_no_update
BEFORE UPDATE ON infrastructure_watch_events
BEGIN
  SELECT RAISE(ABORT, 'infrastructure watch events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_watch_events_no_delete
BEFORE DELETE ON infrastructure_watch_events
BEGIN
  SELECT RAISE(ABORT, 'infrastructure watch events are append-only');
END;