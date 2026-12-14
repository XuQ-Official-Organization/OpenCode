# Pre-Coding Research and Decision Gates

**Status:** Mandatory before implementation starts.

## Gate 1 — Product definition
- [ ] Confirm product name and scope.
- [ ] Confirm target user workflows and priority workload families.
- [ ] Define what "surpass Fable 5.2 and Astra 6.3" means in measurable terms.
- [ ] Confirm exact reference model/provider identifiers and whether comparable access is available.
- [ ] Separate harness-performance goals from raw-model-reasoning goals.

## Gate 2 — OpenCode feasibility
- [ ] Record installed OpenCode version and build provenance.
- [ ] Verify documented Server API/SDK operations for health, authentication, sessions, messages, status/events, cancellation, and model selection.
- [ ] Verify whether session model settings can be explicitly set and read.
- [ ] Verify event streaming/polling and reconnect behavior.
- [ ] Verify Android process death, background restrictions, battery, memory, and local network behavior.
- [ ] Record gaps, unsupported operations, and fallback plan.

## Gate 3 — Architecture completeness
- [ ] Context/container diagram.
- [ ] Component responsibility and dependency matrix.
- [ ] Sequence diagrams for create/plan/execute/pause/resume/recover/verify.
- [ ] State machine and transition table.
- [ ] API schemas and error taxonomy.
- [ ] Logical/physical data model and migration strategy.
- [ ] Event and checkpoint formats.
- [ ] Storage, retention, export, deletion, backup, and restore design.
- [ ] Local, remote, and hybrid deployment decision.

## Gate 4 — Intelligence design
- [ ] Task classification and planning strategy.
- [ ] Acceptance-criteria generation and validation.
- [ ] Context assembly and knowledge retrieval strategy.
- [ ] Model capability registry evidence requirements.
- [ ] Adaptive single-agent/multi-agent policy.
- [ ] Retry, self-correction, and recovery policy.
- [ ] Independent verification/review criteria.
- [ ] Model-switching and provider-failure behavior.

## Gate 5 — Security and governance
- [ ] Threat model and trust boundaries.
- [ ] Identity, role, and project access model.
- [ ] Tool and MCP allowlist/denylist policy.
- [ ] Exact-scope approval contract and separation of duties.
- [ ] Secret handling, redaction, rotation, and no-secret-storage policy.
- [ ] Prompt-injection defense and untrusted data rules.
- [ ] Workspace isolation and network egress policy.
- [ ] Audit, retention, incident response, kill switch, and recovery.

## Gate 6 — Benchmark readiness
- [ ] Baseline OpenCode task suite.
- [ ] Held-out competitive task suite.
- [ ] Scoring rubric and evaluator agreement process.
- [ ] Model/version/configuration pinning.
- [ ] Trial count and variance methodology.
- [ ] Cost, latency, safety, and Android resource metrics.
- [ ] Regression policy and benchmark leakage controls.

## Gate 7 — Delivery and operations
- [ ] Full module dependency graph and implementation sequence.
- [ ] Frontend/backend/database/integration/test/security/deployment plan.
- [ ] CI, test, scan, build, artifact, and release workflow.
- [ ] Observability and support runbooks.
- [ ] Backup/restore and rollback procedure.
- [ ] Staging and production approval gates.
- [ ] Maintenance, upgrade, compatibility, and deprecation policy.

## Exit rule

Application coding may begin only after all mandatory decisions are either accepted or explicitly recorded as deferred with owner, rationale, risk, and mitigation. Any deferred decision that affects security, data integrity, runtime feasibility, or benchmark validity blocks implementation.

A user review of this plan is required before the coding phase. Read-only research and documentation refinement may continue.
