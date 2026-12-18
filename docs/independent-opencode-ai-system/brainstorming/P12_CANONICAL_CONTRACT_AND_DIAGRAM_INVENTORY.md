# P12 — Canonical Contract and Architecture Diagram Inventory

**Status:** Planning specification inventory; contract schemas and diagrams are not yet implementation-ready or owner-approved.  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Authority:** P1 requirements catalog; P2 OpenCode compatibility research and route-gap map; P3–P11 architecture documents; P12 synthesis and requirement crosswalk.  
**Rule:** Do not invent endpoint paths, payload fields, event names, enum values, database columns or protocol guarantees. Capture them from the exact pinned OpenCode release and current IOAIS source during the later read-only adaptation/compatibility audit.

## 1. Purpose and contract governance

This inventory defines the complete contract families and architecture views that must exist before implementation planning can be considered closed. It is a completeness checklist, not a claim that every schema has already been specified.

Every contract must have:
- Stable contract ID and human-readable name.
- Owner and authoritative source (official OpenCode schema, IOAIS source, or newly designed IOAIS boundary).
- Version, compatibility policy and deprecation policy.
- Request/response or event schema, including required/optional fields and validation rules.
- Identity, authorization, data classification and trust-boundary rules.
- Idempotency, ordering, replay, timeout, cancellation and retry semantics where relevant.
- Error taxonomy and fail-closed behavior.
- Resource, payload, rate and retention limits.
- Audit/evidence requirements and secret-redaction rules.
- Contract tests, negative/adversarial tests and evidence artifact references.
- Migration/rollback and client compatibility implications.
- Explicit status: unknown, researched, drafted, reviewed, pinned, tested, accepted, deprecated or blocked.

No design may assume a protocol detail from a different OpenCode release. No IOAIS internal API may be exposed merely because a similarly named OpenCode route exists.

## 2. Contract inventory

| ID | Contract family | Scope and required contents | Authority / source | Required verification | Status |
|---|---|---|---|---|---|
| C-001 | Client/server version and capability | Exact Android package/build/channel, OpenCode server version, plugin API version, API schema digest, advertised capabilities and compatibility range | Owner device capture + official pinned OpenCode release | Real client handshake, version mismatch rejection, capability negotiation | Open |
| C-002 | Pairing and authentication | Native pairing flow, short-lived single-use pairing credential, redemption, session token handling, HTTPS, expiry/replay/brute-force protections, credential redaction | Pinned OpenCode server contract + P8 | Pair/redeem success and negative tests; token leakage scans | Researched; pin pending |
| C-003 | Owner identity and authorization | Owner principal, device/session identity, role derivation, service/worker identity, scope, policy version, deny/ask/allow semantics, approval delegation limits | IOAIS identity/policy source + P8 | Role isolation, forged principal, privilege escalation, stale policy tests | Draft |
| C-004 | OpenCode session lifecycle | List/create/get/update/archive/unarchive/fork/move/delete, project/directory filters, pagination, parent-child relationships, session metadata | Pinned OpenCode route/schema | Real-client lifecycle, pagination, restart and ownership tests | Researched; pin pending |
| C-005 | Message and transcript | Message IDs, ordering, pagination, message types, structured parts, tool parts, metadata, large transcript behavior, redaction/export semantics | Pinned OpenCode route/schema | Round-trip transcript and ordering/part compatibility tests | Researched; schema pending |
| C-006 | Session ↔ task/run mapping | Stable mapping between OpenCode session/message IDs and IOAIS task/run/attempt/worker IDs; transaction boundaries; orphan reconciliation; fork semantics | New IOAIS bridge contract + P1/P4 | Uniqueness, crash consistency, fork, delete/archive and reconciliation tests | Draft |
| C-007 | Prompt/command admission | User submission, request idempotency, accepted-vs-completed semantics, queue receipt, model/agent selection, command semantics, validation and backpressure | Pinned OpenCode route + IOAIS task engine | Duplicate submission, retry, malformed request, queue full and cancellation races | Researched; mapping pending |
| C-008 | Task/DAG lifecycle | Task states, DAG dependencies, attempts, leases, heartbeats, fencing epochs, checkpoints, pause/resume/cancel, retry, dead-letter and completion proof | IOAIS control plane + P4/P9 | State-machine, stale-worker, crash/retry and invariant tests | Draft |
| C-009 | Event/SSE stream | Event names and payload schemas from pinned version, filters, auth, sequence/cursor semantics, replay window, heartbeat, reconnect, duplicate/gap handling, backpressure and bounded buffers | Pinned OpenCode event contract + IOAIS event projection | Disconnect/reconnect, slow consumer, event gap/duplicate, snapshot reconciliation | Researched; exact schema pending |
| C-010 | Snapshot/resynchronization | Authoritative session/message/permission/form/task snapshots, version/cursor comparison, reconciliation algorithm and consistency guarantees | OpenCode REST + IOAIS durable state | Lost-event and out-of-order-event convergence tests | Draft |
| C-011 | Tool invocation and result | Tool manifest/version, input schema, invocation identity, lifecycle/progress/result/error/cancel semantics, output size and artifact references | OpenCode plugin/tool API + P7 | Schema, replay, tool failure, cancellation and output integrity tests | Researched; version pending |
| C-012 | Permission and approval | Native permission UI mapping, IOAIS approval object, exact action/arguments/resource/scope, expiry, one-time consumption, denial, revocation, TOCTOU revalidation and separation of duties | OpenCode permission API + IOAIS approval ledger | Approval replay, argument tampering, stale approval, self-approval and deny tests | Researched; mapping pending |
| C-013 | Forms and owner questions | Form/question schema, validation, choices/free text, response, cancellation, expiry and reconnect behavior | Pinned OpenCode form routes/events | Valid/invalid response, cancellation and reconnect tests | Researched; exact build pending |
| C-014 | Agent/model/provider catalog | Native catalog projection, logical profile IDs vs runtime worker IDs, model capability metadata, provider visibility and unsupported capability behavior | OpenCode provider/agent APIs + P4/P6 | Catalog consistency, capability and unavailable-provider tests | Draft |
| C-015 | Model gateway request/response | Provider-neutral request, model capability, context budget, structured output, streaming, tool calls, cancellation, usage accounting, normalized errors and provenance | P6 gateway contract | Adapter conformance, malformed response, stream interruption and cancellation tests | Draft |
| C-016 | Provider eligibility and quota ledger | $0/no-card/billing eligibility, terms/region/data-use, sensitivity tier, capability, RPM/RPD/TPM/TPD, atomic reservation/commit/release, cooldown and requalification expiry | P6 + P8 + P9 | Quota races, stale qualification, paid-fallback rejection and privacy-deny tests | Draft |
| C-017 | Attachment upload and media | Native staging flow, accepted formats, content inspection, size/hash/deduplication, upload authorization, scoped references, extraction sandbox and failure handling | Pinned OpenCode attachment contract + P2 | MIME spoof, malformed/oversize, hash mismatch, upload interruption and egress-deny tests | Researched; experimental routes require pin |
| C-018 | Blob/artifact retrieval | Private object reference, signed scoped access, expiry, authorization, range/stream behavior, content disposition, derivative linkage and deletion | New bridge/storage contract + P5/P9 | Unauthorized access, expiry, traversal, range and deletion tests | Draft |
| C-019 | Terminal/PTY | Explicit scope decision, PTY ticket issuance, one-time short-lived scope, websocket upgrade, process/container isolation, output limits, disconnect and termination | Pinned OpenCode PTY contract + P7/P8 | Ticket replay/expiry, process escape, reconnect and kill tests; disabled until approved | Blocked on scope/approval |
| C-020 | MCP discovery and execution | Registry metadata, server identity, tool/resource schemas, credential isolation, egress allowlist, approval state, execution enablement and revocation | P7/P8 | Discovery-only baseline; default-disabled proof; isolation tests only after approval | Disabled by owner constraint |
| C-021 | Memory record and retrieval | Memory domain/type, owner/project/session scope, source/provenance, trust/freshness, sensitivity, retention, lifecycle, correction, retrieval and conflict resolution | P5/P8 | Boundary, provenance, poisoning, correction and deletion tests | Draft |
| C-022 | Knowledge ingestion | Source identity, license/usage, content hash, format, extraction provenance, freshness, trust score, quarantine and reindex lifecycle | P5/P7/P8 | Unsafe format, license and prompt-injection rejection tests | Draft |
| C-023 | Data classification and egress | Classification labels, permitted destinations, transformations/redaction, consent/policy, provider trust tier, attachment restrictions and denial reason | P8 + P6 | Data-flow tests and negative provider-egress tests | Draft |
| C-024 | Relational persistence | Canonical entities, primary/foreign keys, uniqueness, constraints, transaction boundaries, owner scoping, schema version and deletion relationships | P4/P5/P8/P9 | Schema review, invariant tests, migration and integrity checks | Draft |
| C-025 | Migration and compatibility | Ordered migration IDs, checksums, preconditions, idempotence, supported source versions, backup gate, forward validation, rollback/forward-fix and operator approval | P9/P11 | Empty/prior schema upgrade, duplicate-object, interruption and rollback rehearsal | Draft |
| C-026 | Audit and evidence envelope | Actor, action, target, decision, policy version, timestamp, correlation IDs, outcome, artifact digest, integrity chain and data minimization | P8/P10/P11 | Tamper, omission, replay and secret-scan tests | Draft |
| C-027 | Backup, restore and export | Consistent backup set, encryption metadata, integrity manifests, retention generations, isolated restore, export format, deletion and recovery point semantics | P5/P9/P11 | Restore drill, consistency, integrity and no-overwrite tests | Draft |
| C-028 | Configuration and secrets | Non-secret config schema, secret references, rotation, runtime injection, access boundaries, redaction and configuration versioning | P8/P9/P11 | Secret scanning, unauthorized read, rotation and redaction tests | Draft |
| C-029 | Health, metrics and diagnostics | Readiness/liveness, dependency status, queue/worker/quota metrics, latency/error signals, redaction, access and alert thresholds | P9/P11 | Health correctness, metric cardinality, secret and PII leakage tests | Draft |
| C-030 | Release and deployment evidence | Immutable artifact digest, source commit, dependency/SBOM evidence, test results, security review, environment, approvals, migration state, rollback and post-release checks | P10/P11 | Independent dossier audit and artifact-to-deployment identity check | Draft |
| C-031 | Owner approvals and change authorization | Exact action, target environment/resource, impact, reversibility, evidence, scope, expiry and explicit approval record | P0/P8/P11 | Negative tests for vague, expired, reused or overbroad approval | Draft |
| C-032 | Notification and background task status | User-visible status projection, reconnect behavior, notification provider, data minimization, delivery/retry and opt-out | P1/P2/P11 | Device acceptance, notification privacy and retry tests | Open; optional integration |
| C-033 | Error and degraded-mode taxonomy | Stable error classes for auth, policy, validation, quota, provider, queue, network, storage, worker, cancellation, partial, blocked and unknown outcome | P4/P6/P9/P10 | Fault injection and client status mapping | Draft |
| C-034 | Resource and quota budgets | Per-task and per-worker CPU/RAM/time/token/tool-call/egress/storage limits; global ceilings; fairness and admission control | P4/P6/P9 | Load tests on selected actual deployment profile | Open; numeric limits require measurements |
| C-035 | Deletion and retention propagation | User-visible data deletion, memory/index/cache/attachment/derivative/replica handling, legal holds if applicable, backup expiry and deletion evidence | P5/P8/P9 | End-to-end deletion audit including restore semantics | Open; owner policy required |

## 3. OpenCode route and event coverage matrix

The exact route list and schemas must be extracted from the pinned server's official OpenAPI/schema and source. The following matrix identifies capability families without fabricating route paths or event names.

| Capability family | Client behavior to preserve | Bridge/control-plane responsibility | Key edge cases |
|---|---|---|---|
| Info/capability discovery | Server identity, version and capabilities | Report bridge capabilities without claiming unsupported parity | Version mismatch, unknown capability |
| Pairing/auth | Existing Android pairing/manual connection | Secure native flow and scoped auth mapping | Expiry, replay, brute force, token leakage |
| Sessions | Native list/create/open/update/archive/fork/delete | Durable mapping to internal task context; do not conflate IDs | Paging, concurrent update, restart |
| Messages/parts | Native transcript and structured content | Map only supported fields and preserve ordering | Large history, unknown part type, redaction |
| Prompt/commands | Native submit/command semantics | Idempotent durable admission; accepted ≠ completed | Duplicate send, timeout, queue full |
| Events/SSE | Streaming progress and state updates | Authenticated projection, bounded buffering, reconnect | Slow consumer, gap, duplicate, stale event |
| Permissions | Native ask/allow/deny UI | IOAIS approval remains authority | Replay, stale request, TOCTOU |
| Forms | Native question/response UX | Validate and persist response lifecycle | Invalid response, expiry, reconnect |
| Agents/models/providers | Native selection and metadata | Project logical profiles/capabilities accurately | Unsupported model, provider unavailable |
| Attachments/media | Android staging and composer UX | Validate content, classify, store privately, enforce egress | Spoofed MIME, oversized, deletion |
| PTY/WebSocket | Only if supported and owner-approved | Strict isolated terminal boundary; never unrestricted worker execution | Ticket theft, process escape, disconnect |
| MCP status/resources | Native discovery/status where supported | Read-only discovery; execution remains disabled | Untrusted server metadata |
| Import/export/compaction | Only stable, version-pinned behavior | Sanitization, lifecycle mapping and data integrity | Experimental schema, irreversible transforms |

## 4. Canonical event lifecycle requirements

The final event catalog must classify each exact event from the pinned release by:
- Event ID/name and schema version.
- Scope: global, project, session, message, task, permission, form, tool, provider or system.
- Producer and consumer.
- Ordering and sequence/cursor guarantee (or explicit absence).
- Delivery guarantee and duplicate behavior.
- Replay availability and retention window.
- Sensitive fields and redaction rules.
- Client projection behavior.
- Snapshot source used to reconcile gaps.
- Cancellation and terminal-state semantics.
- Test fixture and evidence reference.

Do not assume SSE is exactly-once or globally ordered. The durable store remains authoritative; event delivery is a projection/notification channel.

## 5. Canonical data entity inventory (logical only)

This is a logical entity inventory, not a finalized SQL schema.

| Domain | Logical entities | Required relationships / invariants |
|---|---|---|
| Identity | Owner, device, principal, role, service identity, policy version | Every privileged action has a resolved actor and scope |
| Client conversation | Project reference, OpenCode session, message, message part, session mapping | OpenCode IDs remain distinct from internal IDs |
| Execution | Task, run, attempt, DAG edge, checkpoint, queue item, lease, worker instance | Atomic transitions; fencing; idempotency; no stale commit |
| Workforce | Agent profile, profile version, capability, worker instance, qualification | Logical profile count independent of active concurrency |
| Governance | Approval request, approval decision, veto, emergency-stop state | Exact action binding; one-time consumption; independent authority |
| Model/provider | Provider, model, adapter version, capability, qualification evidence, quota bucket, reservation | Only current eligible providers can be selected |
| Tools | Tool manifest, skill, integration, MCP server registry, permission grant | Versioned schema and explicit scope; MCP execution disabled |
| Memory/knowledge | Memory record, source, provenance, trust label, index entry, knowledge artifact | Owner/project/session boundaries; retention and deletion lineage |
| Files/artifacts | Upload, blob reference, derivative, artifact, digest, access grant | Private by default; content validation; derivative deletion |
| Audit/evidence | Audit event, evidence record, evidence artifact, integrity checkpoint | Append-only/tamper-evident; secret-minimized |
| Operations | Migration, backup set, restore run, config version, incident, release, deployment | Environment separation and immutable provenance |

The final ERD must add cardinality, nullable/required fields, indexes, unique constraints, foreign-key deletion behavior, partitioning/retention strategy and transaction boundaries. Those are intentionally not guessed here.

## 6. Canonical state-machine inventory

Each state machine needs a diagram, transition table, actor/guard/action definitions, timeout behavior, recovery semantics and tests.

| State machine | Required states and transitions to specify |
|---|---|
| Session | Create, active, idle, archived, forked, deleted; define relationship to active task and retained transcript |
| Message admission | Received, validated, accepted, deduplicated, rejected; acceptance receipt must not imply completion |
| Task | Queued, planned, awaiting approval, ready, running, paused, verifying, completed, partial, failed, blocked, cancelled, expired; define retry and terminal-state rules |
| Worker lease | Available, acquired, renewed, expired, fenced, released; stale owner cannot commit |
| Approval | Requested, pending, approved, denied, expired, revoked, consumed; exact-action and one-time semantics |
| Provider eligibility | Candidate, qualifying, eligible, degraded, quota-exhausted, suspended, disqualified, retired; stale evidence blocks routing |
| Tool execution | Proposed, policy-checked, awaiting approval, authorized, executing, succeeded, failed, cancelled, quarantined; tool progress ≠ success |
| Memory lifecycle | Proposed, filtered, quarantined, accepted, indexed, stale, corrected, deleted, backup-expiring, purged; evidence/provenance retained as policy allows |
| Attachment | Staged, uploaded, validated, quarantined, accepted, extracted, referenced, expired, deleted; original and derivatives linked |
| Release | Draft, evidence-building, candidate, security-review, owner-review, approved, staged, production-authorized, deployed, verified, rolled-back, blocked; each environment transition gated |
| Incident | Detected, triaged, contained, investigating, recovering, monitoring, resolved, postmortem; credentials and evidence handling defined |

## 7. Required architecture diagrams and views

| ID | Diagram/view | Required content | Primary source | Exit evidence |
|---|---|---|---|---|
| D-001 | System context | Owner, Android app, OpenCode server/bridge, IOAIS control plane, providers, storage and external trust boundaries | P1/P2/P8/P12 | Reviewed context diagram and trust-boundary labels |
| D-002 | Deployment topology alternatives | Local-first, single-host, hybrid/federated, network paths, failure domains and cost constraints | P9/P12 | Comparison and selected topology ADR (or explicit blocked state) |
| D-003 | Target deployment topology | Actual selected services, environments, data stores, secrets, network/egress and redundancy | P9/P11 | No-card/resource proof and owner-approved topology |
| D-004 | Trust-boundary / threat model | Principals, worker/provider/tool trust, ingress/egress, data classes and attack surfaces | P8 | Threat/control coverage review |
| D-005 | Data-flow and egress | Request, context, attachments, model/tool/provider paths, redaction, storage, deletion and audit | P5/P6/P7/P8 | Data-flow review and negative egress tests |
| D-006 | Canonical request sequence | Android submit through auth, admission, planner, provider, tool, verifier, durable completion and event projection | P2–P10 | Sequence + idempotency/failure annotations |
| D-007 | Reconnect/resync sequence | Event disconnect, cursor handling, REST snapshot, dedupe, reconciliation and client convergence | P2/P4/P9 | Lost/duplicate/out-of-order event test |
| D-008 | Approval sequence | Exact action proposal, risk classification, owner approval, TOCTOU revalidation, execution and audit | P7/P8 | Replay/tampering/expiry negative tests |
| D-009 | Workforce/DAG topology | Logical profiles vs runtime workers, scheduling, queue, leases, fencing, verifier and veto | P3/P4 | Capacity model and stale-worker tests |
| D-010 | Provider routing sequence | Hard eligibility filters, quota reserve, data-class check, route, fallback, release/commit quota | P6/P8 | Free-only and privacy negative tests |
| D-011 | Data ERD | All canonical entities, cardinalities, keys, indexes and deletion/retention relationships | P4/P5/P8/P9 | Schema review and migration tests |
| D-012 | Task and lease state machines | Transition guards, lease/fencing and failure recovery | P4/P9/P10 | State transition coverage |
| D-013 | Approval/tool/provider/memory/release state machines | Each lifecycle with terminal and recovery states | P5–P11 | State transition coverage |
| D-014 | Environment separation | Development, test, isolated staging, production; data and credential boundaries | P8/P9/P11 | Negative cross-environment access tests |
| D-015 | Backup/restore and disaster recovery | Consistent backup set, encryption metadata, restore isolation, RPO/RTO measurement | P9/P11 | Restore drill and integrity evidence |
| D-016 | Release and rollback sequence | Immutable artifact, attestations, gates, owner approval, migration, deploy, verify, rollback | P10/P11 | Rehearsal and post-deploy checklist |
| D-017 | Failure/degraded-mode map | Provider outage, quota exhaustion, host sleep, network loss, storage pressure, worker crash and recovery | P4/P6/P9/P10 | Fault-injection evidence |
| D-018 | Requirements traceability graph | Requirement → journey → component → contract → control → test → evidence → gate | P1/P10/P12 | No orphan mandatory requirements |
| D-019 | Memory capture/retrieval lifecycle | Source capture, filtering, provenance, indexing, retrieval, correction, deletion and backup expiry | P5/P8 | Privacy and poisoning tests |
| D-020 | Attachment lifecycle | Upload/stage, validation, quarantine, extraction, provider egress, retention and deletion | P2/P5/P7/P8 | Attachment adversarial tests |

## 8. Exact OpenCode pinning and extraction procedure (future, read-only first)

1. Obtain the installed Android app package ID, exact version/build and release channel from the app's About/Settings information. Do not ask for credentials, pairing codes or secret-bearing screenshots.
2. Identify the matching official server release and immutable source/schema commit.
3. Retrieve the official OpenAPI/schema and route/event definitions for that exact version.
4. Compare the pinned release against the compatibility research; classify every route/event as supported, bridge-required, unsupported, experimental, optional or blocked.
5. Extract request/response schemas, status codes, errors, event names, payloads, authentication requirements and streaming semantics. Preserve source links and content digests.
6. Inspect current IOAIS server routes, database schema and tests read-only. Record source commit/blob IDs and exact locations.
7. Design the bridge mapping without changing source. Identify transaction and idempotency boundaries.
8. Create mock contract fixtures and conformance test cases; do not connect the owner device or external providers until separately approved.
9. Present any essential owner decision only after the technical comparison establishes why it cannot be inferred.

## 9. Cross-cutting contract rules

- Unknown fields: define whether safely ignored, preserved or rejected; never silently reinterpret privileged fields.
- Version mismatch: fail closed for incompatible auth, permission, session or task contracts.
- Idempotency: required for retried non-idempotent submissions and privileged side effects.
- Event delivery: never authoritative over durable state; snapshots repair gaps.
- Cancellation: distinguish request accepted, cancellation requested, worker stopped and side effect confirmed.
- Time: define UTC storage, monotonic ordering where needed, clock-skew tolerance and lease authority.
- Payload size: bound messages, attachments, tool output, events and model responses.
- Secrets: never place credentials, pairing codes, provider keys or secret-bearing URLs in events, logs, memory, fixtures or documentation.
- Privacy: minimize data in audit/evidence; use opaque references and hashes where sufficient.
- Failure: distinguish failed, partial, blocked, cancelled, unknown outcome and completed.
- Backward compatibility: version schemas and test old/new client-server combinations explicitly.
- Owner approval: bind approval to exact operation, target, environment, parameters, risk, expiry and evidence; vague approvals do not authorize broad action.

## 10. Exit checklist and unresolved items

- [ ] Exact Android package/build/channel captured.
- [ ] Exact matching OpenCode server release and schema commit pinned.
- [ ] Complete route/method/request/response/error/event matrix extracted.
- [ ] IOAIS route/schema/source inventory refreshed against current implementation branch.
- [ ] Session/message/task mapping contract finalized.
- [ ] Event/SSE replay, cursor, resync and idempotency semantics finalized.
- [ ] Permission/form/tool contract mapping finalized.
- [ ] Attachment/blob/media lifecycle and retention/deletion contract finalized.
- [ ] PTY scope explicitly decided; disabled until then.
- [ ] Canonical relational schema, constraints and ERD reviewed.
- [ ] Migration/rollback/forward-fix policy finalized.
- [ ] Memory, knowledge, audit and backup deletion semantics reconciled.
- [ ] Numeric resource, payload, queue, concurrency and provider quota ceilings measured.
- [ ] Data classification and provider egress policy approved.
- [ ] All 35 contract families have owner, version, source, tests and status.
- [ ] All 20 diagrams/views have a reviewed version or documented reason for deferral.
- [ ] All contract and diagram IDs linked to P1 requirements and P10 test/evidence IDs.

**Current exit status: NOT MET.** Exact client/server pin, route/event extraction, canonical schema, numeric limits and owner policy decisions remain open. This document does not authorize coding or any live environment action.

## 11. Adaptive discovery rule

The questionnaire is a starting baseline, not a fixed boundary. Add a new decision question or requirement whenever:
- a requirement or user journey has an unowned ambiguity;
- a contract reveals a meaningful product/security/privacy choice;
- a source/version incompatibility changes the architecture;
- a threat model identifies an unaddressed risk;
- a free-tier/provider/region restriction changes feasibility;
- a test exposes missing behavior or an untestable acceptance criterion;
- an owner-only decision is genuinely necessary.

For every added question, record why it matters, what evidence was checked first, available options and trade-offs, the recommended safe default, whether the owner must decide now or later, and the affected requirement/contract/ADR. Do not ask questions merely to increase the questionnaire count. Do not silently decide material privacy, cost, security or irreversible behavior.

## 12. Explicit non-actions

Planning documentation only. No source code, tests, migrations, database, original session, app, server, credentials, provider account, MCP, staging or production resource was changed. No live provider inference, PR merge or deployment occurred.
