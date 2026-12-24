PRAGMA foreign_keys = ON;

-- Durable provenance for the owner partitions that will be consolidated into
-- the shared XûQ workspace after an owner reviews and confirms the dry run.
-- This schema migration does not rewrite production records by itself.
CREATE TABLE IF NOT EXISTS organization_legacy_owner_partitions (
  legacy_owner_id TEXT PRIMARY KEY CHECK(length(legacy_owner_id) BETWEEN 1 AND 255),
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  source_label TEXT NOT NULL CHECK(length(source_label) BETWEEN 1 AND 120),
  row_counts_json TEXT NOT NULL CHECK(json_valid(row_counts_json)),
  migrated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_organization_legacy_owner_partitions_tenant
  ON organization_legacy_owner_partitions(organization_id, migrated_at);
