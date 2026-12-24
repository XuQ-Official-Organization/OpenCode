PRAGMA foreign_keys = ON;

-- Application Performance Monitoring (capability #155): owner-scoped
-- point-in-time application performance observations per service/endpoint
-- (latency, error rate, throughput). Live APM agent collection remains
-- owner-gated; observations are recorded explicitly. Observations are
-- immutable; nothing here probes or measures anything automatically.

CREATE TABLE IF NOT EXISTS application_performance_observations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  service_name TEXT NOT NULL CHECK(length(service_name) BETWEEN 1 AND 80),
  endpoint TEXT NOT NULL DEFAULT '' CHECK(length(endpoint) <= 200),
  metric TEXT NOT NULL DEFAULT 'latency' CHECK(metric IN ('latency','error_rate','throughput','other')),
  value REAL NOT NULL CHECK(value >= 0),
  unit TEXT NOT NULL DEFAULT '' CHECK(length(unit) <= 40),
  observation_period TEXT NOT NULL CHECK(length(observation_period) BETWEEN 1 AND 20),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_app_performance_owner_service
  ON application_performance_observations(owner_id, service_name, recorded_at);
CREATE INDEX IF NOT EXISTS idx_app_performance_owner_period
  ON application_performance_observations(owner_id, observation_period);

-- Observations are immutable point-in-time records.
CREATE TRIGGER IF NOT EXISTS application_performance_observation_immutable
BEFORE UPDATE ON application_performance_observations
BEGIN
  SELECT RAISE(ABORT, 'application performance observations are immutable');
END;

CREATE TRIGGER IF NOT EXISTS application_performance_observation_no_delete
BEFORE DELETE ON application_performance_observations
BEGIN
  SELECT RAISE(ABORT, 'application performance observations are retained');
END;