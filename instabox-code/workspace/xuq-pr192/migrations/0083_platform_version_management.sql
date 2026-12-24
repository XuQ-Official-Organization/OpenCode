PRAGMA foreign_keys = ON;

-- Platform Version Management (capability #223): owner-scoped register of
-- platform component versions (worker build, schema level, UI release, etc.)
-- with status lifecycle (current/previous/deprecated). Recording a new
-- current version demotes the component's prior current within the same
-- transactional batch — register bookkeeping only. Automated upgrades,
-- rollouts or deployments remain owner-gated; nothing here upgrades,
-- deploys or executes anything.

CREATE TABLE IF NOT EXISTS platform_version_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  component_key TEXT NOT NULL CHECK(length(component_key) BETWEEN 1 AND 60),
  version_ref TEXT NOT NULL CHECK(length(version_ref) BETWEEN 1 AND 80),
  status TEXT NOT NULL DEFAULT 'current' CHECK(status IN ('current','previous','deprecated')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_platform_versions_owner_component
  ON platform_version_records(owner_id, component_key, recorded_at);
CREATE INDEX IF NOT EXISTS idx_platform_versions_owner_status
  ON platform_version_records(owner_id, status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS platform_version_record_identity_immutable
BEFORE UPDATE OF owner_id, recorded_by, recorded_at ON platform_version_records
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.recorded_by <> OLD.recorded_by
  OR NEW.recorded_at <> OLD.recorded_at
BEGIN
  SELECT RAISE(ABORT, 'platform version record identity is immutable');
END;

CREATE TABLE IF NOT EXISTS platform_version_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  version_id TEXT NOT NULL REFERENCES platform_version_records(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_platform_version_events_owner_version
  ON platform_version_events(owner_id, version_id, created_at);

-- Event rows must belong to the same owner as their record.
CREATE TRIGGER IF NOT EXISTS platform_version_events_owner_insert
BEFORE INSERT ON platform_version_events
WHEN NOT EXISTS (
  SELECT 1 FROM platform_version_records v
  WHERE v.id = NEW.version_id AND v.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'platform version event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS platform_version_events_no_update
BEFORE UPDATE ON platform_version_events
BEGIN
  SELECT RAISE(ABORT, 'platform version events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS platform_version_events_no_delete
BEFORE DELETE ON platform_version_events
BEGIN
  SELECT RAISE(ABORT, 'platform version events are append-only');
END;