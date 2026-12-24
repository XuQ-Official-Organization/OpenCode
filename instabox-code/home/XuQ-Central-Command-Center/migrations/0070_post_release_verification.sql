PRAGMA foreign_keys = ON;

-- Post-Release Verification (capability #164): owner-scoped register of
-- verification checklist items recorded by operators after a release or
-- deployment. Each item names a release reference, the check, the expected
-- result, and moves through lifecycle (pending/passed/failed/skipped).
-- Automated post-release probes remain owner-gated; items are recorded and
-- resolved explicitly by operators.

CREATE TABLE IF NOT EXISTS post_release_verifications (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  release_ref TEXT NOT NULL CHECK(length(release_ref) BETWEEN 1 AND 120),
  check_item TEXT NOT NULL CHECK(length(check_item) BETWEEN 1 AND 200),
  expected_result TEXT NOT NULL DEFAULT '' CHECK(length(expected_result) <= 500),
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','passed','failed','skipped')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_post_release_verifications_owner_release
  ON post_release_verifications(owner_id, release_ref);
CREATE INDEX IF NOT EXISTS idx_post_release_verifications_owner_status
  ON post_release_verifications(owner_id, verification_status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS post_release_verification_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON post_release_verifications
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'post-release verification identity is immutable');
END;

CREATE TABLE IF NOT EXISTS post_release_verification_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  verification_id TEXT NOT NULL REFERENCES post_release_verifications(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_post_release_verification_events_owner_verification
  ON post_release_verification_events(owner_id, verification_id, created_at);

-- Event rows must belong to the same owner as their verification.
CREATE TRIGGER IF NOT EXISTS post_release_verification_events_owner_insert
BEFORE INSERT ON post_release_verification_events
WHEN NOT EXISTS (
  SELECT 1 FROM post_release_verifications v
  WHERE v.id = NEW.verification_id AND v.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'post-release verification event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS post_release_verification_events_no_update
BEFORE UPDATE ON post_release_verification_events
BEGIN
  SELECT RAISE(ABORT, 'post-release verification events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS post_release_verification_events_no_delete
BEFORE DELETE ON post_release_verification_events
BEGIN
  SELECT RAISE(ABORT, 'post-release verification events are append-only');
END;