PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS agent_versions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT NOT NULL REFERENCES agent_profiles(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK(version_number > 0),
  profile_snapshot_json TEXT NOT NULL CHECK(json_valid(profile_snapshot_json)),
  change_note TEXT NOT NULL DEFAULT '' CHECK(length(change_note) <= 500),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_id, agent_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_agent_versions_owner_agent
  ON agent_versions(owner_id, agent_id, version_number DESC);
CREATE TRIGGER IF NOT EXISTS agent_versions_owner_insert
BEFORE INSERT ON agent_versions
WHEN NOT EXISTS (SELECT 1 FROM agent_profiles a WHERE a.id = NEW.agent_id AND a.owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'agent version owner mismatch'); END;
CREATE TRIGGER IF NOT EXISTS agent_versions_no_update
BEFORE UPDATE ON agent_versions
BEGIN SELECT RAISE(ABORT, 'agent versions are append-only'); END;
CREATE TRIGGER IF NOT EXISTS agent_versions_no_delete
BEFORE DELETE ON agent_versions
BEGIN SELECT RAISE(ABORT, 'agent versions are append-only'); END;

INSERT INTO agent_versions (id, owner_id, agent_id, version_number, profile_snapshot_json, change_note, created_by)
SELECT lower(hex(randomblob(16))), owner_id, id, 1,
  json_object('display_name', display_name, 'role', role, 'description', description,
    'agent_type', agent_type, 'provider_key', provider_key, 'model_key', model_key,
    'capabilities_json', capabilities_json, 'operating_mode', operating_mode),
  'Initial snapshot created by migration 0032', 'system:migration-0032'
FROM agent_profiles
WHERE NOT EXISTS (SELECT 1 FROM agent_versions v WHERE v.owner_id = agent_profiles.owner_id AND v.agent_id = agent_profiles.id);

CREATE TABLE IF NOT EXISTS agent_permission_grants (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT NOT NULL REFERENCES agent_profiles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL CHECK(permission_key IN ('tasks.read','tasks.assign','knowledge.read','provider.read','provider.write','mcp.call','ai.invoke_paid')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','revoked','blocked')),
  justification TEXT NOT NULL DEFAULT '' CHECK(length(justification) <= 500),
  created_by TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(status <> 'approved' OR permission_key IN ('tasks.read','tasks.assign','knowledge.read','provider.read')),
  CHECK(permission_key NOT IN ('provider.write','mcp.call','ai.invoke_paid') OR status IN ('requested','revoked','blocked'))
);
CREATE INDEX IF NOT EXISTS idx_agent_permission_grants_owner_agent
  ON agent_permission_grants(owner_id, agent_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_permission_grants_one_pending
  ON agent_permission_grants(owner_id, agent_id, permission_key)
  WHERE status = 'requested';
CREATE TRIGGER IF NOT EXISTS agent_permission_grants_owner_insert
BEFORE INSERT ON agent_permission_grants
WHEN NOT EXISTS (SELECT 1 FROM agent_profiles a WHERE a.id = NEW.agent_id AND a.owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'agent permission owner mismatch'); END;
CREATE TRIGGER IF NOT EXISTS agent_permission_grants_identity_immutable
BEFORE UPDATE OF id, owner_id, agent_id, permission_key, created_by ON agent_permission_grants
WHEN NEW.id <> OLD.id OR NEW.owner_id <> OLD.owner_id OR NEW.agent_id <> OLD.agent_id
  OR NEW.permission_key <> OLD.permission_key OR NEW.created_by <> OLD.created_by
BEGIN SELECT RAISE(ABORT, 'agent permission identity is immutable'); END;

CREATE TABLE IF NOT EXISTS agent_trust_assessments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT NOT NULL REFERENCES agent_profiles(id) ON DELETE CASCADE,
  identity_verified INTEGER NOT NULL DEFAULT 0 CHECK(identity_verified IN (0,1)),
  profile_reviewed INTEGER NOT NULL DEFAULT 0 CHECK(profile_reviewed IN (0,1)),
  capabilities_reviewed INTEGER NOT NULL DEFAULT 0 CHECK(capabilities_reviewed IN (0,1)),
  permissions_reviewed INTEGER NOT NULL DEFAULT 0 CHECK(permissions_reviewed IN (0,1)),
  history_reviewed INTEGER NOT NULL DEFAULT 0 CHECK(history_reviewed IN (0,1)),
  risk_level TEXT NOT NULL CHECK(risk_level IN ('low','medium','high')),
  decision TEXT NOT NULL CHECK(decision IN ('trusted','conditional','restricted')),
  rationale TEXT NOT NULL CHECK(length(rationale) BETWEEN 1 AND 1000),
  assessed_by TEXT NOT NULL,
  assessed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(decision <> 'trusted' OR (
    identity_verified = 1 AND profile_reviewed = 1 AND capabilities_reviewed = 1
    AND permissions_reviewed = 1 AND history_reviewed = 1 AND risk_level = 'low'
  ))
);
CREATE INDEX IF NOT EXISTS idx_agent_trust_assessments_owner_agent
  ON agent_trust_assessments(owner_id, agent_id, assessed_at DESC);
CREATE TRIGGER IF NOT EXISTS agent_trust_assessments_owner_insert
BEFORE INSERT ON agent_trust_assessments
WHEN NOT EXISTS (SELECT 1 FROM agent_profiles a WHERE a.id = NEW.agent_id AND a.owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'agent trust owner mismatch'); END;
CREATE TRIGGER IF NOT EXISTS agent_trust_assessments_no_update
BEFORE UPDATE ON agent_trust_assessments
BEGIN SELECT RAISE(ABORT, 'agent trust assessments are append-only'); END;
CREATE TRIGGER IF NOT EXISTS agent_trust_assessments_no_delete
BEFORE DELETE ON agent_trust_assessments
BEGIN SELECT RAISE(ABORT, 'agent trust assessments are append-only'); END;

CREATE TABLE IF NOT EXISTS agent_recovery_cases (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT NOT NULL REFERENCES agent_profiles(id) ON DELETE CASCADE,
  assignment_id TEXT REFERENCES agent_assignments(id) ON DELETE RESTRICT,
  failure_category TEXT NOT NULL CHECK(failure_category IN ('availability','assignment','configuration','provider','security','other')),
  summary TEXT NOT NULL CHECK(length(summary) BETWEEN 1 AND 2000),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','investigating','retry_planned','resolved','closed')),
  resolution_note TEXT NOT NULL DEFAULT '' CHECK(length(resolution_note) <= 1000),
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_recovery_cases_owner_status
  ON agent_recovery_cases(owner_id, status, updated_at DESC);
CREATE TRIGGER IF NOT EXISTS agent_recovery_cases_owner_insert
BEFORE INSERT ON agent_recovery_cases
WHEN NOT EXISTS (SELECT 1 FROM agent_profiles a WHERE a.id = NEW.agent_id AND a.owner_id = NEW.owner_id)
  OR (NEW.assignment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM agent_assignments x WHERE x.id = NEW.assignment_id
      AND x.agent_id = NEW.agent_id AND x.owner_id = NEW.owner_id
  ))
BEGIN SELECT RAISE(ABORT, 'agent recovery owner mismatch'); END;
CREATE TRIGGER IF NOT EXISTS agent_recovery_cases_identity_immutable
BEFORE UPDATE OF id, owner_id, agent_id, assignment_id, created_by ON agent_recovery_cases
WHEN NEW.id <> OLD.id OR NEW.owner_id <> OLD.owner_id OR NEW.agent_id <> OLD.agent_id
  OR NEW.assignment_id IS NOT OLD.assignment_id OR NEW.created_by <> OLD.created_by
BEGIN SELECT RAISE(ABORT, 'agent recovery identity is immutable'); END;
CREATE TRIGGER IF NOT EXISTS agent_recovery_cases_status_transition
BEFORE UPDATE OF status ON agent_recovery_cases
WHEN NOT (
  NEW.status = OLD.status OR
  (OLD.status = 'open' AND NEW.status IN ('investigating','closed')) OR
  (OLD.status = 'investigating' AND NEW.status IN ('retry_planned','resolved','closed')) OR
  (OLD.status = 'retry_planned' AND NEW.status IN ('investigating','resolved','closed'))
)
BEGIN SELECT RAISE(ABORT, 'invalid agent recovery transition'); END;
