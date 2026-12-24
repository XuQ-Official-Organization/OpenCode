PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS access_review_cycles (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','completed')),
  due_at TEXT,
  created_by TEXT NOT NULL,
  completed_by TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (status = 'in_progress' AND completed_by IS NULL AND completed_at IS NULL)
    OR
    (status = 'completed' AND completed_by IS NOT NULL AND completed_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_access_review_cycles_owner_created
  ON access_review_cycles(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS access_review_items (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  review_id TEXT NOT NULL REFERENCES access_review_cycles(id) ON DELETE RESTRICT,
  subject_id TEXT NOT NULL CHECK(length(subject_id) BETWEEN 1 AND 255),
  snapshot_role TEXT NOT NULL CHECK(snapshot_role IN ('owner','administrator','operator','viewer')),
  snapshot_status TEXT NOT NULL CHECK(snapshot_status IN ('invited','active','suspended','revoked')),
  snapshot_created_at TEXT,
  snapshot_joined_at TEXT,
  decision TEXT NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','retain','revoke','change_role','follow_up')),
  decision_role TEXT CHECK(decision_role IS NULL OR decision_role IN ('owner','administrator','operator','viewer')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 1000),
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_id, review_id, subject_id),
  CHECK (
    (decision = 'pending' AND decision_role IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR
    (decision = 'change_role' AND decision_role IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    OR
    (decision IN ('retain','revoke','follow_up') AND decision_role IS NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_access_review_items_owner_review
  ON access_review_items(owner_id, review_id, decision, subject_id);

CREATE TABLE IF NOT EXISTS access_review_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  review_id TEXT NOT NULL REFERENCES access_review_cycles(id) ON DELETE RESTRICT,
  actor_subject TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 100),
  target_subject TEXT,
  details_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_access_review_events_owner_review
  ON access_review_events(owner_id, review_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS access_review_cycles_owner_insert
BEFORE INSERT ON access_review_cycles
WHEN
  NOT EXISTS (SELECT 1 FROM organizations WHERE id = NEW.owner_id AND status = 'active')
  OR NOT EXISTS (
    SELECT 1 FROM organization_memberships member
    WHERE member.organization_id = NEW.owner_id
      AND member.subject_id = NEW.created_by
      AND member.status = 'active'
      AND member.role IN ('owner','administrator')
  )
BEGIN
  SELECT RAISE(ABORT, 'access review creator must be an active owner or administrator');
END;

CREATE TRIGGER IF NOT EXISTS access_review_cycles_update_guard
BEFORE UPDATE ON access_review_cycles
WHEN
  NEW.id <> OLD.id
  OR NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
  OR OLD.status = 'completed'
  OR (
    NEW.status = 'completed'
    AND (
      NOT EXISTS (
        SELECT 1 FROM organization_memberships member
        WHERE member.organization_id = NEW.owner_id
          AND member.subject_id = NEW.completed_by
          AND member.role = 'owner'
          AND member.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM access_review_items item
        WHERE item.owner_id = NEW.owner_id
          AND item.review_id = NEW.id
          AND item.decision = 'pending'
      )
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'access review completion requires an active owner and resolved items');
END;

CREATE TRIGGER IF NOT EXISTS access_review_cycles_no_delete
BEFORE DELETE ON access_review_cycles
BEGIN
  SELECT RAISE(ABORT, 'access review cycles are immutable records');
END;

CREATE TRIGGER IF NOT EXISTS access_review_items_owner_insert
BEFORE INSERT ON access_review_items
WHEN
  NOT EXISTS (
    SELECT 1 FROM access_review_cycles review
    WHERE review.id = NEW.review_id
      AND review.owner_id = NEW.owner_id
      AND review.status = 'in_progress'
  )
  OR NOT EXISTS (
    SELECT 1 FROM organization_memberships member
    WHERE member.organization_id = NEW.owner_id
      AND member.subject_id = NEW.subject_id
      AND member.role = NEW.snapshot_role
      AND member.status = NEW.snapshot_status
  )
BEGIN
  SELECT RAISE(ABORT, 'access review item must match an active workspace review and membership snapshot');
END;

CREATE TRIGGER IF NOT EXISTS access_review_items_update_guard
BEFORE UPDATE ON access_review_items
WHEN
  NEW.id <> OLD.id
  OR NEW.owner_id <> OLD.owner_id
  OR NEW.review_id <> OLD.review_id
  OR NEW.subject_id <> OLD.subject_id
  OR NEW.snapshot_role <> OLD.snapshot_role
  OR NEW.snapshot_status <> OLD.snapshot_status
  OR COALESCE(NEW.snapshot_created_at, '') <> COALESCE(OLD.snapshot_created_at, '')
  OR COALESCE(NEW.snapshot_joined_at, '') <> COALESCE(OLD.snapshot_joined_at, '')
  OR NOT EXISTS (
    SELECT 1 FROM access_review_cycles review
    WHERE review.id = OLD.review_id
      AND review.owner_id = OLD.owner_id
      AND review.status = 'in_progress'
  )
  OR NOT EXISTS (
    SELECT 1 FROM organization_memberships reviewer
    WHERE reviewer.organization_id = NEW.owner_id
      AND reviewer.subject_id = NEW.reviewed_by
      AND reviewer.status = 'active'
      AND reviewer.role IN ('owner','administrator')
  )
BEGIN
  SELECT RAISE(ABORT, 'access review item updates require an active reviewer and open review');
END;

CREATE TRIGGER IF NOT EXISTS access_review_items_no_delete
BEFORE DELETE ON access_review_items
BEGIN
  SELECT RAISE(ABORT, 'access review items are immutable records');
END;

CREATE TRIGGER IF NOT EXISTS access_review_events_owner_insert
BEFORE INSERT ON access_review_events
WHEN
  NOT EXISTS (
    SELECT 1 FROM access_review_cycles review
    WHERE review.id = NEW.review_id AND review.owner_id = NEW.owner_id
  )
  OR NOT EXISTS (
    SELECT 1 FROM organization_memberships actor
    WHERE actor.organization_id = NEW.owner_id
      AND actor.subject_id = NEW.actor_subject
      AND actor.status = 'active'
      AND actor.role IN ('owner','administrator')
  )
BEGIN
  SELECT RAISE(ABORT, 'access review event actor must be an active owner or administrator');
END;

CREATE TRIGGER IF NOT EXISTS access_review_events_no_update
BEFORE UPDATE ON access_review_events
BEGIN
  SELECT RAISE(ABORT, 'access review events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS access_review_events_no_delete
BEFORE DELETE ON access_review_events
BEGIN
  SELECT RAISE(ABORT, 'access review events are append-only');
END;
