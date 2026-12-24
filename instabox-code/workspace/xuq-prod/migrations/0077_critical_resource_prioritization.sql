PRAGMA foreign_keys = ON;

-- Critical Resource Prioritization (capability #200): owner-scoped register
-- ranking critical resources and functions by priority tier (1 = most
-- critical) with a criticality rationale. Entries optionally link to
-- owner-scoped inventory resources. Automated re-prioritization remains
-- owner-gated; this register records the prioritization itself and nothing
-- reorders, scales or protects anything automatically.

CREATE TABLE IF NOT EXISTS critical_resource_priorities (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  resource_label TEXT NOT NULL CHECK(length(resource_label) BETWEEN 1 AND 120),
  resource_id TEXT REFERENCES resource_inventory(id) ON DELETE SET NULL,
  priority_tier INTEGER NOT NULL CHECK(priority_tier BETWEEN 1 AND 5),
  criticality_rationale TEXT NOT NULL DEFAULT '' CHECK(length(criticality_rationale) <= 500),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','retired')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_critical_resource_priorities_owner_label
  ON critical_resource_priorities(owner_id, resource_label);
CREATE INDEX IF NOT EXISTS idx_critical_resource_priorities_owner_tier
  ON critical_resource_priorities(owner_id, priority_tier);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS critical_resource_priority_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON critical_resource_priorities
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'critical resource priority identity is immutable');
END;

CREATE TABLE IF NOT EXISTS critical_resource_priority_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  priority_id TEXT NOT NULL REFERENCES critical_resource_priorities(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_critical_resource_priority_events_owner_priority
  ON critical_resource_priority_events(owner_id, priority_id, created_at);

-- Event rows must belong to the same owner as their priority entry.
CREATE TRIGGER IF NOT EXISTS critical_resource_priority_events_owner_insert
BEFORE INSERT ON critical_resource_priority_events
WHEN NOT EXISTS (
  SELECT 1 FROM critical_resource_priorities p
  WHERE p.id = NEW.priority_id AND p.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'critical resource priority event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS critical_resource_priority_events_no_update
BEFORE UPDATE ON critical_resource_priority_events
BEGIN
  SELECT RAISE(ABORT, 'critical resource priority events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS critical_resource_priority_events_no_delete
BEFORE DELETE ON critical_resource_priority_events
BEGIN
  SELECT RAISE(ABORT, 'critical resource priority events are append-only');
END;