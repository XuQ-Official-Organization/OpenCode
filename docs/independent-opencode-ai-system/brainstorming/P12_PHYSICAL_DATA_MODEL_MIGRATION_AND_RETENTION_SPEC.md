# P12 — Physical Data Model, Migration and Retention Specification (Target Schema v1)

**Status:** Frozen physical data-model design for Baseline v1.0 pending owner approval; **not an executed migration or implementation authorization**.  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Compatibility target:** Portable relational SQL (SQLite/D1-compatible baseline, with documented PostgreSQL portability). SQL uses `TEXT`, `INTEGER`, JSON stored as validated text and UTC epoch milliseconds.  
**Relationship to existing implementation:** There is no claim that existing migrations already match this target. `P12_EXISTING_IMPLEMENTATION_ADAPTATION_PLAN.md` maps existing migrations 0001–0009 and assets to reuse/refactor/extend/new dispositions. No existing migration or database is modified by this specification.

## 1. Rules

1. All tables are namespaced `ioais_` except the separate deletion-ledger database. OpenCode IDs live only in client projection tables and never replace IOAIS primary keys.
2. Every mutable business row has opaque text ID, `created_at`/`updated_at` as UTC epoch ms where applicable, and owner/project/session/task scope as relevant.
3. Every persisted content-bearing row has a `data_class` or inherits via FK/lineage; D4 secret values never appear in general tables.
4. Durable task/lease/approval/quota transitions use explicit transactions and uniqueness/check constraints.
5. Indexes/FTS caches are rebuildable derived data. Canonical content/provenance remains in normal tables.
6. All hashes are lowercase hex SHA-256 unless a different algorithm is explicitly versioned.
7. No production startup migration; migration checksum mismatch halts startup; no new migration may edit an applied migration.
8. Retention policies are finite (no `NULL`/indefinite duration). Production startup/readiness fails if any required domain lacks an owner-approved/active retention policy; tests use synthetic configurable durations.
9. Key custody, encryption implementation, residency and storage product remain owner/topology-gated; schema stores references/metadata only.

## 2. Identity, governance and configuration

```sql
CREATE TABLE ioais_schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);

CREATE TABLE ioais_identities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('owner','service','worker','tool','adapter')),
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','revoked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ioais_devices (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES ioais_identities(id),
  client_package TEXT NOT NULL,
  client_version TEXT NOT NULL,
  client_build TEXT NOT NULL,
  channel TEXT NOT NULL,
  pairing_state TEXT NOT NULL CHECK (pairing_state IN ('pending','paired','revoked')),
  paired_at INTEGER,
  last_seen_at INTEGER,
  revoked_at INTEGER,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json))
);

CREATE TABLE ioais_policy_versions (
  id TEXT PRIMARY KEY,
  policy_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  rules_digest TEXT NOT NULL,
  rules_json TEXT NOT NULL CHECK (json_valid(rules_json)),
  effective_at INTEGER NOT NULL,
  supersedes_id TEXT REFERENCES ioais_policy_versions(id),
  created_at INTEGER NOT NULL,
  UNIQUE (policy_key, version)
);

CREATE TABLE ioais_role_grants (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES ioais_identities(id),
  role TEXT NOT NULL,
  scope_type TEXT NOT NULL,
  scope_id TEXT,
  policy_version_id TEXT NOT NULL REFERENCES ioais_policy_versions(id),
  granted_by TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX idx_role_grants_principal ON ioais_role_grants(principal_id, revoked_at, expires_at);

CREATE TABLE ioais_config_versions (
  id TEXT PRIMARY KEY,
  config_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  values_json TEXT NOT NULL CHECK (json_valid(values_json)),
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  change_reason TEXT NOT NULL,
  previous_id TEXT REFERENCES ioais_config_versions(id),
  UNIQUE (config_key, version)
);

CREATE TABLE ioais_secret_refs (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  provider_id TEXT,
  scope TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('provisioning','active','rotating','revoked','expired')),
  created_at INTEGER NOT NULL,
  rotated_at INTEGER,
  expires_at INTEGER
);
-- SECURITY: no column for secret value; value is injected only through runtime secret facility.

CREATE TABLE ioais_idempotency_keys (
  key TEXT NOT NULL,
  principal_scope TEXT NOT NULL,
  endpoint_scope TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_ref TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (key, principal_scope, endpoint_scope)
);
CREATE INDEX idx_idem_expiry ON ioais_idempotency_keys(expires_at);
```

## 3. Client, project and bridge tables

```sql
CREATE TABLE ioais_projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES ioais_identities(id),
  name TEXT NOT NULL,
  opaque_ref TEXT,
  data_class TEXT NOT NULL CHECK (data_class IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL','D4_SECRET')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at INTEGER NOT NULL,
  archived_at INTEGER,
  UNIQUE (owner_id, name)
);

CREATE TABLE ioais_client_sessions (
  id TEXT PRIMARY KEY,
  opencode_session_id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES ioais_identities(id),
  project_id TEXT REFERENCES ioais_projects(id),
  parent_session_id TEXT REFERENCES ioais_client_sessions(id),
  native_state TEXT NOT NULL,
  archive_state TEXT NOT NULL DEFAULT 'active' CHECK (archive_state IN ('active','archived','deleted')),
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_reconciled_at INTEGER
);

CREATE TABLE ioais_client_messages (
  id TEXT PRIMARY KEY,
  opencode_message_id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL REFERENCES ioais_client_sessions(id),
  role TEXT NOT NULL,
  order_key TEXT NOT NULL,
  message_timestamp INTEGER NOT NULL,
  status TEXT NOT NULL,
  content_ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_client_messages_session_order ON ioais_client_messages(session_id, order_key);

CREATE TABLE ioais_client_message_parts (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES ioais_client_messages(id) ON DELETE CASCADE,
  native_part_id TEXT NOT NULL,
  part_type TEXT NOT NULL,
  seq INTEGER NOT NULL,
  payload_json TEXT CHECK (payload_json IS NULL OR json_valid(payload_json)),
  blob_id TEXT REFERENCES ioais_blobs(id),
  native_version TEXT NOT NULL,
  UNIQUE (message_id, native_part_id)
);
CREATE INDEX idx_parts_message_seq ON ioais_client_message_parts(message_id, seq);

CREATE TABLE ioais_task_graphs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  version INTEGER NOT NULL,
  objective_ref TEXT NOT NULL,
  acceptance_criteria_json TEXT NOT NULL CHECK (json_valid(acceptance_criteria_json)),
  data_class TEXT NOT NULL CHECK (data_class IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL')),
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  supersedes_id TEXT REFERENCES ioais_task_graphs(id),
  UNIQUE (task_id, version)
);

CREATE TABLE ioais_tasks (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES ioais_identities(id),
  project_id TEXT REFERENCES ioais_projects(id),
  current_graph_id TEXT REFERENCES ioais_task_graphs(id),
  title TEXT NOT NULL,
  role TEXT NOT NULL,
  capability TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','planning','awaiting_approval','ready','running','paused','verifying','completed','partial','failed','blocked','cancelled','expired','unknown_outcome')),
  priority INTEGER NOT NULL DEFAULT 0,
  data_class TEXT NOT NULL CHECK (data_class IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL')),
  verification_class TEXT NOT NULL CHECK (verification_class IN ('critical','standard','low')),
  requires_approval INTEGER NOT NULL DEFAULT 0 CHECK (requires_approval IN (0,1)),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts > 0),
  fencing_epoch INTEGER NOT NULL DEFAULT 0,
  result_ref TEXT,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX idx_tasks_status_priority ON ioais_tasks(status, priority DESC, created_at ASC);

CREATE TABLE ioais_session_task_map (
  id TEXT PRIMARY KEY,
  opencode_session_id TEXT NOT NULL REFERENCES ioais_client_sessions(opencode_session_id),
  opencode_message_id TEXT NOT NULL REFERENCES ioais_client_messages(opencode_message_id),
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  run_id TEXT,
  attempt_id TEXT,
  mapping_version INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  reconciled_at INTEGER,
  UNIQUE (opencode_message_id, idempotency_key)
);
CREATE INDEX idx_map_session_task ON ioais_session_task_map(opencode_session_id, task_id);
```

## 4. Execution, queue, workforce and checkpoints

```sql
CREATE TABLE ioais_task_nodes (
  id TEXT PRIMARY KEY,
  graph_id TEXT NOT NULL REFERENCES ioais_task_graphs(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES ioais_task_nodes(id),
  node_key TEXT NOT NULL,
  capability TEXT NOT NULL,
  budget_id TEXT NOT NULL REFERENCES ioais_resource_budgets(id),
  deadline_at INTEGER,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (graph_id, node_key)
);

CREATE TABLE ioais_task_dependencies (
  graph_id TEXT NOT NULL REFERENCES ioais_task_graphs(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL REFERENCES ioais_task_nodes(id) ON DELETE CASCADE,
  depends_on_node_id TEXT NOT NULL REFERENCES ioais_task_nodes(id) ON DELETE CASCADE,
  PRIMARY KEY (node_id, depends_on_node_id),
  CHECK (node_id <> depends_on_node_id)
);

CREATE TABLE ioais_resource_budgets (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('global','task','worker','provider','project')),
  scope_id TEXT NOT NULL,
  limits_json TEXT NOT NULL CHECK (json_valid(limits_json)),
  used_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(used_json)),
  reset_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ioais_agent_profiles (
  id TEXT PRIMARY KEY,
  profile_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  role TEXT NOT NULL,
  capability_set_json TEXT NOT NULL CHECK (json_valid(capability_set_json)),
  prompt_ref TEXT,
  tool_refs_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tool_refs_json)),
  qualification_status TEXT NOT NULL,
  lifecycle_state TEXT NOT NULL CHECK (lifecycle_state IN ('draft','qualified','active','suspended','retired')),
  created_at INTEGER NOT NULL,
  UNIQUE (profile_key, version)
);

CREATE TABLE ioais_worker_instances (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES ioais_agent_profiles(id),
  profile_version INTEGER NOT NULL,
  principal_id TEXT NOT NULL REFERENCES ioais_identities(id),
  task_id TEXT REFERENCES ioais_tasks(id),
  node_id TEXT REFERENCES ioais_task_nodes(id),
  budget_id TEXT REFERENCES ioais_resource_budgets(id),
  status TEXT NOT NULL CHECK (status IN ('admitted','running','paused','completed','failed','cancelled','expired')),
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);

CREATE TABLE ioais_task_attempts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  node_id TEXT NOT NULL REFERENCES ioais_task_nodes(id),
  attempt_no INTEGER NOT NULL,
  worker_instance_id TEXT REFERENCES ioais_worker_instances(id),
  lease_id TEXT,
  fencing_epoch INTEGER NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  outcome TEXT,
  error_code TEXT,
  UNIQUE (task_id, node_id, attempt_no)
);

CREATE TABLE ioais_queue_items (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  node_id TEXT NOT NULL REFERENCES ioais_task_nodes(id),
  priority_class TEXT NOT NULL,
  available_at INTEGER NOT NULL,
  enqueued_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('waiting','leased','done','dead_letter','cancelled')),
  lease_id TEXT
);
CREATE INDEX idx_queue_ready ON ioais_queue_items(state, available_at, priority_class);

CREATE TABLE ioais_leases (
  id TEXT PRIMARY KEY,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  holder_worker_id TEXT NOT NULL REFERENCES ioais_worker_instances(id),
  fencing_epoch INTEGER NOT NULL,
  acquired_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  renewed_at INTEGER,
  released_at INTEGER,
  state TEXT NOT NULL CHECK (state IN ('active','expired','released','fenced'))
);
CREATE UNIQUE INDEX idx_lease_active_resource ON ioais_leases(resource_type, resource_id) WHERE state = 'active';
CREATE INDEX idx_lease_expiry ON ioais_leases(state, expires_at);

CREATE TABLE ioais_checkpoints (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  node_id TEXT NOT NULL REFERENCES ioais_task_nodes(id),
  run_attempt_id TEXT REFERENCES ioais_task_attempts(id),
  schema_version INTEGER NOT NULL,
  content_digest TEXT NOT NULL,
  content_ref TEXT NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 0 CHECK (accepted IN (0,1)),
  signature TEXT,
  signing_key_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE ioais_task_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT REFERENCES ioais_tasks(id),
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,
  actor_role TEXT,
  detail_json TEXT CHECK (detail_json IS NULL OR json_valid(detail_json)),
  correlation_id TEXT,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_task_events_task ON ioais_task_events(task_id, seq);
```

## 5. Approvals, vetoes and stop controls

```sql
CREATE TABLE ioais_approval_requests (
  id TEXT PRIMARY KEY,
  task_id TEXT REFERENCES ioais_tasks(id),
  action TEXT NOT NULL,
  tool_id TEXT,
  tool_version TEXT,
  target_ref TEXT NOT NULL,
  args_hash TEXT NOT NULL,
  readable_preview TEXT NOT NULL,
  data_class TEXT NOT NULL CHECK (data_class IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL')),
  egress_destination TEXT,
  environment TEXT NOT NULL CHECK (environment IN ('local','test','staging','production')),
  risk TEXT NOT NULL,
  side_effects TEXT NOT NULL,
  rollback_plan TEXT,
  requested_by TEXT NOT NULL REFERENCES ioais_identities(id),
  policy_version_id TEXT NOT NULL REFERENCES ioais_policy_versions(id),
  expires_at INTEGER NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('requested','pending','approved','denied','expired','revoked','consumed')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_approval_state ON ioais_approval_requests(state, expires_at);

CREATE TABLE ioais_approval_decisions (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES ioais_approval_requests(id),
  actor TEXT NOT NULL REFERENCES ioais_identities(id),
  decision TEXT NOT NULL CHECK (decision IN ('approve','deny','revoke')),
  reason_ref TEXT,
  policy_version_id TEXT NOT NULL REFERENCES ioais_policy_versions(id),
  decided_at INTEGER NOT NULL
);

CREATE TABLE ioais_vetoes (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  action TEXT NOT NULL,
  target_ref TEXT,
  actor_kind TEXT NOT NULL,
  actor_ref TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  policy_version_id TEXT NOT NULL REFERENCES ioais_policy_versions(id),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at INTEGER NOT NULL,
  lifted_at INTEGER
);

CREATE TABLE ioais_emergency_stop (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  activated_by TEXT NOT NULL,
  activated_at INTEGER NOT NULL,
  deactivated_by TEXT,
  deactivated_at INTEGER,
  reason_code TEXT NOT NULL
);
```

## 6. Providers, models, qualification and quotas

```sql
CREATE TABLE ioais_providers (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  free_status TEXT NOT NULL CHECK (free_status IN ('verified_free_no_card','pending','rejected')),
  billing_prohibited INTEGER NOT NULL DEFAULT 1 CHECK (billing_prohibited = 1),
  terms_digest TEXT,
  regions_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(regions_json)),
  data_classes_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(data_classes_json)),
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ioais_models (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES ioais_providers(id),
  model_key TEXT NOT NULL,
  capabilities_json TEXT NOT NULL CHECK (json_valid(capabilities_json)),
  context_window INTEGER,
  modalities_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(modalities_json)),
  data_classes_max TEXT NOT NULL,
  adapter_version TEXT NOT NULL,
  status TEXT NOT NULL,
  UNIQUE (provider_id, model_key)
);

CREATE TABLE ioais_qualifications (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES ioais_providers(id),
  model_id TEXT REFERENCES ioais_models(id),
  checked_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  source_refs_json TEXT NOT NULL CHECK (json_valid(source_refs_json)),
  terms_digest TEXT NOT NULL,
  free_no_card INTEGER NOT NULL CHECK (free_no_card IN (0,1)),
  regions_json TEXT NOT NULL CHECK (json_valid(regions_json)),
  data_classes_json TEXT NOT NULL CHECK (json_valid(data_classes_json)),
  quota_notes TEXT,
  reviewer TEXT,
  status TEXT NOT NULL CHECK (status IN ('qualifying','eligible','suspended','disqualified','expired'))
);
CREATE INDEX idx_qual_current ON ioais_qualifications(provider_id, model_id, expires_at DESC);

CREATE TABLE ioais_quota_buckets (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES ioais_providers(id),
  model_id TEXT REFERENCES ioais_models(id),
  window_kind TEXT NOT NULL,
  limit_value INTEGER NOT NULL CHECK (limit_value >= 0),
  used_value INTEGER NOT NULL DEFAULT 0 CHECK (used_value >= 0),
  reserved_value INTEGER NOT NULL DEFAULT 0 CHECK (reserved_value >= 0),
  safety_reserve INTEGER NOT NULL DEFAULT 0 CHECK (safety_reserve >= 0),
  reset_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (provider_id, model_id, window_kind)
);

CREATE TABLE ioais_quota_reservations (
  id TEXT PRIMARY KEY,
  bucket_id TEXT NOT NULL REFERENCES ioais_quota_buckets(id),
  task_id TEXT REFERENCES ioais_tasks(id),
  node_id TEXT REFERENCES ioais_task_nodes(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  state TEXT NOT NULL CHECK (state IN ('reserved','committed','released','expired')),
  reserved_at INTEGER NOT NULL,
  committed_at INTEGER,
  released_at INTEGER,
  idempotency_key TEXT NOT NULL UNIQUE
);

CREATE TABLE ioais_provider_probes (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES ioais_providers(id),
  model_id TEXT,
  status TEXT NOT NULL,
  latency_ms INTEGER,
  model_count INTEGER,
  checked_at INTEGER NOT NULL,
  detail_json TEXT CHECK (detail_json IS NULL OR json_valid(detail_json))
);
```

## 7. Tools, permissions and MCP

```sql
CREATE TABLE ioais_tool_manifests (
  id TEXT NOT NULL,
  version TEXT NOT NULL,
  owner_ref TEXT NOT NULL,
  provenance TEXT NOT NULL,
  schema_digest TEXT NOT NULL,
  schema_json TEXT NOT NULL CHECK (json_valid(schema_json)),
  risk_class TEXT NOT NULL,
  permissions_json TEXT NOT NULL CHECK (json_valid(permissions_json)),
  sandbox_profile TEXT NOT NULL,
  egress_profile TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('registered','sandbox_tested','enabled','disabled','retired')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (id, version)
);

CREATE TABLE ioais_permission_grants (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES ioais_identities(id),
  capability TEXT NOT NULL,
  resource_scope TEXT NOT NULL,
  policy_version_id TEXT NOT NULL REFERENCES ioais_policy_versions(id),
  granted_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER
);

CREATE TABLE ioais_tool_invocations (
  id TEXT PRIMARY KEY,
  tool_id TEXT NOT NULL,
  tool_version TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  node_id TEXT REFERENCES ioais_task_nodes(id),
  worker_instance_id TEXT REFERENCES ioais_worker_instances(id),
  args_hash TEXT NOT NULL,
  args_preview_redacted TEXT NOT NULL,
  approval_id TEXT REFERENCES ioais_approval_requests(id),
  status TEXT NOT NULL CHECK (status IN ('proposed','policy_checked','awaiting_approval','authorized','executing','succeeded','failed','cancelled','quarantined')),
  output_digest TEXT,
  output_ref TEXT,
  error_code TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  FOREIGN KEY (tool_id, tool_version) REFERENCES ioais_tool_manifests(id, version)
);

CREATE TABLE ioais_mcp_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  provenance TEXT NOT NULL,
  trust_level TEXT NOT NULL,
  endpoint_ref TEXT,
  allowed_tools_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(allowed_tools_json)),
  enablement_state TEXT NOT NULL DEFAULT 'disabled_by_default' CHECK (enablement_state IN ('disabled_by_default','approved_enabled','suspended','retired')),
  owner_approval_id TEXT REFERENCES ioais_approval_requests(id),
  last_reviewed_at INTEGER,
  UNIQUE (name, version)
);
```

## 8. Memory, knowledge, blobs and retention

```sql
CREATE TABLE ioais_memory_items (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES ioais_identities(id),
  project_id TEXT REFERENCES ioais_projects(id),
  session_id TEXT REFERENCES ioais_client_sessions(id),
  task_id TEXT REFERENCES ioais_tasks(id),
  memory_type TEXT NOT NULL CHECK (memory_type IN ('preference','episodic','semantic','procedural','project','session','task','research_cache','derived_summary')),
  schema_version INTEGER NOT NULL,
  title TEXT,
  body TEXT,
  content_ref TEXT,
  source TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  captured_at INTEGER NOT NULL,
  trust_status TEXT NOT NULL CHECK (trust_status IN ('unverified','low','medium','high','verified','disputed','quarantined')),
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  provenance_json TEXT NOT NULL CHECK (json_valid(provenance_json)),
  sensitivity_class TEXT NOT NULL CHECK (sensitivity_class IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL')),
  retention_policy_ref TEXT NOT NULL REFERENCES ioais_retention_policies(id),
  expires_at INTEGER,
  state TEXT NOT NULL CHECK (state IN ('proposed','filtered','quarantined','accepted','indexed','stale','corrected','deleted','backup_expiring','purged')),
  current_revision_no INTEGER NOT NULL DEFAULT 1,
  superseded_by_id TEXT REFERENCES ioais_memory_items(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  tombstoned_at INTEGER
);
CREATE INDEX idx_memory_scope ON ioais_memory_items(owner_id, project_id, session_id, state);

CREATE TABLE ioais_memory_revisions (
  id TEXT PRIMARY KEY,
  memory_id TEXT NOT NULL REFERENCES ioais_memory_items(id) ON DELETE CASCADE,
  revision_no INTEGER NOT NULL,
  change_kind TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary TEXT,
  payload_hash TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (memory_id, revision_no)
);

CREATE TABLE ioais_knowledge_sources (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  title TEXT,
  author_org TEXT,
  license_usage TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  format TEXT NOT NULL,
  freshness_claimed_at INTEGER,
  trust_grade TEXT NOT NULL,
  classification TEXT NOT NULL CHECK (classification IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL')),
  state TEXT NOT NULL CHECK (state IN ('ingested','quarantined','stale','failed','deleted')),
  created_at INTEGER NOT NULL
);

CREATE TABLE ioais_knowledge_chunks (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES ioais_knowledge_sources(id) ON DELETE CASCADE,
  chunk_no INTEGER NOT NULL,
  text_ref TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (source_id, chunk_no)
);

CREATE TABLE ioais_index_entries (
  id TEXT PRIMARY KEY,
  source_entity TEXT NOT NULL,
  source_id TEXT NOT NULL,
  index_kind TEXT NOT NULL,
  classification TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (source_entity, source_id, index_kind)
);
-- FTS virtual tables (ioais_memory_fts, ioais_knowledge_fts) are rebuildable projections
-- populated from canonical rows; see migration/rebuild procedure.

CREATE TABLE ioais_retention_policies (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL UNIQUE,
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  trigger_event TEXT NOT NULL,
  backup_expiry_ms INTEGER NOT NULL CHECK (backup_expiry_ms > 0),
  policy_version INTEGER NOT NULL,
  owner_approved INTEGER NOT NULL DEFAULT 0 CHECK (owner_approved IN (0,1)),
  review_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE ioais_blobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES ioais_identities(id),
  scope_type TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  detected_mime TEXT NOT NULL,
  classification TEXT NOT NULL CHECK (classification IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL','D4_SECRET')),
  storage_ref TEXT NOT NULL,
  validation_state TEXT NOT NULL CHECK (validation_state IN ('staged','valid','quarantined','expired','deleted')),
  expires_at INTEGER,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (owner_id, content_sha256)
);

CREATE TABLE ioais_derivatives (
  id TEXT PRIMARY KEY,
  source_blob_id TEXT NOT NULL REFERENCES ioais_blobs(id),
  transform TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  classification TEXT NOT NULL,
  storage_ref TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active','deleted')),
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
```

## 9. Evidence, verification, audit and backup/operations

```sql
CREATE TABLE ioais_evidence (
  id TEXT PRIMARY KEY,
  requirement_ids_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(requirement_ids_json)),
  test_case_ids_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(test_case_ids_json)),
  task_id TEXT REFERENCES ioais_tasks(id),
  attempt_id TEXT REFERENCES ioais_task_attempts(id),
  worker_id TEXT,
  lease_id TEXT,
  fencing_epoch INTEGER,
  producer_role TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  kind TEXT NOT NULL,
  artifact_uri TEXT,
  content_hash TEXT NOT NULL,
  provenance_json TEXT NOT NULL CHECK (json_valid(provenance_json)),
  statement TEXT,
  result TEXT,
  quarantined INTEGER NOT NULL DEFAULT 0 CHECK (quarantined IN (0,1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_evidence_task ON ioais_evidence(task_id, attempt_id);

CREATE TABLE ioais_verifications (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  attempt_id TEXT NOT NULL REFERENCES ioais_task_attempts(id),
  status TEXT NOT NULL,
  required_independence TEXT NOT NULL,
  verification_epoch INTEGER NOT NULL DEFAULT 0,
  epoch_at_verdict INTEGER,
  verifier_id TEXT,
  verifier_role TEXT,
  verifier_domain_id TEXT,
  decision TEXT CHECK (decision IN ('pass','fail')),
  independence_level TEXT,
  criteria_results_json TEXT CHECK (criteria_results_json IS NULL OR json_valid(criteria_results_json)),
  rationale_ref TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);

CREATE TABLE ioais_audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  actor TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_ref TEXT,
  correlation_id TEXT,
  detail_hash TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE
);

CREATE TABLE ioais_audit_checkpoints (
  id TEXT PRIMARY KEY,
  seq_head INTEGER NOT NULL,
  head_hash TEXT NOT NULL,
  key_id TEXT,
  signature TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE ioais_backups (
  id TEXT PRIMARY KEY,
  generation INTEGER NOT NULL UNIQUE,
  included_components_json TEXT NOT NULL CHECK (json_valid(included_components_json)),
  schema_version INTEGER NOT NULL,
  snapshot_ref TEXT NOT NULL,
  encryption_metadata_ref TEXT NOT NULL,
  integrity_manifest_sha256 TEXT NOT NULL,
  ledger_watermark INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  state TEXT NOT NULL CHECK (state IN ('creating','verified','corrupt','expired'))
);

CREATE TABLE ioais_restores (
  id TEXT PRIMARY KEY,
  backup_id TEXT NOT NULL REFERENCES ioais_backups(id),
  target_ref TEXT NOT NULL,
  approval_id TEXT REFERENCES ioais_approval_requests(id),
  verification_json TEXT CHECK (verification_json IS NULL OR json_valid(verification_json)),
  status TEXT NOT NULL CHECK (status IN ('isolated_verifying','verified','rejected','cutover_approved','completed','failed')),
  started_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE ioais_incidents (
  id TEXT PRIMARY KEY,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  detected_at INTEGER NOT NULL,
  contained_at INTEGER,
  resolved_at INTEGER,
  summary_redacted TEXT
);

CREATE TABLE ioais_releases (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  artifact_digest TEXT NOT NULL,
  source_commit TEXT NOT NULL,
  sbom_ref TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE ioais_deployments (
  id TEXT PRIMARY KEY,
  release_id TEXT NOT NULL REFERENCES ioais_releases(id),
  environment TEXT NOT NULL CHECK (environment IN ('test','staging','production')),
  approval_id TEXT REFERENCES ioais_approval_requests(id),
  status TEXT NOT NULL,
  deployed_at INTEGER,
  verified_at INTEGER,
  rollback_ref TEXT
);

CREATE TABLE ioais_benchmark_runs (
  id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  suite TEXT NOT NULL,
  fixture_set_hash TEXT NOT NULL,
  model_id TEXT,
  provider_id TEXT,
  config_json TEXT NOT NULL CHECK (json_valid(config_json)),
  result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)),
  cost_usd REAL NOT NULL DEFAULT 0 CHECK (cost_usd = 0),
  latency_ms INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE ioais_gap_registry (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  root_cause_class TEXT NOT NULL,
  title TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  evidence_refs_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(evidence_refs_json)),
  hypothesis TEXT,
  metric TEXT,
  failure_threshold TEXT,
  rollback_plan TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ioais_experiments (
  id TEXT PRIMARY KEY,
  gap_id TEXT NOT NULL REFERENCES ioais_gap_registry(id),
  hypothesis TEXT NOT NULL,
  baseline_ref TEXT,
  fixture_set_hash TEXT NOT NULL,
  metric TEXT NOT NULL,
  threshold TEXT NOT NULL,
  result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)),
  decision TEXT CHECK (decision IN ('adopt','reject','rollback')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);

CREATE TABLE ioais_technology_registry (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_uri TEXT NOT NULL,
  license TEXT,
  status TEXT NOT NULL,
  category TEXT,
  security_status TEXT,
  free_tier_verified INTEGER NOT NULL DEFAULT 0 CHECK (free_tier_verified IN (0,1)),
  version TEXT,
  owner_ref TEXT,
  evidence_ref TEXT,
  rollback_plan TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (source_uri, version)
);
```

## 10. Separate deletion-ledger database

The deletion ledger remains a separate SQLite/portable database file so restoring the primary DB cannot erase deletion tombstones. Generalized for multiple entity types:

```sql
CREATE TABLE deletion_ledger (
  ledger_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  deletion_request_id TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  revision_ids_json TEXT NOT NULL CHECK (json_valid(revision_ids_json)),
  actor TEXT NOT NULL,
  requested_at INTEGER NOT NULL,
  tombstone_state TEXT NOT NULL,
  purge_status TEXT NOT NULL DEFAULT 'pending' CHECK (purge_status IN ('pending','purged_active','blocked','failed')),
  purge_confirmed_at INTEGER,
  backup_boundary_generation INTEGER NOT NULL,
  restore_replay_status TEXT NOT NULL DEFAULT 'pending' CHECK (restore_replay_status IN ('pending','verified')),
  hash TEXT NOT NULL,
  prev_hash TEXT NOT NULL
);

CREATE TABLE ledger_generations (
  generation_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  ledger_seq_max INTEGER NOT NULL,
  primary_backup_ref TEXT
);
```

## 11. Migration specification and versioning

1. **Baseline:** Migration `0001` bootstrap and existing migrations `0001`–`0009` on `feat/independent-ai-system-v11` are historical applied assets; this target schema must be reached by forward migrations only. Existing checksums are immutable.
2. **WIP warning:** The unpushed interrupted session-manager work and its `0010` migration collided with existing `ioais_sessions` in migration 0001. It is not part of the baseline and must not be applied or merged without reconciliation under the adaptation plan.
3. **Numbering:** New target migrations receive unused sequential numbers after a read-only adaptation audit reserves them. Sequence must be contiguous at review time; duplicate/renumbered applied files fail closed.
4. **File rules:** Each migration is an immutable `.sql` file with checksum recorded in `ioais_schema_migrations`; checksum or filename mismatch halts startup; migration runs in one transaction where SQLite/Postgres allows; unsupported DDL requires documented online/dual-write plan and approval.
5. **Preconditions:** Before applying a migration: integrity check, backup/ledger watermark, migration checksum verification, schema compatibility matrix, disk/free-space check, and no active conflicting lease/worker for destructive steps. Production requires explicit owner approval and maintenance/cutover plan.
6. **Migration test matrix:** empty→latest, every supported prior version→latest, idempotent/duplicate application rejection, interrupted transaction recovery, rollback/forward-fix rehearsal, backup/restore with migration, and deletion-ledger replay.
7. **Compatibility:** Application version and schema version handshake; server refuses incompatible schema unless read-only/recovery policy allows. Every destructive/renamed column requires expand→migrate→contract sequence across releases; no destructive change in same release as code relying on old column.
8. **Rollback:** Prefer forward-fix for irreversible migrations. Rollback requires tested previous artifact + compatible schema or restore from verified backup in isolated target with approval. Irreversible migration limitations must be stated in release dossier.

## 12. Deletion, retention and restore semantics

1. **Retention registry:** `ioais_retention_policies` requires finite `duration_ms` and `backup_expiry_ms`. Required domains: conversations/transcripts, task inputs/outputs/checkpoints, profiles/worker metadata, memory per type, knowledge artifacts, attachments/derivatives, security audit, logs/metrics/diagnostics, provider qualification/quota metadata, backups/exports, incidents/legal holds. Missing or indefinite production policy fails readiness; test fixtures supply finite values. Exact production durations remain OD-004/DD-01 owner decision.
2. **Expiry field:** content-bearing records store `expires_at` or reference a policy that computes it; background purge job is deterministic/idempotent.
3. **Deletion workflow:** follow P12 logical dictionary §5 and C-035: authenticate owner/scope → resolve lineage → check legal hold → revoke access/tombstone → delete active canonical/index/cache/export/derivatives → record metadata-only evidence → mark backup generations → restore replays ledger before serving.
4. **Backup restore:** restore into isolated target only; verify manifest/encryption/schema/integrity; replay all deletion-ledger entries newer than `ledger_watermark`; prove deleted content cannot be retrieved from canonical or derived stores before any cutover. Missing/corrupt ledger ⇒ `restricted/unservable`.
5. **Secrets:** D4 values are never stored in schema tables, backups, logs, evidence or exports; only `ioais_secret_refs` metadata exists. Secret rotation/revocation requires owner/system action via secret facility.
6. **Storage decisions:** encryption algorithm/key custody (OD-016), residency (OD-001), max attachment sizes (OD-011), backup generation count/expiry (OD-006/DD-06) and host/storage product remain explicitly gated; schema fields are compatible with any chosen compliant implementation.

## 13. Schema verification plan

- Constraint tests: duplicate IDs, invalid enums, FK actions, one active lease/resource, unique idempotency, consumed approval state, quota non-negative, cost_usd=0, retention duration > 0.
- Transaction tests: task+mapping+outbox atomicity; approval consume+execution authorization; quota reserve/commit/release races; lease expiry/fencing.
- Migration tests per §11 and backup/restore tests per §12.
- Deletion lineage/restore replay tests and canary secret scans on schema/outputs.
- No schema DDL is executed by this planning document.
