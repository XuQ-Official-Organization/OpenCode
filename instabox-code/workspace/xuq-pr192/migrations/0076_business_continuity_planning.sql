PRAGMA foreign_keys = ON;

-- Business Continuity Planning (capability #199): owner-scoped register of
-- organization-level business continuity plans with coverage period,
-- objectives and strategy notes, tracked through lifecycle (draft/approved/
-- retired). Complements the recovery plan registry (which covers technical
-- recovery per resource/function). Automated plan activation or execution
-- remains owner-gated; nothing here activates or executes anything.

CREATE TABLE IF NOT EXISTS business_continuity_plans (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  plan_key TEXT NOT NULL CHECK(length(plan_key) BETWEEN 1 AND 60),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  coverage_period TEXT NOT NULL DEFAULT '' CHECK(length(coverage_period) <= 80),
  objectives TEXT NOT NULL DEFAULT '' CHECK(length(objectives) <= 1000),
  strategy_notes TEXT NOT NULL DEFAULT '' CHECK(length(strategy_notes) <= 2000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','retired')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_business_continuity_plans_owner_key
  ON business_continuity_plans(owner_id, plan_key);
CREATE INDEX IF NOT EXISTS idx_business_continuity_plans_owner_status
  ON business_continuity_plans(owner_id, status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS business_continuity_plan_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON business_continuity_plans
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'business continuity plan identity is immutable');
END;

CREATE TABLE IF NOT EXISTS business_continuity_plan_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  plan_id TEXT NOT NULL REFERENCES business_continuity_plans(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_business_continuity_plan_events_owner_plan
  ON business_continuity_plan_events(owner_id, plan_id, created_at);

-- Event rows must belong to the same owner as their plan.
CREATE TRIGGER IF NOT EXISTS business_continuity_plan_events_owner_insert
BEFORE INSERT ON business_continuity_plan_events
WHEN NOT EXISTS (
  SELECT 1 FROM business_continuity_plans p
  WHERE p.id = NEW.plan_id AND p.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'business continuity plan event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS business_continuity_plan_events_no_update
BEFORE UPDATE ON business_continuity_plan_events
BEGIN
  SELECT RAISE(ABORT, 'business continuity plan events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS business_continuity_plan_events_no_delete
BEFORE DELETE ON business_continuity_plan_events
BEGIN
  SELECT RAISE(ABORT, 'business continuity plan events are append-only');
END;