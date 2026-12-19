# P12 — Canonical Contract Specifications (C-001–C-035)

**Status:** Reviewed target-state contract specification; frozen semantics for Baseline v1.0 pending owner approval. OpenCode wire schemas remain pin-gated (see `P2_OPENCODE_VERSION_PIN_AND_CONFORMANCE_PLAN.md`).  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Rule:** This document specifies canonical semantics, required fields, invariants, errors and tests. It does not assert undocumented OpenCode route paths or payloads. Those must be extracted from the exact pinned release before implementation.

## 1. Common conventions

### 1.1 Envelope and identifiers
All internal contracts use opaque UUIDv7/ULID-style IDs stored as text; timestamps are UTC epoch milliseconds; optimistic concurrency uses `version` integers. Public API envelopes are:

```text
RequestEnvelope  { request_id, idempotency_key?, owner_scope, client_version, contract_version, payload }
ResponseEnvelope { request_id, status: ok|accepted|pending_approval|degraded|blocked|error, data?, error?, version, correlation_id }
ErrorEnvelope    { code, category, message_safe, retryable, details_ref?, correlation_id }
```

No response or error may include stack traces, secrets, raw provider credentials, authorization headers or private payload echoes. Unknown privileged fields are rejected; unknown non-privileged extension fields are ignored only where the specific contract says so.

### 1.2 Canonical enums

- **DataClass:** `D0_PUBLIC | D1_INTERNAL | D2_PERSONAL | D3_CONFIDENTIAL | D4_SECRET`
- **ExecutionStatus:** `queued | planning | awaiting_approval | ready | running | paused | verifying | completed | partial | failed | blocked | cancelled | expired | unknown_outcome`
- **ProviderStatus:** `candidate | qualifying | eligible | degraded | quota_exhausted | suspended | disqualified | retired`
- **ApprovalState:** `requested | pending | approved | denied | expired | revoked | consumed`
- **ToolState:** `proposed | policy_checked | awaiting_approval | authorized | executing | succeeded | failed | cancelled | quarantined`
- **MemoryState:** `proposed | filtered | quarantined | accepted | indexed | stale | corrected | deleted | backup_expiring | purged`
- **ErrorCategory:** `AUTH | AUTHZ | VALIDATION | POLICY | APPROVAL | COST | QUOTA | PROVIDER | RATE_LIMIT | CONFLICT | NOT_FOUND | DEPENDENCY | TIMEOUT | CANCELLED | STORAGE | MIGRATION | INTEGRITY | UNSUPPORTED | DEGRADED | INTERNAL`

### 1.3 Cross-cutting invariants
1. Authentication/authorization resolves on the server; client-supplied role/owner claims are never trusted.
2. Every mutating request accepts an idempotency key where retry can occur; duplicate requests return the original result, not duplicate side effects.
3. Every privileged side effect requires policy authorization and, where the risk tier requires, exact owner approval bound per C-012/C-031.
4. D4 secrets never appear in any canonical payload, event, log, memory, index, audit or evidence record.
5. External egress obeys C-023; unknown classification and D2/D3 without exact task approval are denied.
6. Durable state is authoritative; events are projections with snapshots capable of full reconciliation.
7. Errors fail closed; ambiguous outcomes are `unknown_outcome`, never `completed`.
8. Contract version changes follow compatibility/deprecation policy and require contract tests.

## 2. Contract specifications

### C-001 — Client/server version and capability
- **Fields:** `client_package`, `client_version`, `client_build`, `channel`, `server_version`, `plugin_version?`, `api_schema_digest`, `contract_versions[]`, `capabilities[]`, `compatibility_range`, `pinned_release_ref`, `checked_at`.
- **Semantics:** Handshake compares exact pinned client/server/plugin/schema and advertises capabilities. Unsupported/incompatible combinations fail before task admission with `UNSUPPORTED` and safe remediation text.
- **Boundary:** Exact values are blocked on owner device capture; compatibility semantics are frozen.
- **Tests:** Compatible handshake; adjacent incompatible version; missing/unknown schema digest; capability mismatch; no secret leakage.

### C-002 — Pairing and authentication
- **Fields:** `pairing_session_id`, `server_identity`, `client_identity`, `single_use_code_ref`, `issued_at`, `expires_at`, `redeemed_at`, `session_token_ref`, `device_id`, `revoked_at`.
- **Semantics:** Pairing code/credential is high-entropy, single-use, short-lived, rate-limited, bound to intended client/server, invalidated after redemption/failure threshold. Session tokens stored hashed/reference-only, rotated/revoked, never logged or placed in URLs.
- **Transport:** TLS required for non-loopback; loopback development exception never carries into production.
- **Tests:** Pair/redeem; replay/expiry/brute-force; revocation; token redaction; header/cookie/origin abuse.

### C-003 — Owner identity and authorization
- **Fields:** `principal_id`, `principal_kind(owner|service|worker|tool|adapter)`, `owner_scope`, `roles[]`, `capabilities[]`, `resource_scope`, `policy_version`, `expires_at?`, `status`.
- **Semantics:** Roles and effective capabilities derived server-side from authenticated identity. Worker/tool/service identities are short-lived, task-scoped, least privilege, no ambient owner authority. Deny by default on unknown principal/policy.
- **Tests:** Role isolation, forged principal/role, privilege escalation, cross-project access, stale/revoked policy.

### C-004 — OpenCode session lifecycle
- **Semantics:** Session list/create/get/update/archive/unarchive/fork/move/delete and project filters map to durable local records; OpenCode session IDs are never used as IOAIS task IDs. Unknown experimental operations are feature-gated.
- **Fields (internal projection):** `opencode_session_id`, `owner_scope`, `project_id?`, `parent_session_id?`, `native_state`, `archive_state`, `created_at`, `updated_at`, `last_reconciled_at`, `native_version`.
- **Invariants:** Ownership enforced on every read/write; fork creates a new local mapping and never shares mutable task state; delete/archive semantics documented and never silently delete audit/evidence required by policy.
- **Tests:** Lifecycle round-trip against pinned schema; pagination; restart; cross-owner denial; fork isolation.

### C-005 — Message and transcript
- **Fields:** `opencode_message_id`, `session_id`, `role`, `order_key`, `timestamp`, `parts[]`, `parent_message_id?`, `native_version`, `content_ref` or bounded safe inline content.
- **Parts:** typed part records; unknown part types preserved/quarantined per pinned schema rather than rendered as trusted instruction; tool parts reference tool invocation IDs; large/binary content uses C-018 references.
- **Invariants:** stable ordering, pagination without duplicates/omissions, redaction before persistence/export, untrusted content never becomes system instruction.
- **Tests:** Round-trip with pinned app; large transcript paging; duplicate/out-of-order message; unknown part; redaction; tool-part linkage.

### C-006 — Session ↔ task/run mapping
- **Fields:** `mapping_id`, `opencode_session_id`, `opencode_message_id?`, `task_id`, `run_id?`, `attempt_id?`, `mapping_version`, `state`, `idempotency_key`, `created_at`, `reconciled_at`.
- **Semantics:** One admitted user turn maps deterministically to at most one logical task creation under idempotency; forks create distinct mappings; orphan mappings are detectable and reconciled; deleting/archiving a client session does not corrupt task lineage.
- **Invariants:** Unique active mapping per `(session_id, message_id, idempotency_key)`; transactional with task admission and outbox event; no identity collision.
- **Tests:** Duplicate submit; crash between mapping/task write; fork; archive/delete; orphan reconciliation.

### C-007 — Prompt/command admission
- **Fields:** `submission_id`, `idempotency_key`, `session_id`, `message`, `attachments[]?`, `agent_ref?`, `model_ref?`, `command?`, `data_class`, `requested_scope`, `client_version`.
- **Semantics:** Validates schema/limits/version/capability; persists admission receipt (`accepted`) separately from completion. Queue full returns `blocked`/`degraded` or accepted queued work per policy; never implies model ran. Commands are allowlisted and versioned; unknown commands rejected.
- **Invariants:** Duplicate submission cannot create duplicate tasks/side effects; malformed/over-limit input rejected before admission; backpressure truthful.
- **Tests:** Duplicate/retry; malformed/oversize; queue full; unknown command; attachment reference failure; accepted≠completed.

### C-008 — Task/DAG lifecycle
- **Fields:** `task_id`, `graph_id`, `graph_version`, `node_id`, `parent_node_id?`, `dependencies[]`, `acceptance_criteria`, `status`, `attempt_no`, `lease_id?`, `fencing_epoch`, `checkpoint_ref?`, `budget_ref`, `result_ref?`, `error_class?`, `created_at`, `updated_at`.
- **Semantics:** Immutable DAG versions; acyclic validation; transitions guarded by actor/lease/evidence; pause/resume/cancel/replan versioned; retry bounded; terminal state requires deterministic completion check or explicit partial/failed/blocked/cancelled/unknown outcome.
- **Invariants:** No model self-completion; stale lease cannot transition/commit; unknown outcomes never become success; all transitions audited.
- **Tests:** State-machine positive/negative; cycle; stale fencing; crash/resume; cancellation race; max retries/dead-letter; partial/unknown.

### C-009 — Event/SSE stream
- **Fields (envelope):** `event_id`, `event_type`, `schema_version`, `sequence?`, `session_id?`, `task_id?`, `emitted_at`, `cursor?`, `payload`, `redaction_level`.
- **Semantics:** Best-effort projection; no exactly-once or global ordering assumption. Events authenticated, bounded buffers, heartbeat, overflow signals a resync requirement. Event catalog derived from pinned OpenCode release plus internal projection events.
- **Invariants:** Sensitive D4 never present; data minimized; client projection never treated as durable truth; gap/overflow triggers C-010.
- **Tests:** Disconnect/reconnect; duplicate/out-of-order; slow consumer overflow; auth failure; redaction; catalog conformance.

### C-010 — Snapshot/resynchronization
- **Fields:** `snapshot_id`, `resource_type`, `resource_id`, `version`, `cursor`, `captured_at`, `complete`, `items[]`, `next_page?`.
- **Semantics:** REST/durable snapshots are authoritative. Client reconciles by version/cursor/idempotent IDs, repairs missed/duplicate events, and never duplicates approval/tool side effects. Snapshot paging consistent with concurrent updates (version/token).
- **Tests:** Event loss followed by snapshot convergence; concurrent mutation; pagination overlap; stale cursor; session restart.

### C-011 — Tool invocation and result
- **Fields:** `tool_id`, `tool_version`, `invocation_id`, `task_id`, `worker_id`, `arguments`, `arguments_hash`, `permissions[]`, `risk_class`, `approval_id?`, `status`, `progress?`, `output_ref?`, `output_summary?`, `error?`, `started_at`, `finished_at`.
- **Semantics:** Manifest-validated arguments; policy check before authorization; execution only via permission broker/sandbox; progress ≠ success; cancellation acknowledged separately from process stopped; output bounded and treated as untrusted.
- **Tests:** Schema/version mismatch; unauthorized call; tampering/replay; cancellation; output overflow; sandbox escape/egress denial.

### C-012 — Permission and approval
- **Fields:** `approval_id`, `task_id`, `action`, `tool_id/version`, `target`, `normalized_arguments_hash`, `readable_preview`, `data_class`, `egress_destination?`, `environment`, `risk`, `side_effects`, `rollback_plan`, `requested_by`, `approver_principal`, `policy_version`, `expires_at`, `nonce`, `state`, `decided_at?`, `consumed_at?`.
- **Semantics:** Native OpenCode permission UI is presentation only; IOAIS ledger is authoritative. Owner approval binds exact request; material change invalidates; one-time consumption atomic; TOCTOU policy/target revalidation immediately before execution; separation of duties blocks self-approval.
- **Tests:** Approve/deny path; argument mutation/expiry/replay; stale policy/target; self-approval; concurrent consume; revocation; native UI conformance (pin-gated).

### C-013 — Forms and owner questions
- **Fields:** `form_id`, `task_id`, `schema`, `questions[]`, `state(open|answered|expired|cancelled)`, `response?`, `responder_principal`, `expires_at`, `answered_at`.
- **Semantics:** Only owner or authorized service may answer where policy allows; responses schema-validated; expiry/cancel durable; reconnect returns current state. Form content cannot grant permissions beyond policy.
- **Tests:** Valid/invalid response; unauthorized responder; expiry; cancel; reconnect; duplicate answer.

### C-014 — Agent/model/provider catalog
- **Fields (catalog item):** `catalog_id`, `kind(profile|model|provider)`, `version`, `display_name`, `capabilities[]`, `limits`, `data_class_max`, `eligibility_status`, `qualification_ref?`, `visibility`, `source`, `updated_at`.
- **Semantics:** OpenCode-facing catalog projection is curated; 1,000+ logical profiles need not all be exposed as native agents. Unavailable/ineligible models are shown as unavailable/omitted truthfully; never advertise paid/unsupported entitlement.
- **Tests:** Catalog consistency vs registry; 1k profile page/search; capability mismatch; stale/suspended provider hidden/blocked; no secret metadata.

### C-015 — Model gateway request/response
- **Request fields:** `gateway_request_id`, `task_id`, `capability_request`, `messages/context_refs`, `data_class`, `required_modalities[]`, `structured_output_schema?`, `tool_allowlist[]?`, `budget`, `timeout_ms`, `cancellation_token`, `privacy_policy_version`.
- **Response fields:** `provider_id`, `model_id`, `adapter_version`, `status(completed|partial|error|cancelled|blocked)`, `output`, `tool_calls[]?`, `usage{tokens,latency_ms,cost_must_be_zero}`, `finish_reason`, `normalized_error?`, `provenance`.
- **Semantics:** Provider-neutral normalization for streaming, errors, tool calls, structured output, cancellation and usage; malformed/expensive output bounded; provider credentials never included; inference output untrusted.
- **Tests:** Adapter conformance mocks; streaming interruption; tool-call malformed; structured-output validation; cancellation; timeout; paid/cost field rejection.

### C-016 — Provider eligibility and quota ledger
- **Fields:** `provider_id`, `model_id`, `qualification_id`, `checked_at`, `expires_at`, `free_status(verified_free_no_card)`, `billing_prohibited=true`, `terms_digest`, `regions[]`, `data_classes[]`, `capabilities[]`, `quota_window`, `limit`, `reserved`, `used`, `remaining`, `reset_at`, `safety_reserve`, `cooldown_until`, `status`.
- **Semantics:** Hard filters before ranking: $0/no-card/no-billing, terms/region, data class/privacy, capability, quota. Reservation atomic across concurrent tasks; commit/release based on actual usage; stale qualification blocks routing; no cross-account rotation/evasion; no paid fallback.
- **Tests:** Eligibility matrix; concurrent quota race; oversubscription prevention; reset; stale/terms change; paid/card/billing negative; account-rotation rejection.

### C-017 — Attachment upload and media
- **Fields:** `upload_id`, `session_id?`, `owner_scope`, `filename_safe`, `declared_mime`, `detected_mime`, `size_bytes`, `content_sha256`, `classification`, `validation_state`, `quarantine_reason?`, `blob_ref`, `expires_at`.
- **Semantics:** Content-based validation (magic/parse/size/hash), not filename/MIME trust; no executable/unsupported formats unless later qualified; embedded instructions treated as untrusted data; staged as private until validated; exact attachment size caps measured and config-driven.
- **Tests:** MIME spoof; malformed/archive bomb; exact size boundary; duplicate hash; truncated upload; embedded prompt injection; unauthorized session attach; egress restriction.

### C-018 — Blob/artifact retrieval
- **Fields:** `blob_id`, `owner_scope`, `scope_refs[]`, `content_sha256`, `size`, `content_type`, `storage_ref`, `access_grant?`, `expires_at`, `deleted_at`, `derivative_of?`.
- **Semantics:** Private-by-default, scoped authorization, short-lived signed/mediated retrieval, range/stream support, no directory traversal, content-disposition safe; deletion cascades to derivatives/grants.
- **Tests:** Unauthorized/expired grant; range; traversal; deleted blob; derivative lineage; secret scan.

### C-019 — Terminal/PTY
- **Fields (if later approved):** `pty_session_id`, `task_id`, `ticket_ref`, `expires_at`, `scope`, `isolation_profile`, `output_limit`, `state`, `terminated_at`.
- **Status:** **DISABLED/BLOCKED pending explicit owner scope decision (OD-006).** No route/handler may execute terminal commands by default; interface defined so disabled state is testable.
- **Tests:** Default-disabled proof; once approved: ticket replay/expiry, process escape, kill/reconnect, resource limits.

### C-020 — MCP discovery and execution
- **Fields:** `server_id`, `name`, `version`, `source/provenance`, `trust`, `transport`, `allowed_tools/resources`, `credential_ref?`, `enablement_state(disabled_by_default)`, `owner_approval_ref?`, `last_reviewed_at`.
- **Semantics:** Registry/discovery metadata inspectable; execution disabled by default; enabling requires separate explicit owner approval bound to server/version/tools/data scope/network destinations; credentials isolated per server; one server cannot inherit another's authority.
- **Tests:** Default-disabled proof; cross-server isolation; approval binding; revocation; stale approval; credential redaction.

### C-021 — Memory record and retrieval
- **Fields:** `memory_id`, `memory_type`, `schema_version`, `owner_scope`, `project_id?`, `session_id?`, `task_id?`, `content_ref/content`, `source`, `source_hash`, `captured_at`, `trust_status`, `confidence?`, `provenance_chain[]`, `sensitivity`, `retention_policy_ref`, `expires_at?`, `state`, `tombstone?`, `index_refs[]`, `verification_evidence?`.
- **Semantics:** Provenance mandatory; secrets/D4 rejected; domain boundaries (preference/episodic/semantic/procedural/project/task/research/derived); retrieval policy-filtered by owner/project/session/sensitivity/trust/freshness; conflict/stale/poison quarantine; owner inspect/correct/export/delete; events/audit minimized.
- **Tests:** Boundary isolation; missing provenance; secret rejection; poisoning/conflict; correction/supersede; deletion cascade; restore replay; retrieval ranking baseline.

### C-022 — Knowledge ingestion
- **Fields:** `source_id`, `origin`, `title?`, `author_org?`, `license/usage`, `captured_at`, `content_hash`, `format`, `language?`, `freshness_claimed?`, `trust`, `extraction_chain[]`, `classification`, `state(ingested|quarantined|stale|failed)`, `chunks[]`.
- **Semantics:** Unsupported/unsafe format or unclear usage rights quarantined/rejected; extracted text inherits classification; prompt-injection content never executes; source updates create new version/hash and mark stale dependents.
- **Tests:** License/unsafe format reject; injection fixture inert; hash change/staleness; reindex/delete; large source bounds.

### C-023 — Data classification and egress
- **Fields:** `classification`, `source_classes[]`, `destination_kind`, `destination_id`, `provider_qualification_ref?`, `task_approval_ref?`, `policy_version`, `decision(allow|deny)`, `reason_code`, `minimized_payload_hash`, `decided_at`.
- **Semantics:** Hard external egress decision before any provider/tool/network call. D0/D1 allow only with current matching qualification; D2/D3 deny unless exact task-level approval exists for that destination/scope; D4 always deny; unknown deny. Transformations/redaction applied before dispatch and logged metadata-only.
- **Tests:** Full D0–D4 matrix; unknown class; expired qualification; wrong destination/scope; task approval expiry/reuse; secret canary; minimized payload check.

### C-024 — Relational persistence
- **Specification:** Canonical schema in `P12_PHYSICAL_DATA_MODEL_MIGRATION_AND_RETENTION_SPEC.md`. Required properties: opaque IDs, FK/unique/check constraints, owner scoping, schema version, transaction boundaries for task/lease/approval/quota/outbox, UTC timestamps, append-only audit/evidence, rebuildable indexes, no secrets in general tables.
- **Tests:** Constraint/invariant tests; transaction rollback; concurrency; owner isolation; integrity check; rebuild indexes; backup consistency.

### C-025 — Migration and compatibility
- **Fields:** `migration_id/version`, `name`, `checksum`, `from_version`, `to_version`, `preconditions`, `sql/artifact_ref`, `applied_at`, `result`, `approval_ref?`, `irreversible?`, `forward_fix_ref?`.
- **Semantics:** Ordered immutable migrations; checksum mismatch halts; no automatic production migration; backup/precondition gate; test from empty and every supported prior version; interrupted migration recoverable; irreversible changes require explicit approval and forward-fix/rollback plan.
- **Tests:** Empty->latest; prior->latest; duplicate/mismatched checksum; interruption; rollback/forward-fix rehearsal; preconditions.

### C-026 — Audit and evidence envelope
- **Fields:** `evidence_id` or `audit_seq`, `requirement_ids[]?`, `test_case_ids[]?`, `actor`, `action`, `target_ref`, `decision`, `policy_version`, `occurred_at`, `correlation_ids{}`, `artifact_uri?`, `artifact_sha256?`, `environment`, `code_commit`, `versions{}`, `result`, `reviewer?`, `limitations?`, `prev_hash`, `hash`, `signature?`.
- **Semantics:** Append-only/tamper-evident audit chain; evidence records claim provenance with digest/version/environment; minimal payload, hashes/opaque refs for private data; secret-redacted; gaps/tamper fail closed for high-risk actions; only actual executed runs generate pass evidence.
- **Tests:** Tamper/omission/replay detection; secret canary; reviewer/provenance completeness; evidence schema validation; corrupted artifact digest rejection.

### C-027 — Backup, restore and export
- **Fields:** `backup_id`, `generation`, `included_components[]`, `schema_version`, `consistent_snapshot_ref`, `encryption_metadata_ref`, `integrity_manifest_sha256`, `created_at`, `expires_at?`, `deletion_ledger_watermark`, `restore_target`, `restore_verification`, `approval_ref`.
- **Semantics:** Consistent encrypted backup set with integrity manifest and ledger watermark. Restore always to isolated/quarantine target; verify integrity/migrations/access; replay deletion ledger before serving; missing/corrupt ledger => restricted/unservable. Never overwrite live data without explicit approval and current backup. Export uses portable schema and sanitization.
- **Tests:** Backup/verify; corrupt/incomplete negative; restore isolated; deletion replay; missing ledger; no-overwrite; export/delete.

### C-028 — Configuration and secrets
- **Config fields:** `config_id`, `version`, `schema_version`, `values` (non-secret only), `updated_by`, `updated_at`, `change_reason`, `previous_version`.
- **Secret ref fields:** `secret_ref_id`, `purpose`, `provider_id?`, `scope`, `created_at`, `rotated_at?`, `expires_at?`, `state`. Secret value never returned after write and never logged.
- **Semantics:** Risky config change requires approval, versioned history and rollback; secret injection only to narrow adapter at runtime; no secret values in DB general tables/docs/prompts/memory/backups unencrypted; rotation/revocation supported.
- **Tests:** Config version conflict/rollback; unauthorized change; secret canary across all outputs; rotation; revoked secret fails closed.

### C-029 — Health, metrics and diagnostics
- **Fields (health):** `status(ok|degraded|starting|unhealthy)`, `components[]`, `degraded_reasons[]`, `checked_at`, `version`. Public/minimal fields only; detailed diagnostics require owner auth and redaction.
- **Metrics fields:** `metric_name`, `labels_safe`, `value`, `unit`, `timestamp`, bounded cardinality.
- **Semantics:** Readiness/liveness truthful under sleep/network/provider/storage failures; no sensitive internals; alert thresholds configurable; queue/worker/quota/task status accurate.
- **Tests:** Outage classification; secret/PII redaction; metric cardinality; authz; degraded status mapping; diagnostic accuracy.

### C-030 — Release and deployment evidence
- **Fields:** `release_id`, `artifact_digest`, `source_commit`, `dependency_inventory/SBOM_ref`, `test_evidence_ids[]`, `security_review_ref`, `environment`, `owner_approval_ref`, `migration_state`, `rollback_plan_ref`, `deployed_at`, `post_deploy_verification_ref`, `outcome`.
- **Semantics:** Immutable artifact identity; promotion only of exact verified artifact; every gate/approval recorded; blocked/failed status honest; deployment verification and rollback.
- **Tests:** Artifact digest match/mismatch; missing gate/approval; rollback rehearsal; post-deploy failure; blocked reporting.

### C-031 — Owner approvals and change authorization
- **Fields:** `authorization_id`, `action`, `target_environment/resource`, `impact`, `reversibility`, `evidence_refs[]`, `scope`, `expires_at`, `explicit_owner_confirmation`, `used_at`, `policy_version`, `nonce`.
- **Semantics:** Separate approvals for staging writes, production deploy, merge, provider connection, credential/secret change, original-session recovery, external MCP, etc. Prior or vague approval never inferred; one action/scope per authorization where required; expiry/reuse blocked.
- **Tests:** Vague/expired/reused/overbroad approval rejection; separate-gate checks; audit record.

### C-032 — Notification and background task status
- **Fields:** `notification_id?`, `task_id`, `session_id`, `status_snapshot`, `minimized_summary`, `channel(in_app|external?)`, `destination_ref?`, `consent_ref?`, `delivered_at?`, `retry_count`.
- **Semantics:** In-app status baseline; external notifications disabled unless owner approves channel/privacy; no sensitive detail in notification payload; retries bounded; opt-out/revoke.
- **Tests:** Status accuracy; background/foreground; external-disabled default; privacy redaction; retry/expiry.

### C-033 — Error and degraded-mode taxonomy
- **Fields:** `error_code`, `category`, `retryable`, `safe_message`, `state_effect`, `degraded_mode`, `owner_action?`, `correlation_id`.
- **Semantics:** Stable mapping across bridge/control plane/gateway/client. Distinguish cancelled vs stopped, accepted vs completed, failed vs partial vs blocked vs unknown_outcome. Never map provider unavailable to success; never leak internals.
- **Tests:** Fault injection for every category; client status mapping on pinned build; retry policy alignment; no secret leak.

### C-034 — Resource and quota budgets
- **Fields:** `budget_id`, `scope(global|task|worker|provider|project)`, `limits{cpu_ms,mem_bytes,wall_ms,tokens_in,tokens_out,model_calls,retries,tool_calls,egress_bytes,storage_bytes}`, `used`, `reservation`, `reset_at`, `hard_limit=true`.
- **Semantics:** Admission control enforces hard global/provider/task ceilings; per-task budgets stop/queue/degrade predictably; safety reserve for owner control/recovery; measured values selected per deployment profile; no unbounded delegation or retry loops.
- **Tests:** Ceiling enforcement under parallel admission; reservation/refund; exhaustion behavior; recursion/depth cap; measured load profile.

### C-035 — Deletion and retention propagation
- **Fields:** `deletion_id`, `target_refs[]`, `scope`, `requester_principal`, `approved_by?`, `policy_version`, `state(pending|access_revoked|active_stores_purged|backup_expiring|completed|blocked|failed)`, `tombstone_ref`, `lineage_targets[]`, `backup_watermarks[]`, `completed_at?`.
- **Semantics:** Deterministic workflow per P12 data dictionary: revoke access immediately, purge originals/derivatives/indexes/caches/exports, record metadata-only evidence, mark backup expiry, replay deletion ledger on restore. Retention registry per domain; no indefinite default; legal/operational holds disclosed.
- **Tests:** Cascade active stores/index/cache; backup restore replay; legal hold path; partial failure/retry; unauthorized delete; evidence contains no deleted content.

## 3. Contract-to-requirement review rule

All 90 requirements were reviewed against C-001–C-035 in `P12_REQUIREMENT_CONTRACT_TRACEABILITY_REVIEWED.md`. Any new contract discovered during pinned-schema extraction must be added as C-036+ with rationale, owner, tests and mapping; it may not replace or weaken an existing frozen contract.
