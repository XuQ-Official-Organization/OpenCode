PRAGMA foreign_keys = ON;

-- Reliability Objectives (capability #162): owner-scoped register of
-- reliability objectives (SLO-style targets) with a named metric, target
-- value and comparison direction (at_least/at_most/exact). Automated
-- measurement and enforcement remain owner-gated; objectives are recorded
-- explicitly by operators and tracked through lifecycle (active/paused/
-- retired). Identity and provenance are immutable.

CREATE TABLE IF NOT EXISTS reliability_objectives (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  objective_key TEXT NOT NULL CHECK(length(objective_key) BETWEEN 1 AND 60),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  target_metric TEXT NOT NULL CHECK(target_metric IN ('availability_percent','latency_ms','error_rate_percent','throughput_rps','other')),
  target_value REAL NOT NULL,
  comparison TEXT NOT NULL DEFAULT 'at_least' CHECK(comparison IN ('at_least','at_most','exact')),
  unit TEXT NOT NULL DEFAULT '' CHECK(length(unit) <= 40),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','retired')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reliability_objectives_owner_key
  ON reliability_objectives(owner_id, objective_key);
CREATE INDEX IF NOT EXISTS idx_reliability_objectives_owner_status
  ON reliability_objectives(owner_id, status);

-- Identity and provenance are immutable; lifecycle evolves.
CREATE TRIGGER IF NOT EXISTS reliability_objective_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON reliability_objectives
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'reliability objective identity is immutable');
END;

CREATE TABLE IF NOT EXISTS reliability_objective_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  objective_id TEXT NOT NULL REFERENCES reliability_objectives(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reliability_objective_events_owner_objective
  ON reliability_objective_events(owner_id, objective_id, created_at);

-- Event rows must belong to the same owner as their objective.
CREATE TRIGGER IF NOT EXISTS reliability_objective_events_owner_insert
BEFORE INSERT ON reliability_objective_events
WHEN NOT EXISTS (
  SELECT 1 FROM reliability_objectives o
  WHERE o.id = NEW.objective_id AND o.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'reliability objective event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS reliability_objective_events_no_update
BEFORE UPDATE ON reliability_objective_events
BEGIN
  SELECT RAISE(ABORT, 'reliability objective events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS reliability_objective_events_no_delete
BEFORE DELETE ON reliability_objective_events
BEGIN
  SELECT RAISE(ABORT, 'reliability objective events are append-only');
END;