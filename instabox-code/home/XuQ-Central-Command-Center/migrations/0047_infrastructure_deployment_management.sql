PRAGMA foreign_keys = ON;

-- Deployment Management (capability #46): owner-scoped deployment register for
-- discovered infrastructure resources. Records which resource version was
-- deployed, its lifecycle status, and who recorded it, with append-only
-- transition history. Live Cloudflare deployment execution remains
-- owner-gated; deployments are recorded explicitly until then.

CREATE TABLE IF NOT EXISTS infrastructure_deployments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  resource_id TEXT NOT NULL REFERENCES resource_inventory(id) ON DELETE CASCADE,
  version_ref TEXT NOT NULL CHECK(length(version_ref) BETWEEN 1 AND 160),
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','in_progress','succeeded','failed','rolled_back')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infra_deployments_owner_resource
  ON infrastructure_deployments(owner_id, resource_id, created_at);
CREATE INDEX IF NOT EXISTS idx_infra_deployments_owner_status
  ON infrastructure_deployments(owner_id, status);

-- Deployment records must belong to the same owner as their resource.
CREATE TRIGGER IF NOT EXISTS infrastructure_deployments_endpoint_owner_insert
BEFORE INSERT ON infrastructure_deployments
WHEN NOT EXISTS (
  SELECT 1 FROM resource_inventory r
  WHERE r.id = NEW.resource_id AND r.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'infrastructure deployment resource owner mismatch');
END;

-- Identity and provenance are immutable; lifecycle and notes evolve.
CREATE TRIGGER IF NOT EXISTS infrastructure_deployments_identity_immutable
BEFORE UPDATE OF owner_id, resource_id, version_ref, created_by, created_at ON infrastructure_deployments
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.resource_id <> OLD.resource_id
  OR NEW.version_ref <> OLD.version_ref
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'infrastructure deployment identity is immutable');
END;

CREATE TABLE IF NOT EXISTS infrastructure_deployment_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  deployment_id TEXT NOT NULL REFERENCES infrastructure_deployments(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infra_deployment_events_owner_deployment
  ON infrastructure_deployment_events(owner_id, deployment_id, created_at);

-- Event rows must belong to the same owner as their deployment record.
CREATE TRIGGER IF NOT EXISTS infrastructure_deployment_events_owner_insert
BEFORE INSERT ON infrastructure_deployment_events
WHEN NOT EXISTS (
  SELECT 1 FROM infrastructure_deployments d
  WHERE d.id = NEW.deployment_id AND d.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'infrastructure deployment event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_deployment_events_no_update
BEFORE UPDATE ON infrastructure_deployment_events
BEGIN
  SELECT RAISE(ABORT, 'infrastructure deployment events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_deployment_events_no_delete
BEFORE DELETE ON infrastructure_deployment_events
BEGIN
  SELECT RAISE(ABORT, 'infrastructure deployment events are append-only');
END;