# Master Strategy and Complete Execution Plan

**Status:** Proposed master plan — review required before implementation  
**Version:** 1.0  
**Planning rule:** No application code begins until the pre-coding exit criteria in this plan are reviewed and accepted.

## 1. Ambition and measurable definition of success

The ambition is to build an AI system that can outperform the user's named reference systems, Claude Fable 5.2 and Astra 6.3, on a clearly defined set of real-world tasks and operating conditions.

"Surpass" must be treated as an empirical target, not a promise. It has at least four distinct dimensions:
1. **Raw reasoning capability:** the quality of the underlying model's reasoning. A control plane cannot automatically make a fixed model intrinsically smarter.
2. **End-to-end task performance:** whether the complete system reliably completes complex objectives with correct outputs.
3. **Operational intelligence:** long-horizon planning, continuity, memory, recovery, tool coordination, and autonomous progress within policy.
4. **Trustworthiness:** evidence-backed completion, security, low false-success rate, explainability, and safe handling of privileged actions.

AûXQént's first competitive strategy is to outperform reference systems in dimensions 2–4 through better orchestration, durable state, context, verification, and governance. Raw reasoning superiority is a separate research track requiring access to a model or training approach that can demonstrate it.

## 2. Product boundary

- **Product:** AûXQént Intelligence System.
- **Initial execution runtime:** OpenCode.
- **Inference:** model/provider selected through OpenCode or a deliberately integrated provider adapter.
- **AûXQént responsibility:** cross-session task lifecycle, planning, durable memory, checkpoint/recovery, evidence, verification, governance, observability, evaluation, and adaptive orchestration.
- **Not duplicated:** OpenCode's native model selection, agents/subagents, MCP, tools, plugins, permissions, sessions, editor, and server capabilities unless a verified gap requires an extension.
- **Future research:** AétherX foundation-model research is a separate optional track, not a prerequisite for a strong AûXQént harness.

## 3. Strategic pillars

### P1 — Reliable long-horizon execution
Turn a broad objective into a versioned dependency graph. Persist task and step state outside chat context. Resume safely after app closure, Android process death, server restart, network loss, or provider failure.

### P2 — High-quality project memory
Maintain project-scoped, provenance-aware knowledge: architecture, decisions, constraints, code maps, prior failures, and verified summaries. Use retrieval with freshness, confidence, access control, and supersession—not an unbounded transcript dump.

### P3 — Adaptive planning and orchestration
Classify task complexity and risk. Use a single execution agent by default. Use parallel workers only for genuinely independent tasks with measurable expected benefit, bounded budgets, isolated workspaces, and conflict reconciliation.

### P4 — Evidence-first verification
Translate user intent into acceptance criteria before execution. Use deterministic tests and artifact inspection first. Independent review is added for high-risk or subjective outputs. The model cannot mark its own work verified.

### P5 — Recovery and self-correction
Detect failures, classify their causes, preserve attempt history, and recover from the last safe checkpoint. Retry only transient/idempotent work. Do not replay uncertain non-idempotent actions.

### P6 — Model/provider independence
Use capability metadata verified from actual runtime/provider behavior. Separate task policy from model-specific syntax. Allow model substitution without redesigning the task engine. Do not imply that a model is available or free unless verified.

### P7 — Governance and security
Enforce authorization outside model prompts. Exact-scope approvals, least privilege, secrets isolation, audit history, and deny-by-default controls apply at every side-effect boundary.

### P8 — Continuous measured improvement
Maintain a stable benchmark suite. Test one harness change at a time where feasible. Keep an optimization only if repeatable gains exceed cost, latency, complexity, and safety regressions.

## 4. Complete system capability map

1. Identity, roles, and project registry.
2. Task intake, normalization, and clarification.
3. Objective decomposition and acceptance-criteria compiler.
4. Planning and dependency graph.
5. Durable task/step execution engine.
6. OpenCode runtime adapter and compatibility layer.
7. Model/provider capability registry and optional routing.
8. Project knowledge ingestion, indexing, retrieval, and freshness.
9. Checkpoint, resume, retry, and recovery.
10. Event collection, observability, and audit.
11. Verification engine and evidence store.
12. Governance, approvals, and policy enforcement.
13. Adaptive collaboration and workspace isolation.
14. Evaluation, benchmarking, and harness optimization.
15. User interface, task timeline, approvals, and evidence reporting.
16. Administration, configuration, retention, backup, restore, and incident controls.
17. Integration adapters for GitHub and other approved services.
18. Optional future research: model adaptation/fine-tuning or foundation-model development, subject to data rights, compute, funding, and independent evaluation.

## 5. Delivery tracks

These tracks may overlap in planning, but dependencies and release gates remain mandatory.

| Track | Scope | Exit evidence |
|---|---|---|
| T0 Product research | Competitive target definition, user journeys, constraints, capability gap analysis | Approved product requirements and target scorecard |
| T1 Runtime feasibility | OpenCode version/API/SDK, auth, sessions, model handoff, event availability | Working read-only/isolated proof and adapter contract |
| T2 Core platform | Identity, projects, API, persistence, task state machine | Contract, migration, concurrency, and authorization tests |
| T3 Intelligence workflow | Intake, planner, dependency graph, adaptive orchestration | Planning quality benchmark and deterministic state tests |
| T4 Memory and continuity | Knowledge store, retrieval, checkpointing, recovery | Retrieval quality, restart/reconnect, and no-duplicate-side-effect tests |
| T5 Verification and trust | Acceptance compiler, evidence, approval/policy engine | False-completion, security, approval replay, and evidence tests |
| T6 Model ecosystem | Capability registry, optional routing, provider adapters | Verified model availability and controlled routing evaluation |
| T7 User experience | Android/desktop UX, monitoring, approvals, reports | End-to-end usability and accessibility evidence |
| T8 Evaluation and optimization | Baseline suite, comparative experiments, regression gates | Reproducible results and documented limitations |
| T9 Release operations | Backup/restore, incident response, staging, production readiness | Security sign-off, rollback proof, explicit release approval |

## 6. Dependency order and implementation sequence

### Phase 0 — Research and specification (current phase; no application coding)
- Confirm product scope and working names.
- Define exactly what "surpass Fable 5.2 and Astra 6.3" means by workload and scoring.
- Audit current OpenCode capabilities and installed Android/Termux runtime.
- Record system constraints: device memory, battery, network, server uptime, storage, and remote execution options.
- Finalize system context diagram, component boundaries, trust boundaries, and deployment profiles.
- Complete module requirements, contracts, acceptance criteria, error taxonomy, state machine, and data lifecycle.
- Finalize threat model, privacy policy, secret handling, approval matrix, retention, backup, and restore design.
- Select benchmark methodology and baseline fixtures.
- Record architecture decisions and unresolved questions.
**Exit:** all pre-coding checklist items reviewed and approved.

### Phase 1 — Runtime feasibility proof
- Confirm exact OpenCode version and supported API/SDK.
- Verify authentication, health, session creation, message submission, status/events, cancellation, and session continuity.
- Verify how the selected model is resolved per session; do not assume app selection automatically configures an external controller.
- Measure Android process death, reconnect, battery, memory, and network behavior.
- Document unsupported capabilities and fallback behavior.
**Exit:** adapter contract can be implemented without relying on undocumented behavior.

### Phase 2 — Secure platform foundation
- Identity, membership, roles, project scope, API validation.
- Database and migration framework selected from measured deployment needs.
- Task, step, attempt, event, evidence, and approval persistence.
- State machine, idempotency, leases, concurrency, audit.
**Exit:** security and persistence contract suites pass.

### Phase 3 — Durable execution
- OpenCode adapter.
- Scheduler, worker lifecycle, checkpoints, pause/resume/cancel.
- Reconciliation for orphaned sessions and uncertain outcomes.
- Bounded retry and dead-letter/blocked workflows.
**Exit:** failure-injection and recovery tests pass.

### Phase 4 — Planning and project intelligence
- Acceptance-criteria compiler and planner.
- Dependency graph and plan revisions.
- Project knowledge ingestion, provenance, retrieval, ranking, freshness, and access control.
- Context budget and relevance evaluation.
**Exit:** planning and retrieval benchmarks meet predeclared thresholds.

### Phase 5 — Verification and governance
- Deterministic verification pipeline.
- Evidence integrity and evidence-to-criterion mapping.
- Approval center and policy checks at execution boundary.
- Prompt-injection and secret-leakage defense.
**Exit:** false-completion and security invariants pass.

### Phase 6 — Adaptive intelligence
- Capability registry and model routing only where verified.
- Adaptive single-agent/multi-agent policy.
- Optional independent review for high-risk tasks.
- Cost, latency, and resource budgets.
**Exit:** controlled experiments demonstrate net improvement over simpler strategies.

### Phase 7 — Full product experience
- Mobile-first and desktop workflows.
- Project/task views, plan timeline, event stream, evidence viewer, approvals, settings, diagnostics.
- Accessibility, offline/reconnect, notifications, admin, backup/restore.
**Exit:** full end-to-end journeys work without placeholder controls.

### Phase 8 — Comparative evaluation and optimization
- Compare plain OpenCode, AûXQént + same OpenCode model, and reference systems when equivalent access is available.
- Run repeated trials, blind scoring where possible, and regression suites.
- Publish successes, failures, costs, latency, uncertainty, and limitations.
**Exit:** predeclared competitive targets are met for named workload classes; no unsupported universal claim.

### Phase 9 — Security, staging, and release
- Independent security review, privacy review, load/resource tests, restore drill, rollback rehearsal.
- Staging writes/deployment only after explicit approval.
- Present release evidence and unresolved risks.
- Production deployment only after explicit approval.
- Post-release monitoring and rollback readiness.
**Exit:** production readiness accepted and post-deployment checks pass.

## 7. Architecture and technology decisions to resolve before coding

No technology is locked merely by appearing in an example. Evaluate:
- Local-first, remote-first, or hybrid deployment.
- SQLite vs PostgreSQL based on concurrency, durability, backups, and remote workers.
- Durable job queue/scheduler approach.
- Object/artifact storage and content-addressed evidence.
- OpenCode Server API vs SDK integration boundary.
- Authentication and identity provider.
- Search/index strategy for project knowledge.
- Event transport and observability stack.
- Android background execution constraints and reliable remote worker option.
- Isolation model for parallel agents/worktrees.
- Model capability schema and provider adapter contracts.
- Backup, retention, export, and deletion policy.

Each decision requires an ADR with alternatives, trade-offs, security impact, operational cost, and evidence.

## 8. Resource and cost strategy

- Preserve a no-paid-AI default.
- Prefer the user's already available OpenCode model/provider configuration.
- Do not assume free tiers are stable, unlimited, or production-safe; record limits and availability.
- Use small local services only when device resource tests show they are sustainable.
- Avoid always-on Android workloads that cause battery drain; consider remote execution only after explicit infrastructure and cost approval.
- Cache verified, non-sensitive context; do not cache secrets or untrusted instructions as policy.
- Budget tokens, concurrency, storage, and runtime duration per task.

## 9. Project governance and change control

- This plan is the top-level source of truth; detailed module specs and ADRs must remain consistent with it.
- Every requirement has an ID, owner, dependencies, acceptance criteria, and evidence location.
- Scope changes require a decision record and impact analysis.
- No module is marked complete on documentation or UI alone.
- No PR merge, staging write, production DB/settings/secrets change, paid provider activation, external MCP execution, or production deployment without explicit user approval.
- Read-only research and repository inspection may continue within existing authorization.

## 10. Competitive target and honest claim policy

The goal is to beat the named reference systems on defined end-to-end workloads, not to claim that an orchestration layer universally exceeds the underlying frontier model's intelligence. If Fable 5.2 or Astra 6.3 cannot be accessed under comparable conditions, report them as untested reference targets—not as beaten or lost.

AûXQént may claim a measured win only when:
- same task fixtures and scoring rubric are used;
- conditions and tool permissions are documented;
- enough repeated trials characterize variance;
- outputs are evaluated against objective acceptance criteria;
- security and false-completion metrics are included;
- cost and latency are reported;
- results are reproducible by another reviewer.

## 11. Pre-coding decision gate

Do not begin application implementation until:
- The user approves the product scope and competitive scorecard.
- OpenCode runtime/API feasibility is verified.
- The architecture and data model are internally consistent.
- Module acceptance criteria and dependencies are complete.
- Threat model and approval matrix are reviewed.
- Deployment and Android resource strategy are documented.
- Benchmark fixtures, scoring, and baseline methodology are ready.
- Open decisions and risks are visible, not silently guessed.

## 12. Final definition of complete

The project is complete only when all planned modules and integrations are implemented, integrated, tested, secured, documented, operationally supported, benchmarked, staged with approval, production-approved, deployed with approval, and post-deployment verified. There are no intentionally omitted core capabilities; any deferred item must be explicitly disclosed and accepted rather than hidden.
