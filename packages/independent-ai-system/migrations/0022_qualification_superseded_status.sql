-- ioais:fk-off
-- 0022: fix runRequalification positive path (Batch 1 finish, 2026-12-21).
-- v1-gateway runRequalification marks the old qualification
-- status='superseded', but the CHECK constraint on ioais_v1_qualifications
-- did not include it: every successful requalification rolled back
-- (the long-standing TC-FR-PRV-008-POS blocker noted in target-tests-impl4).
-- Table rebuild expanding the CHECK (additive: existing rows untouched).
CREATE TABLE ioais_v1_qualifications_new(
  id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, model_id TEXT, checked_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  free_status TEXT NOT NULL CHECK(free_status IN ('verified_free_no_card','unverified','paid','card_required','suspended','disqualified')),
  billing_prohibited INTEGER NOT NULL DEFAULT 1 CHECK(billing_prohibited IN (0,1)), terms_digest TEXT NOT NULL,
  regions_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(regions_json)), data_classes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(data_classes_json)),
  capabilities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(capabilities_json)), modalities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(modalities_json)),
  quota_window_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(quota_window_json)), safety_reserve INTEGER NOT NULL DEFAULT 0,
  evidence_ref TEXT, status TEXT NOT NULL DEFAULT 'eligible' CHECK(status IN ('candidate','eligible','suspended','disqualified','expired','superseded')),
  revoked_at INTEGER, supersedes_id TEXT);
INSERT INTO ioais_v1_qualifications_new(id,provider_id,model_id,checked_at,expires_at,free_status,billing_prohibited,terms_digest,regions_json,data_classes_json,capabilities_json,modalities_json,quota_window_json,safety_reserve,evidence_ref,status,revoked_at,supersedes_id) SELECT id,provider_id,model_id,checked_at,expires_at,free_status,billing_prohibited,terms_digest,regions_json,data_classes_json,capabilities_json,modalities_json,quota_window_json,safety_reserve,evidence_ref,status,revoked_at,supersedes_id FROM ioais_v1_qualifications;
ALTER TABLE ioais_v1_qualifications RENAME TO ioais_v1_qualifications_old;
ALTER TABLE ioais_v1_qualifications_new RENAME TO ioais_v1_qualifications;
DROP TABLE ioais_v1_qualifications_old;
CREATE INDEX idx_v1_qualifications_provider ON ioais_v1_qualifications(provider_id, model_id, expires_at);
