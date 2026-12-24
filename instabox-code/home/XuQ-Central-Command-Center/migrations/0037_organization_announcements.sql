ALTER TABLE admin_notification_preferences
  ADD COLUMN in_app_announcements INTEGER NOT NULL DEFAULT 1
  CHECK(in_app_announcements IN (0,1));

CREATE TABLE IF NOT EXISTS organization_announcements (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  created_by TEXT NOT NULL,
  published_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at TEXT,
  UNIQUE(owner_id, id),
  FOREIGN KEY(owner_id) REFERENCES organizations(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_organization_announcements_feed
  ON organization_announcements(owner_id, status, published_at DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_announcement_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  announcement_id TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('created','updated','published','archived')),
  details_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_id, announcement_id)
    REFERENCES organization_announcements(owner_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_organization_announcement_events
  ON organization_announcement_events(owner_id, announcement_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS organization_announcements_author_guard
BEFORE INSERT ON organization_announcements
WHEN NOT EXISTS (
  SELECT 1 FROM organization_memberships m
  JOIN organizations o ON o.id = m.organization_id
  WHERE m.organization_id = NEW.owner_id
    AND m.subject_id = NEW.created_by
    AND m.status = 'active'
    AND o.status = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'announcement author must be an active workspace member');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcements_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON organization_announcements
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'announcement identity is immutable');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcements_draft_content_guard
BEFORE UPDATE OF title, body ON organization_announcements
WHEN OLD.status <> 'draft'
  AND (NEW.title <> OLD.title OR NEW.body <> OLD.body)
BEGIN
  SELECT RAISE(ABORT, 'published announcement content is immutable');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcements_status_guard
BEFORE UPDATE OF status ON organization_announcements
WHEN NOT (
  NEW.status = OLD.status
  OR (OLD.status = 'draft' AND NEW.status IN ('published','archived'))
  OR (OLD.status = 'published' AND NEW.status = 'archived')
)
BEGIN
  SELECT RAISE(ABORT, 'announcement status transition is invalid');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcements_publish_metadata_guard
BEFORE UPDATE OF published_by, published_at ON organization_announcements
WHEN NOT (
  OLD.status = 'draft'
  AND NEW.status = 'published'
  AND NEW.published_by IS NOT NULL
  AND NEW.published_at IS NOT NULL
)
AND (
  COALESCE(NEW.published_by, '') <> COALESCE(OLD.published_by, '')
  OR COALESCE(NEW.published_at, '') <> COALESCE(OLD.published_at, '')
)
BEGIN
  SELECT RAISE(ABORT, 'announcement publication metadata is immutable');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcements_no_delete
BEFORE DELETE ON organization_announcements
BEGIN
  SELECT RAISE(ABORT, 'announcements cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcement_events_actor_guard
BEFORE INSERT ON organization_announcement_events
WHEN NOT EXISTS (
  SELECT 1 FROM organization_memberships m
  JOIN organizations o ON o.id = m.organization_id
  WHERE m.organization_id = NEW.owner_id
    AND m.subject_id = NEW.actor_subject
    AND m.status = 'active'
    AND o.status = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'announcement event actor must be an active workspace member');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcement_events_no_update
BEFORE UPDATE ON organization_announcement_events
BEGIN
  SELECT RAISE(ABORT, 'announcement events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcement_events_no_delete
BEFORE DELETE ON organization_announcement_events
BEGIN
  SELECT RAISE(ABORT, 'announcement events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS organization_announcements_publisher_guard
BEFORE UPDATE OF status, published_by, published_at ON organization_announcements
WHEN NEW.status = 'published'
  AND (
    NEW.published_by IS NULL
    OR NEW.published_at IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM organization_memberships m
      JOIN organizations o ON o.id = m.organization_id
      WHERE m.organization_id = NEW.owner_id
        AND m.subject_id = NEW.published_by
        AND m.status = 'active'
        AND o.status = 'active'
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'announcement publisher must be an active workspace member');
END;
