PRAGMA foreign_keys = ON;

-- Infrastructure Dependency Mapping (capability #44): owner-scoped dependency
-- edges between discovered inventory resources (Workers ↔ D1/KV/R2/routes),
-- with append-only change history. Live provider-side derivation remains
-- owner-gated; edges are recorded explicitly and validated by the service.

CREATE TABLE IF NOT EXISTS infrastructure_dependencies (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  source_resource_id TEXT NOT NULL REFERENCES resource_inventory(id) ON DELETE CASCADE,
  target_resource_id TEXT NOT NULL REFERENCES resource_inventory(id) ON DELETE CASCADE,
  dependency_type TEXT NOT NULL DEFAULT 'depends_on' CHECK(dependency_type IN ('depends_on','binds','serves','routes_to')),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(source_resource_id <> target_resource_id),
  UNIQUE(owner_id, source_resource_id, target_resource_id, dependency_type)
);

CREATE INDEX IF NOT EXISTS idx_infra_dependencies_owner_source
  ON infrastructure_dependencies(owner_id, source_resource_id);
CREATE INDEX IF NOT EXISTS idx_infra_dependencies_owner_target
  ON infrastructure_dependencies(owner_id, target_resource_id);

-- Both endpoints must belong to the same owner as the edge.
CREATE TRIGGER IF NOT EXISTS infrastructure_dependencies_endpoint_owner_insert
BEFORE INSERT ON infrastructure_dependencies
WHEN NOT EXISTS (
  SELECT 1 FROM resource_inventory s
  WHERE s.id = NEW.source_resource_id AND s.owner_id = NEW.owner_id
) OR NOT EXISTS (
  SELECT 1 FROM resource_inventory t
  WHERE t.id = NEW.target_resource_id AND t.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'infrastructure dependency endpoint owner mismatch');
END;

CREATE TABLE IF NOT EXISTS infrastructure_dependency_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  dependency_id TEXT NOT NULL,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_infra_dependency_events_owner_dependency
  ON infrastructure_dependency_events(owner_id, dependency_id, created_at);

CREATE TRIGGER IF NOT EXISTS infrastructure_dependency_events_no_update
BEFORE UPDATE ON infrastructure_dependency_events
BEGIN
  SELECT RAISE(ABORT, 'infrastructure dependency events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS infrastructure_dependency_events_no_delete
BEFORE DELETE ON infrastructure_dependency_events
BEGIN
  SELECT RAISE(ABORT, 'infrastructure dependency events are append-only');
END;