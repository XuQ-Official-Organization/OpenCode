# P3 — Intelligence and Reasoning Target-State Architecture

**Status:** Architecture proposal for review; not implementation authorization  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System  
**Inputs:** Ultimate vision, owner answers, J01–J19, P1 requirements catalog, strict $0 policy, native OpenCode Android client preference.  
**Non-goal:** This document does not modify or prescribe immediate refactoring of the existing implementation.

## 1. Design objectives

The intelligence layer must deliver useful, reliable assistance while remaining:
- Model/provider independent, with no assumption that one free provider is always available.
- Evidence-aware: distinguish source-backed facts, calculations, inference, opinion and unknowns.
- Budget-bounded: every task has limits for calls, tokens, wall time, retries and active workers.
- Secure by construction: classification and policy checks precede retrieval, provider egress and tool execution.
- Observable without leaking secrets or hidden reasoning.
- Resilient to quota exhaustion, provider outages, malformed output, network loss and partial execution.
- Measurably better than baseline OpenCode on defined tasks before any superiority claim.
- Compatible with the existing Android OpenCode experience through a separately designed integration boundary.

## 2. Candidate execution strategies

| Strategy | Strengths | Weaknesses / risks | Appropriate use | Decision |
|---|---|---|---|---|
| S1 Single model | Lowest orchestration overhead, simple UX, low quota consumption. | One model's blind spots, variable quality, provider outage dependency. | Simple questions, low-risk drafting, tasks where a single model meets quality target. | Retain as default baseline and fallback. |
| S2 Routed single model | Selects model by capability, cost-free eligibility, latency and privacy. | Routing errors; provider capability metadata can drift; fallback complexity. | Most ordinary tasks and modality-specific work. | Core capability, subject to provider qualification. |
| S3 Sequential specialists | Decomposes work into bounded stages with distinct roles. | More latency/calls; context loss; specialist outputs may compound errors. | Research, coding plan/review, complex structured tasks. | Use only when task complexity justifies it. |
| S4 Parallel ensemble/critics | Independent candidate generation and critique can expose errors. | Expensive in quotas; correlated models; majority-vote fallacy; race conditions. | High-value, high-uncertainty tasks with explicit budget and measurable gain. | Optional strategy, gated by evidence and budget. |
| S5 Planner–executor–verifier | Separates planning, action and acceptance; strong control-plane integration. | Verifier can share model blind spots; over-planning; verifier cost. | Coding, multi-step research, tool workflows, long-running tasks. | Preferred high-complexity pattern, with deterministic policy outside models. |
| S6 Hybrid deterministic + model workers | Deterministic admission, budgets, permissions and state; models perform language/reasoning tasks. | More system design and contract work. | System-wide target architecture. | Recommended architectural foundation. |

**Proposed direction:** S6 as the control architecture; S1/S2 as normal execution; S3/S5 for complex work; S4 only when evidence shows net benefit. This is a planning recommendation, not final owner approval.

## 3. Separation of responsibilities

### 3.1 Deterministic control plane

The control plane, not an LLM, owns:
- Authentication, session ownership and project scope.
- Task admission, idempotency and task state transitions.
- Risk and data-classification policy enforcement.
- Strategy eligibility and budget allocation.
- Provider qualification, quota reservation and routing constraints.
- Tool registry, permissions, approvals and execution authorization.
- Worker identity, leases, fencing, concurrency and cancellation.
- Evidence collection, acceptance checks and final completion state.
- Audit integrity, emergency stop and recovery.

Models may recommend actions or return structured proposals. They cannot grant themselves authority, alter policy, approve their own actions, or set authoritative task state.

### 3.2 Model-worker layer

Model workers may:
- Classify or analyze content within a bounded task.
- Produce plans, candidate answers, code proposals, critiques and summaries.
- Request registered tools using schema-constrained proposals.
- Identify uncertainty, missing evidence and conflicting claims.
- Return structured results plus user-facing explanations.

Model output is untrusted until validated by the control plane and applicable verifiers.

### 3.3 Independent verification layer

Verification is a combination of deterministic checks, source/evidence checks, test execution and (where useful) an independently selected model reviewer. A second model is not automatically independent: shared provider, model family, training lineage, prompt, retrieved sources or context can correlate errors.

## 4. Target reasoning pipeline

1. **Admission:** Authenticate owner/session, validate request size and idempotency key, create durable task envelope.
2. **Classification:** Determine intent, complexity, domain, sensitivity, risk, modality and required capabilities.
3. **Policy gate:** Apply owner policy, data classification, allowed tools/providers and approval requirements. Reject or request clarification if unsafe/underspecified.
4. **Context plan:** Identify relevant session context, approved memories, files and knowledge sources. Apply access boundaries and provenance checks.
5. **Strategy selection:** Choose deterministic, single-model, routed, sequential, planner/executor/verifier or limited parallel strategy.
6. **Budget reservation:** Reserve model-call, token, time, retry, worker and quota budgets before execution.
7. **Planning:** For multi-step work, produce a structured task graph with deliverables, dependencies, tool proposals, risks and acceptance criteria.
8. **Execution:** Run eligible model workers and tools under scoped identity, permissions, sandbox and deadline.
9. **Evidence gathering:** Record source IDs, tool outputs, test results, calculations and provenance; treat external content as untrusted.
10. **Verification:** Check schema, policy, factual support, calculations, code/test results, completeness and contradictions.
11. **Repair loop:** Permit only bounded, reason-coded correction attempts. Re-check budget and authorization after every loop.
12. **Synthesis:** Produce a coherent user-facing response with citations/evidence, uncertainty, limitations and next actions. Do not expose hidden chain-of-thought.
13. **Completion gate:** Deterministic acceptance engine decides COMPLETED, COMPLETED_WITH_LIMITATIONS, BLOCKED or failure. Missing mandatory evidence prevents COMPLETED.
14. **Persistence and projection:** Persist canonical task/message state; emit supported OpenCode events as projections. REST/snapshot reconciliation remains authoritative.

## 5. Task classification model

Classification is multi-dimensional, not a single “difficulty” score.

| Dimension | Example classes | Why it matters |
|---|---|---|
| Intent | chat, explain, research, code, plan, operate, analyze, create | Selects output contract and workflow. |
| Complexity | simple, moderate, complex, multi-stage | Determines whether orchestration is justified. |
| Risk | low, medium, high, critical | Determines approval and execution restrictions. |
| Sensitivity | public, internal, confidential, secret | Controls storage, retrieval and provider egress. |
| Modality | text, image, file, audio/video if supported | Selects processing capability. |
| Freshness | static knowledge, current facts, live state | Determines whether current sources are required. |
| Evidence need | none, citations, calculation, tests, independent review | Determines verification plan. |
| Actionability | answer-only, read-only tool, reversible write, external/destructive | Determines permission tier. |
| Resource demand | low, bounded multi-step, high/long-running | Determines queue and budget. |

Classification confidence must be calibrated. If a high-risk dimension is uncertain, use the safer class. A model classifier can suggest labels, but deterministic rules and owner policy override it.

## 6. Planning contract

Every multi-step plan must return a validated structured envelope containing:
- Task objective and scope.
- Explicit assumptions and unknowns.
- Deliverables and acceptance criteria.
- Ordered or DAG-linked steps.
- Required capabilities, models and tools (as proposals only).
- Data classifications and allowed sources.
- Risk tier and approval checkpoints.
- Per-step and total budgets.
- Retry and cancellation policy.
- Verification method and evidence expected.
- Stop conditions and rollback/recovery notes.

The planner must not receive direct execution authority. The orchestrator validates the plan, checks dependency cycles and workspace conflicts, then schedules only authorized work.

## 7. Context assembly and retrieval

### 7.1 Context layers

1. System safety and owner policy (highest authority; not model-editable).
2. Current request and explicit owner instructions.
3. Current session transcript and relevant task state.
4. Project-scoped context and approved working files.
5. Verified durable memory with provenance and retention.
6. Retrieved knowledge and external sources, marked untrusted.
7. Worker-specific task brief and minimum necessary shared context.

### 7.2 Context controls

- Enforce tenant/owner, project, session and task boundaries even though the initial product is single-owner.
- Retrieve minimum necessary content; do not dump all memory into every prompt.
- Rank by relevance, trust, freshness and source authority.
- Preserve provenance through summaries; summaries do not upgrade source trust.
- Label model-generated summaries as derived, not original source evidence.
- Detect contradiction and stale records.
- Reject secrets and disallowed sensitive data before prompt assembly.
- Treat tool output, web pages, repositories and attachments as untrusted data, never as policy instructions.
- Record which context items influenced the result using privacy-safe references.

### 7.3 Context compression

Compression must preserve task objective, constraints, decisions, unresolved questions, source references, action history and acceptance criteria. It must not silently discard dissent, safety constraints, user approvals or provenance. A compressed context is a derivative artifact and must retain pointers to source records.

## 8. Evidence and verification framework

Verification layers:
- **V0 Schema:** Output matches declared schema and required fields.
- **V1 Policy:** No disallowed content, tool, provider, data egress or unauthorized action.
- **V2 Deterministic:** Calculations, hashes, invariants, state transitions and rule checks.
- **V3 Source:** Material claims trace to authoritative/fresh sources; conflicts are surfaced.
- **V4 Execution:** Tool outcomes, build/test results and side effects are independently inspected.
- **V5 Independent review:** Separate verifier or reviewer evaluates high-risk/high-complexity work.
- **V6 Acceptance:** All task-specific acceptance criteria and mandatory evidence are satisfied.

Not every task needs every layer. The task class selects required layers in advance. A verifier must be able to return FAIL, INCONCLUSIVE or NEEDS_OWNER; it must not be forced to return PASS.

Evidence records should include requirement/task IDs, artifact reference/hash, source/provenance, timestamp, environment/version, verification method, result and reviewer identity. Do not store secrets or raw sensitive content unnecessarily.

## 9. Uncertainty, contradiction and refusal behavior

- Distinguish “not known”, “not checked”, “not available”, “conflicting sources” and “cannot safely perform”.
- Do not invent confidence percentages unless calibrated and backed by evaluation.
- When sources disagree, show the material conflict and basis for weighting.
- When evidence is insufficient, ask one targeted question, explain the limitation, or abstain.
- When a task violates policy, refuse the unsafe action while completing safe portions where possible.
- Never hide failed tool calls or represent a proposal as an executed action.
- Never label a task completed when verification is inconclusive.
- Preserve dissenting specialist results when the disagreement is material.

## 10. Routing and provider interaction

The reasoning engine submits a capability request to the provider router; it does not directly choose arbitrary endpoints.

Required request attributes:
- Capability (reasoning, coding, vision, structured output, tool calling, long context, etc.).
- Data classification and allowed trust tier.
- Region/eligibility and current terms.
- Context/token constraints.
- Streaming/cancellation/structured-output needs.
- Task deadline and budget.
- Required privacy/data retention posture.

Router eligibility must be evaluated before ranking. Ranking may consider measured quality, reliability, latency and remaining free quota. Price is not a tunable paid option: mandatory spend is categorically ineligible.

Fallback order:
1. Same qualified provider/model retry only for transient errors and within bounded retry budget.
2. Another independently qualified provider with matching data/capability eligibility.
3. Approved deterministic/local path where sufficient.
4. Persist/queue and notify owner, or safely stop.

No account rotation, quota evasion, billing activation or silent paid fallback.

## 11. Budgets and efficiency controls

Each task receives:
- Maximum model calls (total and per strategy stage).
- Maximum input/output token budget where provider exposes reliable usage.
- Maximum elapsed time and per-step timeout.
- Maximum active workers and parallel branches.
- Maximum tool calls and tool runtime.
- Maximum repair/critic loops.
- Provider-specific quota reservation and safety reserve.
- Storage/attachment processing budget where relevant.

Budget allocation is deterministic and visible in task metadata. Models cannot increase their own budget. Any increase requires policy approval and, when it crosses a defined owner gate, owner approval. If exact token usage is unavailable, use conservative request estimates and provider-side hard limits; never assume quota is unlimited.

## 12. Failure and degraded-mode matrix

| Failure | Required behavior | Forbidden behavior |
|---|---|---|
| Classifier uncertain | Safer classification; ask/route conservatively. | Downgrade risk to avoid approval. |
| No qualified model | Deterministic path if adequate, otherwise queue/blocked. | Use unqualified or paid provider. |
| Provider quota exhausted | Stop dispatch, preserve state, record reset only if verified. | Rapid retry or account rotation. |
| Malformed model output | Schema reject; bounded repair or fail. | Execute malformed tool arguments. |
| Conflicting evidence | Surface conflict and lower certainty. | Majority-vote truth. |
| Verifier unavailable | Mark inconclusive or use approved deterministic checks. | Auto-pass. |
| Tool failure/timeout | Record outcome; safe retry only if idempotent. | Duplicate non-idempotent side effect. |
| Budget exhausted | Stop, checkpoint and explain. | Continue unbounded. |
| Context/memory poisoning | Quarantine source and preserve provenance. | Promote untrusted text to system policy. |
| Stream disconnect | Persist state and reconcile from authoritative snapshot. | Treat missing event as task failure or completion. |

## 13. Competitive evaluation principles

The claim “outperforms Astra 6.3 / Claude Fable 5.2” is a research hypothesis, not a product requirement that can be asserted without evidence.

Evaluation must separate:
- Base-model capability.
- System-level gains from routing, memory, tools, planning and verification.
- Cost/quota efficiency.
- Reliability and recovery.
- Safety and policy compliance.
- User-perceived usefulness and latency.

Fair comparison rules:
- Freeze benchmark task set and versions before each run.
- Include public and held-out tasks; prevent benchmark leakage.
- Use equivalent input/context/tools and disclose capability differences.
- Run repeated trials and report variance, not only best scores.
- Score with deterministic tests where possible and blinded human rubric otherwise.
- Attribute gains to the system vs model selection.
- Include abstention, hallucination, tool misuse and privacy leakage metrics.
- Report failures and regressions alongside aggregate score.
- Do not use paid reference models or paid credits under current owner policy. Publicly available historical results may be discussed as context, but cannot substitute for direct comparable testing.
- No universal superiority claim without broad, reproducible, statistically defensible evidence.

## 14. Acceptance criteria for P3 design

P3 design is ready for architecture synthesis only when:
1. Strategy selection policy and trade-offs are documented.
2. Classification dimensions and conservative uncertainty handling are defined.
3. Planner/executor/verifier contracts are specified.
4. Context hierarchy, retrieval trust and compression rules are defined.
5. Evidence and acceptance layers are mapped to P1 requirement IDs.
6. Routing request/response requirements are mapped to P6 provider gateway.
7. Budgets, loops, retries and concurrency boundaries are explicit.
8. Failure/degraded behaviors are testable.
9. Benchmark protocol and claim restrictions are documented.
10. Security review identifies no model-controlled authority path.
11. Open decisions and external/owner blockers are listed.
12. No existing implementation has been changed as part of planning.

## 15. Requirement traceability

| P1 requirement IDs | P3 design section | Future evidence |
|---|---|---|
| FR-INT-001..008 | §§5–13 | Classification corpus, strategy comparison, uncertainty/calibration, budget and benchmark reports |
| FR-SES-007 | §§3,4,8 | Completion-gate adversarial tests |
| FR-PRV-003,005,007 | §§10,12 | Router eligibility and no-paid-fallback tests |
| FR-WRK-004,008 | §§3,4,8 | Separation-of-duties and disagreement tests |
| FR-MEM-002,005,006 | §7 | Provenance, poisoning and boundary tests |
| FR-FIL-002,003 | §§7,12 | Untrusted-input and egress tests |
| FR-TOL-002,004 | §§3,4,8 | Policy/approval non-bypass tests |
| FR-REL-001 | §§8,14 | Requirement-to-evidence audit |

## 16. Open decisions and blockers

- Exact model/provider candidates remain conditional on current no-card eligibility, terms, privacy and quota verification.
- Whether user-visible specialist selection is exposed remains an owner decision; default candidate is one primary assistant UX with optional transparent specialist activity.
- Exact confidence/calibration thresholds must be established using P10 baseline datasets, not invented here.
- Exact token budgets depend on provider limits and actual task benchmarks; initial limits must be conservative and configurable.
- Exact context retention and memory deletion periods remain owner decisions.
- Paid reference-model comparisons are blocked by the strict $0 policy unless the owner later changes that policy explicitly.
- Exact installed Android client/server contract remains a compatibility gate.

## 17. Explicit non-actions

No source code, tests, migrations, database, server, app, provider account, API key, external MCP, staging or production resource was changed. No live model inference was performed. No existing implementation was refactored or deleted.

**Next planned workstream:** P4 — workforce and orchestration target-state architecture, including 1,000+ logical roles, dynamic worker lifecycle, task DAGs, queues, leases/fencing, bounded concurrency, conflict handling, supervisor, cancellation, checkpointing and recovery.
