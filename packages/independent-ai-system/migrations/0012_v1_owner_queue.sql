-- Session 2 v1.1 strengthening (forward migration; 0001-0011 immutable).
-- Owner action queue: single auditable place for every item needing an owner decision.
CREATE TABLE IF NOT EXISTS ioais_v1_owner_actions(
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('device_capture','budget_approval','deploy_approval','credential_rotation','approval_decision','emergency_review','improvement_adoption','policy_decision','custom')),
  title TEXT NOT NULL,
  detail_json TEXT CHECK(json_valid(detail_json)),
  evidence_refs_json TEXT NOT NULL CHECK(json_valid(evidence_refs_json)),
  urgency TEXT NOT NULL DEFAULT 'normal' CHECK(urgency IN ('low','normal','high','critical')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','resolved','rejected','superseded')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  resolved_at INTEGER, resolution TEXT, resolved_by TEXT);
CREATE INDEX IF NOT EXISTS idx_owner_queue_status ON ioais_v1_owner_actions(status, urgency, created_at);
CREATE INDEX IF NOT EXISTS idx_owner_queue_kind ON ioais_v1_owner_actions(kind, status);