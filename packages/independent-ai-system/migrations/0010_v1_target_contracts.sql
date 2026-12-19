-- Session 2 Baseline v1.0 target contracts (forward migration; 0001-0009 untouched).
-- Durable, owner-scoped control-plane tables for the approved contract model.
CREATE TABLE IF NOT EXISTS ioais_v1_idempotency(
  scope_principal TEXT NOT NULL, endpoint TEXT NOT NULL, idem_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL, result_json TEXT NOT NULL CHECK(json_valid(result_json)), created_at INTEGER NOT NULL,
  PRIMARY KEY(scope_principal, endpoint, idem_key));
CREATE TABLE IF NOT EXISTS ioais_v1_devices(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL, name TEXT NOT NULL DEFAULT 'device', status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, revoked_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_pairings(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL, device_id TEXT NOT NULL REFERENCES ioais_v1_devices(id),
  code_hash TEXT NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, redeemed_at INTEGER,
  failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER, session_id TEXT);
CREATE TABLE IF NOT EXISTS ioais_v1_auth_sessions(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL, device_id TEXT NOT NULL REFERENCES ioais_v1_devices(id),
  token_hash TEXT NOT NULL UNIQUE, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER, pairing_id TEXT);
CREATE TABLE IF NOT EXISTS ioais_v1_principals(
  id TEXT PRIMARY KEY, principal_kind TEXT NOT NULL, owner_scope TEXT NOT NULL, display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', expires_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_principal_grants(
  id TEXT PRIMARY KEY, principal_id TEXT NOT NULL REFERENCES ioais_v1_principals(id), role TEXT NOT NULL,
  capabilities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(capabilities_json)), resource_scope TEXT NOT NULL DEFAULT '*',
  policy_version TEXT NOT NULL DEFAULT 'v1', granted_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_v1_grants_principal ON ioais_v1_principal_grants(principal_id, revoked_at);
CREATE TABLE IF NOT EXISTS ioais_v1_sessions(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL, project_id TEXT, parent_session_id TEXT, opencode_session_id TEXT UNIQUE NOT NULL,
  native_state TEXT NOT NULL DEFAULT 'active', archive_state TEXT NOT NULL DEFAULT 'active', status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_reconciled_at INTEGER, native_version TEXT, version INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS idx_v1_sessions_owner ON ioais_v1_sessions(owner_scope, project_id);
CREATE TABLE IF NOT EXISTS ioais_v1_messages(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES ioais_v1_sessions(id), opencode_message_id TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL, order_key INTEGER NOT NULL, timestamp INTEGER NOT NULL, parts_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(parts_json)),
  quarantined_parts_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(quarantined_parts_json)), parent_message_id TEXT,
  native_version TEXT, content_ref TEXT, content TEXT NOT NULL DEFAULT '', data_class TEXT NOT NULL DEFAULT 'D1_INTERNAL');
CREATE INDEX IF NOT EXISTS idx_v1_messages_session ON ioais_v1_messages(session_id, order_key, timestamp);
CREATE TABLE IF NOT EXISTS ioais_v1_mappings(
  mapping_id TEXT PRIMARY KEY, opencode_session_id TEXT NOT NULL, opencode_message_id TEXT,
  task_id TEXT NOT NULL, run_id TEXT, attempt_id TEXT, mapping_version INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'active', idempotency_key TEXT NOT NULL, created_at INTEGER NOT NULL, reconciled_at INTEGER,
  UNIQUE(opencode_session_id, opencode_message_id, idempotency_key));
CREATE TABLE IF NOT EXISTS ioais_v1_tasks(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL DEFAULT 'owner', project_id TEXT, session_id TEXT, mapping_id TEXT,
  graph_id TEXT, graph_version INTEGER NOT NULL DEFAULT 1, parent_task_id TEXT, title TEXT NOT NULL, role TEXT NOT NULL,
  capability TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','planning','awaiting_approval','ready','running','paused','verifying','completed','partial','failed','blocked','cancelled','expired','unknown_outcome')),
  status_version INTEGER NOT NULL DEFAULT 0, attempt_no INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
  lease_id TEXT, lease_owner TEXT, lease_expires_at INTEGER, fencing_epoch INTEGER NOT NULL DEFAULT 0,
  checkpoint_ref TEXT, budget_id TEXT, result_ref TEXT, error_class TEXT, error_json TEXT,
  data_class TEXT NOT NULL DEFAULT 'D1_INTERNAL', verification_class TEXT NOT NULL DEFAULT 'standard',
  workspace_id TEXT, criteria_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(criteria_json)), deps_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(deps_json)),
  priority INTEGER NOT NULL DEFAULT 0, cancel_state TEXT, requires_approval INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_v1_tasks_status ON ioais_v1_tasks(status, priority DESC, created_at, id);
CREATE INDEX IF NOT EXISTS idx_v1_tasks_session ON ioais_v1_tasks(session_id);
CREATE TABLE IF NOT EXISTS ioais_v1_task_graphs(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, graph_id TEXT NOT NULL, version INTEGER NOT NULL,
  nodes_json TEXT NOT NULL CHECK(json_valid(nodes_json)), immutable INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL,
  UNIQUE(task_id, version));
CREATE TABLE IF NOT EXISTS ioais_v1_task_graph_nodes(
  task_id TEXT NOT NULL, graph_version INTEGER NOT NULL, node_id TEXT NOT NULL, title TEXT NOT NULL,
  capability TEXT NOT NULL, role TEXT NOT NULL, dependencies_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(dependencies_json)),
  acceptance_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(acceptance_json)), status TEXT NOT NULL DEFAULT 'queued',
  attempt_no INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3, workspace_id TEXT,
  PRIMARY KEY(task_id, graph_version, node_id));
CREATE TABLE IF NOT EXISTS ioais_v1_task_events(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE NOT NULL, event_type TEXT NOT NULL, schema_version INTEGER NOT NULL DEFAULT 1,
  task_id TEXT, session_id TEXT, sequence INTEGER NOT NULL, cursor TEXT NOT NULL, emitted_at INTEGER NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json)), redaction_level TEXT NOT NULL DEFAULT 'metadata');
CREATE INDEX IF NOT EXISTS idx_v1_events_session ON ioais_v1_task_events(session_id, sequence);
CREATE TABLE IF NOT EXISTS ioais_v1_checkpoints(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, checkpoint_seq INTEGER NOT NULL, state_json TEXT NOT NULL CHECK(json_valid(state_json)),
  state_hash TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(task_id, checkpoint_seq));
CREATE TABLE IF NOT EXISTS ioais_v1_approvals(
  id TEXT PRIMARY KEY, task_id TEXT, action TEXT NOT NULL, tool_id TEXT, tool_version TEXT, target TEXT NOT NULL,
  normalized_arguments_hash TEXT NOT NULL, readable_preview TEXT, data_class TEXT NOT NULL DEFAULT 'D1_INTERNAL',
  egress_destination TEXT, environment TEXT NOT NULL DEFAULT 'local', risk TEXT NOT NULL DEFAULT 'A3',
  side_effects TEXT, rollback_plan TEXT, requested_by TEXT NOT NULL, approver_principal TEXT, policy_version TEXT NOT NULL DEFAULT 'v1',
  requested_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, nonce TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'requested'
  CHECK(state IN ('requested','pending','approved','denied','expired','revoked','consumed')), decided_at INTEGER, consumed_at INTEGER,
  idempotency_key TEXT UNIQUE, scope_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(scope_json)), target_version TEXT);
CREATE INDEX IF NOT EXISTS idx_v1_approvals_task ON ioais_v1_approvals(task_id, state);
CREATE TABLE IF NOT EXISTS ioais_v1_forms(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, schema_json TEXT NOT NULL CHECK(json_valid(schema_json)),
  questions_json TEXT NOT NULL CHECK(json_valid(questions_json)), state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','answered','expired','cancelled')),
  response_json TEXT CHECK(json_valid(response_json)), responder_principal TEXT, expires_at INTEGER NOT NULL, answered_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_evidence(
  id TEXT PRIMARY KEY, evidence_id TEXT UNIQUE, test_case_ids_json TEXT NOT NULL CHECK(json_valid(test_case_ids_json)),
  requirement_ids_json TEXT NOT NULL CHECK(json_valid(requirement_ids_json)), status TEXT NOT NULL, payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  artifact_sha256 TEXT, code_commit TEXT, created_at INTEGER NOT NULL, reviewer_json TEXT CHECK(json_valid(reviewer_json)));
CREATE TABLE IF NOT EXISTS ioais_v1_audit(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL, role TEXT NOT NULL, action TEXT NOT NULL,
  target_ref TEXT, decision TEXT, policy_version TEXT NOT NULL DEFAULT 'v1', detail_hash TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS ioais_v1_providers(
  provider_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, free_status TEXT NOT NULL CHECK(free_status IN ('verified_free_no_card','unverified','paid','card_required','suspended','disqualified')),
  billing_prohibited INTEGER NOT NULL DEFAULT 1, card_required INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'candidate',
  account_fingerprint TEXT, qualification_id TEXT, qualification_json TEXT, terms_digest TEXT,
  regions_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(regions_json)), data_classes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(data_classes_json)),
  capabilities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(capabilities_json)), modalities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(modalities_json)),
  quota_window_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(quota_window_json)), safety_reserve INTEGER NOT NULL DEFAULT 0,
  verified_at INTEGER, expires_at INTEGER, cooldown_until INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_models(
  provider_id TEXT NOT NULL REFERENCES ioais_v1_providers(provider_id), model_id TEXT NOT NULL, capabilities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(capabilities_json)),
  modalities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(modalities_json)), context_window INTEGER, data_class_max TEXT NOT NULL DEFAULT 'D1_INTERNAL',
  status TEXT NOT NULL DEFAULT 'eligible', independence_domain TEXT, upstream TEXT, infra_region TEXT, account_fingerprint TEXT,
  PRIMARY KEY(provider_id, model_id));
CREATE TABLE IF NOT EXISTS ioais_v1_quota_buckets(
  provider_id TEXT NOT NULL, model_id TEXT NOT NULL, window_start INTEGER NOT NULL, reset_at INTEGER NOT NULL,
  "limit" INTEGER NOT NULL, reserved INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, remaining INTEGER NOT NULL,
  safety_reserve INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(provider_id, model_id, window_start));
CREATE TABLE IF NOT EXISTS ioais_v1_quota_reservations(
  id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, model_id TEXT NOT NULL, window_start INTEGER NOT NULL, amount INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','committed','released')), task_id TEXT, reservation_key TEXT UNIQUE, created_at INTEGER NOT NULL, committed_at INTEGER, released_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_profiles(
  id TEXT PRIMARY KEY, profile_key TEXT NOT NULL, version INTEGER NOT NULL, display_name TEXT NOT NULL, role TEXT NOT NULL,
  capabilities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(capabilities_json)), tools_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tools_json)),
  policies_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(policies_json)), prompt_ref TEXT, qualification_ref TEXT,
  status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, UNIQUE(profile_key, version));
CREATE INDEX IF NOT EXISTS idx_v1_profiles_caps ON ioais_v1_profiles(status, role);
CREATE TABLE IF NOT EXISTS ioais_v1_workers(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, profile_id TEXT, principal_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'starting',
  provider_id TEXT, started_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_v1_workers_active ON ioais_v1_workers(status, provider_id);
CREATE TABLE IF NOT EXISTS ioais_v1_dead_letters(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, error_class TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json)), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_tools(
  tool_id TEXT NOT NULL, version TEXT NOT NULL, schema_json TEXT NOT NULL CHECK(json_valid(schema_json)), owner TEXT NOT NULL,
  risk_class TEXT NOT NULL DEFAULT 'A2', permissions_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(permissions_json)),
  handler_ref TEXT, status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, PRIMARY KEY(tool_id, version));
CREATE TABLE IF NOT EXISTS ioais_v1_tool_policies(
  id TEXT PRIMARY KEY, principal_id TEXT NOT NULL, tool_id TEXT NOT NULL, allowed INTEGER NOT NULL DEFAULT 1,
  policy_version TEXT NOT NULL DEFAULT 'v1', revoked_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_tool_invocations(
  id TEXT PRIMARY KEY, tool_id TEXT NOT NULL, tool_version TEXT NOT NULL, task_id TEXT, worker_id TEXT, arguments_json TEXT NOT NULL CHECK(json_valid(arguments_json)),
  arguments_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'proposed', approval_id TEXT, output_ref TEXT, output_summary TEXT,
  error_json TEXT, started_at INTEGER NOT NULL, finished_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_mcp_servers(
  server_id TEXT PRIMARY KEY, name TEXT NOT NULL, version TEXT NOT NULL, provenance TEXT, trust TEXT NOT NULL DEFAULT 'untrusted',
  transport TEXT NOT NULL DEFAULT 'stdio', allowed_tools_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(allowed_tools_json)),
  allowed_resources_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(allowed_resources_json)), credential_ref TEXT,
  enablement_state TEXT NOT NULL DEFAULT 'disabled' CHECK(enablement_state IN ('disabled','enabled','revoked')),
  owner_approval_ref TEXT, last_reviewed_at INTEGER, revoked_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_mcp_approvals(
  id TEXT PRIMARY KEY, server_id TEXT NOT NULL REFERENCES ioais_v1_mcp_servers(server_id), version TEXT NOT NULL,
  tools_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tools_json)), resources_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(resources_json)),
  data_scope TEXT NOT NULL, network_destinations_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(network_destinations_json)),
  expires_at INTEGER NOT NULL, granted_by TEXT NOT NULL, revoked_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_memory_items(
  id TEXT PRIMARY KEY, memory_type TEXT NOT NULL CHECK(memory_type IN ('preference','episodic','semantic','procedural','project','task','research','derived')),
  schema_version INTEGER NOT NULL DEFAULT 1, owner_scope TEXT NOT NULL DEFAULT 'owner', project_id TEXT, session_id TEXT, task_id TEXT,
  content TEXT NOT NULL DEFAULT '', content_ref TEXT, source TEXT NOT NULL, source_hash TEXT NOT NULL, captured_at INTEGER NOT NULL,
  trust_status TEXT NOT NULL DEFAULT 'unverified' CHECK(trust_status IN ('untrusted','unverified','reviewed','trusted')),
  confidence REAL, provenance_json TEXT NOT NULL CHECK(json_valid(provenance_json)), provenance_chain_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(provenance_chain_json)),
  sensitivity_class TEXT NOT NULL DEFAULT 'D1_INTERNAL' CHECK(sensitivity_class IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL','D4_SECRET')),
  retention_policy_ref TEXT NOT NULL DEFAULT 'finite-default', expires_at INTEGER, state TEXT NOT NULL DEFAULT 'accepted',
  tombstone_ref TEXT, index_refs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(index_refs_json)), supersedes_id TEXT,
  version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_v1_memory_scope ON ioais_v1_memory_items(owner_scope, project_id, session_id, state);
CREATE TABLE IF NOT EXISTS ioais_v1_memory_index(
  id INTEGER PRIMARY KEY AUTOINCREMENT, memory_id TEXT NOT NULL REFERENCES ioais_v1_memory_items(id) ON DELETE CASCADE,
  term TEXT NOT NULL, content_hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_v1_memory_index_term ON ioais_v1_memory_index(term);
CREATE TABLE IF NOT EXISTS ioais_v1_memory_cache(
  memory_id TEXT NOT NULL, cache_key TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(memory_id, cache_key));
CREATE TABLE IF NOT EXISTS ioais_v1_memory_revisions(
  id TEXT PRIMARY KEY, memory_id TEXT NOT NULL, revision_no INTEGER NOT NULL, change_kind TEXT NOT NULL,
  actor TEXT NOT NULL, payload_hash TEXT NOT NULL, prev_hash TEXT NOT NULL DEFAULT '', payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json)), created_at INTEGER NOT NULL, UNIQUE(memory_id, revision_no));
CREATE TABLE IF NOT EXISTS ioais_v1_knowledge_sources(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL DEFAULT 'owner', uri TEXT UNIQUE NOT NULL, title TEXT, origin TEXT, author_org TEXT, license TEXT, usage_rights TEXT,
  captured_at INTEGER NOT NULL, content_hash TEXT NOT NULL, format TEXT NOT NULL, language TEXT, freshness_claimed INTEGER,
  freshness_at INTEGER, trust TEXT NOT NULL DEFAULT 'untrusted', extraction_chain_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(extraction_chain_json)),
  classification TEXT NOT NULL DEFAULT 'D0_PUBLIC', state TEXT NOT NULL DEFAULT 'ingested' CHECK(state IN ('ingested','quarantined','stale','failed','deleted')),
  version INTEGER NOT NULL DEFAULT 1, chunk_count INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_attachments(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL DEFAULT 'owner', session_id TEXT, filename_safe TEXT NOT NULL,
  declared_mime TEXT, detected_mime TEXT, size_bytes INTEGER NOT NULL, content_sha256 TEXT NOT NULL,
  classification TEXT NOT NULL DEFAULT 'UNKNOWN', validation_state TEXT NOT NULL DEFAULT 'staged',
  quarantine_reason TEXT, blob_ref TEXT, derived_from TEXT, captured_at INTEGER NOT NULL, expires_at INTEGER, deleted_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_v1_attachments_session ON ioais_v1_attachments(session_id, validation_state);
CREATE TABLE IF NOT EXISTS ioais_v1_blob_grants(
  id TEXT PRIMARY KEY, blob_id TEXT NOT NULL, owner_scope TEXT NOT NULL, scope_refs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(scope_refs_json)),
  expires_at INTEGER NOT NULL, revoked_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_retention_policies(
  id TEXT PRIMARY KEY, domain TEXT UNIQUE NOT NULL, duration_ms INTEGER NOT NULL CHECK(duration_ms > 0),
  backup_expiry_ms INTEGER NOT NULL CHECK(backup_expiry_ms > 0), legal_hold INTEGER NOT NULL DEFAULT 0,
  hold_reason TEXT, policy_version TEXT NOT NULL DEFAULT 'v1', updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_deletion_workflows(
  deletion_id TEXT PRIMARY KEY, target_refs_json TEXT NOT NULL CHECK(json_valid(target_refs_json)), scope TEXT NOT NULL,
  requester_principal TEXT NOT NULL, approved_by TEXT, policy_version TEXT NOT NULL DEFAULT 'v1', state TEXT NOT NULL,
  tombstone_ref TEXT, lineage_targets_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(lineage_targets_json)),
  backup_watermarks_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(backup_watermarks_json)), hold_reason TEXT,
  created_at INTEGER NOT NULL, completed_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_configs(
  id TEXT PRIMARY KEY, config_key TEXT NOT NULL, version INTEGER NOT NULL, schema_version INTEGER NOT NULL DEFAULT 1,
  values_json TEXT NOT NULL CHECK(json_valid(values_json)), updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL,
  change_reason TEXT, previous_version_id TEXT, approval_ref TEXT, UNIQUE(config_key, version));
CREATE TABLE IF NOT EXISTS ioais_v1_secret_refs(
  secret_ref_id TEXT PRIMARY KEY, purpose TEXT NOT NULL, provider_id TEXT, scope TEXT NOT NULL DEFAULT 'owner',
  created_at INTEGER NOT NULL, rotated_at INTEGER, expires_at INTEGER, state TEXT NOT NULL DEFAULT 'active',
  ciphertext BLOB NOT NULL, iv BLOB NOT NULL, auth_tag BLOB NOT NULL, key_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_release_dossiers(
  release_id TEXT PRIMARY KEY, artifact_digest TEXT NOT NULL, source_commit TEXT NOT NULL, environment TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_authorizations(
  id TEXT PRIMARY KEY, action TEXT NOT NULL, target_environment TEXT NOT NULL, target_resource TEXT NOT NULL,
  scope TEXT NOT NULL, artifact_digest TEXT, expires_at INTEGER NOT NULL, owner_confirmation TEXT NOT NULL,
  policy_version TEXT NOT NULL DEFAULT 'v1', nonce TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'approved'
  CHECK(state IN ('approved','consumed','revoked','expired')), created_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_deletion_ledger_entries(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, deletion_id TEXT NOT NULL, target_refs_json TEXT NOT NULL CHECK(json_valid(target_refs_json)),
  actor TEXT NOT NULL, requested_at INTEGER NOT NULL, tombstone_ref TEXT NOT NULL, backup_watermark TEXT NOT NULL,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS ioais_v1_release_artifacts(
  release_id TEXT PRIMARY KEY, artifact_digest TEXT NOT NULL UNIQUE, source_commit TEXT NOT NULL, payload_path TEXT,
  created_at INTEGER NOT NULL);

-- Additional target-state control tables (still forward-only v1 schema).
CREATE TABLE IF NOT EXISTS ioais_v1_emergency_stops(
  id TEXT PRIMARY KEY, scope TEXT NOT NULL DEFAULT 'global', reason TEXT NOT NULL, activated_by TEXT NOT NULL,
  activated_at INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), resumed_at INTEGER, resumed_by TEXT);
CREATE INDEX IF NOT EXISTS idx_v1_stop_active ON ioais_v1_emergency_stops(active, scope);
CREATE TABLE IF NOT EXISTS ioais_v1_qualifications(
  id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, model_id TEXT, checked_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  free_status TEXT NOT NULL CHECK(free_status IN ('verified_free_no_card','unverified','paid','card_required','suspended','disqualified')),
  billing_prohibited INTEGER NOT NULL DEFAULT 1 CHECK(billing_prohibited IN (0,1)), terms_digest TEXT NOT NULL,
  regions_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(regions_json)), data_classes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(data_classes_json)),
  capabilities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(capabilities_json)), modalities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(modalities_json)),
  quota_window_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(quota_window_json)), safety_reserve INTEGER NOT NULL DEFAULT 0,
  evidence_ref TEXT, status TEXT NOT NULL DEFAULT 'eligible' CHECK(status IN ('candidate','eligible','suspended','disqualified','expired')),
  revoked_at INTEGER, supersedes_id TEXT);
CREATE INDEX IF NOT EXISTS idx_v1_qualifications_provider ON ioais_v1_qualifications(provider_id, model_id, expires_at);
CREATE TABLE IF NOT EXISTS ioais_v1_backups(
  id TEXT PRIMARY KEY, path TEXT NOT NULL, digest TEXT NOT NULL, manifest_json TEXT NOT NULL CHECK(json_valid(manifest_json)),
  generation_id TEXT NOT NULL, ledger_watermark INTEGER NOT NULL DEFAULT 0, schema_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL, verified_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_restores(
  id TEXT PRIMARY KEY, backup_id TEXT, target_path TEXT NOT NULL, isolated INTEGER NOT NULL DEFAULT 1 CHECK(isolated IN (0,1)),
  approval_ref TEXT, state TEXT NOT NULL CHECK(state IN ('pending','verified','restricted','failed')), replay_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(replay_json)),
  started_at INTEGER NOT NULL, completed_at INTEGER, rpo_ms INTEGER, rto_ms INTEGER, detail_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(detail_json)));
CREATE TABLE IF NOT EXISTS ioais_v1_deletions(
  id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, target_refs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(target_refs_json)),
  requester TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'access_revoked', hold INTEGER NOT NULL DEFAULT 0, hold_reason TEXT,
  tombstone_ref TEXT, ledger_entry_id INTEGER, backup_watermark TEXT, created_at INTEGER NOT NULL, completed_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_v1_deletions_entity ON ioais_v1_deletions(entity_type, entity_id);
CREATE TABLE IF NOT EXISTS ioais_v1_blobs(
  id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL, content_sha256 TEXT NOT NULL, size_bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL, classification TEXT NOT NULL, storage_ref TEXT NOT NULL, derivative_of TEXT,
  deleted_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_ecosystem_candidates(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, license TEXT, review_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(review_json)),
  status TEXT NOT NULL DEFAULT 'candidate' CHECK(status IN ('candidate','reviewed','approved','rejected','stale','retired')),
  evidence_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(evidence_json)), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_mcp_credentials(
  server_id TEXT NOT NULL REFERENCES ioais_v1_mcp_servers(server_id), credential_ref TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','revoked','rotated')), created_at INTEGER NOT NULL, revoked_at INTEGER,
  PRIMARY KEY(server_id, credential_ref));
CREATE TABLE IF NOT EXISTS ioais_v1_tool_results(
  invocation_id TEXT PRIMARY KEY, tool_id TEXT NOT NULL, status TEXT NOT NULL, output_json TEXT,
  bounded_output TEXT, terminated_reason TEXT, resource_usage_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(resource_usage_json)), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_benchmark_claims(
  id TEXT PRIMARY KEY, suite TEXT NOT NULL, claim TEXT NOT NULL, evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
  status TEXT NOT NULL CHECK(status IN ('verified_internal','blocked','rejected')), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_doc_manifests(
  id TEXT PRIMARY KEY, milestone TEXT NOT NULL, payload_json TEXT NOT NULL CHECK(json_valid(payload_json)), created_at INTEGER NOT NULL);


-- Additional v1 tables for target tests/contracts.
CREATE TABLE IF NOT EXISTS ioais_v1_knowledge_chunks(
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES ioais_v1_knowledge_sources(id) ON DELETE CASCADE,
  chunk_no INTEGER NOT NULL, text TEXT NOT NULL, content_hash TEXT NOT NULL, classification TEXT NOT NULL DEFAULT 'D0_PUBLIC',
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','stale','deleted')), created_at INTEGER NOT NULL, UNIQUE(source_id, chunk_no, content_hash));
CREATE INDEX IF NOT EXISTS idx_v1_kchunks_source ON ioais_v1_knowledge_chunks(source_id, state);
CREATE TABLE IF NOT EXISTS ioais_v1_budgets(
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, scope_id TEXT NOT NULL, limits_json TEXT NOT NULL CHECK(json_valid(limits_json)),
  used_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(used_json)), reservation_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(reservation_json)),
  reset_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_egress_decisions(
  id TEXT PRIMARY KEY, task_id TEXT, classification TEXT NOT NULL, source_classes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(source_classes_json)),
  destination_kind TEXT NOT NULL, destination_id TEXT NOT NULL, provider_qualification_ref TEXT, task_approval_ref TEXT,
  policy_version TEXT NOT NULL DEFAULT 'v1', decision TEXT NOT NULL CHECK(decision IN ('allow','deny')), reason_code TEXT NOT NULL,
  minimized_payload_hash TEXT NOT NULL, decided_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_security_vetoes(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL, evidence_ref TEXT,
  created_at INTEGER NOT NULL, lifted_at INTEGER, lifted_by TEXT);
CREATE TABLE IF NOT EXISTS ioais_v1_worker_tool_scope(
  worker_id TEXT NOT NULL, tool_id TEXT NOT NULL, allowed INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(worker_id, tool_id));


-- Target task evidence/verification and retry scheduling.
CREATE TABLE IF NOT EXISTS ioais_v1_task_evidence(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, attempt_id TEXT, lease_id TEXT, fencing_epoch INTEGER,
  producer_role TEXT NOT NULL, kind TEXT NOT NULL, uri TEXT NOT NULL, sha256 TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_v1_task_evidence_task ON ioais_v1_task_evidence(task_id, created_at);
CREATE TABLE IF NOT EXISTS ioais_v1_verifications(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, verifier_principal TEXT NOT NULL, verifier_role TEXT NOT NULL,
  criteria_results_json TEXT NOT NULL CHECK(json_valid(criteria_results_json)), decision TEXT NOT NULL CHECK(decision IN ('pass','fail','partial')),
  independent INTEGER NOT NULL DEFAULT 1 CHECK(independent IN (0,1)), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_retry_schedule(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, attempt_no INTEGER NOT NULL, error_class TEXT NOT NULL,
  next_attempt_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'scheduled' CHECK(state IN ('scheduled','cancelled','executed','dead_lettered')),
  created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_v1_retry_due ON ioais_v1_retry_schedule(state, next_attempt_at, task_id);
