PRAGMA foreign_keys = ON;

-- Environment Management (capability #47): owner-scoped environment registry.
-- The environment classification matches resource_inventory.environment so the
-- registry and the inventory stay consistent. Environments are first-class
-- records with a lifecycle (active/inactive/archived); resource assignment
-- itself remains an inventory attribute.

CREATE TABLE IF NOT EXISTS infrastructure_environments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  environment_type TEXT NOT NULL DEFAULT 'development' CHECK(environment_type IN ('production','staging','development','administration','documentation','other')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive','archived')),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_infra_environments_owner_name
  ON infrastructure_environments(owner_id, name);
CREATE INDEX IF NOT EXISTS idx_infra_environments_owner_status
  ON infrastructure_environments(owner_id, status);

-- Identity and provenance are immutable; lifecycle and description evolve.
CREATE TRIGGER IF NOT EXISTS infrastructure_environments_identity_immutable
BEFORE UPDATE OF owner_id, name, created_by, created_at ON infrastructure_environments
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.name <> OLD.name
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'environment identity is immutable');
END;