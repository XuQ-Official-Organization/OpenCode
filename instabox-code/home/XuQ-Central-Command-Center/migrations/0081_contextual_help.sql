PRAGMA foreign_keys = ON;

-- Contextual Help and Documentation (capability #213): owner-scoped register
-- of operator-authored help and documentation entries scoped to a view
-- (module), with draft/published/archived lifecycle. Entries are written by
-- operators; nothing here generates, infers or auto-populates help content.
-- Automated content generation remains owner-gated.

CREATE TABLE IF NOT EXISTS contextual_help_entries (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  entry_key TEXT NOT NULL CHECK(length(entry_key) BETWEEN 1 AND 60),
  view_scope TEXT NOT NULL CHECK(length(view_scope) BETWEEN 1 AND 40),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  body TEXT NOT NULL DEFAULT '' CHECK(length(body) <= 4000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_contextual_help_owner_key
  ON contextual_help_entries(owner_id, entry_key);
CREATE INDEX IF NOT EXISTS idx_contextual_help_owner_scope
  ON contextual_help_entries(owner_id, view_scope);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS contextual_help_entry_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON contextual_help_entries
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'contextual help entry identity is immutable');
END;

CREATE TABLE IF NOT EXISTS contextual_help_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  entry_id TEXT NOT NULL REFERENCES contextual_help_entries(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_contextual_help_events_owner_entry
  ON contextual_help_events(owner_id, entry_id, created_at);

-- Event rows must belong to the same owner as their entry.
CREATE TRIGGER IF NOT EXISTS contextual_help_events_owner_insert
BEFORE INSERT ON contextual_help_events
WHEN NOT EXISTS (
  SELECT 1 FROM contextual_help_entries e
  WHERE e.id = NEW.entry_id AND e.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'contextual help event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS contextual_help_events_no_update
BEFORE UPDATE ON contextual_help_events
BEGIN
  SELECT RAISE(ABORT, 'contextual help events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS contextual_help_events_no_delete
BEFORE DELETE ON contextual_help_events
BEGIN
  SELECT RAISE(ABORT, 'contextual help events are append-only');
END;