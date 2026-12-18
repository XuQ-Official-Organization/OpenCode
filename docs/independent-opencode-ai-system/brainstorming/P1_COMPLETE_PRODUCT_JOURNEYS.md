# P1 — Complete Product Journeys and Experience Requirements

**Date:** 2026-12-19  
**Status:** Planning draft; not final owner-approved requirements  
**Primary client:** Existing OpenCode Android app  
**Human audience:** One owner  
**Cost policy:** $0 mandatory spend; no card/billing/paid credits  
**Implementation:** Not authorized.

## 1. Experience principles

1. The owner sees one coherent assistant, not a confusing swarm of agents.
2. OpenCode Android remains the primary conversation interface.
3. Backend orchestration may be complex, but user-facing status is simple and truthful.
4. The assistant distinguishes thinking/planning, queued work, running work, waiting for approval, blocked work, verified completion and failure.
5. A model response is not automatically a completed task; evidence and independent verification determine completion for actions that require it.
6. The system explains free-tier limits, provider unavailability and degraded modes without silently billing or bypassing quotas.
7. The owner can inspect, correct, export and delete personal memory and knowledge.
8. High-impact or irreversible actions require explicit approval; no hidden autonomy escalation.
9. Existing code and UI are not assumed to dictate the target experience. The plan must first define the correct experience, then later map the implementation.
10. No feature is considered supported until both backend behavior and what the pinned Android client can actually render are understood.

## 2. Journey catalog

### J01 — First secure connection
**Goal:** Connect the existing Android app to the intended OpenCode-compatible backend.

Preconditions:
- A compatible server endpoint exists in an isolated test environment.
- Owner has access to the endpoint and can authenticate.
- TLS and secret handling are configured.

Happy path:
1. Owner opens the existing OpenCode app.
2. Owner pairs or manually configures the approved server endpoint using the supported client flow.
3. Server validates the client and reports its identity/version/capabilities.
4. App displays the available project/session/agent/model context.
5. Backend records a privacy-safe connection audit event.

Failure cases:
- Wrong credentials, expired pairing code, TLS/certificate failure, unsupported client/server version, sleeping server, DNS/network outage, rate limit.
- Error messages must not disclose tokens, internal stack traces, secrets or private server configuration.
- Reconnect must not duplicate a session or action.

Acceptance:
- Pairing codes are short-lived, single-use and never logged.
- Authentication failures are rate-limited.
- TLS required for remote network access.
- Version/capability mismatch fails safely with clear instructions.
- No public exposure of the existing loopback-only IOAIS internal API.

### J02 — Quick conversational assistance
**Goal:** Ask a normal question and receive a useful answer with minimal overhead.

Flow:
1. Owner sends a prompt in a normal OpenCode session.
2. Backend identifies intent, risk, data sensitivity and task complexity.
3. Router selects a qualified model/provider or deterministic local path.
4. Assistant streams a response.
5. Session transcript persists with correct ordering and metadata.
6. Answer may include sources, caveats or a concise explanation of limitations.

Failure/degradation:
- Provider quota exhausted: try only another independently qualified provider within its limits; otherwise queue or explain unavailable.
- Stream disconnect: reconnect and reconcile from authoritative message/session state.
- No qualified provider: do not use paid fallback; explain limitation.
- Provider returns malformed output: validate, retry only under bounded policy or fail safely.

Acceptance:
- Exactly-once user-message admission semantics or a documented idempotent equivalent.
- Streaming state is not misrepresented as completion.
- No hidden provider billing.
- Sensitive content is not sent to unqualified endpoints.

### J03 — Deep reasoning / complex question
**Goal:** Solve a complex problem using adaptive reasoning strategies.

Flow:
1. Classify task complexity, domain, uncertainty and risk.
2. Decide whether one model, sequential specialists, parallel critics, planner/executor/verifier or tool-assisted retrieval is warranted.
3. Set a task budget: provider calls, tokens, elapsed time, worker concurrency and retries.
4. Retrieve permitted context/knowledge.
5. Execute the selected strategy.
6. Check facts, calculations, citations or outputs against evidence.
7. Synthesize a single answer with uncertainty and limitations.

Acceptance:
- Multi-agent use must be justified by measured improvement over simpler routing.
- Correlated model outputs are not treated as independent evidence.
- No hidden chain-of-thought disclosure; provide a user-facing rationale and evidence summary.
- Budget exhaustion stops or degrades transparently.
- Confidence is calibrated and not invented.

### J04 — Research with sources
**Goal:** Conduct multi-source research and present verifiable findings.

Flow:
1. Decompose the question into claims/subquestions.
2. Discover candidate sources using permitted research tools.
3. Rank by authority, freshness, relevance and independence.
4. Retrieve and record source provenance.
5. Cross-check material claims; track conflicts and unknowns.
6. Produce concise findings with citations and confidence limitations.
7. Preserve a research artifact if the owner requests it.

Acceptance:
- Claims derived from sources have citations.
- Source freshness is explicit for time-sensitive facts.
- Source text is treated as untrusted data, never executable instructions.
- Unsupported claims are labeled unknown or omitted.
- Provider egress policy applies to search queries and retrieved content.

### J05 — Coding / repository engineering
**Goal:** Plan, change, test and explain software work safely.

Flow:
1. Identify repository, branch, task scope and authorization.
2. Inspect current code, docs, tests, status and dependency constraints.
3. Produce a plan and impact/risk assessment.
4. Request approval for gated actions (writes, staging, merge, deploy, secrets).
5. Work in an isolated branch/worktree/sandbox.
6. Run targeted tests, full relevant suite, static checks and security scans.
7. Review diff and evidence independently.
8. Report exact commits/files/tests and unresolved risks.

Acceptance:
- No changes to protected branches or production without explicit approval.
- No force-push, merge, deployment, secret mutation or destructive DB operation without approval.
- Every change has reproducible test evidence.
- Existing implementation is not refactored merely because a new architecture is proposed; adaptation phase decides after blueprint approval.

### J06 — Long-running task / project execution
**Goal:** Delegate a substantial task while retaining control and visibility.

Flow:
1. Convert request into a task with objective, scope, deliverables and acceptance criteria.
2. Create a dependency graph and estimate resources.
3. Assign logical specialists and instantiate only the needed active workers.
4. Reserve provider quotas and worker budgets.
5. Queue work fairly; show current phase and blockers.
6. Persist checkpoints and task events.
7. Allow pause, resume, cancel or re-plan.
8. Independent verifier checks outputs and evidence.
9. Present deliverables and a completion report.

Acceptance:
- 1,000+ logical profiles are not equated with 1,000 concurrent workers.
- Task state survives server restart.
- Leases/fencing prevent stale workers from committing results.
- Cancellation propagates and is acknowledged.
- "Completed" requires all mandatory acceptance criteria and evidence.

### J07 — Multi-agent collaboration
**Goal:** Use specialist teams only when collaboration adds value.

Flow:
1. Select a coordinator and task-specific specialists.
2. Give each worker a scoped brief, input provenance, output schema and budget.
3. Isolate context unless sharing is required and authorized.
4. Collect outputs and evidence.
5. Resolve disagreement through tests, sources or independent review—not majority vote alone.
6. Synthesize one result.
7. Close worker instances and preserve only useful, policy-compliant records.

Acceptance:
- No self-approval or self-verification.
- Agent identities cannot grant themselves privileges.
- Parallel tasks have bounded concurrency and deadlines.
- Conflicting outputs remain visible in audit/evidence.
- No agent can bypass the owner approval policy.

### J08 — Memory and personalization
**Goal:** Retain useful context without losing owner control or leaking secrets.

Flow:
1. Candidate memory is proposed from an interaction or verified outcome.
2. Classifier filters secrets, sensitive content and untrusted claims.
3. Provenance, source, confidence and retention are attached.
4. Memory is stored in the correct layer (preference, episodic, semantic, procedural or task state).
5. Retrieval returns only relevant and permitted entries.
6. Owner can inspect, correct, export or delete.
7. Deletion propagates to indexes, caches and future retrieval; backup expiry is disclosed.

Acceptance:
- Model-generated claims do not become trusted facts without verification.
- Secrets are rejected from durable memory.
- User deletion has defined propagation and backup semantics.
- Memory retrieval respects project/session boundaries.
- Conflicting/stale memories are not silently preferred.

### J09 — File, image and attachment use
**Goal:** Work with files and media from the Android client safely.

Flow:
1. Owner attaches file/media using native client flow.
2. Backend validates MIME, size, hash and actual content.
3. Classifies sensitivity and malware risk.
4. Extracts only supported content and records provenance.
5. Decides whether local processing or an approved provider is allowed.
6. Executes analysis and returns a transcript-compatible result.
7. Applies retention/deletion rules.

Acceptance:
- Client URI is never treated as a server filesystem path.
- MIME is not trusted without content inspection.
- SECRET/CONFIDENTIAL data is blocked from unqualified providers.
- Attachment deletion and session deletion semantics are explicit.
- Malicious instructions embedded in files are treated as untrusted input.

### J10 — Tool use and permission approval
**Goal:** Allow useful actions while retaining owner authority.

Flow:
1. Model proposes a tool call with schema-valid arguments.
2. Policy engine classifies action by risk, reversibility, data sensitivity and external impact.
3. Low-risk allowed actions execute within sandbox and limits.
4. Higher-risk actions create an approval request with clear action, target, data, consequences and expiry.
5. Owner approves/denies through supported client UX or a documented owner-only path.
6. Execution is revalidated at time of action.
7. Evidence and audit are recorded.

Acceptance:
- Approval is specific, scoped, expiring and non-transferable.
- Changed arguments require new approval.
- Denial cannot be bypassed by another agent or tool.
- Tool progress is distinct from success.
- External MCP remains disabled until separate approval.

### J11 — Model/provider selection and fallback
**Goal:** Use the best eligible model while respecting strict free-tier policy.

Flow:
1. Determine required capabilities and data classification.
2. Filter providers by eligibility, terms, region, privacy, quota and capability.
3. Rank remaining models by task fit, measured quality, latency and availability.
4. Reserve quota and dispatch.
5. Monitor streaming, usage, rate limits and errors.
6. Retry/fallback only to independently qualified eligible providers.
7. If none remain, queue, ask owner or degrade safely.

Acceptance:
- No payment method, billing, paid credit or trial required.
- No quota evasion/account rotation.
- No hidden paid fallback.
- Quota is reserved/settled consistently and never overspent by concurrent tasks.
- Provider-specific data restrictions are enforced before egress.

### J12 — Quota exhausted / all providers unavailable
**Goal:** Fail safely without losing work or billing.

Flow:
1. Detect quota/rate-limit/provider outage.
2. Preserve task state and completed safe work.
3. Calculate next eligible reset/cooldown only when known.
4. Offer queue, eligible alternate, deterministic local path or cancellation.
5. Tell owner what is unavailable and what is preserved.
6. Resume only when policy and quota permit.

Acceptance:
- No repeated rapid retries against a known exhausted provider.
- No unapproved provider activation.
- No data loss or false success.
- No cost-incurring alternative.

### J13 — Network loss, app backgrounding and server restart
**Goal:** Continue reliably across mobile and infrastructure interruptions.

Flow:
1. Client disconnects or server stops.
2. Server persists authoritative task/session state and checkpoints.
3. On reconnect, client reauthenticates and refreshes REST snapshots.
4. Event stream resumes from supported cursor if available; otherwise reconcile from snapshots.
5. Pending prompts/tool actions are deduplicated.
6. Expired leases are recovered safely.
7. Owner sees accurate resumed/queued/failed state.

Acceptance:
- SSE is treated as volatile; no event-only source of truth.
- No duplicate non-idempotent tool actions after reconnect.
- Server restart does not convert unknown state to completed.
- Sleep/wake and network transitions are tested.

### J14 — Approval, audit and emergency stop
**Goal:** Keep owner control and forensic traceability.

Flow:
1. Policy engine identifies a gated action.
2. Approval record binds actor, exact action, target, arguments hash, scope and expiry.
3. Owner approves or denies.
4. Execution rechecks approval, policy and current target state.
5. Append audit evidence.
6. Emergency stop halts new work and revokes active execution leases where feasible.

Acceptance:
- Audit records are tamper-evident and privacy-minimized.
- Approval cannot be replayed for a different action.
- Emergency stop is independent of model/agent cooperation.
- Stop behavior for already-running irreversible actions is explicitly documented.

### J15 — Continuous discovery and controlled improvement
**Goal:** Keep the system current without allowing unsafe self-modification.

Flow:
1. Discover new open-source tools, models, providers, frameworks and standards.
2. Collect license, maintainer, release, CVE, privacy, compatibility and cost evidence.
3. Score candidate against a documented rubric.
4. Test in isolated sandbox with fixtures.
5. Compare measurable benefit and regression risk.
6. Produce recommendation and proposed change.
7. Require approval before production adoption.

Acceptance:
- Discovery is read-only by default.
- No automatic install, code change, provider signup or external execution.
- License and supply-chain review precedes adoption.
- Improvements are benchmarked against baseline and reversible.

### J16 — Owner administration and diagnostics
**Goal:** Let the owner inspect system health and safely control configuration.

Capabilities to design:
- Health, model/provider availability, quota status and current degraded mode.
- Active tasks, queues, workers and pending approvals.
- Memory/knowledge management and export/delete.
- Tool/skill/MCP registry and permissions.
- Security events, audit verification and incident status.
- Backup/checkpoint status and restore readiness.
- Version compatibility and release state.
- Feature flags and policy configuration with safe defaults.

Acceptance:
- Administrative actions are not exposed as unrestricted model tools.
- Secrets never appear in diagnostic views/logs.
- Risky settings changes require confirmation and rollback.
- Existing local web console may be reused later if it meets requirements, but it does not replace the OpenCode Android chat UX.

### J17 — Backup, restore and disaster recovery
**Goal:** Recover from data loss, corruption, credential compromise or provider shutdown.

Flow:
1. Produce encrypted, integrity-checked backups under a documented schedule/retention policy.
2. Store recovery metadata separately from live DB.
3. Verify backups automatically without overwriting live data.
4. Perform isolated restore drills.
5. Reconcile task/session/message IDs, memory provenance and audit chains.
6. Recover credentials through owner-controlled rotation, not backup exposure.
7. Resume only after integrity and security gates pass.

Acceptance:
- RPO/RTO are defined from realistic free-tier constraints.
- Restore drill never overwrites production by default.
- Corrupt/tampered backups are detected.
- Key loss and key rotation have documented procedures.

### J18 — Upgrade, migration and rollback
**Goal:** Evolve server, plugin, schemas and providers safely.

Flow:
1. Discover update and compatibility impact.
2. Pin versions and generate migration plan.
3. Backup and validate in isolated environment.
4. Run migrations against disposable test copy.
5. Verify forward/backward compatibility and rollback feasibility.
6. Require approval for staging/production promotion.
7. Monitor after upgrade.

Acceptance:
- No unreviewed automatic production upgrade.
- Migrations are idempotent or safely resumable.
- Rollback limitations are explicit.
- Client/server/plugin version skew is detected before use.

### J19 — Release and post-release verification
**Goal:** Declare production ready only with complete evidence.

Flow:
1. Freeze candidate commit and dependency versions.
2. Run complete functional, integration, security, privacy, performance and recovery suites.
3. Independently review requirement-to-evidence traceability.
4. Confirm zero-cost and provider policy.
5. Verify backup and rollback.
6. Obtain owner approval for production deployment.
7. Deploy only to approved target.
8. Run smoke tests, client compatibility, data integrity and security checks.
9. Monitor and report residual blockers.
10. Declare full production release only when every mandatory acceptance criterion is verified or explicitly owner-accepted as a blocker (never silently waived).

Acceptance:
- Every requirement has evidence.
- No critical/high unresolved security finding unless owner explicitly accepts documented risk (critical safety controls cannot be waived where policy prohibits).
- Production deploy and post-deployment verification are separate approvals.
- Blocked owner/provider dependencies are not marked complete.

## 3. Cross-journey quality attributes

| Attribute | Required behavior | Evidence |
|---|---|---|
| Correctness | validated outputs; no fabricated completion | task acceptance + independent verifier tests |
| Reliability | durable state, idempotency, bounded retries, recovery | crash/reconnect/failure injection |
| Security | least privilege, sandbox, approvals, egress gate | threat model + adversarial tests |
| Privacy | data classification, secret rejection, deletion controls | privacy tests + redaction scans |
| Cost | no mandatory spend, no hidden billing | dependency bill of materials + provider terms review |
| Compatibility | pinned OpenCode client/server contract | route/event contract suite |
| Performance | adaptive bounded concurrency and graceful degradation | latency/resource/quota reports |
| Usability | clear status, approval, errors and limitations in native client | journey acceptance review |
| Maintainability | versioned adapters/contracts and documented decisions | architecture review + upgrade tests |
| Verifiability | each claim linked to reproducible evidence | traceability/evidence pack |

## 4. Global state model (experience-level proposal)

Every long-running request should expose one of these states:
- RECEIVED
- CLASSIFYING
- PLANNING
- AWAITING_APPROVAL
- QUEUED
- RUNNING
- WAITING_FOR_PROVIDER
- WAITING_FOR_OWNER
- VERIFYING
- COMPLETED
- COMPLETED_WITH_LIMITATIONS
- FAILED_RETRYABLE
- FAILED_FINAL
- CANCEL_REQUESTED
- CANCELLED
- BLOCKED

Transitions must be explicit, auditable and validated by the control plane. Model-generated text cannot directly set a task to COMPLETED.

## 5. Open requirements / unresolved product decisions

These are intentionally not guessed:
- Whether user-visible specialist selection is desired or only one primary assistant agent.
- Whether long-running progress should be represented as native tool events, assistant messages, child sessions or a combination.
- Preferred default behavior when a free provider quota is exhausted: queue automatically, ask first, or offer both by task type.
- Retention periods for chat transcripts, task logs, attachments and backups.
- Which attachment classes are allowed to leave the local/trusted boundary.
- Which low-risk tools may be pre-authorized.
- Which notifications/background behaviors are supported by the exact installed app version.
- Exact app/server build, which is a compatibility verification input, not a reason to stop architecture planning.

Do not block the overall plan waiting for these answers. Record alternatives and owner decision gates in the final blueprint.

## 6. Completion rule

This journey catalog is a broad first pass, not yet the final PRD. Each journey must later be mapped to exact API/event/data contracts, requirements IDs, security controls, test cases, evidence artifacts and implementation dependencies. Any gap discovered during later architecture research must be added here or to a linked canonical requirement catalog.

**No implementation or existing-code adjustment is authorized by this document.**
