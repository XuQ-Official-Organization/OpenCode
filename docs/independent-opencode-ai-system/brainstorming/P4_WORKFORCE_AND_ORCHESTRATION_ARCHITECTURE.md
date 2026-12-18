# P4 — Workforce and Orchestration Target-State Architecture

**Status:** Architecture proposal for review; not implementation authorization  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System  
**Inputs:** Owner's 1,000+ logical agent requirement, P1 requirements catalog, P3 reasoning architecture, strict $0 policy and personal single-owner operating model.

## 1. Objectives and non-negotiable boundaries

The workforce must make a large catalog of specialist capabilities available without creating an uncontrolled swarm. The target is **1,000+ logical agent profiles**, not 1,000 simultaneously running model calls.

The orchestrator must:
- Instantiate only the workers required for a task.
- Enforce global, provider, project, task and tool concurrency budgets.
- Give each worker least-privilege identity and scoped context.
- Persist queue/task/worker state and recover safely after restarts.
- Prevent stale workers from committing after lease expiry or cancellation.
- Separate planning, execution, supervision, security veto and independent verification.
- Never permit model workers to approve their own actions or expand their authority.
- Preserve task evidence, dissent and failure details.
- Operate within free quotas and realistic CPU/memory/storage limits.
- Provide one coherent owner-facing task experience through the OpenCode Android client.

## 2. Logical workforce model

### 2.1 Definition

A **logical agent profile** is a versioned role specification. It is not a continuously running process and does not inherently own a model, provider account or API key.

A profile contains:
- Stable profile ID and version.
- Name, mission and responsibility boundary.
- Allowed task types and capability tags.
- Required input schema and output schema.
- System instruction/template reference (policy-protected).
- Allowed tools and data classifications.
- Required verification level.
- Risk ceiling and approval requirements.
- Default resource budget and timeout.
- Eligible model capability requirements (not a fixed provider).
- Evaluation suite, quality score and retirement status.
- Owner/maintainer and provenance.

Profiles are stored as data and loaded on demand. A profile cannot define or modify the platform's authorization policy.

### 2.2 Workforce taxonomy

| Domain | Example logical roles | Boundary |
|---|---|---|
| Executive coordination | Primary assistant, task director, project coordinator | Decompose and coordinate; cannot self-authorize risky actions. |
| Planning | Requirements analyst, architect, scheduler, dependency analyst | Produce plans and task graphs; no direct side effects. |
| Research and knowledge | Researcher, source verifier, librarian, fact checker | Read approved sources; preserve provenance. |
| Engineering | Backend, frontend, API, database, test, DevOps, code reviewer | Work in isolated task scopes; writes require approved branch/sandbox. |
| Reasoning and analysis | Domain analyst, critic, calculator, synthesis specialist | Produce bounded analyses; uncertainty must be explicit. |
| Data and documents | Data analyst, spreadsheet specialist, document processor | Respect data classification and file policies. |
| Security and privacy | Threat analyst, privacy reviewer, supply-chain reviewer | Independent veto/review authority as policy defines. |
| Quality assurance | Test designer, test runner, regression reviewer, acceptance verifier | Verify evidence; cannot approve their own output. |
| Operations and recovery | SRE analyst, incident triage, backup verifier, recovery planner | Diagnose and propose; destructive recovery remains gated. |
| Creative and communication | Writer, editor, translator, presentation specialist | Content generation within project and data boundaries. |
| Administration | Configuration analyst, audit reviewer, quota monitor | No unrestricted access to secrets or protected settings. |

The taxonomy is extensible. The system should not create hundreds of near-duplicate profiles simply to satisfy a count. A profile must have a distinct measurable responsibility and acceptance test.

## 3. Agent identity and lifecycle

### 3.1 Identity layers

- **Owner identity:** Human authority; only the owner can grant explicitly reserved approvals.
- **Service identity:** Server/control-plane components with narrowly scoped permissions.
- **Logical profile identity:** Versioned role definition, no runtime authority by itself.
- **Worker instance identity:** One execution instance bound to a task, profile version, lease, context and budget.
- **Tool execution identity:** Short-lived capability scoped to one approved tool action.
- **Verifier identity:** Separate execution context and review record; cannot reuse the executor's approval privilege.

IDs must be non-secret, unique and auditable. Credentials are never embedded in profile definitions or worker prompts.

### 3.2 Lifecycle

'DEFINED → QUALIFIED → AVAILABLE → RESERVED → RUNNING → VERIFYING → CLOSED'

Alternative terminal/exception states:
'DISABLED', 'QUARANTINED', 'FAILED', 'CANCELLED', 'EXPIRED'.

Lifecycle rules:
- A new/changed profile is not available for production scheduling until schema, policy and evaluation checks pass.
- Reservation binds the profile version, task, scope, budget and lease.
- Running workers periodically renew leases only while task and policy remain valid.
- Expired workers lose commit authority.
- Cancellation revokes the lease and prevents new tool actions; already-running side effects are handled according to tool-specific cancellation guarantees.
- A worker closes after result submission, timeout, failure or cancellation.
- Repeated unsafe behavior quarantines the profile pending review.

## 4. Roles and separation of duties

| Role | Responsibilities | Prohibited authority |
|---|---|---|
| Primary assistant | Owner-facing interface, clarify, summarize and present progress. | Cannot bypass policy or independently approve gated actions. |
| Task director | Decompose request, select workflow and coordinate. | Cannot grant itself more budget/permissions. |
| Planner | Produce DAG, deliverables, dependencies and acceptance plan. | Cannot execute side effects merely by proposing them. |
| Executor | Perform assigned bounded task and return evidence. | Cannot modify task scope or approve own result. |
| Supervisor | Monitor deadlines, resource use, retries and worker health. | Cannot override security veto or owner gate. |
| Security veto service/reviewer | Block policy violations, suspicious egress, privilege escalation and unsafe tool requests. | Cannot silently broaden scope; actions are audited. |
| Independent verifier | Inspect result/evidence against acceptance criteria. | Cannot approve work it authored or waive mandatory criteria. |
| Synthesizer | Combine verified results and dissent into owner-facing response. | Cannot discard material failure or dissent. |
| Owner | Approve explicitly gated actions, define policy and accept documented residual risk where allowed. | Owner approval never overrides platform/legal safety restrictions. |

Separation must be enforced by identity and policy, not merely by prompt wording. A model that is asked to play two roles is not automatically an independent verifier.

## 5. Task graph and orchestration contract

Each task graph is a versioned DAG. Nodes represent bounded work units; edges represent prerequisites and data dependencies.

Node fields:
- Task/node ID, parent task ID and idempotency key.
- Objective, scope, acceptance criteria and expected artifacts.
- Assigned profile/version and worker instance (if reserved).
- Dependencies and conflict/resource declarations.
- Input references and data classifications.
- Allowed tools/providers and required approvals.
- Budget, deadline, retry policy and cancellation behavior.
- State, lease/fencing generation and checkpoint reference.
- Evidence references, verifier result and terminal reason.

Graph rules:
- Reject cycles before scheduling.
- Do not start a node until all required dependencies are accepted.
- Parallelize only nodes with declared non-conflicting resources.
- Treat shared workspace, database and external side effects as exclusive or explicitly coordinated resources.
- A failed prerequisite blocks dependent nodes unless a documented alternate path exists.
- Re-planning creates a new graph version; it must not rewrite history of the prior plan.
- Completion is computed from mandatory node acceptance, not worker self-report.

## 6. Queue and scheduler design

### 6.1 Queue classes

Candidate queue classes:
- Interactive short tasks.
- Interactive complex tasks.
- Background research/maintenance.
- Long-running project tasks.
- Verification/security tasks.
- Recovery/incident tasks.

Priority must not starve safety, recovery or verification work. Owner-visible interactive tasks can receive a bounded priority boost, but cannot exceed global resource caps.

### 6.2 Scheduling inputs

Scheduler evaluates:
- Task priority and deadline.
- Dependency readiness.
- Profile qualification and risk ceiling.
- Provider/model availability and quota reservations.
- Worker concurrency limits.
- CPU/memory/storage availability.
- Project/workspace locks.
- Data classification and tool permissions.
- Fairness and starvation age.
- Cancellation and emergency-stop state.

### 6.3 Scheduling policy

1. Validate graph and authorization.
2. Reserve task-level budget.
3. Determine eligible nodes.
4. Acquire resource/workspace locks where required.
5. Reserve a qualified profile and worker slot.
6. Reserve provider quota before model dispatch.
7. Issue lease and fencing generation.
8. Execute bounded work.
9. Validate heartbeat/lease and budget.
10. Persist result/checkpoint and release resources.
11. Schedule newly eligible nodes or enter verification.
12. Close only after acceptance.

Scheduler decisions must be deterministic where practical and recorded with reason codes.

## 7. Leases, fencing and stale-worker prevention

- A lease grants temporary execution ownership for a specific task node.
- Lease renewal requires a live worker, valid task state, unexpired authority and available budget.
- Every lease issuance increments a monotonically increasing fencing generation for the protected resource/task.
- Every commit/write-capable action checks the current fencing generation at the authoritative boundary.
- An expired or cancelled worker cannot renew or commit.
- A worker that loses its lease must stop tool dispatch and mark local work as uncommitted.
- A late result may be retained as diagnostic evidence but cannot overwrite accepted state.
- Clock skew must not be the sole correctness mechanism; use authoritative server-side lease time and generation checks.
- External side effects require idempotency keys or explicit reconciliation because fencing cannot undo an action already accepted by an external system.

Required tests: lease expiry, renewal race, stale commit, duplicate worker, server restart, delayed network, cancellation race and concurrent resource acquisition.

## 8. Concurrency and resource budgets

Logical profile count is decoupled from active execution.

Concurrency caps must exist at:
- Global worker count.
- Per-task worker count.
- Per-profile count.
- Per-provider request concurrency.
- Per-model/token throughput.
- Per-tool and per-resource concurrency.
- Per-project workspace write access.
- CPU, memory, disk and network budgets.

The initial values must be derived from the selected no-card hosting/runtime profile and measured benchmarks, not guessed as permanent constants. Safe defaults are conservative and configurable. A free provider's advertised quota is not equivalent to guaranteed capacity.

Admission control must reject, queue or defer work before resource exhaustion. Backpressure must propagate to the owner-facing status. No worker can spawn unlimited child workers.

## 9. Retry, failure and dead-letter semantics

- Retry only errors classified as transient and only if the operation is safe/idempotent.
- Use bounded exponential backoff with jitter and a maximum attempt count.
- Do not retry quota exhaustion before verified reset/cooldown.
- Do not retry policy denial, invalid schema, unsupported provider or owner denial as if transient.
- A tool with uncertain side-effect outcome enters reconciliation, not blind retry.
- Exhausted tasks enter a dead-letter/failed state with preserved diagnostics and safe checkpoint.
- Requeue requires explicit reason and a new attempt/lease generation.
- Repeated profile/provider failures trigger circuit breaker or quarantine based on failure type.
- Preserve original and retry attempts for audit; do not rewrite history.

## 10. Checkpoints and resumability

Checkpoint at safe boundaries:
- Task graph version and node states.
- Completed outputs and evidence references.
- Current context references and summary provenance.
- Budget consumed/reserved.
- Provider/model identity and adapter version (not credentials).
- Tool action state and idempotency keys.
- Lease/fencing generation.
- Pending approvals and expiry.
- Retry history and unresolved uncertainties.

A checkpoint must be integrity-checked and versioned. Resume revalidates authorization, data access, provider eligibility, quota and tool permissions; it does not blindly replay old permissions or secrets.

Never restore a checkpoint by overwriting live state without explicit owner approval and a tested recovery plan.

## 11. Shared workspace and conflict control

- Every worker receives an isolated workspace or immutable input snapshot by default.
- Concurrent writers to the same repository/path/schema are prohibited unless a coordination protocol is explicit.
- Merge/rebase, shared DB mutation and external side effects are gated separately.
- Artifacts are submitted as proposals with diffs/hashes and test evidence.
- A reviewer verifies changes independently.
- Protected branches and production environments are outside worker write scope unless separately authorized.
- The scheduler uses resource claims and locks to prevent overlapping writes.
- Locks are leased and fenced; stale lock holders cannot commit.
- Conflict resolution preserves both proposals and uses explicit review rather than last-write-wins.

## 12. Supervision and independent verification

Supervisor responsibilities:
- Detect stalled/expired workers.
- Enforce task deadlines and resource ceilings.
- Observe provider quota and circuit-breaker state.
- Stop retry storms and runaway child spawning.
- Trigger safe checkpoint and recovery.
- Escalate owner approvals and unresolved conflicts.
- Report progress from authoritative task events.

Verifier responsibilities:
- Validate output against task-specific acceptance criteria.
- Inspect test/build/source evidence and artifact hashes.
- Check requirement coverage and unresolved limitations.
- Reject unsupported completion claims.
- Return PASS, FAIL, INCONCLUSIVE or NEEDS_OWNER with reasons.
- Be isolated from executor's mutable workspace where feasible.

Security veto has precedence over supervisor scheduling and model proposals. Owner approval is required where the action matrix says so. No agent can overrule a veto.

## 13. Cancellation and emergency stop

Cancellation levels:
- **Task cancel:** Stop new nodes, cancel running workers where supported, preserve accepted outputs and record uncertain side effects.
- **Project pause:** Prevent new work in the project and allow safe checkpoint/close.
- **Global emergency stop:** Reject new work, block tool dispatch, revoke active leases, suspend provider requests where possible and expose owner diagnostics.

Emergency stop must be implemented outside model-worker cooperation. It cannot guarantee reversal of already completed external side effects; the UI and recovery report must state this honestly. Resume after global stop requires owner-controlled clearance and policy revalidation.

## 14. Privacy and worker context isolation

- Workers receive minimum necessary task context.
- Secrets are not included in profile prompts, memory exports, traces or worker logs.
- Cross-project context is denied unless explicitly authorized and recorded.
- Worker outputs are untrusted until validated; no output becomes durable memory automatically.
- External provider dispatch is checked against data classification and provider qualification.
- Tool output and retrieved content cannot change worker permissions.
- Worker-to-worker communication uses structured, task-scoped messages with provenance and size limits.
- Closed worker context is retained only according to the approved retention policy.

## 15. Owner-facing experience through OpenCode Android

The target experience should remain one primary assistant conversation. Specialist activity may be represented through supported native task/tool events or concise progress messages, depending on exact client/server capability.

Owner should be able to see:
- What task is being performed and why.
- Current phase and meaningful progress.
- Which specialists are active at a logical level (not misleading raw swarm counts).
- Waiting dependencies, provider quota, approvals and blockers.
- What was completed and independently verified.
- What failed, remains uncertain or needs owner input.
- Pause/cancel controls and approval details when supported.

Do not expose a wall of internal agent chatter by default. Preserve detailed audit/provenance for inspection, but synthesize a concise owner-facing view.

## 16. Proposed logical state machines

### Task node
'PENDING → READY → RESERVED → RUNNING → SUBMITTED → VERIFYING → ACCEPTED'

Exception states:
'BLOCKED', 'WAITING_APPROVAL', 'WAITING_QUOTA', 'RETRY_WAIT', 'FAILED', 'CANCEL_REQUESTED', 'CANCELLED', 'QUARANTINED', 'INCONCLUSIVE'.

### Worker instance
'CREATED → RESERVED → STARTING → RUNNING → SUBMITTING → CLOSED'

Exception states:
'LEASE_EXPIRED', 'CANCELLED', 'FAILED', 'QUARANTINED'.

### Task graph
'DRAFT → VALIDATED → AUTHORIZED → SCHEDULED → EXECUTING → VERIFYING → COMPLETED'

Exception states:
'WAITING_OWNER', 'DEGRADED', 'BLOCKED', 'FAILED', 'CANCELLED'.

State transitions are server-authoritative and auditable. Model output cannot directly mutate these state machines.

## 17. Capacity and performance evaluation

Before selecting production concurrency values, measure:
- Memory/CPU per active worker and per provider stream.
- Queue throughput and scheduling overhead.
- Lease renewal and fencing contention.
- Database write/read load and checkpoint size.
- Provider RPM/TPM/RPD limits and observed throttling.
- Cold start, server sleep/wake and reconnect behavior.
- Cancellation latency and orphan worker frequency.
- Verification overhead and quality improvement per extra worker.
- Resource use for indexing/search over 1,000+ logical profiles.

The scheduler should favor small bounded batches over large fan-out. Add parallelism only where measured throughput/quality improvement exceeds resource and quota cost.

## 18. Acceptance criteria for P4 design

P4 is ready for architecture synthesis only when:
1. Logical profile vs worker instance semantics are explicit.
2. Taxonomy and profile qualification lifecycle are defined.
3. Identity and separation-of-duties model is enforceable.
4. DAG/node contracts and scheduler inputs are specified.
5. Queue classes, fairness and backpressure are defined.
6. Lease, fencing, idempotency and stale-worker semantics are testable.
7. Concurrency caps are parameterized and tied to measured resources.
8. Retry, dead-letter, checkpoint and recovery rules are defined.
9. Workspace conflict prevention is specified.
10. Supervisor, verifier, security veto and owner authority are separated.
11. Cancellation and emergency stop behavior is documented.
12. Worker context isolation and privacy are covered.
13. Android owner-facing progress requirements are mapped.
14. P1 requirements FR-WRK-001..008, FR-SES-006..008, FR-AUT and FR-OPS-002..005 have design traceability.
15. No implementation changes have been made as part of planning.

## 19. Requirement traceability

| P1 requirement IDs | P4 sections | Future evidence |
|---|---|---|
| FR-WRK-001 | §§2,18 | 1,000+ profile catalog/load test |
| FR-WRK-002 | §§6,8,17 | concurrency cap and resource stress tests |
| FR-WRK-003 | §§3,14 | worker identity and context isolation tests |
| FR-WRK-004 | §4,12 | self-approval and role-confusion adversarial tests |
| FR-WRK-005 | §§5,11 | DAG cycle, dependency and workspace conflict tests |
| FR-WRK-006 | §§7,10 | lease expiry/fencing/stale commit/restart suite |
| FR-WRK-007 | §9 | retry storm, dead-letter and cancellation tests |
| FR-WRK-008 | §§4,12 | disagreement and evidence-based resolution tests |
| FR-SES-006..008 | §§5,9,10,13,16 | pause/resume/cancel/checkpoint/restart tests |
| FR-AUT-001..002 | §§4,12,13 | veto, emergency stop and audit integrity suite |
| FR-OPS-002..005 | §10 | backup, restore, migration and rollback drills |

## 20. Open decisions and blockers

- Exact resource ceilings depend on final no-card compute topology and measured load; no fixed concurrency number is asserted here.
- Exact role taxonomy size above the 1,000+ minimum should be driven by useful distinct profiles and evaluation, not vanity count.
- Whether owner sees specialist identities or only summarized progress remains a UX decision; native client capabilities must be confirmed.
- Cross-device/multi-owner operation is not in current single-owner scope; architecture should avoid hard-coding unsafe assumptions but not expand scope without approval.
- External worker execution and external MCP remain disabled until separate approval.
- Provider outages/free quota limits may reduce available active workers; graceful queue/degrade behavior is required.

## 21. Explicit non-actions

No code, tests, migrations, database, server, app, provider, credentials, MCP, staging or production resources were changed. No worker swarm was launched. No external execution occurred.

**Next planned workstream:** P5 — memory and knowledge architecture, including memory classes, provenance, trust/freshness, retrieval, FTS-first indexing, summarization, deletion/retention, poisoning defense and learning from verified outcomes.
