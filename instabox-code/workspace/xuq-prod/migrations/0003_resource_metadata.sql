ALTER TABLE shortcuts ADD COLUMN environment TEXT NOT NULL DEFAULT 'other' CHECK(environment IN ('production', 'staging', 'development', 'administration', 'documentation', 'other'));
ALTER TABLE shortcuts ADD COLUMN provider TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_shortcuts_environment ON shortcuts(environment, project_id);
