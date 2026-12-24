PRAGMA foreign_keys = ON;

-- Deployment History (capability #189): owner-scoped register of release
-- deployment history entries (release reference, environment, outcome)
-- recorded explicitly by operators. Entries are immutable point-in-time
-- history: no update or delete paths exist at any layer. Live deployment
-- execution remains owner-gated; nothing here deploys anything. This
-- complements the resource-level infrastructure deployments register.

CREATE TABLE IF NOT EXISTS release_deployment_history (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  release_ref TEXT NOT NULL CHECK(length(release_ref) BETWEEN 1 AND 120),
  environment TEXT NOT NULL CHECK(length(environment) BETWEEN 1 AND 40),
  outcome TEXT NOT NULL CHECK(outcome IN ('success','failed','rolled_back')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_release_deployment_history_owner_release
  ON release_deployment_history(owner_id, release_ref, recorded_at);
CREATE INDEX IF NOT EXISTS idx_release_deployment_history_owner_environment
  ON release_deployment_history(owner_id, environment, recorded_at);

-- Deployment history is immutable point-in-time history.
CREATE TRIGGER IF NOT EXISTS release_deployment_history_immutable
BEFORE UPDATE ON release_deployment_history
BEGIN
  SELECT RAISE(ABORT, 'deployment history entries are immutable');
END;

CREATE TRIGGER IF NOT EXISTS release_deployment_history_no_delete
BEFORE DELETE ON release_deployment_history
BEGIN
  SELECT RAISE(ABORT, 'deployment history entries are retained');
END;