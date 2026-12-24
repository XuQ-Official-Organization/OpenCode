PRAGMA foreign_keys = ON;

-- Rate Limit Monitoring (capability #126): owner-scoped point-in-time provider
-- rate-limit observations (posted limit vs observed peak usage). Live
-- provider-side rate-limit telemetry remains owner-gated; observations are
-- recorded explicitly. Nothing here enforces or consumes limits.

CREATE TABLE IF NOT EXISTS provider_rate_limit_observations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  provider_key TEXT NOT NULL CHECK(length(provider_key) BETWEEN 2 AND 64),
  connection_id TEXT REFERENCES ai_provider_connections(id) ON DELETE SET NULL,
  limit_key TEXT NOT NULL CHECK(length(limit_key) BETWEEN 1 AND 80),
  limit_value REAL NOT NULL CHECK(limit_value > 0),
  observed_peak REAL NOT NULL DEFAULT 0 CHECK(observed_peak >= 0),
  unit TEXT NOT NULL DEFAULT '' CHECK(length(unit) <= 40),
  rate_limit_period TEXT NOT NULL CHECK(length(rate_limit_period) BETWEEN 1 AND 20),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_provider_rate_limits_owner_period
  ON provider_rate_limit_observations(owner_id, rate_limit_period, recorded_at);
CREATE INDEX IF NOT EXISTS idx_provider_rate_limits_owner_provider
  ON provider_rate_limit_observations(owner_id, provider_key);

-- When a connection is referenced it must belong to the same owner.
CREATE TRIGGER IF NOT EXISTS provider_rate_limit_observation_connection_owner_insert
BEFORE INSERT ON provider_rate_limit_observations
WHEN NEW.connection_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ai_provider_connections c
  WHERE c.id = NEW.connection_id AND c.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'rate limit observation connection owner mismatch');
END;

-- Observations are immutable point-in-time records.
CREATE TRIGGER IF NOT EXISTS provider_rate_limit_observation_immutable
BEFORE UPDATE ON provider_rate_limit_observations
BEGIN
  SELECT RAISE(ABORT, 'rate limit observations are immutable');
END;

CREATE TRIGGER IF NOT EXISTS provider_rate_limit_observation_no_delete
BEFORE DELETE ON provider_rate_limit_observations
BEGIN
  SELECT RAISE(ABORT, 'rate limit observations are retained');
END;