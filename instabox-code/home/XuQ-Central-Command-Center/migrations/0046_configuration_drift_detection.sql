PRAGMA foreign_keys = ON;

-- Configuration Drift Detection (capability #45): owner-scoped configuration
-- observations (baselines) for discovered inventory resources. Drift is
-- computed on demand by deterministically comparing the two most recent
-- observations of a resource. Evidence states are explicit: no observations
-- (unavailable evidence), one observation (insufficient), drift detected, or
-- no drift detected. Live provider-side snapshot collection remains
-- owner-gated; observations are recorded explicitly until then.

CREATE TABLE IF NOT EXISTS infrastructure_config_baselines (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  resource_id TEXT NOT NULL REFERENCES resource_inventory(id) ON DELETE CASCADE,
  config_json TEXT NOT NULL CHECK(length(config_json) <= 8192 AND json_valid(config_json)),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infra_config_baselines_owner_resource
  ON infrastructure_config_baselines(owner_id, resource_id, recorded_at);

-- Observations must belong to the same owner as their resource.
CREATE TRIGGER IF NOT EXISTS infrastructure_config_baseline_owner_insert
BEFORE INSERT ON infrastructure_config_baselines
WHEN NOT EXISTS (
  SELECT 1 FROM resource_inventory r
  WHERE r.id = NEW.resource_id AND r.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'configuration baseline resource owner mismatch');
END;

-- Observations are immutable records; corrections are new observations.
CREATE TRIGGER IF NOT EXISTS infrastructure_config_baseline_immutable
BEFORE UPDATE ON infrastructure_config_baselines
BEGIN
  SELECT RAISE(ABORT, 'configuration baseline observations are immutable');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_config_baseline_no_delete
BEFORE DELETE ON infrastructure_config_baselines
WHEN EXISTS (SELECT 1 FROM infrastructure_config_baselines older WHERE older.owner_id = OLD.owner_id AND older.resource_id = OLD.resource_id AND older.recorded_at < OLD.recorded_at)
BEGIN
  SELECT RAISE(ABORT, 'earlier configuration baseline observations are retained');
END;