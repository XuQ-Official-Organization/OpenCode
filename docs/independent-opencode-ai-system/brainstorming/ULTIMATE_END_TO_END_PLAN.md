# Session 2 — Ultimate End-to-End Plan (Planning-First, No Implementation Yet)

**Plan version:** 1.0-draft (Baseline v1.0 planning closure applied)  
**Date:** 2026-12-19  
**Status:** Planning package complete for owner review — PENDING EXPLICIT OWNER APPROVAL; implementation NOT authorized. Planning artifacts complete at design level; implementation verification NOT started, external/pin/topology items explicitly blocked.  
**Planning branch:** `docs/session2-ultimate-vision-brainstorm`  
**Implementation authority:** NONE until the owner approves the completed blueprint and separately authorizes implementation.

## 1. Owner's controlling direction

The complete plan comes first. Existing implementation adjustments come later.

1. Do not modify, refactor, replace, delete, migrate, merge or integrate existing implementation during planning.
2. Preserve all existing source code, modules, tests, migrations, docs, evidence and original session history. Treat them as reusable assets and evidence to evaluate—not as constraints that force the final architecture.
3. Complete the entire target design independently at the capability/requirements level before deciding how to adapt existing code.
4. Only after the full plan is complete, internally consistent, reviewed and owner-approved, create a separate **Existing Implementation Adaptation Plan** mapping every target capability to reuse/refine/extend/new/replace/retire. No item is discarded without explicit owner approval and a verified replacement/rollback path.
5. After the adaptation plan is approved, produce the **Complete Master Implementation Prompt**. That prompt must carry the whole blueprint, boundaries, work order, tests, evidence requirements, approval gates, blocked work and owner-only actions.
6. Then implementation proceeds through verified phases, with no unauthorized staging writes, production changes, merges, paid services, provider activations or external MCP execution.
7. External provider onboarding and owner-only tasks are intentionally placed near the end, after internal design, code, integration simulation, security and test readiness wherever possible.
8. The end goal is full production readiness and release, but production release occurs only after explicit owner approval and complete evidence. A blocked requirement is reported as blocked, never falsely marked complete.

## 2. What "complete plan" means

The blueprint is not complete until every capability is described at a level that an implementation team can build and independently verify it. Each requirement must have:

- Unique requirement ID and plain-language purpose.
- User journey and expected behavior.
- Functional requirements and non-functional constraints.
- API, event, data and state contracts.
- Trust boundary, threat, abuse case and security control.
- Failure modes, retry/idempotency, recovery and rollback behavior.
- Resource, quota, privacy, cost and provider dependencies.
- Acceptance criteria and automated/manual verification method.
- Dependencies and sequencing.
- Evidence artifact required for acceptance.
- Classification: internal-buildable, owner-only, external-provider-dependent, policy-blocked, or not technically feasible under current constraints.
- Traceability to architecture component and later implementation phase.

A feature cannot be omitted merely because it is hard. It must be designed, classified and either planned, explicitly blocked, or presented to the owner for a conscious scope decision.

## 3. Product target and non-negotiable constraints

### 3.1 Product target
A personal, owner-only AI operations and assistant system accessed primarily through the owner's existing OpenCode Android app. The backend supplies the intelligence, orchestration, workforce, memory, tools, governance, model routing and operational capabilities needed to approximate a high-end paid-plan assistant experience while using only legitimate free access.

### 3.2 Capability ambition
- High-quality general assistance, research, writing, analysis, coding and planning.
- Multi-step reasoning with planning, execution, independent verification and clear uncertainty.
- 1,000+ logical agent/role profiles, instantiated on demand.
- Durable task orchestration, resumability, memory and knowledge.
- Tool/skill ecosystem with safe permissioning.
- Provider diversity and fallback where legitimately available.
- Continuous ecosystem discovery and controlled improvement.
- Native OpenCode Android UX; backend-first customization.
- Full auditability, privacy controls, security and disaster recovery.

### 3.3 Hard constraints
- Mandatory cost must remain $0.
- No payment card, billing activation, paid credits, paid trial, subscription or prepaid spend.
- Normal signup/sign-in is acceptable.
- Provider free-tier terms, rate limits and regional eligibility must be respected; no quota circumvention or account rotation.
- Free-tier sleep, quota exhaustion and reduced throughput are acceptable if handled honestly.
- Secrets must never enter model memory, logs, documentation, benchmark fixtures or untrusted providers.
- No paid reference-model benchmark without explicit owner approval.
- External MCP execution disabled until separately approved.
- Android client remains the preferred frontend; no replacement native app unless the owner later changes scope.
- No implementation until the completed blueprint is approved.
- No PR merge, staging write, production database/config/secret change, paid AI activation, provider connection or production deployment without explicit authorization.
- Do not resume or mutate the original Session 2 conversation/database without a separate recovery plan and explicit approval.

## 4. Complete planning work breakdown

The plan is intentionally organized into design workstreams. These are not implementation phases yet.

### P0 — Governance, scope and decision system
Deliverables:
- Owner vision and constraints (already recorded; reconcile all answers).
- Glossary and definitions: logical agent, active worker, task, run, attempt, session, message, tool, skill, provider, approval, evidence.
- Requirement ID scheme and traceability rules.
- Decision log / ADR template.
- Risk register and assumption register.
- Change-control policy and approval matrix.
- Explicit non-goals, blocked scope and infeasibility process.
Exit: one authoritative scope with no contradictory owner decisions.

### P1 — Product experience and complete user journeys
Design journeys for:
- First connection and secure pairing.
- Normal chat and model/agent selection.
- Research with sources and evidence.
- Coding and repository operations.
- Multi-step project/task execution.
- Multi-agent collaboration and synthesis.
- Long-running tasks, progress, pause/resume/cancel.
- File/image/context attachment and privacy classification.
- Memory creation, inspect, correction, retrieval, export and deletion.
- Tool permissions, approval prompts, denial and revocation.
- Provider quota exhaustion, fallback and no-provider-available behavior.
- Offline, server sleep, network loss, reconnect and recovery.
- Account/provider onboarding and owner-only steps.
- Admin, audit, diagnostics, backup and disaster recovery.
For each journey: entry state, actions, screens/UX behavior, backend transitions, success, failure, recovery and user-visible explanation.
Exit: end-to-end journey coverage and no invisible backend-only assumptions.

### P2 — OpenCode Android compatibility and integration architecture
- Pin client/server version and official schema.
- Map all required Android journeys to OpenCode API/event contracts.
- Evaluate plugin-only, compatible façade, hybrid and alternative extension patterns.
- Specify authentication, pairing, TLS, session/message/task identity mapping.
- Specify transcript/parts, streaming, event replay/resync, cancellation and idempotency.
- Specify permissions/forms, tools, agents/models, attachments/media, terminal and push behavior.
- Define version skew, upgrade and rollback.
- Keep existing IOAIS local API separate and protected unless a future approved boundary is proven.
Exit: a tested-on-paper, versioned client/server contract design with explicit unsupported/experimental features.

### P3 — Intelligence and reasoning system
Design:
- Request understanding, intent classification and ambiguity handling.
- Task complexity/risk/cost estimation.
- Model capability selection and routing.
- Planner/executor/verifier patterns and alternatives.
- Search/retrieval/tool-augmented reasoning.
- Parallel vs sequential reasoning and disagreement resolution.
- Context assembly, compression, citations and provenance.
- Structured outputs, code execution and multimodal handling.
- Confidence/uncertainty calibration, abstention and correction.
- Hallucination checks and evidence requirements.
- User-facing synthesis and transparent status.
- Model-independent fallback when no hosted model is available.
Exit: capability-specific reasoning architecture with measurable evaluation criteria and quota-aware policies.

### P4 — Workforce and orchestration
Design:
- Role taxonomy, capability ontology and profile schema.
- 1,000+ logical profiles without 1,000 active processes.
- Dynamic instantiation, lifecycle, identity and isolation.
- Supervisor/planner/worker/reviewer/verifier/security roles.
- Separation of duties and no self-approval/self-verification.
- Task DAG, dependencies, queue priority, fairness and scheduling.
- Leases, fencing, idempotency, retries, deadlines and cancellation.
- Worker budgets, context isolation and output contracts.
- Conflict resolution, consensus and synthesis.
- Dead-letter, pause/resume, checkpoint and crash recovery.
- Concurrency limits by CPU/RAM, provider, model, task and account quota.
Exit: complete state machine and resource-bounded execution model.

### P5 — Memory, knowledge and personalization
Design:
- Short-term conversation context vs durable user memory vs project knowledge vs episodic task history.
- Storage boundaries, data classification and retention.
- Source provenance, trust, freshness and conflict resolution.
- Retrieval/index strategy, hybrid search and relevance scoring.
- Context budget and compression.
- User inspect/edit/correct/export/delete controls.
- Forget/delete propagation and backup retention policy.
- Secret/PII filtering and prompt-injection/poisoning defenses.
- Learning only from verified outcomes and owner-approved feedback.
Exit: lifecycle and privacy model with deletion/restore acceptance criteria.

### P6 — Models, providers and gateway
Design:
- Provider-neutral adapter interface.
- Chat/completion/responses protocols and streaming normalization.
- Tool calling, JSON schema, structured output and multimodal capability matrix.
- Context-window/token accounting and usage reporting.
- Quota ledger, reserve, cooldown, reset and concurrency rules.
- Provider qualification: $0/no-card eligibility, terms, privacy, retention, training use, region, reliability and model capability.
- Router, policy gates, circuit breaker, fallback and no-provider behavior.
- Credential vault and key rotation without secrets in logs.
- Provider health and requalification cadence.
- Local/open-weight fallback feasibility under Android/server resource limits.
- No paid model hidden fallback.
Exit: provider/gateway design and candidate list, with account verification clearly marked owner-only and deferred.

### P7 — Tools, skills, integrations and ecosystem intelligence
Design:
- Tool registry and capability manifests.
- Schema validation, versioning, sandboxing and permissions.
- Skill lifecycle: discover, assess, install, pin, test, update, rollback, retire.
- GitHub/repository operations and coding workflow.
- Web/research, file, data, scheduling and other user-approved integrations.
- MCP discovery/registry/approval/isolation; disabled execution default.
- Open-source project discovery with license, maintenance, CVE, provenance, privacy, compatibility, resource and benefit assessment.
- Supply-chain security, signed artifacts and reproducible dependencies.
Exit: complete catalog, trust model and integration contracts.

### P8 — Security, privacy and governance
Threat model:
- Prompt injection and indirect injection.
- Malicious repositories/files/dependencies/skills/tools.
- Credential theft, secret leakage and token replay.
- Cross-session/user/tenant access (even single owner needs strong compartmentalization).
- Agent collusion, privilege escalation and confused deputy.
- SSRF, path traversal, command execution, sandbox escape and data exfiltration.
- Provider misuse, retention and training policy.
- Memory poisoning and unauthorized deletion.
- Audit tampering, replay and false evidence.
Controls:
- Identity/RBAC, least privilege, risk-tiered approvals.
- Egress gateway and data classification.
- Secret vault, encryption, redaction and rotation.
- Sandbox/process isolation and resource limits.
- Independent security veto and emergency stop.
- Append-only audit, evidence provenance and integrity checks.
- Backup encryption and key recovery.
- Vulnerability/dependency management and incident response.
Exit: threat model, controls map, abuse-case suite and security acceptance criteria.

### P9 — Infrastructure, data and operations
Compare:
- Local-only, cloud-only and hybrid/federated execution.
- Stateless and persistent service components.
- Free/no-card compute/storage/network candidates.
- SQLite/D1/other database options, replication and portability.
- Schema, migrations, transaction and deletion model.
- Durable queue, scheduler, event delivery and object/media storage.
- Health, metrics, logs, traces and alerts.
- Sleep/restart/network outage behavior.
- Backup, restore, disaster recovery, RPO/RTO and portability.
- Provider failure and regional outage.
- Deployment environments, secret injection and rollback.
Exit: topology and operations design with realistic free-tier limitations; no production change.

### P10 — Testing, evaluation and quality
Define:
- Unit, integration, contract, end-to-end, migration and recovery tests.
- Android client/server compatibility tests.
- Security, privacy, abuse, adversarial and red-team tests.
- Provider conformance and quota/fallback tests.
- Agent orchestration, race, concurrency and failure-injection tests.
- Memory retrieval, poisoning, deletion and provenance tests.
- Benchmark task taxonomy: reasoning, coding, research, writing, math, tool use, long context, multimodal, reliability and safety.
- Repeated trials, held-out sets, blind scoring and confidence intervals.
- Attribution: base model vs orchestration/system contribution.
- Cost/latency/quality trade-offs within $0 constraint.
- Regression gates and minimum thresholds.
- Clear distinction between Tier-A deterministic tests and real model capability evidence.
Exit: full verification plan and claim policy. No superiority claim without comparative evidence.

### P11 — Production readiness and release design
Design only:
- Build/reproducibility and signed artifacts.
- Environment promotion and separation.
- Staging plan and approval boundary.
- Database migration/backup/rollback.
- Security review and independent verification.
- Operational runbooks, incident response and support.
- Release checklist and owner approval.
- Deployment strategy, health gates and rollback.
- Post-deployment smoke, compatibility, security and data-integrity checks.
- Monitoring, alerting, maintenance and provider requalification.
Exit: release plan that identifies every automated action and every owner-only gate.

### P12 — Complete architecture synthesis
Deliver:
- Requirements catalog and traceability matrix.
- System context, component and deployment diagrams.
- Data-flow and trust-boundary diagrams.
- Sequence diagrams for all critical journeys.
- API/event schemas and version policy.
- Data model/ERD and lifecycle/deletion policy.
- Architecture alternatives and ADR decisions.
- Security/threat model and controls.
- Resource/quota model and $0 feasibility matrix.
- Dependency graph and critical path.
- Risk/assumption/blocked-item registers.
- Phase acceptance and evidence catalog.
- Existing implementation adaptation map (created only after the full target design is complete).
Exit: all workstreams complete, cross-reviewed, no unresolved critical contradiction, owner sign-off.

## 5. After blueprint completion — separate adaptation phase

Only after P12 and owner approval:
1. Inventory every existing implementation asset against each target requirement.
2. Assign exactly one proposed disposition: REUSE, CONFIGURE, EXTEND, REFACTOR, REPLACE, NEW, DEFER-BLOCKED, or RETIRE-CANDIDATE.
3. For REFACTOR/REPLACE/RETIRE-CANDIDATE, document why, dependencies, migration, backup, compatibility, tests and rollback.
4. Preserve original implementation branch and evidence; work on a new owner-approved implementation branch.
5. Identify duplicate functionality and integration seams without deleting anything.
6. Build a change-impact map and sequence low-risk, reversible work first.
7. Present the complete adaptation plan for separate owner approval.
No automatic deletion or rewrite.

## 6. Complete Master Prompt creation gate

The Complete Master Prompt is produced only after:
- All P0–P12 deliverables are complete.
- Every requirement has acceptance criteria and evidence.
- Architecture alternatives are compared and final decisions recorded.
- Zero-cost feasibility is explicitly classified.
- Security and privacy reviews are complete.
- Existing implementation adaptation plan is complete and owner-approved.
- External provider and owner-only steps are clearly deferred and separated.
- All approval boundaries are encoded.
- The prompt includes exact repository/branch scope, work order, verification commands/workflows, artifact locations, stop conditions, no-go actions, rollback and reporting format.

The prompt must instruct the implementation agent to work through the entire system—not an MVP or frontend-only subset—and never mark a capability complete without evidence.

## 7. Implementation and production release gates (future; not authorized now)

| Gate | Required evidence | Owner approval required |
|---|---|---|
| I0 Implementation kickoff | approved blueprint + adaptation plan + master prompt | Yes |
| I1 Foundation | contracts, migrations, core tests, security baseline | For scope changes |
| I2 Core integration | OpenCode client/server compatibility, session bridge, gateway contract tests | Yes before staging writes |
| I3 Full capability implementation | every planned module and cross-module acceptance evidence | Yes for gated actions |
| I4 Internal verification | full tests, security review, recovery drills, performance and regression evidence | Yes to proceed to staging |
| I5 Staging | isolated environment, sanitized data, approved secrets/provider access | Yes, all staging writes |
| I6 External provider onboarding | terms/privacy/no-card proof, owner account setup, secret handling | Yes; owner may need to act |
| I7 Release candidate | complete traceability, zero critical security findings, rollback readiness | Yes |
| I8 Production deployment | approved deployment plan, DB/config/secret diff and backup | Explicit yes |
| I9 Post-deployment verification | smoke tests, monitoring, security, data integrity, client compatibility | Yes to declare production complete |

If a gate is blocked, mark it BLOCKED with evidence, owner action, external dependency, risk and workaround if lawful. Do not bypass or relabel it complete.

## 8. External providers and owner-only tasks — intentionally last

External providers are not assumed necessary until internal architecture and simulated contracts show a genuine dependency. For each candidate:
- research public documentation and terms first;
- verify $0/no-card eligibility and regional availability;
- evaluate privacy/retention/training and data sensitivity;
- test adapters with mocks/local fixtures before live credentials;
- defer sign-up, account linking, API key creation and live inference to the end;
- clearly label actions only the owner can perform;
- never request secrets in chat or store them in docs;
- if no suitable provider exists, system must degrade safely rather than activate a paid alternative.

Owner-only examples likely include account signup, accepting terms, verifying phone/email, enabling account-specific free access, providing device-side app version/build details, approving provider data egress, entering secrets into a secure settings interface, staging approval and production approval. Confirm each item individually; do not assume all will be required.

## 9. Required final planning package

The final blueprint package must include at least:
1. Product vision, principles and complete user journeys.
2. Requirements catalog and non-functional requirements.
3. OpenCode client/server compatibility specification.
4. Intelligence/reasoning architecture.
5. Workforce and orchestration specification.
6. Memory and knowledge architecture.
7. Model/provider/gateway and zero-cost qualification plan.
8. Tools/skills/integrations/MCP architecture.
9. Security/privacy/governance threat model.
10. Infrastructure/database/operations/disaster recovery architecture.
11. Testing, benchmarks and evaluation protocol.
12. Architecture diagrams, API/event/data contracts and ADRs.
13. Dependency graph, critical path and phased implementation roadmap.
14. Risk, assumption, decision, blocked and owner-only registers.
15. Existing implementation adaptation plan (after target blueprint).
16. Complete Master Prompt (after all above).
17. Production-readiness, deployment, rollback and post-deployment verification plan.

## 10. Current state and next work

- This document defines the controlling planning sequence and exit gates.
- The current planning artifacts remain inputs, not a completed blueprint.
- W0 current-state audit and W1 OpenCode compatibility work are preliminary discovery only.
- No implementation adaptation is authorized yet.
- No code, schema, migration, runtime, server, session, provider account, secret, MCP, staging or production resource may be changed during the plan phase.

**Next workstream:** P1 complete user journeys and product requirements, starting from the 50 owner answers already recorded. Then P3/P4 reasoning and workforce architecture, followed by memory, tools, provider gateway, security, infrastructure, testing and full synthesis. Do not start adaptation until every planning workstream has exited.


## 11. Planning closure and owner approval gate (2026-12-19)

**Superseding status note:** Section 10 records the historical early-planning state (before P3–P12 were authored) and is preserved as planning history. The current status is:

- **P0–P12 Baseline v1.0 planning package: COMPLETE for owner review — PENDING EXPLICIT OWNER APPROVAL.**
- **Existing Implementation Adaptation Plan: COMPLETE as read-only audit** (`P12_EXISTING_IMPLEMENTATION_ADAPTATION_PLAN.md`), covering 23 modules, 28 source files, 17 test files/100 static test declarations, 9 migrations, 6 scripts, UI, CI, 43 docs and evidence at baseline `bc5c4ea`; no deletion/rewrite; WIP migration `0010` HOLD.
- **Complete Master Prompt: DRAFT COMPLETE** (`COMPLETE_MASTER_PROMPT_SESSION2.md`), conditional and not an authorization by itself.
- **Implementation verification: NOT STARTED** — 0/90 requirements verified against implementation, 0/270 planned tests executed, 0 evidence artifacts generated.
- **Production readiness: NOT CLAIMED** — Q0 met at planning level only; Q1–Q9 and G2–G7 not met; G1 pending owner approval.

### Final planning package artifacts
- Vision/policy: `ULTIMATE_VISION_AND_OWNER_ANSWERS.md`, `P12_OWNER_POLICY_CLARIFICATIONS_AND_FROZEN_BASELINE.md`.
- Requirements/traceability: P1 journeys/requirements (90 IDs), `P12_REQUIREMENT_CONTRACT_TRACEABILITY_REVIEWED.md`, `P10_P12_TEST_CASE_AND_EVIDENCE_ID_CATALOG.md`, `P12_DETAILED_TEST_SPECIFICATIONS_AND_FIXTURES.md` (270 tests, 145 fixtures, evidence schema).
- Architecture: P2 compatibility + `P2_OPENCODE_VERSION_PIN_AND_CONFORMANCE_PLAN.md`, P3–P11, `P12_CANONICAL_CONTRACT_SPECIFICATIONS.md` (C-001–C-035), `P12_ARCHITECTURE_DIAGRAMS_D001_D020.md` (D-001–D-020), `P12_LOGICAL_DATA_DICTIONARY_AND_LIFECYCLE_MATRIX.md`, `P12_PHYSICAL_DATA_MODEL_MIGRATION_AND_RETENTION_SPEC.md`, `P12_CONSOLIDATED_TOPOLOGY_CAPACITY_AND_RECOVERY_PLAN.md`, `P12_ARCHITECTURE_DECISION_ASSUMPTION_AND_OWNER_DECISION_REGISTER.md` (ADR-001..039, A-001..014, OD-001..020).
- Adaptation/release: `P12_EXISTING_IMPLEMENTATION_ADAPTATION_PLAN.md`, `P12_FINAL_CONSISTENCY_AUDIT_AND_RELEASE_GATES.md`, `P12_COMPLETE_ARCHITECTURE_SYNTHESIS_AND_BLUEPRINT_GAP_REGISTER.md`, `P0_P12_CROSS_DOCUMENT_CONSISTENCY_AUDIT_2026-12-19.md`, `PRE_IMPLEMENTATION_PLANNING_MASTER_REGISTER.md`.
- Implementation charter: `COMPLETE_MASTER_PROMPT_SESSION2.md`.

### Explicitly blocked / owner-gated
- PIN-001..012 exact Android package/version/build/channel and matching server/plugin/schema/event pin — **BLOCKED (owner device capture)**.
- Real-device acceptance, provider/account/terms/no-card/region qualification, live inference, no-card host/storage topology selection, numeric capacity/SLO/RPO/RTO, paid Tier-B reference benchmarks, Session 1 integration, PTY/voice/notifications, external MCP execution, original Session 2 recovery, prior credential-output exposure decision — **BLOCKED/OWNER-GATED** (see final audit §8).
- Implementation kickoff (I0), staging writes (I5), provider onboarding (I6), production deployment (I8) and post-deployment completion (I9) require explicit owner approval per action; PR merge and credential changes likewise.

### Next action
Owner decision on the consolidated package (Baseline v1.0 blueprint, read-only adaptation plan, Complete Master Prompt). Planning approval does not itself authorize implementation; the owner must separately authorize implementation scope/branch after approval. Preserve all existing assets and original-session history.
