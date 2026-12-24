PRAGMA foreign_keys = ON;

-- Recovery Plan Registry (capability #197): owner-scoped register of recovery
-- plans for critical resources and functions, with scope, recovery targets
-- and lifecycle (draft/active/superseded/retired). Automated recovery
-- execution remains owner-gated; this registry records the plans themselves
-- and nothing executes, restores or fails over anything.

CREATE TABLE IF NOT EXISTS recovery_plans (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  plan_key TEXT NOT NULL CHECK(length(plan_key) BETWEEN 1 AND 60),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  scope TEXT NOT NULL DEFAULT '' CHECK(length(scope) <= 1000),
  target_recovery_time TEXT NOT NULL DEFAULT '' CHECK(length(target_recovery_time) <= 80),
  target_data_loss TEXT NOT NULL DEFAULT '' CHECK(length(target_data_loss) <= 80),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','superseded','retired')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_recovery_plans_owner_key
  ON recovery_plans(owner_id, plan_key);
CREATE INDEX IF NOT EXISTS idx_recovery_plans_owner_status
  ON recovery_plans(owner_id, status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS recovery_plan_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON recovery_plans
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'recovery plan identity is immutable');
END;

CREATE TABLE IF NOT EXISTS recovery_plan_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  plan_id TEXT NOT NULL REFERENCES recovery_plans(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_recovery_plan_events_owner_plan
  ON recovery_plan_events(owner_id, plan_id, created_at);

-- Event rows must belong to the same owner as their plan.
CREATE TRIGGER IF NOT EXISTS recovery_plan_events_owner_insert
BEFORE INSERT ON recovery_plan_events
WHEN NOT EXISTS (
  SELECT 1 FROM recovery_plans p
  WHERE p.id = NEW.plan_id AND p.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'recovery plan event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS recovery_plan_events_no_update
BEFORE UPDATE ON recovery_plan_events
BEGIN
  SELECT RAISE(ABORT, 'recovery plan events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS recovery_plan_events_no_delete
BEFORE DELETE ON recovery_plan_events
BEGIN
  SELECT RAISE(ABORT, 'recovery plan events are append-only');
END;