# P12 — Owner Policy Clarifications, Frozen Baseline and Verification Definition

**Status:** Planning control document; records owner clarifications and freezes the planning baseline method.  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Authority:** Owner answers dated 2026-12-19, recorded in the planning session and consolidated here. This document does not authorize implementation, provider connection, staging, deployment, PR merge, database/session mutation or credential actions.

## 1. Owner clarifications recorded

### 1.1 Data egress — tiered plus per-task approval

**Decision:** External provider egress is **tiered and task-specific**:

| Data class | Default destination | External egress rule |
|---|---|---|
| D0 Public | Local or qualified free external provider | Allowed when the provider/model has current $0/no-card, terms, region, capability and privacy qualification matching D0. |
| D1 Internal | Local or qualified free external provider | Allowed only when the provider qualification explicitly covers D1 and no stricter project policy applies. |
| D2 Personal | Local/trusted boundary | Denied by default. May leave only for the exact task, provider/model, endpoint, payload scope and purpose approved by the owner for that task; approval is not reusable as blanket consent. |
| D3 Confidential | Local/trusted boundary | Denied by default. May leave only for the exact task, provider/model, endpoint, payload scope and purpose approved by the owner for that task; private-code/private-repository content remains D3 unless a documented declassification applies. |
| D4 Secret | Secret manager / runtime injection only | Never leaves, never enters model context, memory, logs, audit payload, evidence or fixtures. No approval can make D4 model-visible. |

Rules:
1. Unknown classification is treated as restricted and external egress is denied.
2. Per-task approval must bind the authenticated owner, exact task, exact provider/model/endpoint, data classes and minimized payload scope, destination, expiry, one-time nonce and policy version. Material change invalidates it.
3. Minimization is mandatory even for approved tasks: send only the minimum excerpt/context needed.
4. Provider free status never implies privacy eligibility. Paid options remain prohibited.
5. Local processing means the owner-controlled device/server boundary. Local fallback may be deterministic, model-free, queued or reduced capability; it must be labeled honestly.

### 1.2 Device scope — one owner, one Android device first, extension path later

**Decision:** Initial deployment supports **one owner and one primary Android device**. The identity/device model must allow adding and revoking additional owner devices later without redesigning the data model or protocol.

Rules:
- Device registration, pairing, revocation and per-device session listing are in the initial contract.
- Cross-device synchronization is not required for initial release; the schema carries owner/device scope so it can be added through versioned contracts later.
- Owner approval remains owner-bound, optionally device-context-bound where required; changing device does not create a second human user or public tenant.
- Any multi-device expansion requires a new scope/verification decision and tests; it is not silently enabled by adding a device row.

### 1.3 Availability — best-effort with honest degradation

**Decision:** Under the strict $0 policy the service is **best-effort availability with honest degradation**, not a 24/7 guarantee.

Required behavior:
- Accept and durably queue work when free compute/provider capacity is sleeping, rate-limited, exhausted or unavailable; show `queued`, `degraded`, `awaiting_provider`, `blocked` or another truthful status as appropriate.
- Preserve acknowledged work, avoid duplicate side effects, support cancel/retry/pause/resume where eligible and reconcile after restart/reconnect.
- Never imply model capability or completion when no eligible provider is available; prefer local deterministic or model-free behavior only when it honestly satisfies or partially satisfies the task, with limits disclosed.
- Never activate a paid endpoint, card, trial, credit, subscription or hidden fallback because free capacity is unavailable.
- Expose cold-start/sleep/retry behavior and measured limits in user-visible diagnostics and release notes.
- Availability/SLO/RPO/RTO numbers are published only after measurement on the selected eligible topology; blocked numbers are reported as blocked, not fabricated.

## 2. Competitive and future-proofing requirements

The system must be designed to compete on measurable capability, not on branding or model access alone.

### 2.1 Competitive evidence strategy

1. Compete on **system-level outcomes**: answer quality, reasoning, research grounding, coding correctness, tool use, memory continuity, reliability, safety, latency, task completion, recovery and cost/quota efficiency.
2. Separate **base model capability** from **system contribution** (routing, retrieval, orchestration, verification, memory, tools, retries, human approvals) in every benchmark report.
3. Maintain a held-out, versioned, reproducible benchmark corpus across reasoning, coding, research, writing, math, tool use, long context, memory, multimodal where supported, and safety/adversarial behavior. Report per-task-family values, variance/confidence intervals, failures and cost/quota consumption.
4. Compare against baselines: plain pinned OpenCode with the same eligible free model(s), deterministic-local path, and additional system variants. Paid reference models (including named frontier targets) are **blocked by the $0 policy** until separate explicit owner authorization; public leaderboards or published results may be cited only as external context, not as a local measurement.
5. No universal superiority claim. Claims are limited to exact corpus version, model/provider/version, configuration, date, sample size, scoring rubric, conditions, budget and uncertainty.
6. Continuous improvement uses the Continuous Intelligence Engine and evidence-gated promotion: detect gap → hypothesize → isolated experiment → verify vs baseline → security/privacy/cost review → owner approval for risky changes → release through gates. No autonomous production self-modification.
7. "Astra 6.3", "Fable 5.2" and future models are treated as moving external references; targeting them means matching the benchmark-driven improvement process and architecture replaceability, not asserting an unmeasured score.

### 2.2 Future-proofing requirements

- **Model/provider agnosticism:** all intelligence flows through versioned capability/request contracts and replaceable adapters; no product rule depends on a model brand or provider-specific response format.
- **Capability registry with dated evidence:** adding a new model/provider is a config/qualification task backed by conformance/privacy/quota tests, not a rewrite.
- **Stable canonical contracts:** identity, task, memory, evidence, approval, egress and audit contracts are implementation-independent; OpenCode/client and provider contracts are pinned adapters around them.
- **Portable data:** canonical relational records, export, restore and migration rules prevent lock-in; OpenCode IDs remain separate from IOAIS IDs.
- **Replaceable tooling/skills/MCP:** manifests, versioning, sandbox and permission broker allow adding/replacing capabilities safely; external MCP remains disabled by default.
- **Local/remote execution portability:** worker/runtime adapters allow local Android/Termux reduced mode and remote no-card host modes without changing control-plane semantics.
- **Graceful capability gaps:** unsupported modalities/routes remain explicit capability flags and fail closed; they never silently degrade security or fake support.
- **Evolution path:** every versioned contract defines compatibility range, deprecation and migration; the system can adopt future models/interfaces without discarding memory, tasks or evidence.

## 3. Owner delegation

The owner delegated technical and planning choices to the assistant ("ikaw na ang bahala") and asked for minimal repetitive questioning. This delegation covers:
- architecture selection among safe alternatives consistent with the recorded constraints;
- contract/design/test/diagram authoring and semantic review;
- sequencing within the plan-first boundary;
- production of the adaptation plan and Complete Master Prompt on the planning branch.

It does **not** authorize:
- implementation coding before explicit owner approval of the planning package;
- provider connection/accounts/terms acceptance, live inference, credential handling/rotation, staging writes, production deployment, PR merge, original-session recovery/mutation, external MCP execution, or any paid spend;
- irreversible or destructive owner-only actions.

Only material owner-only/external decisions remain questions, batched at their designated gate. If an internal choice is well-supported by the frozen baseline, record it as an ADR/assumption instead of asking.

## 4. Frozen-baseline method

### 4.1 What is frozen at blueprint exit

When the owner approves the blueprint, the following become **Baseline v1.0** and are frozen unless changed through §4.3:
1. Scope, non-negotiable constraints and owner policies (this document and P1 requirements).
2. Stable requirement IDs (90), journey IDs (J01–J19), contract family IDs (C-001–C-035, plus any registered additive contracts), diagram IDs (D-001–D-020), test/evidence ID conventions, and ADR/OD IDs.
3. Contract semantics, failure/error taxonomy, state machines, data model/migration/retention design and security/egress rules.
4. P10 quality gates, P11 release gates, test specifications and acceptance criteria.
5. Architecture selections that are evidence-sufficient; external unknowns are frozen as explicit **blocked/assumption records with an owner/evidence gate**, not silently guessed.
6. Adaptation disposition map for existing implementation (planning reference) once approved.

### 4.2 How unknowns are handled

- Unknown external facts (exact Android build, provider accounts/terms/quotas, no-card host availability, measured SLO/RPO/RTO) are recorded with: assumption ID, safe default, validation method, gate, consequence if false and owner/evidence dependency.
- Implementation proceeds only up to the boundary each unknown permits. Blocks stop at the gate; they do not trigger architecture redesign.
- A safe default must be conservative (deny egress, disable capability, queue/degrade, no paid fallback, no privileged action).
- The plan does not require predicting future models or provider terms; it freezes adapters, tests and change control so those facts can be plugged in.

### 4.3 Change control after freeze

A change is allowed only via a recorded change request containing: reason/evidence, affected IDs (requirements/contracts/tests/data/diagrams/ADRs), risk and security impact, migration/compatibility plan, cost impact, owner approval requirement and verification plan.
- Editorial/no-semantic changes may proceed with documentation review.
- Semantically breaking contract/requirement/data changes require impact analysis, updated tests/evidence slots and owner approval when material to scope, privacy, cost, security or irreversible behavior.
- Superseded IDs and decisions remain traceable; never silently recycle them.
- Implementation discoveries may refine an adapter/pin within frozen semantics; they cannot silently weaken acceptance criteria, data classification, masking, cost or security rules.

## 5. Definition of "100% verified"

"100% verified" is scoped to **all mandatory approved requirements and gates**; it never means hiding blocked items.

A requirement is 100% verified only when all are true:
1. Its approved acceptance criteria are fully mapped to contract(s), architecture component(s), security control(s), test case(s), evidence artifact ID(s) and release gate(s).
2. Each required test exists in executable/automated form, or for owner/manual/device/external tests, as a documented reproducible procedure with fixtures, steps, expected assertions and reviewer; automated tests pass.
3. Evidence artifacts exist from actual runs or executed procedures, include commit/artifact digest, environment, time, tool/model/provider versions, result, reviewer/auditor and any limitations, and have been inspected by someone other than the producing implementation agent where required.
4. Negative/security/boundary tests and privacy/egress/cost invariants pass; no critical/high unowned defect remains.
5. Applicable P10 quality gates Q0–Q9 and P11 release gates G1–G7 pass, with required independent/owner approvals recorded.
6. Blocked requirements are explicitly classified `BLOCKED` with blocker proof, owner action/external dependency, safe behavior while blocked, and are excluded from the verified/completed count. A mandatory requirement cannot be renamed complete because it is blocked; release status is reported with blockers.

The overall product reaches 100% verified for a release when every mandatory approved requirement is either verified per the above or explicitly owner-accepted as blocked/deferred with release consequence documented, and G1–G7 pass for the exact immutable artifact. Under the current instruction no implementation test result exists yet; this definition governs the later implementation verification phases.

## 6. Non-actions

This document is a planning control artifact. It does not modify application code, tests, migrations, databases, the original session, Android app, server configuration, credentials, provider accounts, MCP, staging or production. No paid service was activated or charged.
