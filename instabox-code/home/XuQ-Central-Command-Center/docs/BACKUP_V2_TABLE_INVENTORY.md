# Backup v2 Database Table Inventory

**Status:** Source-derived inventory for design and implementation planning; not an implementation claim.  
**Source:** Main-branch migrations `0001_init.sql` through `0023_api_rate_limiting.sql`.  
**Rule:** No restore adapter may be implemented until its table has an explicit policy, owner-scope rule, dependency mapping, transformation, and tests.

## Policy legend

- **PORTABLE** — candidate application data for v2 export/restore, subject to authenticated owner scoping, strict schema validation, new-ID mapping, and safe-state transformations.
- **PORTABLE-DISABLED** — portable configuration only; force execution/activation off and remove external credential references.
- **DERIVED** — do not restore as live state; recompute after import or optionally include only in a future read-only archive.
- **EXCLUDED-SECRET** — never export or restore secret material or credential ciphertext.
- **EXCLUDED-AUTHORITY** — never restore approvals, membership authority, or role grants as trusted authority.
- **EXCLUDED-EVENT** — append-only operational/audit history is not replayed into live tables.
- **EXCLUDED-TRANSIENT** — ephemeral rate-limit or runtime state is not portable.

## Migration-by-migration inventory

| Migration | Table | Policy | Notes / restore constraints |
|---|---|---|---|
| 0001 | `projects` | PORTABLE | Preserve hierarchy only after cycle validation; remap IDs and parent references. |
| 0001 | `shortcuts` | PORTABLE | Remap project references; validate URL/resource metadata and per-project limits. |
| 0002 | alters project hierarchy | PORTABLE | No new table; validate parent references and prohibit cycles. |
| 0003 | alters resource metadata | PORTABLE | Treat metadata as untrusted input; validate known enum and URL fields. |
| 0004 | `provider_connections` | PORTABLE-DISABLED | Safe provider metadata only; strip credential refs and force disconnected/unverified. |
| 0004 | `resource_inventory` | PORTABLE | Owner-scoped external-resource descriptors only; never mutate remote provider resources. |
| 0004 | `provider_sync_state` | DERIVED | Do not restore cursors or sync status as current truth; require fresh sync. |
| 0004 | `audit_events` | EXCLUDED-EVENT | Append-only audit evidence; not replayed into live audit stream. |
| 0005 | `provider_credentials` | EXCLUDED-SECRET | Credential ciphertext/IV/key version and references are never portable. |
| 0006 | `action_approvals` | EXCLUDED-AUTHORITY | A backup cannot recreate a valid approval or execution authority. |
| 0006 | `action_approval_events` | EXCLUDED-EVENT | Immutable approval history; not replayed. |
| 0007 | `github_installation_states` | DERIVED | Re-verify installation state from GitHub; do not restore as authenticated proof. |
| 0008 | `tasks` | PORTABLE-DISABLED | Restore as non-executing task records; remap project/agent links; validate dependencies. |
| 0008 | `task_dependencies` | PORTABLE | Rebuild after tasks; reject missing refs and cycles. |
| 0008 | `task_events` | EXCLUDED-EVENT | Historical operational events are not replayed. |
| 0008 | `task_runs` | DERIVED | Never restore active/runnable execution state; preserve only through a future read-only archive if required. |
| 0009 | `agent_profiles` | PORTABLE-DISABLED | Configuration only; no provider credentials or execution authority. |
| 0009 | `agent_assignments` | PORTABLE-DISABLED | Restore as proposed/unassigned; do not resume assignments. |
| 0009 | `agent_events` | EXCLUDED-EVENT | Append-only operational history. |
| 0010 | `knowledge_documents` | PORTABLE | Document content and metadata; validate content size and ownership. |
| 0010 | `knowledge_versions` | PORTABLE | Immutable versions; preserve version ordering and current-version consistency. |
| 0010 | `knowledge_events` | EXCLUDED-EVENT | Append-only history; not replayed. |
| 0011 | `task_run_events` | EXCLUDED-EVENT | Immutable run history; no run state is resumed. |
| 0012 | `orchestration_plans` | PORTABLE-DISABLED | Plan definitions only; restore in draft/blocked state and do not dispatch. |
| 0012 | `orchestration_plan_steps` | PORTABLE-DISABLED | Remap plan/task references; validate ordering and dependency graph. |
| 0012 | `orchestration_events` | EXCLUDED-EVENT | Append-only operational history. |
| 0013 | `monitoring_incidents` | DERIVED | Re-evaluate after restore; do not import as current active incident state. |
| 0013 | `monitoring_incident_events` | EXCLUDED-EVENT | Incident event history is not replayed. |
| 0014 | `analytics_snapshots` | DERIVED | Recompute from restored data; do not import stale metrics as current. |
| 0015 | `task_templates` | PORTABLE | Validate template schema and safe fields. |
| 0015 | `task_comments` | PORTABLE | Preserve as archived historical comments only; remap task references and never trigger notifications. |
| 0016 | `central_agent_profiles` | PORTABLE-DISABLED | Restore safe configuration only; execution/delegation disabled. |
| 0016 | `central_agent_intakes` | PORTABLE-DISABLED | Restore as inert records; no automatic task dispatch or external side effects. |
| 0016 | `central_agent_events` | EXCLUDED-EVENT | Append-only control-plane history. |
| 0017 | `ai_offices` | PORTABLE-DISABLED | Restore definitions only; keep external execution and dispatch disabled. |
| 0017 | `ai_office_memberships` | EXCLUDED-AUTHORITY | Do not restore membership/access authority; require fresh owner-controlled grants. |
| 0017 | `ai_office_resources` | PORTABLE-DISABLED | Restore links as unverified metadata; no provider calls. |
| 0017 | `ai_office_handoffs` | PORTABLE-DISABLED | Restore as inert historical/pending records; do not resume handoffs. |
| 0017 | `ai_office_events` | EXCLUDED-EVENT | Append-only history. |
| 0018 | `conversations` | PORTABLE | Conversation metadata only; mark restored archive; no notifications or automation. |
| 0018 | `conversation_participants` | EXCLUDED-AUTHORITY | Do not restore participant access grants; require reauthorization. |
| 0018 | `messages` | PORTABLE | Preserve as archived history only; remap sender references safely; no send/notify side effects. |
| 0018 | `conversation_events` | EXCLUDED-EVENT | Trigger-generated activity history is not replayed. |
| 0019 | `automation_workflows` | PORTABLE-DISABLED | Restore definitions as paused/draft; no activation. |
| 0019 | `automation_versions` | PORTABLE-DISABLED | Immutable definitions; validate hashes and version links; never execute during restore. |
| 0019 | `automation_triggers` | PORTABLE-DISABLED | Force `enabled=0`; do not import schedules as active. |
| 0019 | `automation_runs` | DERIVED | Do not restore executable run state. |
| 0019 | `automation_run_steps` | DERIVED | Do not restore executable steps. |
| 0019 | `automation_events` | EXCLUDED-EVENT | Append-only history. |
| 0020 | `ai_provider_policy` | PORTABLE-DISABLED | Force paid AI, model execution, and budget to disabled/zero defaults. |
| 0020 | `ai_provider_connections` | PORTABLE-DISABLED | Strip credential references; force execution disabled and connection unverified. |
| 0020 | `ai_provider_credentials` | EXCLUDED-SECRET | Never export ciphertext, IV, key version, or credential references. |
| 0020 | `ai_model_profiles` | PORTABLE-DISABLED | Restore metadata only; force execution off and status to draft/disabled. |
| 0020 | `ai_routing_profiles` | PORTABLE-DISABLED | Restore metadata only; disable routing execution; validate mapped model references. |
| 0020 | `ai_provider_events` | EXCLUDED-EVENT | Append-only provider history. |
| 0021 | `mcp_policy` | PORTABLE-DISABLED | Force external execution disabled and safe default policy. |
| 0021 | `mcp_servers` | PORTABLE-DISABLED | Treat endpoints as untrusted; disabled/unverified; no network requests. |
| 0021 | `mcp_server_credentials` | EXCLUDED-SECRET | Never export credential material or references. |
| 0021 | `mcp_tools` | PORTABLE-DISABLED | Metadata only; disabled and untrusted until separately reviewed. |
| 0021 | `mcp_events` | EXCLUDED-EVENT | Append-only MCP history. |
| 0022 | `admin_account_profiles` | PORTABLE | Profile display metadata only; identity must come from current auth session. |
| 0022 | `admin_preferences` | PORTABLE | Safe user preferences only. |
| 0022 | `admin_notification_preferences` | PORTABLE | Preference metadata only; no notification is emitted during restore. |
| 0022 | `admin_role_permissions` | EXCLUDED-AUTHORITY | System role/permission definitions are code-governed; never imported from backup. |
| 0022 | `admin_memberships` | EXCLUDED-AUTHORITY | Never restore membership or admin authority. |
| 0022 | `admin_audit_events` | EXCLUDED-EVENT | Append-only security/audit evidence. |
| 0023 | `api_rate_limit_buckets` | EXCLUDED-TRANSIENT | Ephemeral abuse-control state; never restored. |

## Dependency and restore-order groups

The following is a preliminary dependency order, not a substitute for reading the exact foreign-key and trigger definitions in each target migration:

1. **Root workspace data:** projects, shortcuts, safe resource inventory.
2. **Safe provider descriptors:** provider connections with credential references cleared; never provider credentials.
3. **Task definitions:** task templates, tasks, task dependencies, comments; tasks must remain inert.
4. **Knowledge:** documents, then immutable versions; validate current-version pointers.
5. **Workforce and orchestration definitions:** agent profiles, proposed/unassigned assignments, central-agent profiles/intakes, plans, then plan steps; no dispatch.
6. **AI Office definitions:** offices, resource links, inert handoff records; no memberships restored.
7. **Messenger archive:** conversations and archived messages; no participants/access grants restored.
8. **Automation definitions:** workflows, versions, disabled triggers; no runs/steps/events restored.
9. **AI provider metadata:** policy forced disabled, connections, models, routing profiles; no credentials or provider events.
10. **MCP metadata:** policy forced disabled, server and tool descriptors; no credentials or events.
11. **User preferences:** account profile display fields and preferences only; no admin memberships/permissions.
12. **Derived state:** no restore; rebuild analytics, monitoring, provider sync state, installation verification, and transient limits.

Actual implementation must calculate a topological insert plan from verified schema constraints, not rely solely on this human-readable sequence. If a table cannot be restored without violating immutable triggers, foreign keys, or append-only rules, it must remain excluded until a safe and tested adapter exists.

## Explicit unresolved schema questions

- Confirm all columns and foreign keys for migrations 0001–0023 before coding any insert adapter.
- Determine whether `task_runs` and other run records have non-secret user value as read-only archive exports; they must not become live runnable state.
- Define safe remapping for sender/actor IDs in archived Messenger messages without fabricating identities.
- Define whether AI Office membership and Messenger participants are represented as access authority; current policy excludes their restoration.
- Confirm whether task assignments can be represented safely as unassigned/proposed under existing CHECK constraints and triggers.
- Verify all JSON fields with domain-specific validators rather than accepting arbitrary valid JSON.
- Confirm statement and transaction limits for the deployed D1 environment before choosing atomic restore batch size.

## Implementation gate

No code may write data from a backup until:
- Every candidate table has a column-level allowlist and owner-scope query.
- All IDs and foreign keys have deterministic mapping rules.
- Every excluded table is tested to be absent from export payloads.
- All disabled-state transformations are enforced server-side, not merely in UI.
- Restore preview is read-only.
- Failure-injection tests prove zero committed rows on failed restore.
- A retry with the same idempotency key is proven not to duplicate records.
- The complete round-trip suite passes without provider, messaging, agent, automation, AI, or MCP side effects.


## Column-level security observations (verified migration definitions)

The following exact fields make these tables sensitive and must be handled server-side:

- `provider_credentials`: `ciphertext_b64`, `iv_b64`, `algorithm`, `key_version`; exclude the entire table.
- `ai_provider_credentials`: same encrypted credential fields; exclude the entire table.
- `mcp_server_credentials`: same encrypted credential fields; exclude the entire table.
- `ai_provider_connections.credential_ref`: strip and set null; do not preserve dangling references.
- `mcp_servers.granted_scopes_json`: do not restore as granted authority; reset to empty safe scopes and require re-consent/review.
- `mcp_servers.endpoint_url`: treat as untrusted data; no URL fetch, DNS lookup, health check, or tool discovery during restore.
- `mcp_tools.input_schema_json` and `output_schema_json`: validate as bounded JSON metadata only; keep tools disabled and do not invoke them.
- `action_approvals`: includes `requester_id`, `approver_id`, `status`, `consumed_at`, and `consumed_by`; exclude the table to prevent restoring execution authority.
- `admin_memberships`: includes `subject_id`, `role`, and `status`; exclude to prevent restoring account membership/role authority.
- `admin_role_permissions`: system role/permission mapping; exclude and keep governed by application migrations.
- `conversation_participants`: includes participant identity, role, status, and read state; do not restore as access grants. A future archived-message export must be separately designed so restored messages cannot be read by unauthorized participants.
- `ai_office_memberships`: includes `agent_id`, `membership_role`, and `status`; do not restore as active membership or authority.
- `automation_triggers`: the migration enforces `enabled = 0`; restore must preserve this guard and not attempt to activate schedules.
- `ai_provider_policy` and `mcp_policy`: their migrations enforce execution-disabled policy. Do not weaken or bypass these constraints to make an import succeed.
- `admin_audit_events`, `audit_events`, and all domain event tables have append-only triggers; exclude them from live restore rather than disabling triggers.

These observations were derived from the migration column declarations and trigger definitions. They do not yet constitute a complete column allowlist for every portable table; that remains a prerequisite for implementation.


## Source-verified column and relationship audit — migration tranche 0001–0010

This tranche was checked directly against the SQL definitions in migrations 0001–0004 and 0008–0010 on the repository main branch. It is a source audit, not a declaration that backup v2 restore is implemented.

### Candidate portable data and exact columns

- `projects` (0001–0002): `id, name, description, notes, icon, color, sort_order, kind, parent_id, status`. Do not import `owner_id`, `created_at`, or `updated_at` as authority/source timestamps; assign authenticated owner and new timestamps. Validate `parent_id` only against the imported project ID map; reject cycles and unsupported parent references. Preserve CHECK enums for kind/status and name length.
- `shortcuts` (0001, 0003): `id, project_id, title, url, category, description, favorite, sort_order, environment, provider`. Re-map `project_id`; do not import owner authority (there is no owner column). Validate URL scheme/length and environment enum; retain the database favorite 0/1 constraint. Assign new timestamps.
- `resource_inventory` (0004): candidate metadata columns `id, workspace_id, provider_key, resource_type, external_resource_id, display_name, description, canonical_url, environment, lifecycle, status, capabilities_json, metadata_json`. Re-map workspace and any connection only through a separately approved safe connection mapping. Treat URLs and JSON metadata as untrusted inert data; no network fetch or execution. Exclude `owner_id, connection_id` unless connection records are included in a separately reviewed allowlist, and exclude sync timestamps. Validate JSON shape, URL schemes, enums, string limits, and owner-consistent references.
- `tasks` (0008): candidate columns `id, workspace_id, title, description, priority, due_at, sort_order`. Re-map workspace; do not restore `assigned_agent_id` as authority. Reset status to a safe non-executing state (for example `inbox`) and assign fresh timestamps; exclude completion state/timestamps from imported authority. Validate title/description limits, priority enum, and due-date format.
- `agent_profiles` (0009): candidate inert profile metadata `id, display_name, role, description, agent_type, provider_key, model_key, capabilities_json`. Restore only as disabled/draft profiles with `status='draft'` and `operating_mode='manual_only'`; never restore active availability or execution permissions. Exclude owner and timestamps; do not resolve provider/model credentials.
- `knowledge_documents` (0010): candidate content columns `id, title, description, content, source_type, source_url, tags_json`. Restore in `draft` status, `current_version=1`; validate content/tag limits and URL scheme. Exclude owner and timestamps; do not fetch source URLs.

### Excluded tables and authority/event fields

- `provider_connections`: exclude from portable restore. In particular, `credential_ref` and `scopes_json` must not re-establish provider authorization; connections require fresh owner-authorized reconnection.
- `provider_sync_state`: exclude cursors, sync status, errors, and timestamps as transient operational state.
- `audit_events`: exclude; migration 0004 defines append-only update/delete guards.
- `task_dependencies`: do not restore until dependency-cycle detection and same-owner ID remapping are implemented and tested.
- `task_events` and `task_runs`: exclude event/run history and execution state; never restore queued/running runs.
- `agent_assignments` and `agent_events`: exclude assignment authority and append-only event history. Migration 0009 includes triggers that automatically mutate task assignment state and generate agent events; importing these rows directly would create unsafe side effects.
- `knowledge_versions` and `knowledge_events`: exclude from the initial portable allowlist. Versions/events have append-only guards and document-version consistency triggers; a future history-preserving import requires an explicit version-chain plan.

### Verified relationship and trigger constraints

- `shortcuts.project_id` references `projects.id` with cascade delete.
- `projects.parent_id` self-references `projects.id` with SET NULL; import must resolve parent IDs and reject cycles.
- `resource_inventory.workspace_id` references `projects.id`; `connection_id` references `provider_connections.id`. Migration 0004 has owner-match insert/update triggers for both.
- `provider_sync_state.connection_id` references `provider_connections.id` with cascade delete and has owner-match triggers.
- `tasks.workspace_id` references `projects.id` and has owner-match triggers.
- `task_dependencies` references both task endpoints and has same-owner insert/update triggers.
- `task_events.task_id` and `task_runs.task_id` reference tasks and have owner-match triggers; task events are append-only.
- `agent_assignments` references tasks and agent profiles; same-owner/available-agent triggers and assignment lifecycle constraints apply. Assignment triggers also mutate `tasks.assigned_agent_id` and append agent events.
- `agent_events` references agents/tasks/assignments and is append-only.
- `knowledge_versions.document_id` and `knowledge_events.document_id` reference knowledge documents with owner-match triggers; versions/events are append-only. Version inserts must match the document's current version.

**Audit boundary:** this tranche covers only migrations 0001–0004 and 0008–0010. Migrations 0005–0007 and 0011–0023 still require equivalent column, FK, CHECK, trigger, and owner-scope inspection. Do not implement database restore writes from this partial allowlist.


## Source-verified column and relationship audit — migration tranche 0005–0007 and 0011–0023

Inspected the migration SQL on `main` for credential, approval, GitHub callback state, task-run lifecycle, orchestration, monitoring, analytics, templates/comments, Central Agent, AI Offices, Messenger, automation, AI provider control plane, MCP, administration, and rate limiting.

### Explicitly excluded: credentials, authority, and transient execution state

- `provider_credentials` (0005): exclude the entire table, including `ciphertext_b64, iv_b64, algorithm, key_version`; credentials are encrypted using a Worker-only key. Never export or restore encrypted blobs.
- `action_approvals` and `action_approval_events` (0006): exclude all rows and approval authority/state. Approval identity, requester/approver, status, expiry, consumption and event history must never be replayed from a backup.
- `github_installation_states` (0007): exclude one-time `state_hash`, owner, expiry and consumed state.
- `task_run_events` (0011): exclude append-only execution history. `task_runs` remain excluded as execution/idempotency state.
- `monitoring_incidents` and `monitoring_incident_events` (0013): exclude operational incidents, acknowledgement/resolution state and event history; regenerate from live signals.
- `analytics_snapshots` (0014): exclude immutable derived metrics snapshots.
- `admin_memberships` and `admin_role_permissions` (0022): exclude all membership, role, subject and permission authority. Re-establish access through the live authenticated owner/admin process.
- `admin_audit_events` (0022): exclude append-only audit history.
- `api_rate_limit_buckets` (0023): exclude transient rate-limit counters/windows.
- `ai_provider_credentials` (0020): exclude the entire table, including encrypted credential material; reconnect providers separately.
- `mcp_server_credentials` (0021): exclude the entire table, including encrypted credential material.
- `mcp_policy`, `ai_provider_policy`, `ai_model_profiles`, `ai_routing_profiles`, and `mcp_tools`: do not restore execution authority or definitions in the initial allowlist. Their schema explicitly guards execution as disabled; preserve this fail-closed behavior. Any future import must force all execution flags off and require a separate owner configuration flow.

### Candidate portable data — only after implementation adds validation and safe-state transformation

- `task_templates` (0015): candidate columns `id, title, description, priority, due_offset_days`. Exclude `owner_id, created_from_task_id, created_at, updated_at`; reassign owner and timestamps. Validate priority and due-offset range. `created_from_task_id` is a task FK and should not be carried over.
- `central_agent_profiles` (0016): candidate `display_name` only. Set `operating_mode='manual_only'`; do not import system boundary/policy JSON as trusted policy. Owner-scoped singleton profile and timestamps are regenerated.
- `ai_offices` (0017): candidate descriptive fields `name, slug, description, responsibilities`; force `status='draft'` and `operating_mode='manual_only'`. Exclude owner, creator, IDs and timestamps; remap IDs. Do not restore office memberships, resources, handoffs, or events because they carry agent/resource membership and operational authority.
- `admin_account_profiles` (0022): candidate `organization_display_name, contact_label, timezone`, after strict length/timezone validation. Rebind owner and regenerate timestamps.
- `admin_preferences` (0022): candidate `theme, density, date_format, default_landing_view`, validated against the exact CHECK enums.
- `admin_notification_preferences` (0022): candidate four in-app boolean preferences, validated as 0/1. Do not import delivery endpoints or external notification credentials (none are represented by this table).

### Excluded until a separate data portability and privacy design exists

- `task_comments` (0015): exclude user-authored collaboration content from initial portable set; it references tasks and has append-only update/delete guards.
- `orchestration_plans`, `orchestration_plan_steps`, and `orchestration_events` (0012): exclude plans/steps/events from initial allowlist. Steps bind plans to task IDs; plan state transitions and draft-only step insertion must be preserved. A future implementation needs ID maps, dependency checks, and forced draft status.
- `conversations`, `conversation_participants`, `messages`, and `conversation_events` (0018): exclude from initial portable set due participant identity/access state and private message content. Messages and events are immutable/append-only; message triggers update conversation activity and generate events. Do not replay these triggers from imported history.
- `automation_workflows`, `automation_versions`, `automation_triggers`, `automation_runs`, `automation_run_steps`, and `automation_events` (0019): exclude from initial allowlist. Workflow definitions and step payloads are untrusted executable intent; triggers are guarded disabled and runs/steps represent execution state. A future safe import must strip all triggers, force draft/manual-only state, and independently validate every action against a reviewed allowlist.
- `ai_provider_connections`: exclude from initial allowlist; base URLs and credential references require a fresh owner-authorized connection flow. Provider events are append-only.
- `mcp_servers`, `mcp_tools`, and `mcp_events`: exclude from initial allowlist. Endpoints, tool schemas, scopes and risk labels are untrusted metadata; no DNS lookup, network request, discovery, credential restoration, or tool execution may occur during import. MCP execution remains disabled.

### Relationship and trigger constraints verified

- Migration 0005: provider credential rows are owner-bound to provider connections; deleting a credential clears its connection reference. This reinforces full-table exclusion.
- Migration 0006: approval events are generated by insert/status-update triggers and are append-only; approval state transitions are constrained. Never restore approval records.
- Migration 0007: GitHub installation state hash/owner/expiry/creation identity is immutable; consumed state is one-time callback state.
- Migration 0011: run events bind a task and run to the same owner; run identity is immutable and run statuses have constrained transitions; run events are append-only.
- Migration 0012: plan steps reference plans and tasks; insertion requires a draft plan and same-owner task. Steps are immutable; plan status transitions are constrained; plan events are append-only.
- Migration 0013: active incidents are unique per owner/issue; status transitions are constrained; incident events are same-owner and append-only.
- Migration 0014: analytics snapshots are immutable and append-only.
- Migration 0015: task comments reference tasks and enforce owner match; comments are append-only. Task templates may reference a source task and enforce owner consistency.
- Migration 0016: Central Agent profile mode is guarded; intake rows and events are owner-scoped; events are append-only.
- Migration 0017: office memberships/resources/handoffs are owner-scoped and constrained by lifecycle transitions. Handoff triggers generate events; office events are append-only.
- Migration 0018: conversation context, participants, messages and replies are owner-scoped. Messages cannot be updated/deleted; message triggers update activity and create events; conversation events are append-only.
- Migration 0019: workflow/version/trigger/run/step/event records have owner guards and state transitions. Workflow versions and run steps are immutable/append-only; trigger enabled state is guarded disabled.
- Migration 0020: AI provider policy and model/routing execution are guarded disabled; model/routing identity is immutable; provider connections enforce HTTPS base URLs without embedded credentials; fallback profiles must be same-owner; provider events are append-only.
- Migration 0021: MCP policy/tool/server execution is guarded disabled; server endpoints are HTTPS-only and immutable; credential/tool metadata is owner-bound; tool metadata is immutable; MCP events are append-only.
- Migration 0022: owner membership cannot be changed or deleted; role-permission definitions are immutable; admin audit events are append-only and require an active owner-scoped actor.
- Migration 0023: rate-limit buckets are transient and automatically cleaned after 24 hours.

**Audit conclusion:** this pass closes source inspection for migrations 0001–0023 at the table/relationship/trigger level, but it does not authorize a restore implementation. The allowlist remains intentionally conservative. Before writing restore code, validate every candidate column's exact SQL type, CHECK constraint, nullability, and runtime API shape; then add tests for remapped references, owner isolation, forced safe states, trigger side effects, size bounds, and atomic rollback. No DB writes are authorized by this documentation.


## Validator allowlist correction — strict v2 contract

The initial candidate analysis above is broader than the first implemented validator contract. The validator PR now deliberately accepts only these nine datasets:

1. `projects`
2. `shortcuts`
3. `tasks`
4. `agent_profiles`
5. `knowledge_documents`
6. `task_templates`
7. `admin_account_profiles`
8. `admin_preferences`
9. `admin_notification_preferences`

All other datasets are rejected, including resource inventory, provider connections, AI Offices, conversations/messages, orchestration, automation, AI provider configuration, MCP, approvals, memberships, monitoring, analytics and event/history tables. This is a conservative initial contract, not a claim that the excluded data is permanently non-portable.

The validator also applies exact per-dataset field allowlists, required-field checks, enum checks, scalar length/type checks, URL/timezone checks, and safe-state restrictions:
- Tasks must arrive with `status='inbox'`; assigned-agent identity is not accepted.
- Agent profiles must arrive with `status='draft'` and `operating_mode='manual_only'`.
- Knowledge documents must arrive with `status='draft'` and `current_version=1`; version history is excluded.
- Project parent references remain subject to future ID remapping and cycle validation before restore.
- Shortcut URLs are limited to HTTP/HTTPS and reject embedded URL credentials.
- Notification preferences are restricted to boolean 0/1 values; account timezone must be recognized by the runtime.
- Credential-like values are rejected in portable text, in addition to secret-like field names.

**Important implementation boundary:** the validator currently checks an envelope only. It does not transform records, generate new IDs, establish owner scope, query D1, or perform restore writes. Export generation, preview, relationship validation, safe transformation, atomic restore, rollback and end-to-end tests remain unimplemented. Do not treat a validator-pass as restore authorization.


## Source-verified v2 validator column contract (migration 0001–0022)

The initial validator field lists have now been checked against the actual table definitions and service-layer types for the nine allowlisted datasets. The validator intentionally excludes owner and timestamp columns and imports only inert application data.

| Dataset | SQL source | Accepted fields | Required fields | Restore constraints |
|---|---|---|---|---|
| `projects` | 0001, 0002 | id, name, description, notes, icon, color, sort_order, kind, parent_id, status | id, name | Unique IDs; parent IDs must resolve within export; no self-parent or cycles |
| `shortcuts` | 0001, 0003 | id, project_id, title, url, category, description, favorite, sort_order, environment, provider | id, project_id, title, url | Unique IDs; project reference must resolve; HTTP(S) only; no URL credentials |
| `tasks` | 0008 | id, workspace_id, title, description, priority, due_at, sort_order, status | id, title, status | Unique IDs; workspace reference must resolve; only inbox state accepted; assigned_agent_id and all run/event/dependency history excluded |
| `agent_profiles` | 0009 | id, display_name, role, description, agent_type, status, provider_key, model_key, capabilities_json, operating_mode | id, display_name, role, status, operating_mode | Unique IDs; draft/manual_only only; provider/model keys are inert metadata; bounded capability list; assignments/events excluded |
| `knowledge_documents` | 0010 | id, title, description, content, source_type, source_url, status, tags_json, current_version | id, title, content, status, current_version | Unique IDs; draft/version 1 only; HTTPS link URLs; bounded tags; all version/event history excluded |
| `task_templates` | 0015 | id, title, description, priority, due_offset_days | id, title, priority | Unique IDs; due offset null or 0–365; created_from_task_id excluded |
| `admin_account_profiles` | 0022 | organization_display_name, contact_label, timezone | all three | Owner primary key supplied only by authenticated restore target; valid IANA timezone |
| `admin_preferences` | 0022 | theme, density, date_format, default_landing_view | all four | Enumerated values only; owner primary key supplied by restore target |
| `admin_notification_preferences` | 0022 | in_app_tasks, in_app_approvals, in_app_security, in_app_automation | all four | Boolean integers 0/1 only; owner primary key supplied by restore target |

Further source checks:
- Projects add `kind`, `parent_id`, and `status` in migration 0002; shortcuts add `environment` and `provider` in migration 0003.
- Tasks include a nullable `workspace_id`, an assigned-agent pointer, and lifecycle fields. The validator deliberately does not accept assigned-agent pointers, timestamps, or execution state.
- Agent profile provider/model identifiers are not credentials and remain inert because imported profiles are forced to `draft` + `manual_only`; no agent assignment or execution records are portable.
- Knowledge document source URLs are HTTPS-only in the service layer; version rows and events are excluded.
- Administration profile/preference tables use `owner_id` as their primary key. The export never carries that authority key; a future restore must bind the authenticated destination owner rather than trust backup input.
- Relationship validation now rejects duplicate IDs, orphaned shortcut/project links, orphaned task/workspace links, self-parenting, and cyclic project hierarchies before a restore preview can be considered.

This is a source-code/schema contract audit, not a claim that restore code is complete. Before restore implementation, add tests against actual D1 column metadata and verify the destination schema version. Export generation, restore preview, new-ID mapping, transaction/rollback, and full round-trip tests remain outstanding.


## Migration 0024 — restore idempotency receipts

Migration `0024_backup_restore_receipts.sql` adds `backup_restore_receipts`, an owner-scoped operational table containing only:
- A receipt ID.
- Destination owner ID.
- A bounded idempotency key.
- The canonical SHA-256 fingerprint of the source backup.
- A JSON result summary containing counts only.
- Creation timestamp.

The receipt table is **not part of the portable dataset allowlist**. It is never exported, imported, or copied between owners. Its purpose is to make a future explicitly approved restore retry-safe. The migration must be applied separately before any restore engine can run; this PR does not apply it to staging or production.
