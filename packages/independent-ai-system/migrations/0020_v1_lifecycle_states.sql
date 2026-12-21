-- ioais:fk-off
-- 0020: P3 lifecycle extension (Batch 1, owner-approved 2026-12-21).
-- Expands ioais_tasks.status CHECK with SCOPING/PLANNING/CRITIC/
-- QUEUED_FOR_MERGE/MERGED/FINALIZING and adds lifecycle_version
-- (existing rows = 1; new rows default to 2). SQLite cannot ALTER a
-- CHECK, so this is a table rebuild. The ioais:fk-off header makes the
-- runner disable FK enforcement BEFORE BEGIN (it is a no-op inside a
-- transaction) with legacy_alter_table=ON, so child FK references keep
-- pointing at the NAME ioais_tasks across the swap and the populated-
-- database upgrade does not cascade-delete child rows. The runner also
-- foreign_key_checks before COMMIT.
CREATE TABLE ioais_tasks_new(id TEXT PRIMARY KEY,idempotency_key TEXT NOT NULL UNIQUE,project_id TEXT REFERENCES ioais_projects(id),title TEXT NOT NULL,role TEXT NOT NULL,capability TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('PROPOSED','SCOPING','PLANNING','CRITIC','QUEUED','BLOCKED','ASSIGNED','RUNNING','RETRYING','AWAITING_VERIFICATION','QUEUED_FOR_MERGE','MERGED','FINALIZING','COMPLETED','FAILED','ESCALATED','CANCELLED')),priority INTEGER NOT NULL DEFAULT 0,workspace TEXT,repo TEXT,branch TEXT,files_owned_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(files_owned_json)),deps_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(deps_json)),criteria_json TEXT NOT NULL CHECK(json_valid(criteria_json)),data_class TEXT NOT NULL CHECK(data_class IN ('PUBLIC','INTERNAL','CONFIDENTIAL','SENSITIVE','SECRET')),verification_class TEXT NOT NULL CHECK(verification_class IN ('critical','standard','low')),requires_approval INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,max_attempts INTEGER NOT NULL DEFAULT 3,fencing_epoch INTEGER NOT NULL DEFAULT 0,epoch_at_submission INTEGER,lease_id TEXT,lease_owner TEXT,lease_expires_at INTEGER,provider_id TEXT,model_id TEXT,independence_domain_id TEXT,current_attempt_id TEXT,result_ref TEXT,error TEXT,blocked_reason TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,lifecycle_version INTEGER NOT NULL DEFAULT 2);
INSERT INTO ioais_tasks_new(id,idempotency_key,project_id,title,role,capability,status,priority,workspace,repo,branch,files_owned_json,deps_json,criteria_json,data_class,verification_class,requires_approval,attempts,max_attempts,fencing_epoch,epoch_at_submission,lease_id,lease_owner,lease_expires_at,provider_id,model_id,independence_domain_id,current_attempt_id,result_ref,error,blocked_reason,created_at,updated_at,lifecycle_version) SELECT id,idempotency_key,project_id,title,role,capability,status,priority,workspace,repo,branch,files_owned_json,deps_json,criteria_json,data_class,verification_class,requires_approval,attempts,max_attempts,fencing_epoch,epoch_at_submission,lease_id,lease_owner,lease_expires_at,provider_id,model_id,independence_domain_id,current_attempt_id,result_ref,error,blocked_reason,created_at,updated_at,1 FROM ioais_tasks;
ALTER TABLE ioais_tasks RENAME TO ioais_tasks_old;
ALTER TABLE ioais_tasks_new RENAME TO ioais_tasks;
DROP TABLE ioais_tasks_old;
CREATE INDEX idx_tasks_status ON ioais_tasks(status,priority DESC,created_at ASC,id);
CREATE INDEX idx_tasks_lease ON ioais_tasks(lease_expires_at) WHERE lease_expires_at IS NOT NULL;
CREATE INDEX idx_tasks_project ON ioais_tasks(project_id,status);
