PRAGMA foreign_keys = ON;

-- Infrastructure Health Monitoring (capability #48): owner-scoped point-in-time
-- health observations for discovered infrastructure resources. The current
-- health state of a resource is its newest observation; history is retained
-- append-only. Live provider-side probing remains owner-gated; observations
-- are recorded explicitly until then.

CREATE TABLE IF NOT EXISTS infrastructure_health_observations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  resource_id TEXT NOT NULL REFERENCES resource_inventory(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK(state IN ('healthy','degraded','down','unknown','attention')),
  details_json TEXT NOT NULL DEFAULT '{}' CHECK(length(details_json) <= 2048 AND json_valid(details_json)),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infra_health_owner_resource
  ON infrastructure_health_observations(owner_id, resource_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_infra_health_owner_state
  ON infrastructure_health_observations(owner_id, state);

-- Observations must belong to the same owner as their resource.
CREATE TRIGGER IF NOT EXISTS infrastructure_health_observation_owner_insert
BEFORE INSERT ON infrastructure_health_observations
WHEN NOT EXISTS (
  SELECT 1 FROM resource_inventory r
  WHERE r.id = NEW.resource_id AND r.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'infrastructure health observation resource owner mismatch');
END;

-- Observations are immutable point-in-time records.
CREATE TRIGGER IF NOT EXISTS infrastructure_health_observation_immutable
BEFORE UPDATE ON infrastructure_health_observations
BEGIN
  SELECT RAISE(ABORT, 'infrastructure health observations are immutable');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_health_observation_no_delete
BEFORE DELETE ON infrastructure_health_observations
BEGIN
  SELECT RAISE(ABORT, 'infrastructure health observations are retained');
END;