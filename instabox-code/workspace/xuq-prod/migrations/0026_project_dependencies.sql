PRAGMA foreign_keys = ON;

-- Project dependencies are workspace-scoped relationships. They do not
-- trigger task execution or mutate either project.
CREATE TABLE IF NOT EXISTS project_dependencies (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  depends_on_project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(project_id <> depends_on_project_id),
  UNIQUE(owner_id, project_id, depends_on_project_id)
);

CREATE INDEX IF NOT EXISTS idx_project_dependencies_owner_project
  ON project_dependencies(owner_id, project_id, depends_on_project_id);

CREATE INDEX IF NOT EXISTS idx_project_dependencies_owner_dependency
  ON project_dependencies(owner_id, depends_on_project_id, project_id);

CREATE TRIGGER IF NOT EXISTS project_dependencies_owner_insert
BEFORE INSERT ON project_dependencies
WHEN
  NOT EXISTS (SELECT 1 FROM projects WHERE id = NEW.project_id AND owner_id = NEW.owner_id)
  OR NOT EXISTS (SELECT 1 FROM projects WHERE id = NEW.depends_on_project_id AND owner_id = NEW.owner_id)
BEGIN
  SELECT RAISE(ABORT, 'project dependency owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS project_dependencies_owner_update
BEFORE UPDATE OF owner_id, project_id, depends_on_project_id ON project_dependencies
WHEN
  NOT EXISTS (SELECT 1 FROM projects WHERE id = NEW.project_id AND owner_id = NEW.owner_id)
  OR NOT EXISTS (SELECT 1 FROM projects WHERE id = NEW.depends_on_project_id AND owner_id = NEW.owner_id)
BEGIN
  SELECT RAISE(ABORT, 'project dependency owner mismatch');
END;

-- Enforce acyclic dependency graphs in the database as well as in the service.
-- This closes the race where concurrent replacements could each validate
-- against an old graph and jointly commit a cycle.
CREATE TRIGGER IF NOT EXISTS project_dependencies_prevent_cycle_insert
BEFORE INSERT ON project_dependencies
WHEN EXISTS (
  WITH RECURSIVE dependency_path(project_id) AS (
    SELECT depends_on_project_id
    FROM project_dependencies
    WHERE owner_id = NEW.owner_id AND project_id = NEW.depends_on_project_id
    UNION
    SELECT dependency.depends_on_project_id
    FROM project_dependencies dependency
    JOIN dependency_path path ON dependency.project_id = path.project_id
    WHERE dependency.owner_id = NEW.owner_id
  )
  SELECT 1 FROM dependency_path WHERE project_id = NEW.project_id
)
BEGIN
  SELECT RAISE(ABORT, 'project dependency cycle');
END;

CREATE TRIGGER IF NOT EXISTS project_dependencies_prevent_cycle_update
BEFORE UPDATE OF owner_id, project_id, depends_on_project_id ON project_dependencies
WHEN EXISTS (
  WITH RECURSIVE dependency_path(project_id) AS (
    SELECT depends_on_project_id
    FROM project_dependencies
    WHERE owner_id = NEW.owner_id
      AND project_id = NEW.depends_on_project_id
      AND id <> OLD.id
    UNION
    SELECT dependency.depends_on_project_id
    FROM project_dependencies dependency
    JOIN dependency_path path ON dependency.project_id = path.project_id
    WHERE dependency.owner_id = NEW.owner_id AND dependency.id <> OLD.id
  )
  SELECT 1 FROM dependency_path WHERE project_id = NEW.project_id
)
BEGIN
  SELECT RAISE(ABORT, 'project dependency cycle');
END;
