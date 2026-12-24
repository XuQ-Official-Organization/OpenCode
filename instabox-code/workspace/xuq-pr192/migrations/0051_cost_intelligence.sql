PRAGMA foreign_keys = ON;

-- Cost Intelligence (capability #50): owner-scoped cost records for discovered
-- resources and for account-level spend. Records are point-in-time observations
-- per cost period; corrections are new records (history is retained
-- append-only). Amounts are never summed across currencies. Live
-- provider-side billing collection remains owner-gated; records are entered
-- explicitly until then.

CREATE TABLE IF NOT EXISTS infrastructure_cost_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  resource_id TEXT REFERENCES resource_inventory(id) ON DELETE CASCADE,
  cost_period TEXT NOT NULL CHECK(length(cost_period) BETWEEN 1 AND 20),
  amount REAL NOT NULL CHECK(amount >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK(currency GLOB '[A-Z][A-Z][A-Z]'),
  category TEXT NOT NULL DEFAULT 'other' CHECK(length(category) <= 60),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infra_cost_owner_period
  ON infrastructure_cost_records(owner_id, cost_period, recorded_at);
CREATE INDEX IF NOT EXISTS idx_infra_cost_owner_resource
  ON infrastructure_cost_records(owner_id, resource_id);

-- When a resource is referenced it must belong to the same owner.
CREATE TRIGGER IF NOT EXISTS infrastructure_cost_record_owner_insert
BEFORE INSERT ON infrastructure_cost_records
WHEN NEW.resource_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM resource_inventory r
  WHERE r.id = NEW.resource_id AND r.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'cost record resource owner mismatch');
END;

-- Cost records are immutable point-in-time observations; corrections are new records.
CREATE TRIGGER IF NOT EXISTS infrastructure_cost_record_immutable
BEFORE UPDATE ON infrastructure_cost_records
BEGIN
  SELECT RAISE(ABORT, 'cost records are immutable');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_cost_record_no_delete
BEFORE DELETE ON infrastructure_cost_records
BEGIN
  SELECT RAISE(ABORT, 'cost records are retained');
END;