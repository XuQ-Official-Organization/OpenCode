PRAGMA foreign_keys = ON;

-- Customizable Dashboard (capability #205): owner-scoped register of
-- dashboard widgets configuring the operator's dashboard layout — widget
-- key, title, source module, position and visibility lifecycle
-- (active/hidden). The register configures layout and visibility; module
-- data itself continues to render through the existing canonical module
-- views, so no duplicate records are created and nothing is aggregated or
-- inferred here. Automated layout changes remain owner-gated.

CREATE TABLE IF NOT EXISTS dashboard_widgets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  widget_key TEXT NOT NULL CHECK(length(widget_key) BETWEEN 1 AND 60),
  widget_title TEXT NOT NULL CHECK(length(widget_title) BETWEEN 1 AND 120),
  source_module TEXT NOT NULL CHECK(length(source_module) BETWEEN 1 AND 80),
  position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','hidden')),
  config_json TEXT NOT NULL DEFAULT '{}' CHECK(length(config_json) <= 2000),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_dashboard_widgets_owner_key
  ON dashboard_widgets(owner_id, widget_key);
CREATE INDEX IF NOT EXISTS idx_dashboard_widgets_owner_position
  ON dashboard_widgets(owner_id, position);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS dashboard_widget_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON dashboard_widgets
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'dashboard widget identity is immutable');
END;

CREATE TABLE IF NOT EXISTS dashboard_widget_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  widget_id TEXT NOT NULL REFERENCES dashboard_widgets(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dashboard_widget_events_owner_widget
  ON dashboard_widget_events(owner_id, widget_id, created_at);

-- Event rows must belong to the same owner as their widget.
CREATE TRIGGER IF NOT EXISTS dashboard_widget_events_owner_insert
BEFORE INSERT ON dashboard_widget_events
WHEN NOT EXISTS (
  SELECT 1 FROM dashboard_widgets w
  WHERE w.id = NEW.widget_id AND w.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'dashboard widget event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS dashboard_widget_events_no_update
BEFORE UPDATE ON dashboard_widget_events
BEGIN
  SELECT RAISE(ABORT, 'dashboard widget events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS dashboard_widget_events_no_delete
BEFORE DELETE ON dashboard_widget_events
BEGIN
  SELECT RAISE(ABORT, 'dashboard widget events are append-only');
END;