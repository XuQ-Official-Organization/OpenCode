ALTER TABLE automation_run_steps ADD COLUMN dependency_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(dependency_json));
