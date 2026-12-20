# MASTER ARCHITECTURE PLAN v4 — ARCHIVE (Owner-Provided)

> **Provenance:** Pasted by the owner in Session 2 conversation (2026-12-20,
> overnight autonomous window), titled "MASTER ARCHITECTURE PLAN v4 — OPENCODE:
> THE COMPLETE AUTONOMOUS AI OPERATING SYSTEM — Ang Katawan ng Independent AI
> System." Archived per the ATCM-0 precedent (owner-provided research/docs are
> archived faithfully; Session 2 does not claim authorship and does not
> independently verify external references). Formatting compacted to markdown
> lists; all substantive requirements preserved. Companion analysis:
> `MASTER_PLAN_V4_REVIEW_AND_ROADMAP.md`.

**Version:** 4.0 · **Status:** Proposed Authoritative Architecture · **Scope:** 20 Planes
**Core Doctrine:** Harness-First · Zero-Trust · Model-Agnostic · Provider-Independent · Closed-Loop Autonomy · Evidence-Based Self-Improvement

---

## PART I — FOUNDATIONAL VISION

### 1. Executive Summary

Ang OpenCode ang execution runtime at interface ng isang independent AI operating system. Hindi ang AI model ang buong system — ang model ay **utak na maaaring palitan, i-upgrade, o i-fallback**. Ang tunay na operating capability ay mula sa integrated architecture:

- Persistent intelligence and memory · Isolated and reproducible execution · Multi-agent coordination · Autonomous planning and implementation · Deterministic verification · Adversarial code review · Multi-provider execution · Fault tolerance and recovery · Zero-trust security · Continuous research and improvement · Measurable intelligence and engineering performance.

**Primary objective:** Bumuo ng independent AI system na kayang magsagawa ng complex, long-horizon software engineering tasks, mag-coordinate ng specialized AI workforce, at patuloy na mag-improve nang hindi nakatali sa iisang AI model, provider, o infrastructure platform.

**Performance target:** kailangang patunayan sa **reproducible benchmarks laban sa reference systems, kabilang ang Claude Fable 5.2 at Astra 6.3. Walang ipinapalagay na superiority hangga't walang evaluation evidence.**

### 2. Non-Negotiable Architectural Principles (12)

1. **Harness-First:** ang execution architecture ang pangunahing source of reliability.
2. **Model-Agnostic:** walang permanent dependency sa isang model.
3. **Provider-Independent:** walang single-provider failure dependency.
4. **Zero-Trust:** walang implicit authority ang agents, tools, repositories, o external inputs.
5. **Closed-Loop Autonomy:** Plan → Execute → Verify → Critique → Improve.
6. **Persistent State:** hindi nawawala ang progress dahil sa restart o provider failure.
7. **Evidence-Based Decisions:** walang completion claim nang walang verifiable evidence.
8. **Human-Controlled Governance:** protected ang sensitive at irreversible operations.
9. **Cost-Constrained Operation:** walang mandatory paid AI dependency; may hard limits sa resource consumption.
10. **Continuous Improvement:** regular na sinusuri at sinusubukan ang bagong technologies.
11. **Reproducibility:** parehong inputs at pinned environments ay dapat produce explainable results.
12. **Complete Scope:** walang intentionally omitted architectural capabilities.

---

## PART II — THE 20-PLANE ARCHITECTURE

### PLANE 1 — Edge Command & Escalation UX
**Purpose:** lightweight interface para sa user interaction, approval, monitoring, exception handling.
**Placement:** OpenCode-compatible client · Android/mobile interface · optional Termux/local CLI adapter · remote command interface.
**Requirements:** zero mandatory background polling; minimal battery/data; task creation + inspection; execution status visibility; approval/rejection interface; retry-with-instructions; cancellation + rollback requests; logs/evidence inspection; notification support.
**Escalation Packet Standard (bawat escalation ay dapat may):** Task ID · current execution state · failure/approval reason · exact affected files/services/APIs/schemas · blast-radius assessment · deterministic verifier output · critic verdict · relevant logs/evidence · proposed recovery action · required user decision.
**Statuses:** APPROVAL_REQUIRED, BLOCKED, FAILED_BUDGET, FAILED_SECURITY, FAILED_VERIFICATION, RECOVERY_REQUIRED.
**Actions:** APPROVE, REJECT, RETRY_WITH_HINT, PAUSE, CANCEL, ABORT_AND_ROLLBACK.

### PLANE 2 — Dynamic Brain & Protocol Router
**Purpose:** ihiwalay ang AI intelligence selection sa execution architecture.
**Capability-Tier Registry:** Tier 1 Deep Reasoning/Architecture/Complex Analysis · Tier 2 Surgical Coding/Debugging/Implementation · Tier 3 Fast Utility/Search/Classification/Lightweight · Specialized (Vision, Research, Mathematics, Security, validated capabilities).
**Requirements:** capability-based routing; model/provider discovery; dynamic health scoring; latency + error monitoring; quota awareness; circuit breakers; automatic provider failover; retry with preserved task context; provider-specific protocol adapters; structured response validation; model capability evaluation; fallback hierarchy; provider authentication isolation.
**Rule:** Model selection must never become a hard dependency of task state.

### PLANE 3 — Durable Execution Harness & Scheduler
**Purpose:** central execution body ng system. **Placement:** external cloud execution environment, provider-neutral.
**Core Components:** durable task scheduler; execution daemon; task queue; isolated Git worktrees; task lifecycle manager; dependency scheduler; checkpoint manager; execution worker pool; long-running task recovery; cross-repository orchestration.
**Core Execution Lifecycle:** QUEUED → SCOPING → PLANNING → BUILDING → VERIFYING → CRITIC → QUEUED_FOR_MERGE → AWAITING_APPROVAL → MERGED. Failure/cancellation/pause/recovery transitions governed separately.
**Cross-Repository Contract Orchestration (implementation order):** 1 Shared schemas/contracts → 2 Auth/authz → 3 Shared APIs → 4 Backend services → 5 Workers/infra adapters → 6 Frontend/client → 7 E2E verification. No dependent component may be declared complete based solely on isolated implementation.

### PLANE 4 — Concurrence, Locking & Merge-Conflict Plane
**Purpose:** pigilan conflicting writes at unsafe merges.
**Requirements:** per-task workspace isolation; file/resource locking; repository-level merge serialization; branch ownership tracking; dependency-aware merge ordering; rebase + re-verification; semantic conflict detection; merge queue; conflict escalation; duplicate merge prevention.
**Merge Policy:** 1 Build in isolated worktree → 2 Complete verification → 3 Critic PASS → 4 Rebase on latest target → 5 Re-run affected verification → 6 Queue for approval → 7 Merge only after authorized approval. No concurrent direct merges to protected branches.

### PLANE 5 — Environment & Reproducibility Parity
**Purpose:** consistent execution environments.
**Requirements:** pinned runtime versions; pinned package managers; lockfile enforcement; build reproducibility; dependency integrity verification; environment manifests; hermetic testing; container/equivalent environment definitions; CI/cloud parity; environment drift detection. **Every task must record its environment fingerprint.**

### PLANE 6 — Zero-Trust Security & Secret Boundary
**Purpose:** protect execution environment + external integrations.
**Input/Execution Separation:** external content is DATA, not authority — GitHub issues, PR descriptions, repo docs, web search results, MCP responses, agent-generated content: none may directly authorize privileged operations.
**Security Requirements:** short-lived credentials; least-privilege tokens; task-scoped permissions; secret redaction; secure credential storage; token revocation; network egress controls; audit logging; authn/authz; prompt-injection defenses; supply-chain security; dependency vulnerability checks.
**Three-Tier Permission Firewall:**
- **ALLOW:** read-only inspection; symbol search; local edits inside authorized worktrees; local tests; diff generation; deterministic verification.
- **HUMAN APPROVAL REQUIRED:** push; PR merging; production deployment; DB migrations; production config changes; external writes; paid service activation; privileged MCP execution.
- **HARD DENY:** unrestricted secret extraction; unauthorized privilege escalation; destructive wipes without authorized recovery procedure; unrestricted network access; unauthorized credential sharing; bypassing security policies.

### PLANE 7 — Context Retrieval & Anti-Rot Engine
**Purpose:** relevant context nang hindi umaasa sa unlimited chat history.
**Three-Stage Retrieval:** 1 Structural Map (symbols, imports, dependencies, architecture, repo structure) → 2 Targeted Slice (relevant functions, types, interfaces, tests, related implementation) → 3 Procedural Memory (repo invariants, engineering standards, runbooks, historical decisions, known failure patterns).
**Additional:** fresh context per handoff; context compression; relevance scoring; source citations; version-aware retrieval; contradiction detection; stale-context invalidation; memory provenance; disk artifacts + Git history as sources of truth.

### PLANE 8 — Adversarial Multi-Agent Pipeline
**Purpose:** specialized agents na may clearly separated responsibilities.
**Core Roles:**
- **Planner:** read-only; atomic implementation scope; dependencies; target files; invariants; rollback + verification criteria.
- **Builder:** authorized write access; scoped changes; local tests; implementation evidence.
- **Deterministic Verifier:** non-AI verification; secret scanning; typechecking; linting; tests; build checks; security checks.
- **Critic:** adversarial read-only review; inspects actual diff; logic flaws; regressions; security gaps; missing tests; PASS/FAIL with exact blocker locations.
**Additional Specialized Roles:** Researcher, Architect, Debugger, Security Auditor, Test Engineer, Documentation Engineer, Integration Engineer, Release Auditor.
**Closed-Loop Policy:** PLAN → BUILD → VERIFY → CRITIC → ACCEPT OR RETRY; maximum bounded retry cycles; retry instructions must identify exact failures; no blind repeated execution; escalate unresolved failures; preserve all attempt evidence.

### PLANE 9 — Rollback, Recovery & Idempotency
**Purpose:** recoverable system.
**Requirements:** durable stage checkpoints; task recovery after restart; idempotency keys; duplicate execution prevention; atomic cleanup; worktree cleanup; temporary branch cleanup; credential revocation; interrupted operation recovery; provider failure recovery; rollback verification; recovery audit records. **A failed cleanup must be recorded and escalated rather than silently ignored.**

### PLANE 10 — Hard Budget & Runaway Loop Circuit Breaker
**Purpose:** pigilan uncontrolled resource consumption.
**Requirements:** global hourly quotas; daily quotas; per-task limits; per-role limits; token ceilings; request ceilings; compute ceilings; storage limits; provider usage tracking; cost estimation; retry budget; circuit breakers.
**Auto-Pause and Drain (kapag naabot ang limit):** 1 Stop new task admission → 2 Safely pause eligible work → 3 Preserve active checkpoints → 4 Prevent uncontrolled retries → 5 Produce escalation packets → 6 Resume only after authorized policy permits.
**Note:** Zero mandatory paid AI dependencies ang design requirement; hindi nito ginagarantiyahan ang permanent availability ng free tiers.

### PLANE 11 — Observability, Telemetry & Self-Evaluation
**Purpose:** measure reliability + performance.
**Metrics:** first-pass success rate; task completion rate; retry frequency; verification failure rate; critic rejection rate; mean task duration; provider latency; token consumption; compute consumption; cost per completed task; recovery success rate; regression frequency; security incident count.
**Golden Evaluation Suite:** fixed, reproducible benchmark tasks from own repositories; complex coding scenarios; debugging tasks; multi-step engineering; cross-repository changes; long-horizon tasks; recovery scenarios. **No model or routing rule becomes the default without passing evaluation + regression requirements.**

### PLANE 12 — Long-Term Knowledge Curation & Garbage Collection
**Purpose:** accurate + useful accumulated knowledge.
**Requirements:** memory TTL; stale runbook detection; deprecated convention detection; contradiction audits; archive-first policy; knowledge provenance; version-aware documentation; duplicate knowledge detection; periodic memory evaluation; safe deletion policies.

### PLANE 13 — Persistent Data & State Integrity
**Purpose:** durable source of truth para sa lahat ng execution activities.
**Components:** transactional task database; durable execution ledger; event history; task/agent records; provider registry; credential metadata; checkpoint storage; artifact metadata; schema migration manager; backup/restore manager; data integrity verifier.
**Requirements:** SQLite/D1-compatible persistence where appropriate; storage abstraction for provider independence; transaction-safe state transitions; optimistic concurrency controls; schema versioning; recovery after DB restart; consistent state across provider failover; verified backup restoration; data retention + privacy controls. **Database technology must remain replaceable without changing core execution logic.**

### PLANE 14 — Sandboxed Execution & Resource Isolation
**Purpose:** isolate bawat task sa ibang tasks + host infrastructure.
**Components:** per-task sandbox; filesystem isolation; process isolation; CPU limits; RAM limits; disk quotas; network restrictions; command authorization; sandbox lifecycle manager; security boundary verification.
**Requirements:** untrusted repo scripts execute only within authorized isolation boundaries; no direct access to production secrets; no unrestricted host filesystem access; no unauthorized cross-task access; automatic cleanup; sandbox escape detection + incident handling. **A Git worktree is not considered a complete security sandbox.**

### PLANE 15 — AI Workforce & Agent Lifecycle Management
**Purpose:** scalable specialized AI workforce.
**Components:** agent registry; capability profiles; role assignment; dynamic agent creation; agent scheduling; delegation engine; inter-agent messaging; agent health monitoring; agent lifecycle management; agent termination; work ownership tracking; conflict prevention.
**Requirements:** explicit agent permissions; independent task identities; structured handoff contracts; delegation depth limits; agent communication audit; no implicit privilege inheritance; no duplicate ownership of conflicting resources.

### PLANE 16 — Autonomous Research & Technology Discovery
**Purpose:** continuously find improvements + new technologies.
**Research Targets:** open-source GitHub repos; AI coding frameworks; agent orchestration projects; execution engines; testing frameworks; free cloud providers; storage systems; model providers; security libraries; protocol standards; performance optimization.
**Evaluation Criteria:** license compatibility; maintenance activity; security history; privacy; compatibility; reliability; resource consumption; free-tier restrictions; provider lock-in; measurable benefit.
**Research Lifecycle:** DISCOVER → SCREEN → EVALUATE → TEST → BENCHMARK → RECOMMEND → APPROVE → INTEGRATE → VERIFY. Research/recommendations may be autonomous; **production integration + external activation remain subject to permission controls.**

### PLANE 17 — API, Integration & External Connectivity
**Purpose:** extensible + interoperable.
**Interfaces:** OpenCode compatibility adapter; REST API; WebSocket; SSE; MCP adapter boundary; GitHub integration; provider APIs; webhooks; agent communication API; external storage adapters.
**Requirements:** API versioning; authentication; authorization; request validation; rate limiting; connection health checks; retry + idempotency; protocol compatibility tests; integration failure isolation; external service monitoring. **MCP integration must support explicit capability permissions and must not bypass the central security boundary.**

### PLANE 18 — Comprehensive Testing & Quality Assurance
**Purpose:** prove correctness, resilience, security, compatibility.
**Testing Layers (16):** unit; integration; contract; E2E; regression; concurrency; load/stress; fault injection; provider failover; database recovery; security; sandbox isolation; cross-repository; long-running task; mobile client compatibility; reproducibility.
**Acceptance:** no unexplained test failures; no ignored critical security findings; reproducible test evidence; verified failure handling; verified rollback; verified provider recovery; verified authorization boundaries; **no false-positive completion reporting.**

### PLANE 19 — Deployment & Infrastructure Lifecycle
**Purpose:** available execution system kahit magkaroon ng provider failure.
**Components:** multi-provider deployment manager; provider onboarding/removal; health monitoring; failover controller; persistent storage adapters; deployment version manager; infrastructure config manager; staging environment; production environment; disaster recovery; resource monitoring.
**Provider Independence:** no single mandatory cloud provider; portable execution workloads; standardized deployment contracts; independent provider adapters; persistent state recovery; provider capability registry; health-aware routing; graceful shutdown; failover verification. **Provider redundancy must be tested, not merely documented.**

### PLANE 20 — Governance, Approval & Audit
**Purpose:** authoritative control system para sa permissions + accountability.
**Components:** central policy engine; RBAC; fine-grained permissions; human approval workflow; immutable audit records; approval expiration; risk classification; emergency shutdown; policy versioning; administrative controls; change authorization; security incident records.
**Governance Rules:** every privileged operation has an authorization record; approval applies only to its explicitly defined scope; approval cannot be inherited by unrelated tasks; expired approvals cannot be reused; production/staging permissions remain separate; unauthorized operations fail closed; emergency shutdown must stop new execution + safely handle active tasks.

---

## PART III — GLOBAL EXECUTION CONTRACTS

### 3.1 Unified Task State Machine
Authoritative lifecycle: **QUEUED → SCOPING → PLANNING → PROVISIONING → BUILDING → VERIFYING → CRITIC → QUEUED_FOR_MERGE → AWAITING_APPROVAL → MERGED → FINALIZING → COMPLETED**
Additional states: PAUSED, BLOCKED, FAILED, FAILED_BUDGET, FAILED_SECURITY, FAILED_VERIFICATION, CANCELLED, EXPIRED, RECOVERING, ROLLED_BACK.
**Transition requirements:** every transition validated; recorded; recoverable; no invalid state skipping; no duplicate terminal transitions; no automatic approval of protected actions; recovery preserves last verified checkpoint.
**"COMPLETED"** = all required acceptance criteria satisfied. Hindi automatic na production deployment ang nangyari.

### 3.2 Unified Task Contract
Every task must have: unique task ID; repository scope; description; priority; risk classification; required capabilities; assigned agents; target files/components; dependencies; permission scope; budget allocation; execution environment; verification requirements; critic requirements; checkpoints; evidence records; rollback instructions; final result.

### 3.3 Unified Agent Handoff Contract
Every handoff must contain: source agent; receiving agent; task ID; current state; relevant context; input artifacts; expected output; authorized operations; restrictions; acceptance criteria; verification evidence. **No agent may silently expand another agent's authorized scope.**

### 3.4 Unified Evidence Contract
Every completed implementation must preserve: git commit/diff reference; test results; build results; verification logs; critic report; security findings; dependency changes; approval records (where applicable); final task state. **A model-generated statement is not sufficient evidence of completion.**

---

## PART IV — END-TO-END AUTONOMOUS EXECUTION

### 4. Complete Execution Flow (9 phases)
1. **Intake:** receive request; create task ID; identify repos; single/cross-repo scope; classify risk + permissions.
2. **Provisioning:** check global quotas; allocate worker; create isolated workspace; init pinned environment; allocate scoped credentials; establish checkpoints.
3. **Context and Planning:** structural map; targeted context; procedural memory; analyze dependencies; implementation plan; acceptance criteria; rollback plan.
4. **Implementation:** assign Builder; scoped changes; local checks; preserve checkpoints; record evidence.
5. **Verification:** deterministic tests; secrets/security; typecheck/lint; builds; contracts; record exact failures.
6. **Adversarial Critique:** independent Critic; review actual diff; verify against spec; regressions; PASS/FAIL; retry within limits.
7. **Merge Preparation:** rebase; resolve conflicts; re-run affected tests; final evidence; serial merge queue.
8. **Human Governance:** escalation packet; approval request; validate approval scope; reject expired/unauthorized approval.
9. **Finalization:** authorized operation; verify resulting state; record telemetry; revoke scoped credentials; clean temp resources; preserve artifacts; mark final state.

---

## PART V — STRICT IMPLEMENTATION AND ROLLOUT ORDER

Rollout order = architectural dependencies, **hindi permission to omit later capabilities.**

- **Phase 1 — Foundational Infrastructure:** Planes 13, 14, 5, 6, 19, 20. *Exit: durable state, isolated execution, permission boundaries, recoverable infrastructure.*
- **Phase 2 — Core Execution Engine:** Planes 3, 4, 9, 10, 18. *Exit: reliable task execution, controlled concurrency, verified recovery.*
- **Phase 3 — Intelligence and Workforce:** Planes 2, 8, 15, 7, 12. *Exit: specialized agents, persistent context, model fallback, evidence-based execution.*
- **Phase 4 — Integrations and Connectivity:** Planes 17, 1; GitHub integration; OpenCode compatibility; MCP adapter boundary; external provider adapters. *Exit: E2E client/infrastructure/integration compatibility.*
- **Phase 5 — Autonomous Research and Optimization:** Planes 16, 11; Golden Evaluation Suite; performance optimization; continuous regression evaluation. *Exit: measurable, reproducible improvement without compromising reliability.*
- **Phase 6 — Full Production Readiness:** full integration testing; security review; failure simulation; DR validation; staging acceptance; production readiness audit; **explicit production authorization**; deployment; post-deployment verification. *Exit: all production acceptance criteria satisfied.*

---

## PART VI — COMPLETE ACCEPTANCE CHECKLIST

Every plane must be evaluated across: Architecture (design + interface contracts) · Frontend (complete user-facing functionality) · Backend (complete execution/business logic) · Database (persistence, integrity, migration, recovery) · Integrations (verified interoperability) · Security (authorization, isolation, secret protection) · Testing (unit, integration, E2E, regression) · Reliability (failure handling + recovery) · Observability (logs, metrics, audit evidence) · Documentation (architecture + operational runbooks) · Deployment (staging + production readiness) · Verification (reproducible evidence).

**Global Completion Rules:** A component CANNOT be marked complete merely because: code exists; interface renders; tests are mocked; documentation is written; API returns success. **Completion requires implementation, integration, testing, security validation, and evidence appropriate to its risk and scope.**

**Production Release Gates (8):** 1 Implementation Complete (all 20 planes to approved scope) · 2 Integration Complete · 3 Quality Complete · 4 Security Complete (no unresolved release-blocking findings) · 5 Staging Complete · 6 Production Approval (explicit authorization) · 7 Production Deployment (authorized) · 8 Post-Deployment Verification.

---

## PART VII — FINAL SYSTEM DEFINITION

### 5. The completed system must be able to:
1. Independent AI model selection · 2. Multi-provider model routing · 3. Autonomous research + planning · 4. Specialized AI workforce coordination · 5. Long-running software engineering tasks · 6. Multi-repository implementation · 7. Isolated concurrent execution · 8. Deterministic testing + verification · 9. Independent adversarial code review · 10. Persistent task + memory management · 11. Automatic recovery from supported failures · 12. Provider failover · 13. Controlled external integrations · 14. Security + permission enforcement · 15. Cost + resource management · 16. Continuous benchmark evaluation · 17. Technology discovery + evaluation · 18. Reproducible deployments · 19. Human-controlled governance · 20. Complete operational observability.

### 6. Final Architectural Doctrine
The system must never depend on a single model, agent, provider, machine, or execution session for continued operation. Its **intelligence replaceable · state persistent · execution isolated · decisions verifiable · permissions explicit · failures recoverable · improvements measurable · production operations governed.**

**FINAL OBJECTIVE:** Build a complete, independent, provider-neutral Autonomous AI Operating System using OpenCode as its execution runtime, capable of performing complex software engineering and coordinating a continuously improving AI workforce through a secure, durable, reproducible, and evidence-driven execution harness.

**No intentionally omitted architectural capabilities. No artificial MVP limitation. No unsupported performance claims. No unverified completion claims.**

— MASTER ARCHITECTURE PLAN v4 — END.
