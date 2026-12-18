# P9 — Infrastructure, Data and Operations Architecture

**Status:** Planning specification; no implementation authorization  
**Scope:** Session 2 — Independent OpenCode AI System only  
**Canonical branch:** `docs/session2-ultimate-vision-brainstorm`  
**Owner model:** One human owner; 1,000+ logical agents; bounded physical concurrency  
**Cost invariant:** $0 mandatory spend; no card, billing, paid credits, trials or subscriptions  
**Environment rule:** No production changes, staging writes, provider onboarding or deployment authorized

## 1. Infrastructure design goals

- Keep the existing OpenCode Android application as the preferred client and customize the backend/integration layer.
- Separate the OpenCode protocol-facing edge from the deterministic IOAIS control plane, model gateway, agent workers and persistence.
- Preserve existing implementation assets where useful; adaptation is a later, separately approved phase.
- Support restart, sleep, network loss, quota exhaustion and provider outage without corrupting tasks or weakening security.
- Make the system portable across eligible free compute/storage providers; avoid hard dependency on a single host.
- Treat free-tier sleep, quotas, ephemeral disks, regional restrictions and service changes as explicit operating conditions.
- Use local/remote hybrid execution only when its security, availability and Android connectivity trade-offs are measured.
- Avoid requiring the owner to use local CLI/terminal for normal operation.

## 2. Topology alternatives

### A — Local-first control plane
OpenCode Android client connects to a user-controlled local runtime; provider calls and optional remote workers are adapters.

**Strengths:** Maximum local control; low infrastructure coupling; can keep private data local.  
**Weaknesses:** Android background limits, battery/network dependency, device availability and operational burden; not a dependable always-on service.

### B — Cloud-first single host
OpenCode-compatible edge, control plane, workers and database share one hosted runtime.

**Strengths:** Simple initial operations and fewer network hops.  
**Weaknesses:** Single point of failure, provider lock-in, free-tier sleep/ephemeral storage constraints, resource contention and difficult isolation.

### C — Hybrid/federated control plane (leading candidate for detailed comparison)
A durable control plane and persistence layer coordinate bounded worker runtimes and independent provider adapters. OpenCode Android connects to a stable endpoint. Workers may be local or remote; providers are interchangeable behind a gateway.

**Strengths:** Portability, controlled fallback, separation of duties and ability to keep sensitive orchestration state away from model providers.  
**Weaknesses:** More complex networking, identity, consistency, operations and free-tier coordination; a “federated” label does not itself provide high availability.

**Decision status:** C is the leading candidate, not a final selection. P12 must compare A/B/C against measured cost, privacy, reliability, latency, complexity and free-tier feasibility. No service is selected or provisioned here.

## 3. Logical component topology

1. **OpenCode client edge:** TLS endpoint, authentication/pairing, protocol compatibility façade, session/event streaming and upload/download handling.
2. **Identity and policy service:** owner identity, session grants, capability evaluation, approvals, veto and emergency stop.
3. **Session/task control plane:** durable session mapping, task DAGs, leases, fencing tokens, idempotency and resumable state.
4. **Orchestrator/scheduler:** bounded agent allocation, queue fairness, retries, budgets, deadlines and cancellation.
5. **Model gateway:** capability registry, provider qualification, request normalization, privacy filter, quota ledger, routing and fallback.
6. **Agent runtime:** isolated workers, logical role/profile registry, ephemeral execution context and tool broker.
7. **Tool/integration plane:** versioned tool manifests, sandbox runners, plugin bridge, external connectors and disabled-by-default MCP.
8. **Data plane:** transactional relational store, append-only audit/evidence, object/file storage, search indexes and backup sets.
9. **Operations plane:** health, metrics, structured redacted logs, traces, alert conditions, runbooks and release evidence.
10. **Administration UX:** owner-visible usage, approvals, sessions, agents, quotas, privacy, diagnostics and recovery controls.

No component may bypass the policy service for privileged actions. No model provider is a source of truth for task, approval, audit or identity state.

## 4. OpenCode connectivity and endpoint requirements

- Pin the exact OpenCode Android app version and server version before implementation; protocol assumptions must be validated against that pair.
- Support only documented and tested routes/events needed for sessions, messages, streaming, permissions, forms, files and cancellation.
- Preserve protocol compatibility while translating between OpenCode sessions/messages and IOAIS task/agent records; do not conflate these entities.
- Use TLS for remote traffic; enforce authentication for ordinary routes, SSE and WebSocket channels.
- Support reconnect with cursor/sequence-based event replay where available; define duplicate and gap handling.
- Enforce bounded upload size, content-type validation, malware scanning/quarantine where feasible and file classification.
- Avoid exposing internal control-plane routes or loopback-only endpoints publicly.
- Keep health endpoints minimal and diagnostics owner-authenticated.
- Treat client disconnect as a transport event, not automatic task cancellation; cancellation must be explicit or policy-driven.
- Validate Android background/resume behavior and network switching in a real client/server compatibility test before release.

## 5. Compute and execution model

- Separate logical agent definitions from physical worker processes. 1,000+ profiles do not imply 1,000 concurrent processes or model requests.
- Use a small bounded worker pool, dynamic scheduling, queue backpressure and per-task resource budgets.
- Each worker receives a task-scoped identity, short-lived capability grants and only the required context.
- Prefer ephemeral workers/workspaces for untrusted code; persist durable state through controlled APIs.
- Enforce CPU, memory, wall-clock, process count, output size, filesystem and network limits.
- Worker restart must not lose task state; leases expire and fencing tokens prevent stale workers from committing.
- Retry only idempotent operations automatically. Non-idempotent actions require explicit reconciliation.
- Separate model inference concurrency from tool execution concurrency and reserve capacity for owner control and recovery tasks.
- Use graceful degradation when compute capacity is exhausted; queue work rather than silently spawning unbounded workers.

## 6. Storage and data architecture

### 6.1 Data stores

- **Relational transactional store:** authoritative records for owner identity references, sessions, tasks, DAG edges, agents, leases, approvals, policy versions, provider configuration metadata, quotas and migration state.
- **Append-only audit/evidence store:** security events, action decisions, verification references, integrity checkpoints and provenance metadata.
- **File/object store:** uploaded attachments, task artifacts, generated files and snapshots; access via scoped signed references, never public-by-default URLs.
- **Search/index layer:** begin with relational full-text search (FTS5 or equivalent) where suitable; embeddings/vector search are optional additions only after quality, privacy, resource and cost justification.
- **Cache:** disposable and non-authoritative; cache loss must not corrupt sessions, approvals or task state.

### 6.2 Data invariants

- Database is the source of truth for durable workflow state; queues and caches are rebuildable projections.
- Use transactions for approval consumption, task state transitions, lease/fencing updates and audit references.
- Every record has owner scope, creation/update metadata, schema version and classification where applicable.
- Use foreign keys, uniqueness constraints, check constraints and migration checks.
- Keep secrets outside application tables; store only secret-manager references and non-sensitive metadata.
- Separate user-visible conversation retention from operational/audit retention.
- Large binary content is stored outside relational rows with integrity hashes and metadata.
- Ensure data export and deletion workflows cover primary records, derived indexes, caches, replicas and backup expiry policy.

### 6.3 Migration discipline

- Migrations are versioned, ordered, idempotency-aware and tested from both empty and supported prior schemas.
- Never add duplicate schema objects or assume a migration has not already run.
- Every migration includes forward validation and a documented rollback/forward-fix strategy.
- Back up before schema changes; test restore and migration in an isolated clone.
- Migration execution is a gated deployment action, not an automatic side effect of server startup in production.
- Existing migrations 0001–0009 and prior session WIP are reference material; no new migration is authorized by P9.

## 7. Queue, consistency and distributed coordination

- Durable task state and event sequence numbers live in the authoritative store.
- Queue messages carry IDs and references, not secrets or large private payloads.
- Lease acquisition is atomic; each lease has expiry, owner worker ID, monotonically increasing fencing token and heartbeat.
- A stale worker cannot write after lease loss, even if it resumes after a network partition.
- Use idempotency keys for retried requests and exactly-once *effects* only where transactional/outbox patterns make them provable; otherwise state at-least-once delivery with deduplication.
- Use transactional outbox/inbox patterns for cross-component events where required.
- Define ordering guarantees per stream; do not assume global ordering across providers or workers.
- Detect orphaned tasks, expired leases, stuck queues and dead-letter growth.
- Reconciliation jobs must be deterministic, bounded and auditable.

## 8. Free-tier compute and storage qualification

A service qualifies only if all are proven for the owner's account and region:
- No payment card, billing activation, paid credit, paid trial, subscription or mandatory spend.
- Terms permit the intended personal workload and automation.
- Runtime supports required HTTP streaming and any necessary WebSocket upgrade behavior.
- Storage persistence and backup/export are adequate for the data class.
- Sleep, cold-start, CPU/RAM, bandwidth, execution-time and monthly quota limits are documented.
- Secrets can be injected securely without being exposed to build logs or public configuration.
- Service can be disabled or migrated without losing authoritative data.
- Provider's privacy/retention and data-region terms meet the data-class policy.

**Current status:** No compute or storage provider is approved. Prior Session 1/3 provider research is not automatically reusable as proof for Session 2; account, product, region, terms and workload must be independently qualified. Cloudflare resources belonging to other projects must not be reused or modified. R2 is excluded under the owner's stated no-card constraint unless that constraint is explicitly revised.

## 9. Network architecture and portability

- Use a stable logical endpoint with provider-specific deployment adapters; do not hard-code host-specific assumptions into business logic.
- Separate ingress, internal service communication and external provider egress.
- Apply TLS, service identity, request authentication and explicit egress allowlists.
- Do not expose databases, worker control ports, admin consoles or internal metrics publicly.
- Restrict outbound requests to qualified provider endpoints and approved integration destinations.
- Validate DNS resolution and redirects to prevent SSRF and private-network access.
- Use provider-neutral storage and queue interfaces; maintain export formats and migration tools.
- Keep infrastructure definitions and deployment manifests versioned, reviewed and reproducible.
- Portability must be tested by restoring/migrating a copy to a second eligible environment; documentation alone is insufficient.

## 10. Environment separation and change control

Maintain distinct:
- **Development:** synthetic data, mock providers, local/test credentials and isolated test workspaces.
- **CI:** ephemeral isolated test environment; no production secrets in untrusted jobs.
- **Staging:** production-like but separate accounts, database, keys, endpoint and synthetic data; all writes require explicit owner approval.
- **Production:** owner-approved live endpoint, secrets, database, provider connections and deployment; each gated action requires explicit authorization.

Rules:
- No environment shares writable databases or credentials with another.
- Promotion uses immutable, reviewed artifacts and explicit approvals.
- Configuration changes are versioned and diffable; secrets are referenced, not embedded.
- Feature flags default to safe/off for external side effects and new integrations.
- Rollback must identify data compatibility and migration constraints; code rollback alone may not reverse data changes.
- No deployment or production mutation is authorized by this plan.

## 11. Observability and operations

### 11.1 Signals

- **Health:** process readiness, dependency status, database connectivity, queue lag, worker pool saturation and provider gateway availability.
- **Metrics:** task throughput, queue wait, latency distributions, error rates, retry counts, quota consumption, worker resource use, cancellation and recovery outcomes.
- **Logs:** structured, redacted, correlation-ID based; no secrets or unnecessary prompt/file content.
- **Traces:** sampled and privacy-aware spans across ingress, policy, scheduler, gateway, worker and tools.
- **Audit:** authoritative security and action record separate from ordinary operational logs.

### 11.2 Owner diagnostics

Expose a concise status view for:
- Client/server compatibility and connection state.
- Session and task status, including queued/running/waiting-for-approval/blocked/failed/completed.
- Agent role and current bounded resource allocation.
- Provider eligibility, quota state and fallback reason without exposing credentials.
- Storage/backup health, last successful backup and last restore drill.
- Security events, approvals awaiting action, emergency-stop state and unresolved blockers.

### 11.3 Alert/runbook triggers

At minimum: endpoint unavailable, database unavailable, queue age threshold exceeded, worker crash loop, provider quota exhausted, audit integrity failure, backup failure, restore verification failure, credential exposure suspicion, unexpected egress and emergency-stop activation.

Alerts must not leak private data and must remain useful if the primary provider is unavailable.

## 12. Backup, disaster recovery and portability

- Define RPO/RTO after provider and workload selection; until measured, label them TBD rather than inventing guarantees.
- Back up relational state, files, audit/evidence, policy versions, schema/migration metadata and required encryption metadata as a consistent recovery set.
- Encrypt backup transport and storage; isolate backup credentials and restrict restore authority.
- Keep multiple generations where free storage permits; explicitly disclose if free-tier quotas cannot support a safe retention policy.
- Verify integrity hashes and manifest completeness after each backup.
- Perform scheduled restore drills into an isolated environment; verify task/approval consistency, audit chain, files, permissions and application startup.
- Do not overwrite a live database with a stale snapshot without explicit owner approval, a fresh backup and a reviewed recovery plan.
- Test provider exit: export all authoritative data, rebuild service on an alternate eligible host, restore and verify before switching traffic.
- Define data-loss handling for ephemeral filesystems; authoritative state must not rely on ephemeral disk.

## 13. Availability and graceful degradation

The design must explicitly tolerate:
- Free host sleep and cold starts.
- Provider/model outage or rate limiting.
- Network loss and Android app backgrounding.
- Worker termination and stale leases.
- Storage quota exhaustion and read-only/degraded storage.
- Database lock/contention and migration failure.
- Clock skew and delayed event delivery.

Expected behavior:
- Preserve durable task state and present accurate queued/paused/blocked status.
- Do not mark incomplete work complete.
- Resume only from verified checkpoints and current fencing tokens.
- Fall back only to a provider that passes the same data and capability policy.
- Never downgrade privacy or authorization to preserve availability.
- Allow owner read-only diagnostics and emergency stop where possible.
- Clearly distinguish service availability from model/provider availability.

## 14. Resource and cost governance

- Track compute, storage, egress, inference quotas, concurrency and execution time against free-tier limits.
- Keep a safety reserve; do not consume the entire quota on background discovery or nonessential agent activity.
- Prioritize owner-requested tasks, security, recovery and active work over speculative agent research.
- Make background jobs opt-in, bounded and pausable.
- Do not use account rotation, multiple identities or other quota-circumvention practices.
- No hidden spend, auto-upgrade, card trial or paid fallback. If a provider changes terms or requires payment, disable it and record a blocker.
- If no free host can meet minimum security/reliability requirements, report the limitation; do not silently introduce paid infrastructure.

## 15. Operational runbooks required before release

1. Start/restart and health verification.
2. OpenCode client pairing and endpoint rotation.
3. Provider outage, quota exhaustion and safe fallback.
4. Worker crash, lease expiry and stuck-task reconciliation.
5. Database backup, restore and integrity verification.
6. Storage quota exhaustion and file recovery.
7. Credential exposure, revocation and rotation.
8. Prompt injection or malicious tool/plugin containment.
9. Audit integrity incident and evidence preservation.
10. Emergency stop, resume and owner authorization.
11. Version upgrade, migration and rollback.
12. Provider/host exit and portability migration.
13. Security incident communication and post-incident review.

Each runbook must include prerequisites, owner approvals, safe commands/UI actions, expected evidence, rollback and “stop if uncertain” conditions. Android-friendly owner workflows are preferred; do not make local CLI a mandatory operational dependency.

## 16. Infrastructure acceptance criteria

Before release:
- A/B/C topology comparison and final ADR are approved.
- Hosting and storage meet no-card/no-billing requirements in the actual account/region.
- OpenCode client/server contract tests pass on the pinned app/server pair.
- Remote ingress, authentication, streaming, reconnect and upload limits pass security tests.
- No internal service or database is publicly exposed.
- Task durability, lease fencing, idempotency and restart recovery are demonstrated.
- Backup and isolated restore are verified; RPO/RTO are measured or explicitly constrained.
- Provider/host portability is demonstrated with an isolated export/restore test.
- Observability is redacted and owner diagnostics are useful without leaking secrets.
- Free-tier resource limits, sleep behavior and degraded modes are tested.
- Staging and production are isolated and all promotion actions have explicit approval gates.
- All runbooks exist and at least critical recovery/security runbooks have been exercised.
- No paid dependency is silently required.

## 17. Dependencies and traceability

P9 consumes:
- P1 user journeys J01, J05, J06, J09, J11–J19.
- P2 OpenCode client/server route, event, session and attachment compatibility.
- P4 durable orchestration, leases, fencing, queue and bounded concurrency.
- P5 data lifecycle, memory, knowledge and deletion semantics.
- P6 provider gateway, quotas, privacy tiers and fallback.
- P7 tool sandbox, plugin and integration boundaries.
- P8 trust zones, secrets, data classification, egress, audit and incident response.

P9 provides infrastructure and operational constraints to P10 test design and P11 release gates. P12 must bind each requirement to a component, data store, API/event contract, operational control, test and evidence artifact.

## 18. Unresolved questions and blockers

- Exact eligible hosting and storage services are unselected; no-card and regional eligibility must be verified in the owner's account.
- The OpenCode Android app/server version pair and exact remote protocol support remain to be pinned.
- Numeric availability, latency, RPO/RTO and retention targets remain TBD pending measurement and provider selection.
- Feasibility of durable storage and backup under a strict free/no-card policy is not yet proven.
- Provider-independent queue and object-storage implementations need comparison and conformance tests.
- No production or staging environment has been provisioned or changed.
- No credentials, external providers, MCP servers or live data sources have been connected.
- A lack of qualifying free infrastructure is a release blocker, not permission to incur spend.

## 19. Decision status

**Leading topology for P12 comparison:** hybrid/federated control plane with provider-neutral adapters and bounded workers. This is a candidate, not a final architecture decision.

**Required invariants:** durable authoritative state, bounded workers, explicit environment separation, portable data, no-card hosting, secure egress, observable degraded modes and tested restore.

**No implementation performed:** planning documentation only. No service provisioning, account creation, credentials, DB writes, staging writes, provider connections, MCP execution, PR merge or deployment.
