# P12 — Logical Data Dictionary and Data Lifecycle Matrix

**Status:** Storage-neutral target-state design; not a finalized SQL schema or migration specification.  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Sources:** P4 workforce/orchestration, P5 memory/knowledge, P8 security/privacy, P9 infrastructure/data, P10 testing, P12 contract inventory.  
**Non-goal:** Selecting a database, object store, hosting provider, encryption product or retention duration before evidence and owner decisions.

## 1. Design rules

1. The authoritative relational store owns durable workflow state. Queues, caches and indexes are projections/rebuildable unless explicitly classified otherwise.
2. OpenCode session/message identifiers are distinct from IOAIS task/run/attempt/worker identifiers.
3. Every durable record has a stable ID, schema version, timestamps, owner scope and applicable data classification.
4. Every cross-boundary read/write is authorized at the server boundary; client-supplied owner IDs or roles are never trusted as authority.
5. Sensitive content and secrets are not copied into logs, metrics, audit payloads, memory indexes, embeddings, summaries or provider prompts.
6. Derived data inherits the highest relevant source classification unless a documented, reviewable declassification process applies.
7. Canonical records and provenance are authoritative; FTS/vector indexes and caches are rebuildable.
8. Deletion is a lifecycle, not a single-row operation: originals, derivatives, indexes, caches, replicas, exports and backups are covered.
9. Tombstones retain only the minimum metadata required to prevent resurrection and preserve necessary audit integrity; they must not retain deleted content.
10. Retention durations, residency and encryption-key custody remain explicit owner/provider/topology decisions, not invented defaults.

## 2. Canonical logical entity dictionary

| Domain | Entity | Minimum logical attributes | Relationships / invariants | Sensitivity / handling |
|---|---|---|---|---|
| Identity | Owner principal | principal_id, status, auth reference, created_at | Single human owner; authority resolved server-side | D2 or higher metadata; no raw credentials |
| Identity | Device/client registration | device_id, owner_scope, client build, pairing status, last_seen, revoked_at | One owner may use approved devices; revoke independently | D2; avoid logging full addresses/tokens |
| Identity | Service/worker principal | principal_id, kind, profile_id, instance_id, scope, expiry, status | Short-lived and least-privilege; never inherits owner authority | D1–D3 metadata; no ambient secrets |
| Governance | Role/capability grant | grant_id, principal, capability, resource scope, policy_version, expiry, status | Grants are explicit and revocable; policy engine authoritative | D1–D3 |
| Governance | Policy version | policy_id, version, rules digest, effective_at, supersedes | Immutable version reference for decisions; no model-editable security policy | D1; rule content may be internal |
| Client | Project reference | project_id, owner_scope, opaque path/repo reference, status | No path or repo access without project policy | D2/D3 |
| Client | OpenCode session | opencode_session_id, project reference, parent reference, status, timestamps, metadata reference | Native client identity; not an IOAIS task | D2 |
| Client | OpenCode message | opencode_message_id, session_id, role/type, order key, timestamp, content reference, status | Stable order and pagination; content separately classified | D2–D4 |
| Client | Message part | part_id, message_id, type, payload/blob reference, sequence | Unknown types safely handled; binary payload not embedded in metadata | Inherits source class |
| Bridge | Session-task mapping | mapping_id, opencode_session_id, ioais_task_id, mapping version, state, idempotency reference | Unique mapping rules; transactional reconciliation; no ID conflation | D1/D2 |
| Execution | Task graph | graph_id, owner_scope, version, objective reference, acceptance criteria reference, status | DAG version immutable; replanning creates new version | D1–D3 |
| Execution | Task node | node_id, graph_id, parent_id, idempotency_key, scope, budget, deadline, state, lease generation, checkpoint reference | No cycle; dependency acceptance required; deterministic completion | D1–D3; inputs inherit classification |
| Execution | Run/attempt | run_id, task/node_id, attempt number, worker reference, start/end, outcome, reason | Unique attempt lineage; no duplicate side effects | D1–D3 |
| Execution | Queue item | queue_item_id, node_id, priority class, enqueue time, availability, status | Durable or rebuildable only if authoritative state remains elsewhere | D1/D2 |
| Execution | Lease | lease_id, resource/node, worker_id, expiry, fencing generation, heartbeat | Atomic issue/renew; monotonic fencing; stale owner cannot commit | D1 |
| Execution | Checkpoint | checkpoint_id, node/run, schema version, content digest/reference, accepted status, created_at | Resume only from verified compatible checkpoint | Inherits task classification |
| Workforce | Agent profile | profile_id, version, role, capability set, prompt/tool references, qualification, lifecycle | 1,000+ profiles are definitions, not concurrent processes | D1/D2 |
| Workforce | Worker instance | instance_id, profile version, principal, task assignment, resource budget, runtime state | Ephemeral, bounded and independently revocable | D1–D3 |
| Governance | Approval request | approval_id, action/task IDs, owner principal, tool/integration version, exact target, normalized argument digest/preview, data class, egress destination, environment, risk, side effects, rollback plan, expiry, nonce, policy version, state | Material change invalidates approval; one-time consumption | D1–D3; never store secret argument values |
| Governance | Approval decision | decision_id, approval_id, actor, decision, timestamp, reason reference, policy version | Owner action bound to exact approval; no generic consent | D1/D2 |
| Governance | Veto/emergency-stop event | event_id, scope, reason code, actor/system, policy version, timestamp, effect | Independent of model; cannot be disabled by worker | D1/D2 |
| Provider | Provider/model registry | provider_id, model_id, adapter version, capability, region, terms digest, data-use class, status | No routing while qualification stale or ineligible | D1; credentials stored separately |
| Provider | Qualification evidence | evidence_id, provider/model, checked_at, source refs, terms/region/no-card findings, expiry, reviewer, status | Requalification expiry blocks routing | D0/D1 |
| Provider | Quota bucket/reservation | bucket_id, provider/model, quota dimensions/window, observed limit, reserved/used, reset metadata, status | Atomic reserve/commit/release; provider limits not guaranteed capacity | D1 |
| Tools | Tool/skill manifest | tool_id, version, owner/provenance, schema digest, risk class, permissions, sandbox/egress profile, status | Pinned version and permission checks | D1/D2 |
| Integrations | MCP server registry | server_id, version, trust, endpoint reference, allowed tools/resources, enablement state | Execution disabled by default; credentials isolated | D1/D3; no credential fields |
| Memory | Memory record | memory_id, memory_type, schema version, owner/project/session/task scope, content or encrypted reference, source, source hash, capture timestamp, trust status, confidence if calibrated, provenance chain, sensitivity, egress policy, retention policy, expiry, tombstone, index refs, verification evidence | Provenance mandatory; secrets prohibited; retrieval boundary enforced | D2–D4 |
| Knowledge | Source/provenance record | source_id, origin, author/provider, license/usage, content hash, capture time, freshness, trust, extraction chain | Content untrusted until validated; license conditions persist | D0–D3 |
| Knowledge | Knowledge artifact | artifact_id, source_id, version, format, content reference, classification, status, expiry | Derived artifacts retain source lineage | Inherits source class |
| Index | Search/index entry | index_id, source entity, index version, token/vector ref, classification, updated_at | Rebuildable; deletion follows canonical source | Inherits source class |
| Files | Upload/blob reference | blob_id, owner/project/session/task scope, content hash, detected type, size, classification, storage reference, validation state, expiry | Private by default; content-based validation; scoped retrieval | D2–D4 |
| Files | Derivative | derivative_id, source blob, extraction/transformation, content hash, classification, retention | Source deletion propagates to all derivatives | Inherits highest source class |
| Evidence | Artifact/evidence record | evidence_id, requirement/test/task reference, artifact digest, source commit, environment, created_at, verifier, status | Claim-to-evidence provenance; immutable identity | D1–D3; redact content |
| Audit | Audit event | event_id, actor, action, target, decision, policy version, time, correlation IDs, outcome, integrity link | Append-only/tamper-evident; minimal payload | D1–D3 metadata, no secrets/raw private content |
| Operations | Migration record | migration_id, checksum, from/to schema, preconditions, result, timestamp, artifact reference | Ordered and idempotency-aware; production execution gated | D1 |
| Operations | Backup set | backup_id, included components, schema/version, encryption metadata ref, integrity manifest, created_at, expiry | Consistent recovery set; isolated restore | Inherits highest included classification |
| Operations | Restore run | restore_id, backup_id, isolated target, verification results, operator/approval, outcome | Never silently overwrite live state | D1–D3 |
| Operations | Incident/release/deployment | incident_id or release_id, severity/status, artifact digest, approvals, environment, evidence refs, outcome | Explicit gate and immutable provenance | D1–D3 |

## 3. Data classification and propagation

Use P8's proposed classes:
- D0 Public.
- D1 Internal.
- D2 Personal.
- D3 Confidential.
- D4 Secret.

Propagation rules:
- Derived summaries, extracted text, embeddings, tool arguments and exports inherit the highest relevant source classification.
- A lower classification requires a documented declassification operation, justification, reviewer, evidence and policy version.
- Unknown classification defaults to restricted/block for provider egress.
- D4 secrets never enter model context, memory, embeddings, logs, audit content, analytics or benchmark fixtures. Secret references may be handled only by a dedicated secret boundary.
- Provider eligibility is a matrix of data class × provider/model × terms/retention/training/human review/region/subprocessors; free price alone never qualifies an endpoint.
- Public-data eligibility does not imply private-data eligibility.

## 4. Lifecycle matrix by data domain

| Data domain | Create/capture | Active use | Archive/retention | Correction/update | Delete/purge | Backup/restore treatment |
|---|---|---|---|---|---|---|
| Owner/device identity | Owner-authorized registration/pairing | Authenticated access and revocation checks | Retain only while account/device relationship exists and operationally needed | Update device metadata; rotate/revoke auth references | Revoke first; remove personal metadata subject to minimal audit | Restore only through protected identity recovery; never restore revoked credentials as active |
| OpenCode session/message | Native client session/message admission | Transcript rendering, task mapping, retrieval under project scope | User-visible conversation retention is separate from audit retention; duration TBD | Correct only through explicit supported operation; preserve history where required | Remove transcript/content and derived references under policy; mapping tombstone prevents duplicate recreation | Restore consistent session/message mapping; reconcile against authoritative state |
| Task/run/attempt | Durable task admission and planning | Queue, worker, lease, verifier, cancellation | Operational retention schedule TBD; keep minimal lineage needed for audit/recovery | New graph version/attempt; do not rewrite accepted history | Remove payload/artifacts when policy permits; retain minimal tombstone/required audit | Restore only from consistent task/lease/audit set; invalidate stale leases and fencing tokens |
| Agent profile/worker | Profile authored/versioned; instance created on demand | Bounded runtime with scoped capability | Retain profile versions and qualification history as needed; worker instance ephemeral | New profile version; never silently mutate in-flight task's pinned version | Retire profile; revoke instances and credentials | Restore definitions and revocation state; never resurrect active worker leases |
| Approval/policy/veto | Policy engine creates exact approval; owner decision | One-time action authorization and policy checks | Preserve minimal immutable decision history per policy; duration TBD | Policy version change does not retroactively broaden old approval | Expired/revoked approval unusable; retain minimal audit tombstone | Restore decisions with consumed/revoked state intact; never reactivate used approval |
| Provider/quota metadata | Qualification and quota observation | Eligibility check and atomic reservation | Qualification history and quota windows retained as needed | Requalify terms/region/capability; stale evidence suspends provider | Remove provider secrets separately; retire registry record with audit | Restore metadata only; provider credentials require separate secret recovery |
| Memory/knowledge | Capture after classification, provenance and filtering | Retrieval by owner/project/session scope | Per-category retention policy TBD; stale/unverified state explicit | Owner correction or verified promotion creates auditable version | Cascade to FTS/vector indexes, summaries, caches, derivatives and replicas; tombstone prevents resurrection | Deleted content must not be reintroduced by restoring old snapshots; enforce deletion ledger after restore |
| Attachments/artifacts | Stage, validate, hash and classify | Scoped access and optional extraction/provider processing | Per-category retention and size limits TBD | New immutable version/derivative; preserve lineage | Delete original and all derivatives/caches/references; handle external exports explicitly | Restore only if policy permits; reconcile deletion ledger and expiry before access |
| Audit/evidence | Record minimized decision/provenance event | Read-only review, verification and incident response | Retention TBD based on necessity and legal/platform obligations; no indefinite raw content | Append correction/superseding event; do not rewrite history | Delete unnecessary personal payloads; preserve only lawful minimal integrity tombstone | Integrity-check and restore chain; never restore secrets or raw deleted content |
| Logs/metrics | Operational event with redaction | Diagnostics and alerting | Shortest useful retention; exact duration TBD | Correct via new metric/config version | Expire raw logs and high-cardinality identifiers; remove sensitive labels | Restore only needed operational metadata; never restore secret-bearing logs |
| Backups/exports | Consistent snapshot with integrity manifest | Restore in isolated environment only | Generation/expiry schedule constrained by free capacity; TBD | New backup generation; do not mutate prior immutable set | Expire generations; propagate deletion ledger; secure key destruction where appropriate | Restore test proves consistency, access controls and deletion propagation |
| Configuration/secrets | Non-secret config version; secrets provisioned separately | Runtime injection by narrow service identity | Retain version metadata; secrets rotate per incident/policy | Version config; rotate secret reference without copying value | Revoke/rotate and erase old secret material where supported | Do not restore revoked secrets as valid; restore only authorized secret references after owner action |
| Release/deployment | Immutable artifact and approval dossier | Deploy only to authorized environment | Retain evidence needed for provenance and rollback; duration TBD | New immutable release; no in-place artifact edits | Retire artifacts only after rollback/support window and policy review | Restore/redeploy only the exact verified artifact with valid authorization |

## 5. Required deletion workflow

Deletion must be a deterministic, auditable workflow:
1. Authenticate the owner and confirm exact data scope; broad or ambiguous delete requests require clarification/approval.
2. Resolve the canonical record and all relationships/derivatives through provenance and lineage.
3. Determine legal/operational holds and disclose any retention exception before destructive execution.
4. Mark the canonical item deletion-pending and create a minimal tombstone/deletion job.
5. Revoke access immediately so content is no longer retrievable while asynchronous purge runs.
6. Delete or invalidate primary content, FTS/vector entries, summaries, extracted text, attachments, caches, replicas, search results and internal exports.
7. Record completion evidence with identifiers/hashes only; never copy deleted content into the audit.
8. Mark backup generations with deletion ledger entries; on restore, replay the deletion ledger before data is made available.
9. Expire backup generations within the published retention window; do not claim immediate physical erasure where immutable backups prevent it.
10. Report completed, pending backup expiry, blocked by legal hold, or failed states honestly.

## 6. Retention policy registry (durations deliberately unresolved)

A versioned policy registry must define separate schedules for:
- User conversations and transcripts.
- Task inputs, outputs and checkpoints.
- Agent profile versions and worker execution metadata.
- Memory categories and knowledge artifacts.
- Original attachments, extracted derivatives and generated artifacts.
- Security audit and release evidence.
- Operational logs, metrics and diagnostic traces.
- Provider qualification/quota metadata.
- Backups and exports.
- Incident and legal-hold records if applicable.

Each policy must record purpose, data class, retention duration, trigger, archive behavior, deletion propagation, backup expiry, legal/platform constraints, owner approval and review date. No indefinite retention by default. Exact durations remain owner decisions informed by product needs, applicable law, free storage capacity and security review.

## 7. Storage-neutral logical constraints

- Primary keys are opaque, stable IDs; do not expose sequential internal identifiers unnecessarily.
- Use foreign-key/relationship constraints and explicit deletion behavior.
- Use uniqueness constraints for idempotency keys, mapping identities, active leases and one-time approval nonces.
- Version all mutable schemas and immutable profile/policy/graph definitions.
- Store large content as separately authorized references; avoid large payloads in relational metadata.
- Keep canonical content and provenance distinct from rebuildable indexes and caches.
- Ensure transactional boundaries for task state, lease/fencing updates, approval consumption and audit references.
- Define outbox/inbox idempotency for cross-component event delivery where required.
- Store timestamps in UTC; use authoritative server-side lease time and monotonic fencing generations for correctness.
- Encrypt sensitive records and backups; key custody must match selected no-card infrastructure and owner threat model.
- Data residency must be explicit for every storage and provider location.
- Schema migration must be tested from empty and every supported prior version; no migration runs automatically on production startup.

## 8. Unresolved owner and evidence decisions

| ID | Decision/evidence needed | Why it cannot be safely guessed | Default until resolved |
|---|---|---|---|
| DD-01 | Exact retention durations per data category | Privacy, usefulness, legal duties and free storage capacity trade off | No indefinite retention; use conservative temporary limits only after owner review |
| DD-02 | Data residency/jurisdiction requirements | Determines hosting, backups and provider eligibility | Do not select region/provider until clarified |
| DD-03 | Whether D2 Personal data may ever leave trusted boundary | Changes provider routing and context policy | Local/trusted processing only; external egress denied |
| DD-04 | Whether D3 Confidential data may ever leave trusted boundary | High consequence of leakage | Deny external egress unless exact endpoint and payload approved |
| DD-05 | Legal/operational audit retention exceptions | May constrain deletion | Minimize; disclose holds and obtain legal review if applicable |
| DD-06 | Backup generation count/expiry under actual free capacity | Cannot guarantee safe backups without measured capacity | Do not claim RPO/RTO until measured |
| DD-07 | Device count and device revocation expectations | Impacts pairing and identity lifecycle | One owner; only explicitly paired devices |
| DD-08 | Whether users require immediate purge versus documented backup expiry | Physical deletion may lag immutable backups | Immediate access revocation; disclose backup expiry window |
| DD-09 | Maximum attachment size and supported formats | Depends on client, host memory/storage and provider limits | Enforce conservative measured caps; reject unknown types |
| DD-10 | Whether PTY/terminal is a required capability | High-risk execution surface | Disabled until explicit owner decision and sandbox proof |
| DD-11 | Whether voice/audio/video are required for first full release | Changes modality, storage, egress and retention | Keep in capability inventory; do not activate provider egress |
| DD-12 | Whether notifications may use an external channel | Adds external data disclosure and account dependency | In-app status first; external notifications off |
| DD-13 | Key custody model compatible with $0/no-card infrastructure | Determines backup recovery and encryption feasibility | No provider selected; avoid unmanageable single-key design |
| DD-14 | Whether project repository content is D2 or D3 by default | Private/personal repositories may vary | Treat private repo content as D3 unless explicitly classified lower |

Questions DD-01 through DD-14 are additive discovery items, not a new fixed questionnaire. Add further decisions when evidence exposes a material gap; ask the owner only when a real decision is required.

## 9. Exit criteria

- [ ] Every P1 data/memory/file/operations requirement maps to one or more entities and lifecycle rules.
- [ ] P4 task/worker/lease fields are reconciled with P9 transaction and queue invariants.
- [ ] P5 memory/provenance fields are reconciled with P8 classification and deletion requirements.
- [ ] P8 approval object and data classification are reconciled with P7 tool/provider egress.
- [ ] Canonical ERD includes keys, cardinalities, constraints, indexes and deletion behavior.
- [ ] Data lifecycle and deletion propagation tests are identified in P10 with concrete test IDs.
- [ ] Owner decisions DD-01–DD-14 are resolved or explicitly retained as blockers.
- [ ] Selected storage/backup topology is proven no-card/$0 and passes isolated restore tests.
- [ ] No schema/migration is implemented until blueprint approval and separate implementation authorization.

**Current status: NOT EXITED.** This dictionary is storage-neutral and does not authorize schema changes.

## 10. Explicit non-actions

No source code, tests, migrations, database, original session, app, server, credentials, provider, MCP, staging or production resource was changed. No live inference, PR merge or deployment occurred.
