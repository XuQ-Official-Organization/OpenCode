PRAGMA foreign_keys = ON;

-- Post-Deployment Assessment (capability #195): owner-scoped register of
-- post-deployment assessments — the operator's judgment about a release
-- deployment (pending_review → healthy/degraded/incident) with findings and
-- a follow-up flag. Complements the deployment history register (which
-- records deployment facts) and the post-release verification checklist
-- (which records pre-completion checks). Automated assessment remains
-- owner-gated; nothing here evaluates or judges anything automatically.

CREATE TABLE IF NOT EXISTS post_deployment_assessments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  release_ref TEXT NOT NULL CHECK(length(release_ref) BETWEEN 1 AND 120),
  environment TEXT NOT NULL CHECK(length(environment) BETWEEN 1 AND 40),
  assessment_status TEXT NOT NULL DEFAULT 'pending_review' CHECK(assessment_status IN ('pending_review','healthy','degraded','incident')),
  findings TEXT NOT NULL DEFAULT '' CHECK(length(findings) <= 1000),
  follow_up_required INTEGER NOT NULL DEFAULT 0 CHECK(follow_up_required IN (0, 1)),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_post_deployment_assessments_owner_release
  ON post_deployment_assessments(owner_id, release_ref);
CREATE INDEX IF NOT EXISTS idx_post_deployment_assessments_owner_status
  ON post_deployment_assessments(owner_id, assessment_status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS post_deployment_assessment_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON post_deployment_assessments
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'post-deployment assessment identity is immutable');
END;

CREATE TABLE IF NOT EXISTS post_deployment_assessment_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  assessment_id TEXT NOT NULL REFERENCES post_deployment_assessments(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_post_deployment_assessment_events_owner_assessment
  ON post_deployment_assessment_events(owner_id, assessment_id, created_at);

-- Event rows must belong to the same owner as their assessment.
CREATE TRIGGER IF NOT EXISTS post_deployment_assessment_events_owner_insert
BEFORE INSERT ON post_deployment_assessment_events
WHEN NOT EXISTS (
  SELECT 1 FROM post_deployment_assessments a
  WHERE a.id = NEW.assessment_id AND a.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'post-deployment assessment event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS post_deployment_assessment_events_no_update
BEFORE UPDATE ON post_deployment_assessment_events
BEGIN
  SELECT RAISE(ABORT, 'post-deployment assessment events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS post_deployment_assessment_events_no_delete
BEFORE DELETE ON post_deployment_assessment_events
BEGIN
  SELECT RAISE(ABORT, 'post-deployment assessment events are append-only');
END;