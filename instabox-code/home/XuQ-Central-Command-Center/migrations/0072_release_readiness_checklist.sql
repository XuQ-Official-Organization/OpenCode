PRAGMA foreign_keys = ON;

-- Release Readiness Checklist (capability #188): owner-scoped register of
-- readiness criteria per release reference (security/quality/operations/
-- documentation categories, required or optional). Each criterion moves
-- through lifecycle (pending/met/unmet/not_applicable). The overall
-- per-release readiness verdict (ready/blocked/in_progress) is derived
-- deterministically on read from the recorded criteria — never stored, never
-- inferred from other data. Deployment execution remains owner-gated;
-- nothing here deploys or releases anything.

CREATE TABLE IF NOT EXISTS release_readiness_criteria (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  release_ref TEXT NOT NULL CHECK(length(release_ref) BETWEEN 1 AND 120),
  criterion_key TEXT NOT NULL CHECK(length(criterion_key) BETWEEN 1 AND 60),
  criterion_label TEXT NOT NULL DEFAULT '' CHECK(length(criterion_label) <= 200),
  category TEXT NOT NULL DEFAULT 'quality' CHECK(category IN ('security','quality','operations','documentation','other')),
  required INTEGER NOT NULL DEFAULT 1 CHECK(required IN (0, 1)),
  criterion_status TEXT NOT NULL DEFAULT 'pending' CHECK(criterion_status IN ('pending','met','unmet','not_applicable')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_release_readiness_owner_release_key
  ON release_readiness_criteria(owner_id, release_ref, criterion_key);
CREATE INDEX IF NOT EXISTS idx_release_readiness_owner_release
  ON release_readiness_criteria(owner_id, release_ref);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS release_readiness_criterion_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON release_readiness_criteria
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'release readiness criterion identity is immutable');
END;

CREATE TABLE IF NOT EXISTS release_readiness_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  criterion_id TEXT NOT NULL REFERENCES release_readiness_criteria(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_release_readiness_events_owner_criterion
  ON release_readiness_events(owner_id, criterion_id, created_at);

-- Event rows must belong to the same owner as their criterion.
CREATE TRIGGER IF NOT EXISTS release_readiness_events_owner_insert
BEFORE INSERT ON release_readiness_events
WHEN NOT EXISTS (
  SELECT 1 FROM release_readiness_criteria c
  WHERE c.id = NEW.criterion_id AND c.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'release readiness event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS release_readiness_events_no_update
BEFORE UPDATE ON release_readiness_events
BEGIN
  SELECT RAISE(ABORT, 'release readiness events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS release_readiness_events_no_delete
BEFORE DELETE ON release_readiness_events
BEGIN
  SELECT RAISE(ABORT, 'release readiness events are append-only');
END;