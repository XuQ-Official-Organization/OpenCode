ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'project' CHECK(kind IN ('business', 'project', 'system'));
ALTER TABLE projects ADD COLUMN parent_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'archived'));
CREATE INDEX IF NOT EXISTS idx_projects_parent ON projects(owner_id, parent_id, sort_order);
