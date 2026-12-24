PRAGMA foreign_keys = ON;

-- Capacity Monitoring (capability #49): owner-scoped point-in-time capacity
-- observations for discovered infrastructure resources (quota, throughput,
-- storage, etc.). Utilization is derived deterministically on read; the
-- recorded state stays an explicit observation. History is retained
-- append-only. Live provider-side metric collection remains owner-gated;
-- observations are recorded explicitly until then.

CREATE TABLE IF NOT EXISTS infrastructure_capacity_observations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  resource_id TEXT NOT NULL REFERENCES resource_inventory(id) ON DELETE CASCADE,
  metric_key TEXT NOT NULL CHECK(length(metric_key) BETWEEN 1 AND 80),
  used_value REAL NOT NULL CHECK(used_value >= 0),
  total_value REAL CHECK(total_value IS NULL OR total_value > 0),
  unit TEXT NOT NULL DEFAULT '' CHECK(length(unit) <= 40),
  state TEXT NOT NULL DEFAULT 'unknown' CHECK(state IN ('ok','warning','critical','unknown')),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infra_capacity_owner_resource
  ON infrastructure_capacity_observations(owner_id, resource_id, metric_key, recorded_at);
CREATE INDEX IF NOT EXISTS idx_infra_capacity_owner_state
  ON infrastructure_capacity_observations(owner_id, state);

-- Observations must belong to the same owner as their resource.
CREATE TRIGGER IF NOT EXISTS infrastructure_capacity_observation_owner_insert
BEFORE INSERT ON infrastructure_capacity_observations
WHEN NOT EXISTS (
  SELECT 1 FROM resource_inventory r
  WHERE r.id = NEW.resource_id AND r.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'capacity observation resource owner mismatch');
END;

-- Observations are immutable point-in-time records.
CREATE TRIGGER IF NOT EXISTS infrastructure_capacity_observation_immutable
BEFORE UPDATE ON infrastructure_capacity_observations
BEGIN
  SELECT RAISE(ABORT, 'capacity observations are immutable');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_capacity_observation_no_delete
BEFORE DELETE ON infrastructure_capacity_observations
BEGIN
  SELECT RAISE(ABORT, 'capacity observations are retained');
END;