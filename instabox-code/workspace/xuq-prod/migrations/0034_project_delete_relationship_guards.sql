PRAGMA foreign_keys = ON;

-- Enforce project relationship safeguards inside SQLite as well as in the API.
-- This closes the race between an API preflight check and a concurrent link insert.
CREATE TRIGGER IF NOT EXISTS projects_prevent_delete_with_relationships
BEFORE DELETE ON projects
WHEN
  EXISTS (
    SELECT 1 FROM projects child
    WHERE child.owner_id = OLD.owner_id AND child.parent_id = OLD.id
  )
  OR EXISTS (
    SELECT 1 FROM shortcuts shortcut
    WHERE shortcut.project_id = OLD.id
  )
  OR EXISTS (
    SELECT 1 FROM project_dependencies dependency
    WHERE dependency.owner_id = OLD.owner_id
      AND (dependency.project_id = OLD.id OR dependency.depends_on_project_id = OLD.id)
  )
  OR EXISTS (
    SELECT 1 FROM resource_inventory resource
    WHERE resource.owner_id = OLD.owner_id AND resource.workspace_id = OLD.id
  )
  OR EXISTS (
    SELECT 1 FROM tasks task
    WHERE task.owner_id = OLD.owner_id AND task.workspace_id = OLD.id
  )
BEGIN
  SELECT RAISE(ABORT, 'project_delete_relationships_present');
END;
