PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS in_app_notifications (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  recipient_subject TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('tasks','approvals','security','automation','incidents','announcements','system')),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 100),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  message TEXT NOT NULL DEFAULT '' CHECK(length(message) <= 1000),
  target_type TEXT,
  target_id TEXT,
  dedupe_key TEXT CHECK(dedupe_key IS NULL OR length(dedupe_key) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at TEXT,
  archived_at TEXT,
  UNIQUE(owner_id, id),
  FOREIGN KEY(owner_id, recipient_subject)
    REFERENCES organization_memberships(organization_id, subject_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_in_app_notifications_dedupe
  ON in_app_notifications(owner_id, recipient_subject, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_in_app_notifications_inbox
  ON in_app_notifications(owner_id, recipient_subject, archived_at, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_in_app_notifications_unread
  ON in_app_notifications(owner_id, recipient_subject, read_at)
  WHERE archived_at IS NULL;

CREATE TABLE IF NOT EXISTS in_app_notification_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  notification_id TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('created','read','read_all','archived')),
  details_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_id, notification_id)
    REFERENCES in_app_notifications(owner_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_in_app_notification_events_notification
  ON in_app_notification_events(owner_id, notification_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS in_app_notifications_active_recipient_guard
BEFORE INSERT ON in_app_notifications
WHEN NOT EXISTS (
  SELECT 1 FROM organization_memberships m
  JOIN organizations o ON o.id = m.organization_id
  WHERE m.organization_id = NEW.owner_id
    AND m.subject_id = NEW.recipient_subject
    AND m.status = 'active'
    AND o.status = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'notification recipient must be an active workspace member');
END;

CREATE TRIGGER IF NOT EXISTS in_app_notifications_identity_immutable
BEFORE UPDATE OF owner_id, recipient_subject, category, event_type, title, message,
  target_type, target_id, dedupe_key, created_at ON in_app_notifications
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.recipient_subject <> OLD.recipient_subject
  OR NEW.category <> OLD.category
  OR NEW.event_type <> OLD.event_type
  OR NEW.title <> OLD.title
  OR NEW.message <> OLD.message
  OR COALESCE(NEW.target_type, '') <> COALESCE(OLD.target_type, '')
  OR COALESCE(NEW.target_id, '') <> COALESCE(OLD.target_id, '')
  OR COALESCE(NEW.dedupe_key, '') <> COALESCE(OLD.dedupe_key, '')
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'notification content and identity are immutable');
END;

CREATE TRIGGER IF NOT EXISTS in_app_notifications_no_delete
BEFORE DELETE ON in_app_notifications
BEGIN
  SELECT RAISE(ABORT, 'in-app notifications cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS in_app_notification_events_actor_guard
BEFORE INSERT ON in_app_notification_events
WHEN NOT EXISTS (
  SELECT 1 FROM organization_memberships m
  WHERE m.organization_id = NEW.owner_id
    AND m.subject_id = NEW.actor_subject
    AND m.status = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'notification event actor must be an active workspace member');
END;

CREATE TRIGGER IF NOT EXISTS in_app_notification_events_no_update
BEFORE UPDATE ON in_app_notification_events
BEGIN
  SELECT RAISE(ABORT, 'notification events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS in_app_notification_events_no_delete
BEFORE DELETE ON in_app_notification_events
BEGIN
  SELECT RAISE(ABORT, 'notification events are append-only');
END;
