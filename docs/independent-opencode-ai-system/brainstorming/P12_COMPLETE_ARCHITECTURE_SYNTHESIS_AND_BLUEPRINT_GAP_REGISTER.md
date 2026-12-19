# P12 — Complete Architecture Synthesis and Blueprint Gap Register

**Status:** Planning baseline v1.0 complete for owner review — **PENDING EXPLICIT OWNER APPROVAL**; not implementation authorization. Implementation verification NOT STARTED; external/pin/topology items explicitly blocked.  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Canonical branch:** `docs/session2-ultimate-vision-brainstorm`  
**Planning baseline:** owner vision/answers, P0–P11 planning artifacts, read-only implementation audit and official OpenCode research.

## 1. Executive synthesis

The target is a personal, owner-only AI assistant/workspace accessed primarily through the existing OpenCode Android app. It combines a deterministic control plane with model-backed workers, a large catalog of logical agent profiles, durable task orchestration, provenance-aware memory/knowledge, a provider-neutral gateway, governed tools/skills, strong security/privacy, portable infrastructure and evidence-based release operations.

The strongest current architectural direction is a **hybrid, provider-neutral, deterministic-control-plane architecture**:
- OpenCode Android remains the user-facing client.
- A versioned OpenCode integration boundary preserves native client behavior.
- The existing IOAIS control plane remains a protected internal authority for identity, policy, task state, approvals, workforce, evidence, memory and operations.
- Model workers are replaceable, untrusted proposal generators; they do not own permissions, durable state or final acceptance.
- A provider-neutral gateway enforces capability, privacy, terms, region, quota and $0 eligibility before routing.
- Logical agent profiles are catalog data; active worker instances are bounded by real compute and provider quotas.
- Tool/skill integrations run through a governed capability plane; external MCP remains disabled until separately approved.
- Durable memory is provenance-rich, policy-filtered and owner-controllable.
- Production promotion is evidence-gated and owner-authorized.

This is a convergent design direction, not a final implementation selection. Exact OpenCode build compatibility, no-card provider eligibility, free hosting feasibility, numeric operational objectives and owner decisions remain open.

## 2. Authority, scope and non-negotiable invariants

The following constraints govern every component and future workstream:
1. Mandatory spend remains $0: no payment card, billing activation, paid credits, paid trial, subscription, prepaid spend or hidden paid fallback.
2. Provider terms, quotas, regional eligibility and data-use rules are respected; no quota circumvention or account rotation.
3. Existing OpenCode Android app is the preferred client; do not replace it with a separate app without owner scope change.
4. One human owner; 1,000+ logical agent profiles are desired, but active concurrency is resource-bounded.
5. Secrets never enter durable memory, logs, documentation, benchmark fixtures, untrusted model prompts or artifacts.
6. External MCP execution is disabled by default.
7. No coding before the complete blueprint and adaptation plan are approved.
8. No staging writes, provider connections/live inference, secret changes, PR merge, production database/configuration changes or deployment without separate explicit approval.
9. Preserve existing implementation, tests, migrations and evidence; no deletion or wholesale rewrite without proof and approval.
10. Original Session 2 history is continuity evidence only. Do not resume, unarchive, import or mutate it without a separate recovery plan and approval.
11. The 50 owner questions are a baseline, not an exhaustive cap. Discovery remains open and adaptive.
12. No capability may be silently omitted. Every item must be designed and classified as implementable, owner-gated, external-dependent, blocked, deferred by owner decision or infeasible with evidence.

## 3. Architecture alternatives and current decision status

### 3.1 Infrastructure topology

| Alternative | Strengths | Weaknesses / risks | Current disposition |
|---|---|---|---|
| Local-first | Owner-controlled data; low external dependency; can operate offline; straightforward privacy boundary | Android/Termux lifecycle and device resources limit uptime, compute, storage and concurrency; local server continuity is already a known concern | Retain as a possible private adapter/degraded mode, not assumed primary always-on host |
| Cloud-first single host | Simple endpoint and deployment; easier remote access and persistent service if host supports it | Single-provider outage/lock-in; free-tier sleep/quota/storage limits; no guaranteed no-card eligibility; one host can be a single point of failure | Keep as comparison baseline; do not select until account/region verification |
| Hybrid/federated | Separates control plane, compute and provider workers; portability and failover potential; can combine local and external free capacity | More complex identity, data consistency, networking, secrets, quotas, event delivery and operational burden; federation is not automatically high availability | **Leading candidate** subject to proof of $0 feasibility, trust boundaries and failure behavior |

**Provisional direction:** hybrid/federated with a minimal authoritative control plane and optional replaceable workers. Federation must not spread secrets or private data indiscriminately. A remote worker receives only the minimum task context permitted by its trust tier. If no suitable free host exists, system operates in a clearly labeled reduced/local mode rather than activating paid infrastructure.

### 3.2 OpenCode integration boundary

| Alternative | Strengths | Limitations | Current disposition |
|---|---|---|---|
| Native plugin/provider extension only | Best native UX integration; lower protocol duplication; official plugin points expose agents, providers, tools, commands, skills and events | Plugin hooks do not cover every server route; some hooks are experimental or have constrained semantics; cannot assume it can replace session/event/attachment server contracts | Viable, but insufficient as an assumed complete integration |
| Full OpenCode-compatible façade | Explicit control over API, sessions, events, permissions and media contracts | High protocol maintenance burden; version drift; risk of reimplementing native server behavior; requires comprehensive conformance suite | Viable fallback if plugin coverage proves insufficient |
| Hybrid plugin + narrow compatibility bridge | Native UX where supported plus explicit server-side contracts for missing flows; keeps IOAIS internal API separate | More moving parts and compatibility testing; exact boundary must be proven against pinned app/server version | **Leading candidate**, not final until exact version and route conformance are verified |

Do not expose the loopback-only IOAIS API directly. Preserve its authentication, role derivation and internal security boundary. A dedicated bridge maps OpenCode session/message identities to IOAIS task/run identities without pretending they are the same entity.

### 3.3 Intelligence and execution strategy

P3 compared single-model, routed-model, sequential specialists, parallel ensemble/critics, planner–executor–verifier and hybrid deterministic-control-plane/model-worker patterns.

**Target direction:** hybrid deterministic control plane + model workers, with planner/executor/verifier used selectively:
- deterministic code owns authorization, budgets, queue/lease state, idempotency, audit and completion policy;
- models propose plans, code, analysis and tool arguments;
- independent validators verify outputs against explicit contracts and evidence;
- deterministic acceptance decides whether a task is complete;
- multi-agent execution is used only when expected quality gain justifies quota, latency and failure cost;
- if no eligible provider exists, return a transparent no-provider/degraded result rather than silently route to a paid service.

### 3.4 Workforce model

1,000+ logical profiles are versioned definitions with role, capabilities, policies, prompt/tool references, qualification state and lifecycle metadata. Runtime instances are ephemeral, separately identified and bounded by CPU/RAM, provider quotas, queue limits, task budgets and owner policy.

Separate planner, executor, reviewer, verifier, security veto, supervisor and owner-approval responsibilities. No agent approves its own privileged action or verifies its own result as the sole authority. Leases, fencing, idempotency, checkpoints, cancellation and dead-letter handling are required.

### 3.5 Memory and knowledge model

Use distinct domains for system policy, owner preferences, episodic history, semantic facts, procedural knowledge, project knowledge, session/task context, research cache and derived summaries. Store provenance, source, trust, timestamp, freshness, sensitivity, retention and lifecycle status.

FTS-first indexing is the baseline; embeddings are optional only after resource/privacy/value proof. Retrieval is policy-filtered. Learning from outcomes requires verified evidence and cannot autonomously alter system policy, permissions or security controls. User inspect/correct/export/delete and retention/deletion propagation are mandatory. Original Session 2 history import is not assumed.

### 3.6 Model/provider gateway

Use a provider-neutral gateway and capability registry. Hard eligibility filters precede model ranking:
- $0/no-card/no-billing;
- account/region eligibility and provider terms;
- data-use, retention and training policy compatible with the request sensitivity;
- model capability and context size;
- tool/structured output/streaming/modality support;
- quota availability and rate limits;
- reliability, latency and circuit-breaker state.

Provider adapters are replaceable and must pass conformance tests. OpenRouter free variants, Groq, Gemini and Cloudflare Workers AI remain conditional candidates under their own constraints; Hugging Face and Cerebras remain excluded under the documented current free-credit screening; GitHub Models is excluded as retired. No provider is approved for private data merely because its endpoint is free. Account-level and region-level eligibility remain owner-stage checks.

### 3.7 Tools, skills and integrations

All tools have manifests, schemas, versions, trust classification, permissions, egress rules, resource limits, audit events and test evidence. Skill lifecycle is discover → inspect → license/security/privacy assessment → pin → sandbox test → owner approval if privileged → enable → monitor → update/rollback/retire.

Open-source ecosystem discovery is continuous but non-autonomous with respect to installation or execution. Evaluate license, maintenance, provenance, CVEs, permissions, privacy, compatibility, resource cost and measurable benefit. MCP discovery/registration may be planned, but external execution remains disabled until separately approved.

### 3.8 Security and governance

Security authority remains outside the model. Apply least privilege, server-derived roles, scoped identities, exact-action approvals, independent veto, data classification, egress controls, secret isolation, sandboxing, audit integrity, anti-replay/idempotency and emergency stop. Treat repositories, files, web content, skills, model outputs and agent messages as untrusted inputs.

Use separate trust zones for owner/client, integration bridge, deterministic control plane, worker sandbox, provider gateway, storage/audit and external providers. Cross-zone communication is authenticated, authorized, schema-validated and minimized. A single human owner does not remove the need for compartmentalization.

### 3.9 Data and operations

Use a portable relational source of truth for identities, tasks, approvals, memory metadata, provider quotas and configuration; durable queue semantics with leases/fencing; append-only audit/evidence; separately governed attachment/object storage. Exact database and storage products remain unselected until no-card, durability, region, capacity and export tests are completed.

The service must support degraded modes for host sleep, no provider, quota exhaustion, network loss, storage pressure, restart and provider withdrawal. Health, metrics, redacted logs, backups, restore, migrations, portability and runbooks are required. Do not promise 24/7 availability or numeric RPO/RTO until proven by the selected free topology.

## 4. Logical component map

| Layer | Components | Authority / boundary |
|---|---|---|
| Client | Existing OpenCode Android app | User interaction; never the ultimate policy authority |
| Compatibility | Native plugin, versioned bridge/façade, protocol adapters | Maps OpenCode contract to internal APIs; cannot bypass IOAIS auth |
| Identity & policy | Owner identity, roles, permissions, approvals, veto, emergency stop | Deterministic authority; fail closed |
| Control plane | Task engine, scheduler, DAG orchestrator, queue, leases, checkpoints, workforce registry | Owns durable execution state and budgets |
| Intelligence | Intent classifier, planner, context builder, verifier, synthesizer | Uses models as untrusted workers; evidence-gated completion |
| Model gateway | Capability registry, adapters, quota ledger, routing, circuit breakers | Enforces $0, privacy, terms, region and quota eligibility |
| Workforce | Logical role/profile catalog and bounded worker runtime | Profiles are not concurrent processes |
| Memory/knowledge | Capture, provenance, trust, retrieval, FTS index, retention/deletion | Owner-controllable, policy-filtered data |
| Capability plane | Tools, skills, integrations, MCP registry (execution off) | Sandboxed, permissioned, audited |
| Data plane | Relational DB, durable queue, audit/evidence, attachment storage | Portable, encrypted, recoverable |
| Operations | Health, metrics, alerts, backup/restore, incident and release controls | Evidence-backed operational state |

## 5. Canonical request lifecycle

1. Android client submits a request through the pinned OpenCode contract.
2. Compatibility boundary authenticates the client and validates protocol/version.
3. Identity/policy layer resolves owner context, data classification and permissions.
4. Task engine creates or resumes a durable task with idempotency key and correlation IDs.
5. Classifier determines task type, risk, complexity, modality and evidence needs.
6. Planner proposes a bounded execution DAG; policy validates tools, budgets and provider eligibility.
7. Gateway selects only an eligible model/provider or local worker; no paid fallback.
8. Workers receive minimum necessary context and return structured proposals.
9. Tools execute only through permission broker and sandbox; privileged actions pause for exact owner approval.
10. Independent verifier checks outputs, citations, tests or tool results against acceptance criteria.
11. Deterministic control plane commits completion/evidence or marks partial/failed/blocked.
12. Event stream updates the client; after reconnect the client reconciles from authoritative REST snapshots.
13. Memory capture filters secrets/sensitivity and stores only policy-eligible, provenance-rich information.
14. Audit/evidence records decision lineage without raw secrets or unnecessary private payloads.

## 6. Critical contracts and invariants

P12 requires the following contracts to be finalized and versioned before implementation:
- OpenCode client/server version and endpoint/event compatibility contract.
- Identity, owner principal, role and approval contract.
- Session/message ↔ task/run/attempt mapping contract.
- Task DAG, queue, lease, fencing, idempotency and checkpoint contract.
- Agent profile/instance and worker output contract.
- Model gateway request/response, streaming, capability and error normalization contract.
- Provider eligibility, quota reservation/commit/release and fallback contract.
- Tool/skill manifest, permission, sandbox and audit contract.
- Memory record, provenance, retrieval, retention, export and deletion contract.
- Database schema, migration, transaction and recovery contract.
- Event schema, replay/resync and client projection contract.
- Evidence envelope, artifact provenance and release dossier contract.

Cross-cutting invariants:
- A task cannot be completed solely because a model says it is complete.
- A stale worker cannot commit after lease/fencing ownership changes.
- Duplicate client requests/events cannot duplicate privileged side effects.
- No tool or provider call can bypass the policy/permission broker.
- No sensitive data is sent to a provider without a matching trust-tier decision and owner-approved policy.
- No model/provider fallback can violate cost, privacy or region constraints.
- No lower environment can access production data/secrets.
- No migration or destructive action proceeds without backup and recovery preconditions.
- No deployment proceeds without immutable artifact identity, provenance and explicit owner authorization.

## 7. Requirement-to-evidence traceability model

The P1 catalog is the requirement authority. P12 binds it to architecture and evidence using this chain:

`Requirement ID → Journey ID → Component/contract → Threat/control → Test ID → Evidence artifact → Release gate → Owner decision (if gated)`

Required requirement dimensions:
- functional behavior and user-visible result;
- performance, resource, concurrency and quota limits;
- reliability, resumability, cancellation and degraded behavior;
- security, privacy, data lifecycle and auditability;
- OpenCode protocol/client compatibility;
- cost and provider eligibility;
- accessibility/usability through the existing Android client;
- maintainability, portability and recoverability.

No requirement is complete based on a design paragraph alone. P10 test execution and later I0–I9 evidence are required. A machine-readable 23-module × requirement × test × evidence matrix remains a required deliverable; existing module names/statuses must be reconciled against source and tests during the later read-only adaptation audit.

## 8. Dependency graph and critical path

```mermaid
flowchart TD
  P0[P0 Governance and scope] --> P1[P1 Journeys and requirements]
  P1 --> P2[P2 OpenCode compatibility]
  P1 --> P3[P3 Reasoning]
  P1 --> P4[P4 Workforce and orchestration]
  P1 --> P5[P5 Memory and knowledge]
  P2 --> P6[P6 Provider gateway]
  P3 --> P6
  P4 --> P6
  P3 --> P7[P7 Tools and integrations]
  P4 --> P7
  P5 --> P7
  P6 --> P8[P8 Security and governance]
  P7 --> P8
  P2 --> P9[P9 Infrastructure and operations]
  P4 --> P9
  P5 --> P9
  P6 --> P9
  P8 --> P10[P10 Testing and evaluation]
  P9 --> P10
  P2 --> P10
  P10 --> P11[P11 Release architecture]
  P8 --> P11
  P9 --> P11
  P11 --> P12[P12 Synthesis and blueprint approval]
```

The diagram is a dependency guide, not a claim that every workstream is fully resolved. Cross-review and iteration are expected.

## 9. Cross-document consistency and gap audit

### 9.1 Convergent decisions
- Plan-first; no implementation before full blueprint and owner approval.
- Existing OpenCode Android client remains primary UX.
- Existing IOAIS deterministic control plane is preserved as a protected internal capability.
- Provider-neutral gateway and strict free-only eligibility.
- 1,000+ logical profiles with bounded active workers.
- FTS-first memory with optional embeddings only after proof.
- Tool/skill governance and external MCP disabled by default.
- Hybrid/federated infrastructure is leading candidate, not yet final.
- Testing distinguishes deterministic system evidence from real model capability.
- Production release requires artifact provenance, security/privacy gates, rollback proof and explicit owner approval.

### 9.2 Contradictions or stale documentation requiring reconciliation
- Master register workstream table historically showed P3/P4/P5 as “Not started” despite later session-log entries and verified documents. This is a documentation status drift; update the canonical status table to “documented proposal; owner approval and implementation verification pending.”
- P6–P11 docs contain cross-workstream dependencies and open decisions; none is equivalent to completed implementation or verified capability.
- P1 catalog says exact contract/test/evidence mapping remains pending. P12 does not claim that mapping is finished.
- Current implementation audit is a planning snapshot; branch head, PR state, CI, tests and evidence may have changed. Must refresh before adaptation.
- Exact installed Android app package/build and matching server schema remain unverified.
- P9 topology, storage and hosting selection remain conditional on no-card, account/region and durability proof.
- P6 candidate providers remain conditional; no live provider or data-egress approval.
- P8/P9/P11 numeric security/availability/retention/RPO/RTO thresholds are not yet owner-approved or empirically validated.

### 9.3 Critical missing artifacts before blueprint exit
1. P2 exact client/server version pin and complete endpoint/event/schema conformance matrix.
2. Requirement-level mapping of every P1 requirement to component, API/event/data contract, threat/control, test ID, evidence and release gate.
3. Consolidated ADR register with decision status, alternatives, rationale, consequences, owner approval and revisit trigger.
4. System context, deployment, trust-boundary, data-flow, sequence, ERD and state-machine diagrams beyond the current high-level dependency diagram.
5. Final canonical data model, migration/version policy and deletion/retention semantics reconciled across P5/P8/P9.
6. Numeric resource/quota/capacity model for the 1,000+ logical workforce under free-tier constraints.
7. Measurable SLI/SLO, RPO/RTO and backup/restore targets based on a selected topology.
8. Complete provider candidate requalification and account/region eligibility plan; live onboarding remains owner-gated and late.
9. Full risk, assumption, decision, blocked, owner-only and exception registers.
10. Read-only implementation adaptation matrix across every existing module/file/migration/test/evidence artifact.
11. A safe isolated design/research worktree and original-session preservation/recovery boundary.
12. A final cross-workstream review confirming no duplicated, incompatible or orphaned requirements.

## 10. Additional adaptive discovery questions and decisions

The 50-question questionnaire is not exhaustive. P12 identifies decision topics that must be resolved only when the design/evidence makes the choice consequential. These are not all immediate questions to the owner.

| ID | Discovery topic | Why it matters | Current treatment |
|---|---|---|---|
| DQ-01 | Data sensitivity tiers and which data may leave the device/control plane | Determines provider eligibility, context filtering and egress policy | Draft trust tiers exist; exact owner policy remains open |
| DQ-02 | Data residency and jurisdiction requirements | Determines hosting/provider region and backup placement | Must be resolved before provider/hosting selection |
| DQ-03 | Retention periods by memory/audit/attachment category | Determines schema, storage cost, privacy and deletion behavior | Define recommended defaults, then ask owner where consequential |
| DQ-04 | Maximum acceptable task wait and background completion expectations | Determines queue persistence, client notification and worker scheduling | Derive journey options; ask only if materially changes UX/hosting |
| DQ-05 | Whether voice/audio/video are required in the first full release or can be capability-gated | Changes multimodal provider, storage, privacy and Android UX requirements | Preserve as a capability candidate; do not silently omit |
| DQ-06 | Whether terminal/PTY execution is in scope for the personal assistant | High-risk execution and Android parity concern | Design sandbox/approval options; explicit owner decision required before enabling |
| DQ-07 | Whether any sensitive personal data may be sent to a provider at all | Determines whether only local/trusted providers can handle such requests | Default deny until policy is explicit |
| DQ-08 | Recovery expectations when all free providers are unavailable | Determines local fallback, queueing or unavailable behavior | Design graceful queue/degraded modes; exact user expectation to validate |
| DQ-09 | Maximum acceptable storage and backup footprint under $0 | Determines retention, attachment limits and backup strategy | Must be measured against selected free storage |
| DQ-10 | Accessibility/interaction requirements in the existing Android client | Prevents a backend design that is unusable on-device | Verify client capabilities before asking about gaps |
| DQ-11 | Whether cross-device use is required or one Android device is sufficient | Affects pairing, identity, sync and threat model | Current assumption: one owner, device count not confirmed |
| DQ-12 | What should happen to queued/active tasks during emergency stop | Affects data consistency, cancellation and recovery semantics | P4/P8 design proposes safe pause/cancel; operational policy to finalize |
| DQ-13 | What owner notification channel is acceptable for long-running tasks/incidents | Determines alert integration and external data disclosure | Avoid adding a new external integration without demonstrated need |
| DQ-14 | Legal/licensing acceptance for optional open-source dependencies and models | May impose redistribution, attribution or usage restrictions | Automated review plus owner escalation for material obligations |

For each topic, first seek evidence from existing requirements, official client/provider docs and tests. Ask the owner only when the decision cannot be safely inferred and materially affects design. Additional questions may be added as new cases emerge.

## 11. Risk and blocked-item register (initial synthesis)

| ID | Risk / blocker | Severity | Required treatment / exit evidence |
|---|---|---|---|
| R-01 | Exact Android app/server build mismatch | High | Owner-side version capture; pin matching API schema; conformance tests |
| R-02 | Existing implementation branch/PR may have drifted | High | Fresh read-only GitHub/CI/source audit before adaptation |
| R-03 | Free provider eligibility or terms may change | High | Requalification; no paid fallback; disable ineligible adapter |
| R-04 | Private context may be sent to provider with unsuitable data policy | Critical | Default deny; classification and provider trust-tier enforcement |
| R-05 | Free hosting may sleep, cap storage or require billing/card | High | Account/region verification and failure-mode tests before selection |
| R-06 | Hybrid topology increases consistency and operational complexity | High | Explicit failure model, idempotency, leases/fencing and recovery drills |
| R-07 | 1,000+ logical agents mistaken for concurrent workers | High | Hard concurrency/resource quotas and load tests |
| R-08 | OpenCode protocol changes or experimental routes break integration | High | Version pin, schema diff, compatibility CI and rollback |
| R-09 | Memory/backup retention conflicts with deletion/privacy promises | High | Data lifecycle matrix, deletion propagation and restore tests |
| R-10 | Credential material previously appeared in tool output/transcript | Critical | Do not repeat values; owner-led exposure assessment and rotation decision |
| R-11 | Original Session 2 workspace is missing and session archived/failed | High | Preserve snapshot/history; separate recovery plan; no unsafe resume |
| R-12 | No measured RPO/RTO or uptime evidence | High | Select topology and run backup/restore/outage drills before making claims |
| R-13 | No paid reference-model access under current $0 policy | Medium | Report benchmark limitations honestly; do not claim universal superiority |
| R-14 | External MCP/tool execution can expand attack surface | Critical | Disabled by default; exact-action approval and sandbox/egress conformance |
| R-15 | Incomplete requirement-to-test-to-evidence matrix | High | Complete machine-readable traceability before implementation kickoff |

## 12. Architecture decision register (provisional)

| ADR | Decision | Status | Rationale | Revisit trigger |
|---|---|---|---|---|
| ADR-001 | OpenCode Android remains primary client | Owner-directed baseline | Preserve existing app and avoid replacement frontend scope | Owner changes product boundary |
| ADR-002 | Deterministic control plane owns policy/state/approval | Proposed | Model output is untrusted and cannot be security authority | Evidence shows a safer equivalent without loss of guarantees |
| ADR-003 | Provider-neutral gateway with hard eligibility filters | Proposed | Portability, privacy and $0 policy | Provider ecosystem/terms materially change |
| ADR-004 | 1,000+ logical profiles, bounded runtime instances | Owner-directed + P4 design | Supports broad workforce without impossible concurrency assumptions | Measured capacity or owner changes ambition |
| ADR-005 | Hybrid plugin + narrow OpenCode bridge is leading integration | Candidate | Balances native UX and missing server protocol routes | Exact pinned client/server tests favor plugin-only or façade |
| ADR-006 | Hybrid/federated infrastructure is leading topology | Candidate | Separates control plane and replaceable workers | No-card feasibility or consistency tests fail |
| ADR-007 | FTS-first memory; embeddings optional | Proposed | Lower cost/complexity and easier portability | Retrieval evaluation demonstrates material benefit and affordable safe hosting |
| ADR-008 | External MCP disabled by default | Owner-directed safety boundary | Prevents unapproved external execution | Separate explicit owner approval and security evidence |
| ADR-009 | Build once, immutable artifact promotion, provenance verification | Proposed release control | Ensures tested artifact is the deployed artifact | Only if target platform requires a documented equivalent |
| ADR-010 | Adaptive discovery; no fixed question cap | Owner clarification | Prevents omissions as requirements evolve | Revisit only if owner changes discovery process |

These ADRs are proposals unless explicitly identified as owner-directed baseline constraints. They do not authorize implementation.

## 13. Planning completeness and exit status

| Workstream | Artifact status | Remaining before blueprint approval |
|---|---|---|
| P0 Governance | Baseline documented | Consolidate ADR/decision/assumption/question registers and final owner approval |
| P1 Journeys/requirements | Draft documented | Full requirement-level component/contract/test/evidence crosswalk |
| P2 OpenCode compatibility | Research and gap map documented | Exact app/server pin and complete compatibility proof |
| P3 Reasoning | Architecture proposal documented | Crosswalk, resource/quality thresholds and owner review |
| P4 Workforce | Architecture proposal documented | Capacity model and end-to-end state/contract crosswalk |
| P5 Memory/knowledge | Architecture proposal documented | Retention, residency, encryption, deletion and import decisions |
| P6 Providers/gateway | Architecture proposal documented | Account/region/terms verification; adapter conformance design; owner-gated live steps |
| P7 Tools/integrations | Architecture proposal documented | Tool-by-tool risk/permission contracts and sandbox proof |
| P8 Security/governance | Architecture proposal documented | Control-to-requirement/test crosswalk and unresolved policy decisions |
| P9 Infrastructure/operations | Architecture proposal documented | Select topology only after no-card/capacity/restore proof; numeric SLO/RPO/RTO |
| P10 Testing/evaluation | Architecture proposal documented | Executable test catalog and later real execution/evidence |
| P11 Release | Architecture proposal documented | Release checklist mapped to requirements; all execution remains future-gated |
| P12 Synthesis | This integrated draft created | Close critical gaps above; cross-review; owner approval |

**P12 status: IN PROGRESS / NOT EXITED.** The architecture direction is synthesized, but the blueprint is not complete. The critical missing artifacts in §9 and unresolved gates in §13 prevent declaring full planning completion.

## 14. Exit criteria for complete blueprint

P12 may be marked complete only when:
- all P0–P11 artifacts are reconciled and cross-reviewed;
- every P1 requirement has a component, contract, security control, test, evidence and release-gate mapping;
- all critical user journeys have sequence/state diagrams and failure/recovery behavior;
- OpenCode app/server compatibility is pinned and fully specified;
- data model, API/event contracts, migration/deletion/backup semantics are coherent;
- infrastructure and provider plan is proven compatible with $0/no-card constraints or explicitly blocked;
- numeric resource, quota, capacity, SLI/SLO and recovery targets are evidence-based;
- risks, assumptions, ADRs, questions, blocked and owner-only actions are current;
- implementation adaptation audit is completed read-only after target design is stable;
- no critical contradiction or silent omission remains;
- owner explicitly approves the blueprint before the separate adaptation plan and Complete Master Prompt gate.

## 15. Explicit non-actions

This synthesis changes planning documentation only. It does not modify implementation code, tests, migrations, databases, original session state, server configuration, credentials, provider accounts, MCP, staging or production. It does not merge PRs, deploy, or authorize any future gated operation.

## 16. Source planning artifacts

- `ULTIMATE_VISION_AND_OWNER_ANSWERS.md`
- `ULTIMATE_END_TO_END_PLAN.md`
- `P1_COMPLETE_PRODUCT_JOURNEYS.md`
- `P1_REQUIREMENTS_CATALOG_AND_TRACEABILITY.md`
- `OPENCODE_CLIENT_SERVER_COMPATIBILITY.md`
- `IOAIS_SERVER_TO_OPENCODE_ROUTE_GAP_MAP.md`
- `OPENCODE_PLUGIN_EXTENSION_FEASIBILITY.md`
- `P3_INTELLIGENCE_AND_REASONING_ARCHITECTURE.md`
- `P4_WORKFORCE_AND_ORCHESTRATION_ARCHITECTURE.md`
- `P5_MEMORY_AND_KNOWLEDGE_ARCHITECTURE.md`
- `P6_MODELS_PROVIDERS_AND_GATEWAY_ARCHITECTURE.md`
- `P7_TOOLS_SKILLS_INTEGRATIONS_AND_ECOSYSTEM_ARCHITECTURE.md`
- `P8_SECURITY_PRIVACY_AND_GOVERNANCE_ARCHITECTURE.md`
- `P9_INFRASTRUCTURE_DATA_AND_OPERATIONS_ARCHITECTURE.md`
- `P10_TESTING_EVALUATION_AND_QUALITY_ARCHITECTURE.md`
- `P11_PRODUCTION_READINESS_AND_RELEASE_ARCHITECTURE.md`
- `PRE_IMPLEMENTATION_PLANNING_MASTER_REGISTER.md`

All source documents are planning proposals/evidence records, not implementation verification.


## 17. P12 capacity and decision-register additions (2026-12-19)

Two additional canonical artifacts now extend this synthesis:

- [P12 Architecture Decision, Assumption and Owner Decision Register](P12_ARCHITECTURE_DECISION_ASSUMPTION_AND_OWNER_DECISION_REGISTER.md): reconciles ADR-001..035, 14 assumptions A-001..A-014, and 18 owner decision topics OD-001..OD-018. It distinguishes owner constraints, evidence decisions, proposed ADRs, operational parameters and owner-only actions. The 50-question questionnaire is explicitly non-exhaustive.
- [P12 Workforce, Provider and Storage Capacity Model](P12_WORKFORCE_PROVIDER_AND_STORAGE_CAPACITY_MODEL.md): separates logical profile catalog capacity, control-plane capacity, active worker capacity and provider capacity; defines bottleneck/concurrency, token, queue, throughput, storage and recovery formulas; gives eight test scenarios and 13 required capacity evidence artifacts. All numeric runtime limits remain unmeasured.

### Reconciled design implications
- 1,000+ is a logical profile catalog target, not 1,000 simultaneous model workers.
- Active concurrency is the minimum of host, memory, CPU, database, provider, tool, policy and owner-budget constraints.
- Provider RPM/RPD/TPM/TPD must be qualified per provider/model/account/region; free-tier limits are not guaranteed capacity.
- No topology, production concurrency, SLO, RPO or RTO is selected or claimed until measured on an eligible no-card topology.
- The decision register is not owner approval for provider onboarding, staging, production, external execution or coding.

### P12 remains open
The architecture synthesis still requires exact OpenCode client/server pinning, full route/event contract extraction, final ERD and state-machine diagrams, P0–P11 traceability reconciliation, evidence-backed topology comparison, risk/decision closure and a final consistency audit. No blueprint exit is claimed.


## 18. P0–P12 cross-document consistency audit (2026-12-19)

Canonical audit: [P0_P12_CROSS_DOCUMENT_CONSISTENCY_AUDIT_2026-12-19.md](P0_P12_CROSS_DOCUMENT_CONSISTENCY_AUDIT_2026-12-19.md).

### Verified integrity
- P1 contains 90 unique requirement IDs (69 functional + 21 non-functional); P12 crosswalk contains exactly 90 rows with zero missing or extra IDs.
- All 19 journey IDs J01–J19 appear in P1 and the P12 crosswalk.
- P12 inventories 35 contract families C-001..C-035 and 20 architecture-view slots D-001..D-020. These are inventories only; not finalized schemas or completed diagrams.
- P12 data dictionary contains 38 logical entity definitions, 14 lifecycle domains and 14 DD owner-decision topics.
- P10 defines Q0–Q9; P11 defines G1–G7.

### Critical remaining gap
P10 and the P12 crosswalk do not yet assign stable executable test-case IDs or evidence artifact IDs to every requirement. The requirement crosswalk also lacks exact C-ID references. Therefore the ID-level requirement coverage is complete, but requirement-to-contract-to-test-to-evidence traceability is not complete.

### Status reconciliation
The Master Planning Register checklist and workstream status table were updated to distinguish documented target-state designs from implementation, empirical verification, unresolved owner decisions and release. P3–P11 design artifacts exist; this does not mean those systems are implemented or verified. The exact Android build/server schema, physical ERD, detailed diagrams, no-card host/provider qualification, measured capacity and numeric SLO/RPO/RTO remain open.

### Blueprint verdict
**P0–P12 consistency audit: PARTIAL — NOT EXITED.** No missing requirement IDs were detected, but the blueprint is not yet implementation-ready. The next blocking planning deliverable is a 90-requirement-to-contract mapping plus stable test/evidence catalog, followed by actual architecture diagrams and a final reconciliation pass.

No coding, adaptation, staging, provider onboarding, external execution, merge or deployment is authorized by this audit.


## 19. Requirement-to-contract and test/evidence ID design (2026-12-19)

Two additional planning artifacts now extend the crosswalk:

- [P12_REQUIREMENT_TO_CONTRACT_MAPPING_CANDIDATE.md](P12_REQUIREMENT_TO_CONTRACT_MAPPING_CANDIDATE.md): candidate C-ID associations are present for all 90 requirements. These mappings are provisional and require semantic review against each complete acceptance statement.
- [P10_P12_TEST_CASE_AND_EVIDENCE_ID_CATALOG.md](P10_P12_TEST_CASE_AND_EVIDENCE_ID_CATALOG.md): all 90 requirements have stable planned positive, negative and boundary test identifiers (270 planned cases) and 270 reserved evidence IDs. These are design identifiers and case intents, not executable tests or generated evidence.

### Updated traceability state
- Requirement IDs: 90/90 mapped — verified.
- Journey IDs: J01–J19 represented — verified.
- Candidate contract families: 90/90 rows drafted — semantic review pending.
- Test IDs: 270 assigned — detailed steps, assertions, fixtures and harness implementation pending.
- Evidence IDs: 270 reserved — no test artifacts generated or executed.

The earlier gap statement is refined: identifiers now exist, but complete requirement-to-contract-to-executable-test-to-inspected-evidence traceability is still not complete. Blueprint status remains **PARTIAL — NOT EXITED**.


## 20. Final planning closure and gap reconciliation (2026-12-19)

**Superseding status note:** Sections 13, 18 and 19 record historical intermediate states (IN PROGRESS / PARTIAL — NOT EXITED) and remain preserved as planning history. The final planning status is defined in this section and in [P12_FINAL_CONSISTENCY_AUDIT_AND_RELEASE_GATES.md](P12_FINAL_CONSISTENCY_AUDIT_AND_RELEASE_GATES.md):

- **Blueprint planning: COMPLETE for owner review — PENDING EXPLICIT OWNER APPROVAL.**
- **Implementation verification: NOT STARTED (0/90 requirements verified against implementation; 0/270 planned tests executed; 0 evidence artifacts generated).**
- **Production readiness: NOT CLAIMED — Q1–Q9 and G2–G7 not met; G1 planning evidence complete pending owner approval.**

### 20.1 Closure of §9.3 critical missing artifacts

| §9.3 gap | Closure status | Canonical artifact / evidence |
|---|---|---|
| 1. P2 exact pin and endpoint/event/schema conformance matrix | **Plan complete; pin values BLOCKED** on owner device capture PIN-001..012 | `P2_OPENCODE_VERSION_PIN_AND_CONFORMANCE_PLAN.md` |
| 2. Requirement → component/contract/control/test/evidence/gate mapping | **Complete at planning level**: 90/90 sorted rows, 35/35 contracts referenced, 270 unique test/EV IDs | `P12_REQUIREMENT_CONTRACT_TRACEABILITY_REVIEWED.md`, `P12_DETAILED_TEST_SPECIFICATIONS_AND_FIXTURES.md`, crosswalk, final audit |
| 3. Consolidated ADR register | **Complete**: ADR-001..039, A-001..014, OD-001..020; 5 recorded answers, remainder explicitly open/blocked | `P12_ARCHITECTURE_DECISION_ASSUMPTION_AND_OWNER_DECISION_REGISTER.md`, `P12_OWNER_POLICY_CLARIFICATIONS_AND_FROZEN_BASELINE.md` |
| 4. Diagrams beyond dependency diagram | **Complete**: 20 reviewed diagrams D-001..D-020 | `P12_ARCHITECTURE_DIAGRAMS_D001_D020.md` |
| 5. Canonical data model, migration and deletion/retention semantics | **Design complete**: logical dictionary + target physical DDL/migration/retention/restore spec; execution BLOCKED | `P12_LOGICAL_DATA_DICTIONARY_AND_LIFECYCLE_MATRIX.md`, `P12_PHYSICAL_DATA_MODEL_MIGRATION_AND_RETENTION_SPEC.md` |
| 6. Capacity model for 1,000+ logical profiles under free tiers | **Framework complete**; all numeric runtime capacities UNMEASURED | `P12_WORKFORCE_PROVIDER_AND_STORAGE_CAPACITY_MODEL.md`, `P12_CONSOLIDATED_TOPOLOGY_CAPACITY_AND_RECOVERY_PLAN.md` |
| 7. Measurable SLI/SLO, RPO/RTO and backup/restore targets | **Explicitly BLOCKED** pending selected eligible topology + drills (CAP-001..013) | consolidated plan, final audit §8 |
| 8. Provider requalification/eligibility plan; live onboarding | **Plan complete**; live account/region/terms/no-card verification BLOCKED and owner-gated | P6, P2, final audit B-03, B-12 |
| 9. Risk, assumption, decision, blocked, owner-only registers | **Complete** | decision register, final audit §8 (B-01..B-20), Master Prompt §8 |
| 10. Read-only implementation adaptation matrix | **Complete**: 23 modules, 28 source files, 17 test files, 9 migrations, scripts/UI/CI/docs/evidence; no deletion/rewrite | `P12_EXISTING_IMPLEMENTATION_ADAPTATION_PLAN.md` |
| 11. Safe isolated design worktree + original session preservation | **Documented**: planning worktree isolation, baseline `bc5c4ea` read-only reference, original session HOLD | master register, ADR-033, adaptation plan §10, final audit B-17 |
| 12. Final cross-workstream consistency review | **Complete for planning** | `P12_FINAL_CONSISTENCY_AUDIT_AND_RELEASE_GATES.md` |

### 20.2 Validation within planning scope
- 90 P1 requirements (69 FR + 21 NFR); 90 reviewed traceability rows with zero missing/extra IDs.
- 35 canonical contracts defined and all 35 referenced; 20 diagrams present.
- 270 unique test-case IDs and 270 unique evidence IDs (POS/NEG/BND per requirement), collision-free full-requirement-ID convention; 145 unique fixtures with zero undefined fixture references; evidence JSON schema parses.
- Physical schema spec, pin/conformance plan, topology/capacity/recovery plan, adaptation plan and Complete Master Prompt authored in canonical docs.

### 20.3 What remains blocked / unverified
- Exact Android app package/build/channel and matching OpenCode server/plugin/schema/event pin (PIN-001..012) — **BLOCKED, owner device capture**.
- Real-device acceptance, live provider/account/terms/no-card qualification, no-card host/storage topology selection, capacity/SLO/RPO/RTO measurements, paid Tier-B reference benchmarks, Session 1 Phase 10 integration, PTY/voice/notification scope, external MCP execution, original Session 2 recovery, prior credential-output exposure decision — **BLOCKED/OWNER-GATED as listed in final audit §8**.
- All 270 planned tests and all evidence slots — **UNEXECUTED**.
- Implementation, staging, production, PR merge and credentials — **NOT AUTHORIZED**.

### 20.4 Owner decision gate
The owner is asked to review and approve or return corrections on:
1. Baseline v1.0 blueprint (this synthesis plus P0–P12 artifacts);
2. `P12_EXISTING_IMPLEMENTATION_ADAPTATION_PLAN.md`;
3. `COMPLETE_MASTER_PROMPT_SESSION2.md` (conditional charter).

Approval of the planning package does not itself authorize coding, provider accounts/live inference, credentials, staging, production deployment, PR merge, original-session recovery or MCP execution; each remains separately gated.

No source code, tests, migrations, database, original session, Android app, server configuration, credentials, provider accounts, MCP, staging or production resource was changed by this closure.
