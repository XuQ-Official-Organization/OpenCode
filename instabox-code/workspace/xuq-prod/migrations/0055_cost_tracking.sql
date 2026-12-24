PRAGMA foreign_keys = ON;

-- Cost Tracking (capability #125): owner-scoped AI provider cost records for
-- discovered connections and account-level spend. Records are point-in-time
-- observations per cost period; corrections are new records (history is
-- retained append-only). Amounts are never summed across currencies. Live
-- provider-side billing collection remains owner-gated; records are entered
-- explicitly until then.

CREATE TABLE IF NOT EXISTS ai_provider_cost_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  provider_key TEXT NOT NULL CHECK(length(provider_key) BETWEEN 2 AND 64),
  connection_id TEXT REFERENCES ai_provider_connections(id) ON DELETE SET NULL,
  cost_period TEXT NOT NULL CHECK(length(cost_period) BETWEEN 1 AND 20),
  amount REAL NOT NULL CHECK(amount >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK(currency GLOB '[A-Z][A-Z][A-Z]'),
  category TEXT NOT NULL DEFAULT 'other' CHECK(length(category) <= 60),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ai_provider_costs_owner_period
  ON ai_provider_cost_records(owner_id, cost_period, recorded_at);
CREATE INDEX IF NOT EXISTS idx_ai_provider_costs_owner_provider
  ON ai_provider_cost_records(owner_id, provider_key);

-- When a connection is referenced it must belong to the same owner.
CREATE TRIGGER IF NOT EXISTS ai_provider_cost_record_connection_owner_insert
BEFORE INSERT ON ai_provider_cost_records
WHEN NEW.connection_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ai_provider_connections c
  WHERE c.id = NEW.connection_id AND c.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'provider cost record connection owner mismatch');
END;

-- Cost records are immutable point-in-time observations; corrections are new records.
CREATE TRIGGER IF NOT EXISTS ai_provider_cost_record_immutable
BEFORE UPDATE ON ai_provider_cost_records
BEGIN
  SELECT RAISE(ABORT, 'provider cost records are immutable');
END;

CREATE TRIGGER IF NOT EXISTS ai_provider_cost_record_no_delete
BEFORE DELETE ON ai_provider_cost_records
BEGIN
  SELECT RAISE(ABORT, 'provider cost records are retained');
END;