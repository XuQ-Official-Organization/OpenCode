PRAGMA foreign_keys = ON;

-- Technical Debt Management (capability #35): owner-scoped debt register with
-- append-only history. Reads are open to every workspace role; creation and
-- status transitions are operator-and-above mutations governed by the shared
-- workspace route policy.

CREATE TABLE IF NOT EXISTS tech_debt_items (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  area TEXT NOT NULL DEFAULT '' CHECK(length(area) <= 80),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','mitigated','resolved')),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 4000),
  source_ref TEXT NOT NULL DEFAULT '' CHECK(length(source_ref) <= 240),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tech_debt_items_owner_id
  ON tech_debt_items(owner_id, id);
CREATE INDEX IF NOT EXISTS idx_tech_debt_items_owner_status
  ON tech_debt_items(owner_id, status, severity);

CREATE TABLE IF NOT EXISTS tech_debt_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  item_id TEXT NOT NULL REFERENCES tech_debt_items(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tech_debt_events_owner_item
  ON tech_debt_events(owner_id, item_id, created_at);

-- Event rows must belong to the same owner as their debt item.
CREATE TRIGGER IF NOT EXISTS tech_debt_events_owner_insert
BEFORE INSERT ON tech_debt_events
WHEN NOT EXISTS (
  SELECT 1 FROM tech_debt_items t WHERE t.id = NEW.item_id AND t.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'tech debt event owner mismatch');
END;

-- Item identity and provenance are immutable; content and lifecycle evolve.
CREATE TRIGGER IF NOT EXISTS tech_debt_items_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON tech_debt_items
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'tech debt item identity is immutable');
END;

CREATE TRIGGER IF NOT EXISTS tech_debt_events_no_update
BEFORE UPDATE ON tech_debt_events
BEGIN
  SELECT RAISE(ABORT, 'tech debt events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS tech_debt_events_no_delete
BEFORE DELETE ON tech_debt_events
BEGIN
  SELECT RAISE(ABORT, 'tech debt events are append-only');
END;