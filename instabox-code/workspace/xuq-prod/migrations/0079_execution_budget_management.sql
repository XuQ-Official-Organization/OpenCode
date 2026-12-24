PRAGMA foreign_keys = ON;

-- Execution Budget Management (capability #72): owner-scoped register of
-- execution budgets for agent/orchestration work (named scope, positive
-- limit, period, unit) with lifecycle (active/paused/retired). This is a
-- budget register only: automatic enforcement (blocking or throttling
-- executions that exceed a budget) remains owner-gated and out of scope —
-- nothing here measures usage against budgets, blocks or throttles anything.

CREATE TABLE IF NOT EXISTS execution_budgets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  budget_key TEXT NOT NULL CHECK(length(budget_key) BETWEEN 1 AND 60),
  scope_label TEXT NOT NULL DEFAULT '' CHECK(length(scope_label) <= 120),
  budget_limit REAL NOT NULL CHECK(budget_limit > 0),
  period TEXT NOT NULL DEFAULT 'per_run' CHECK(period IN ('per_run','per_day','per_week','per_month')),
  unit TEXT NOT NULL DEFAULT 'units' CHECK(length(unit) BETWEEN 1 AND 40),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','retired')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_execution_budgets_owner_key
  ON execution_budgets(owner_id, budget_key);
CREATE INDEX IF NOT EXISTS idx_execution_budgets_owner_status
  ON execution_budgets(owner_id, status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS execution_budget_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON execution_budgets
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'execution budget identity is immutable');
END;

CREATE TABLE IF NOT EXISTS execution_budget_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  budget_id TEXT NOT NULL REFERENCES execution_budgets(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_execution_budget_events_owner_budget
  ON execution_budget_events(owner_id, budget_id, created_at);

-- Event rows must belong to the same owner as their budget.
CREATE TRIGGER IF NOT EXISTS execution_budget_events_owner_insert
BEFORE INSERT ON execution_budget_events
WHEN NOT EXISTS (
  SELECT 1 FROM execution_budgets b
  WHERE b.id = NEW.budget_id AND b.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'execution budget event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS execution_budget_events_no_update
BEFORE UPDATE ON execution_budget_events
BEGIN
  SELECT RAISE(ABORT, 'execution budget events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS execution_budget_events_no_delete
BEFORE DELETE ON execution_budget_events
BEGIN
  SELECT RAISE(ABORT, 'execution budget events are append-only');
END;