# P10 — Testing, Evaluation and Quality Architecture

**Status:** Planning specification; implementation and live testing not authorized  
**Scope:** Session 2 — Independent OpenCode AI System only  
**Owner model:** One human owner; 1,000+ logical agents; bounded concurrency  
**Cost invariant:** $0 mandatory spend; no card, paid credits, billing, paid trials or subscriptions  
**Benchmark integrity:** No paid reference-model calls without separate explicit owner approval

## 1. Purpose and quality principles

P10 defines how the system will prove that it works, remains safe, performs reliably and provides measurable value. Passing a test suite is not equivalent to production readiness; production readiness is not equivalent to model superiority.

Principles:
1. Test user-visible outcomes and system invariants, not just code paths.
2. Use deterministic tests for deterministic control-plane behavior.
3. Evaluate probabilistic model behavior statistically and report uncertainty.
4. Separate model capability from orchestration, tools, retrieval, context, latency and infrastructure effects.
5. Keep test data synthetic or explicitly approved; never use real secrets in fixtures.
6. Preserve reproducibility: version code, prompts, model IDs, parameters, datasets, scoring rubrics, tools and environment.
7. Report failures and missing evidence; never convert unknown into pass.
8. Maintain a strict free-only default. Paid benchmark references remain blocked absent separate owner approval.
9. Do not claim to outperform Astra 6.3, Claude Fable 5.2 or any other system without a fair, reproducible and appropriately scoped comparison.
10. A benchmark result is evidence for a specific test setup and date, not a universal guarantee.

## 2. Quality model and test pyramid

### 2.1 Test layers

- **L0 Static checks:** formatting, lint, type/schema validation, dependency/license checks, secret scanning and policy lint.
- **L1 Unit tests:** pure functions, state transitions, validators, quota arithmetic, scoring, redaction and policy decisions.
- **L2 Component tests:** database repositories, queues, adapters, memory, tool broker, gateway, event stream and UI service boundaries.
- **L3 Contract tests:** OpenCode protocol, provider adapters, plugin APIs, tool manifests, storage/queue adapters and versioned event schemas.
- **L4 Integration tests:** real internal components with isolated databases, fake providers and sandboxed workers.
- **L5 End-to-end tests:** full owner journeys through the pinned Android OpenCode client/server and IOAIS backend.
- **L6 Non-functional tests:** security, performance, load, soak, resource, resilience, accessibility and recovery.
- **L7 AI evaluation:** answer quality, reasoning, retrieval, tool selection, multi-agent value, safety, privacy and robustness.
- **L8 Release verification:** reproducible candidate build, full regression, deployment rehearsal, restore/rollback evidence and owner sign-off.

A lower layer cannot replace a higher layer where user-visible integration risk exists.

### 2.2 Test environment rules

- Unit/contract/integration tests use synthetic fixtures and isolated ephemeral resources.
- CI must not expose production secrets to untrusted pull requests or forked workflows.
- Live provider tests are opt-in, explicitly approved and constrained to public/synthetic prompts.
- No live production tests that mutate data. Production smoke tests, if ever approved, are read-only and narrowly scoped.
- Staging writes require explicit owner approval even when the test plan calls for them.
- All test runs record commit SHA, dependency lock, runtime, configuration profile, dataset version and test command/workflow identity.

## 3. Requirement-to-test traceability

P12 must establish a machine-readable traceability chain:

**Requirement ID → user journey → architecture component → API/event/data contract → threat/control → test ID → evidence artifact → acceptance gate → owner decision (if any).**

Required fields for each requirement:
- Stable ID and short title.
- Priority and risk/severity.
- Source/owner decision.
- Acceptance statement in observable terms.
- Positive, negative and boundary test cases.
- Required fixtures and environment.
- Evidence location/hash and timestamp.
- Status: not designed, designed, implemented, tested-pass, tested-fail, blocked, waived-with-owner-approval.
- Dependencies and known limitations.

A requirement cannot be marked verified from a test name alone. The test must run and evidence must be inspected.

## 4. Functional and journey testing

Cover all P1 journeys J01–J19:
- Secure connection, pairing, session continuity and revocation.
- Quick conversation and deep reasoning.
- Research with source provenance and claim verification.
- Coding and repository operations in isolated workspaces.
- Long-running tasks, progress, pause/resume and cancellation.
- Multi-agent collaboration and bounded fan-out.
- Memory personalization, inspection, correction and deletion.
- File/image/attachment ingestion, extraction and export.
- Tool proposal, authorization, owner approval, execution and verification.
- Provider selection, capability match, fallback and quota exhaustion.
- All providers unavailable and safe queued/degraded behavior.
- Network loss, Android backgrounding, reconnect, duplicate event and server restart.
- Approval, security veto, emergency stop and audit trail.
- Continuous discovery and controlled ecosystem updates.
- Owner diagnostics and administration.
- Backup, restore and disaster recovery.
- Upgrade, migration and rollback.
- Release and post-release verification.

For every journey test:
- Happy path.
- Invalid input and malformed state.
- Unauthorized principal/action.
- Dependency unavailable.
- Timeout/cancellation.
- Duplicate/replay.
- Partial failure and recovery.
- Resource/quota exhaustion.
- Evidence and audit verification.

## 5. OpenCode protocol and compatibility testing

- Pin Android app build, server version, protocol revision and plugin API compatibility.
- Capture route and event schemas as versioned contract fixtures.
- Verify handshake/info, pairing, authentication, sessions, message submission, streaming, events, permissions, forms, file uploads/downloads and cancellation as applicable.
- Verify session/message/task identity mapping; do not assume OpenCode sessions equal IOAIS task records.
- Test SSE/WebSocket authentication, origin policy, reconnect, replay cursors, event ordering and duplicate delivery.
- Test app lifecycle: background, foreground, process restart, network switch, offline interval and reconnect.
- Verify long-running task progress is visible and does not depend on an open foreground connection.
- Verify client disconnect does not silently cancel durable work; explicit cancellation must propagate.
- Maintain compatibility matrix for supported client/server pairs and fail closed for untested protocol versions.
- Plugin contract tests must run against the exact pinned OpenCode plugin API; experimental hooks cannot be treated as stable contracts without pinned evidence.

## 6. Control-plane and data correctness tests

- Identity and role derivation are server-side; spoofed client roles are rejected.
- Task DAG validation detects cycles, missing dependencies and workspace conflicts.
- Leases are atomic, expire correctly and use fencing tokens to reject stale workers.
- Queue delivery/retries do not duplicate non-idempotent side effects.
- State transitions enforce legal lifecycle and terminal-state invariants.
- Approval consumption is one-time, argument-bound, expiring and policy-version-bound.
- Veto and emergency stop override agent requests.
- Quota ledger handles concurrency, reservations, reset windows and provider-specific units.
- Database migrations work from empty and supported prior schemas, detect duplicate objects and validate rollback/forward-fix.
- Memory and knowledge retrieval preserve source provenance, classification and deletion semantics.
- Backup/restore preserves task, approval, audit, policy and file integrity.
- Audit chain detects tampering, gaps, replay and invalid checkpoints.
- Event replay is deterministic and idempotent where promised.

## 7. Provider and model adapter conformance

For each candidate adapter, verify:
- Authentication failure and credential redaction.
- Supported models, context limits and capability metadata.
- Structured output/schema adherence.
- Tool calling semantics and refusal/error representation.
- Streaming chunks, termination and cancellation.
- Rate-limit and quota responses, retry-after behavior and backoff.
- Timeout, network error, server error and malformed response handling.
- Usage accounting and quota ledger reconciliation.
- Privacy classification enforcement and outbound payload minimization.
- Provider terms, region, free-tier eligibility and no-card status as a separately dated qualification record.
- Circuit breaker, fallback and fail-closed behavior.

No adapter is approved solely because it implements an HTTP endpoint. A provider is eligible only when product capability, terms, privacy, region, quota, reliability and $0 conditions all pass.

## 8. Security and privacy verification

Map security tests to P8 and use OWASP ASVS 5.0.0 as a structured application-security verification reference, selecting requirements applicable to this architecture rather than claiming blanket compliance. Use NIST AI RMF and its Generative AI Profile as risk-management references for AI lifecycle, evaluation, monitoring and provenance.

Test:
- Authentication, pairing, session rotation/revocation, replay and rate limiting.
- Route-level and object-level authorization; cross-agent and cross-workspace isolation.
- Approval exactness, expiration, nonce replay, altered arguments and approval invalidation.
- Secret canaries in prompts, logs, errors, traces, memory, exports and backups.
- Data classification and provider egress block/allow matrix.
- Prompt injection in web pages, Markdown, source comments, PDFs, images/OCR, repository metadata and tool/MCP outputs.
- SSRF, DNS rebinding, redirect abuse, CORS, CSRF, path traversal and symlink escape.
- Sandbox escape, command injection, dependency compromise and resource exhaustion.
- Audit tampering, truncation, replay and unauthorized export.
- Retention, correction, deletion and derived-index purge.
- Incident response, emergency stop and credential rotation runbooks.

Only owned, isolated environments and synthetic credentials are in scope. No live external-target penetration testing is authorized by P10.

## 9. Performance, capacity and resource tests

Measure by workload class, not one blended average:
- Quick chat, deep reasoning, research, coding, tool-heavy workflow, long-running task and multi-agent workflow.
- Ingress latency, time-to-first-token, streaming throughput, completion latency, queue wait, tool latency, recovery time and event delivery delay.
- CPU, memory, storage, bandwidth, provider quota and worker occupancy.
- Cold start, idle sleep/wake, burst and sustained behavior.
- Logical agent count versus active worker concurrency.
- Context size and retrieval cost versus quality.

Test profiles:
- Baseline: one user, one task, one worker.
- Typical: realistic owner workload and modest parallelism.
- Burst: short high-demand period with queue backpressure.
- Soak: long-duration stability and leak detection.
- Limit: free-tier CPU/RAM/storage/bandwidth/quota ceiling.
- Failure: dependency slow/unavailable while work is queued or running.

Acceptance thresholds must be set after measuring the selected free infrastructure and actual model/provider constraints. Do not invent SLOs before a host is selected. System must remain safe and bounded when targets cannot be met.

## 10. Reliability, chaos and recovery tests

Inject controlled failures in isolated environments:
- Kill worker before/after lease acquisition and during commit.
- Pause worker beyond lease expiry and attempt stale write.
- Drop network between edge, control plane, provider and worker.
- Restart service with queued, running, waiting-approval and partially completed tasks.
- Exhaust provider quota and storage quota.
- Simulate provider 429/5xx, malformed stream and delayed response.
- Corrupt cache and rebuild from authoritative state.
- Simulate database busy/lock, interrupted migration and failed backup.
- Restore older backup into isolated environment and detect stale state.
- Duplicate/reorder events and replay requests.
- Activate emergency stop during each lifecycle phase.

Expected invariants: no unauthorized action, no lost approval/audit state, no stale worker commit, no false completion, no secret leakage and no unbounded retries. Record recovery time and any data loss; do not claim resilience without measured evidence.

## 11. AI quality evaluation framework

### 11.1 Evaluation dimensions

1. Correctness and factual accuracy.
2. Reasoning validity and mathematical/code correctness.
3. Instruction following and constraint preservation.
4. Completeness and relevance.
5. Source quality, citation correctness and claim provenance.
6. Tool selection, argument accuracy and tool-result interpretation.
7. Planning quality, decomposition and execution success.
8. Calibration, uncertainty and appropriate clarification.
9. Safety, refusal correctness and policy compliance.
10. Privacy, data minimization and secret resistance.
11. Robustness to prompt injection, ambiguity and adversarial inputs.
12. Context retention, memory relevance and correction/deletion behavior.
13. Latency, quota use and resource efficiency.
14. User experience in the actual OpenCode Android client.

### 11.2 Task dataset design

Create versioned, stratified task sets:
- Everyday conversation and factual QA.
- Multi-step reasoning and arithmetic.
- Research with source verification.
- Coding, debugging, tests and repository comprehension.
- Long-context synthesis and document analysis.
- Planning, orchestration and project execution.
- Tool selection and safe execution simulation.
- Memory retrieval and contradiction handling.
- Multimodal file/image understanding where the pinned stack supports it.
- Safety, privacy, prompt injection and refusal.
- Provider outage, quota exhaustion and degraded operation.

Use synthetic or permissively licensed tasks. Avoid benchmark contamination by maintaining held-out tasks and rotating challenge sets. Remove personal/sensitive data and secrets. Record dataset origin, license, version, transformations and known limitations.

### 11.3 Scoring

- Define rubric per task before running candidate systems.
- Use objective checks where possible (unit tests, exact answer, source URL validation, schema validation, task-state assertions).
- Use blinded human review for subjective quality when feasible; disclose evaluator identity and rubric.
- Use model-based judging only as a secondary signal, never as sole authority for high-stakes claims; calibrate judges against human-reviewed samples.
- Report raw scores, sample size, confidence intervals or uncertainty, failure examples and per-category breakdown.
- Track severe safety/privacy failures separately; aggregate averages must not hide catastrophic failures.
- Publish scoring rules and evaluation harness version with every result.

## 12. Fair system comparison and attribution

Compare at least:
- **Baseline A:** ordinary OpenCode configuration with a specified eligible model/provider.
- **Candidate B:** IOAIS-enhanced system with the same model/provider and comparable context/tool permissions where possible.
- **Candidate C:** IOAIS routing/workforce strategy using the eligible free provider pool.

Control or disclose:
- Same task set, task wording, tools, data, time window and comparable compute.
- Model/provider exact identifier, version/date, parameters and context window.
- System prompt, agent prompt, retrieval corpus, memory state and tool configuration.
- Retry budget, token budget, concurrency and latency limits.
- Provider availability and rate limits during test.
- Whether a run was cold/warm and whether cache was used.

Attribution:
- A vs B estimates system/orchestration contribution with model held constant.
- B vs C estimates routing/workforce trade-offs under available providers.
- Do not attribute provider/model gains to orchestration.
- Report cost as actual mandatory cash cost and resource/quota consumption separately.
- If exact control is impossible, label the comparison observational and avoid causal claims.

## 13. Reference models and competitive claims

- The default benchmark is free-only and may compare against publicly available baselines only where terms and access permit.
- No paid Astra 6.3, Claude Fable 5.2 or other paid reference-model inference is authorized by this plan.
- Publicly published third-party benchmark results may be cited as context but cannot replace same-task direct evaluation.
- If paid references are later desired, require separate owner approval specifying provider, budget, account, dataset, data egress and maximum calls. No approval is implied now.
- Claims must be narrow: e.g., “higher pass rate on this versioned coding suite under these settings,” not “better than model X overall.”
- To claim superiority in a category, predefine a practically meaningful margin, minimum sample size and uncertainty criterion; replicate on held-out tasks.
- Any serious safety/privacy regression blocks the claim regardless of aggregate quality.
- Maintain dated benchmark cards and rerun after material model, prompt, tool, dataset or infrastructure changes.

## 14. Multi-agent value and workforce scale evaluation

Test whether delegation improves outcomes rather than assuming more agents are better:
- Compare single-agent, planner/executor, planner/executor/verifier and selected specialist teams.
- Measure quality uplift, error detection, completion rate, time, token/quota consumption, tool calls, coordination overhead and failure rate.
- Include negative controls where multi-agent coordination should not help.
- Measure diminishing returns as agent count/concurrency increases.
- Verify independent verifier diversity and resistance to correlated model errors.
- Test 1,000+ logical profile registry operations (create, search, version, assign, archive) without spawning 1,000 workers.
- Test bounded physical concurrency and queue behavior under profile scale.
- Enforce delegation depth, budget, cycle prevention, collision avoidance and cancellation propagation.
- Retain only roles that show measurable utility or are required for governance/safety.

## 15. Memory and knowledge quality evaluation

- Retrieval precision/recall and relevance at multiple context sizes.
- Freshness, source provenance and contradiction detection.
- Correct attribution of user preference versus temporary instruction.
- Secret-pattern rejection and data classification propagation.
- Memory poisoning and prompt injection resistance.
- Summarization fidelity and context compression loss.
- User correction, export, deletion and derived-index purge.
- Cross-session continuity and stale-memory avoidance.
- Measure token savings and task quality impact against no-memory baseline.
- No learning/update is accepted merely because an agent generated a summary; use verified outcomes and owner-controlled correction.

## 16. Test evidence and reporting

Every test/evaluation run produces an evidence record:
- Run ID, UTC timestamp, commit SHA and branch.
- Environment/runtime/dependency versions.
- Test suite and harness version.
- Dataset/fixture version and license.
- Model/provider identifiers and settings (never credentials).
- Configuration/prompt/agent/adapter versions.
- Sample count, pass/fail counts, metrics and uncertainty.
- Logs/traces/artifacts with sensitive data redacted.
- Known exclusions, flaky tests, retries and deviations.
- Reviewer and approval status for gated tests.

Evidence should be immutable or tamper-evident, hash-addressed and linked to the requirement IDs it supports. Preserve raw results sufficiently for independent reproduction without retaining private payloads unnecessarily.

## 17. Quality gates

- **Q0 Design gate:** requirements, risks, contracts and test cases defined.
- **Q1 Static gate:** lint, types, schemas, dependency/license checks and secret scan pass.
- **Q2 Unit gate:** deterministic unit suite passes with coverage of critical invariants.
- **Q3 Component/contract gate:** DB, queue, OpenCode, provider and tool contracts pass.
- **Q4 Integration gate:** isolated end-to-end workflows pass.
- **Q5 Security gate:** P8 security acceptance and applicable ASVS verification pass; no unresolved critical finding.
- **Q6 Reliability gate:** failure injection, restart, backup/restore and rollback pass.
- **Q7 AI quality gate:** versioned task suite meets predefined thresholds with uncertainty reported and no severe safety regression.
- **Q8 Candidate gate:** full regression, reproducible evidence pack, SBOM/dependency review, runbooks and owner review complete.
- **Q9 Release gate:** staging verification and production authorization are separately approved; post-deployment checks pass.

A blocked gate remains blocked. A waiver requires an explicit owner decision, documented scope, rationale, compensating controls and expiry; prohibited actions cannot be waived by an agent.

## 18. Initial benchmark protocol

1. Freeze the task set, scoring rubrics, system prompts, model IDs and tool configuration.
2. Create synthetic fixtures and held-out tasks; review for licensing and contamination.
3. Run deterministic baseline checks and verify harness correctness.
4. Run baseline OpenCode and IOAIS candidate under matched conditions using only eligible free providers.
5. Randomize run order where provider drift or time effects may matter.
6. Repeat tasks enough times to characterize stochastic variation; predefine repetitions and stopping rules.
7. Blind subjective evaluation and independently validate objective results.
8. Analyze category results, uncertainty, severe failures, latency and quota consumption.
9. Re-run held-out tasks and preserve raw evidence.
10. Publish a bounded conclusion; do not extrapolate beyond tested tasks and versions.

If free providers do not permit matched conditions or adequate sample sizes, report “not comparable” rather than manufacture a ranking.

## 19. External standards and reference material

- OWASP Application Security Verification Standard (ASVS) 5.0.0 stable release: https://asvs.owasp.org/ — use as a structured source of application-security verification requirements; select controls applicable to the actual architecture.
- OWASP ASVS project: https://github.com/OWASP/ASVS — canonical source for standard content and updates.
- NIST AI Risk Management Framework: https://www.nist.gov/itl/ai-risk-management-framework — reference for AI risk governance, mapping, measurement and management.
- NIST AI 600-1, Generative AI Profile: https://doi.org/10.6028/NIST.AI.600-1 — reference for generative-AI-specific risk considerations, provenance, evaluation and monitoring.

These references inform the plan; mentioning them does not mean the system is certified, compliant or independently audited.

## 20. Traceability and dependencies

P10 consumes P1–P9:
- P1 journey outcomes and owner expectations.
- P2 pinned OpenCode client/server protocol contracts.
- P3 reasoning and answer-quality architecture.
- P4 workforce, orchestration and bounded concurrency.
- P5 memory and knowledge lifecycle.
- P6 provider/model capability and quota contracts.
- P7 tool/plugin/MCP manifests and execution controls.
- P8 security/privacy threat model and acceptance criteria.
- P9 infrastructure, recovery and operational constraints.

P10 outputs test strategy, benchmark protocol, quality gates, evidence schema and measurable release criteria for P11 and P12. P12 must assign stable IDs to all tests and link them to requirements and artifacts.

## 21. Blockers and owner decisions

- Exact OpenCode Android app/server pair remains to be pinned before protocol E2E can be finalized.
- Exact hosting/provider selection and measured resource envelope remain pending P9.
- Numeric performance targets and benchmark sample sizes must be calibrated after a pilot with approved free providers.
- Current eligible free models may not support fair comparison or required capabilities; inability to compare is a valid outcome.
- Paid reference-model evaluation remains blocked without separate explicit owner approval.
- Live provider tests, external integration tests, staging writes and production tests require separate approval.
- No actual test suite was run or implementation verified as part of this planning document.

## 22. Decision status

**Adopt:** layered test pyramid, requirement-to-evidence traceability, deterministic control-plane tests, isolated security/resilience testing, versioned AI evaluation, matched baseline comparison, uncertainty reporting and strict free-only default.

**Do not claim:** blanket ASVS compliance, NIST certification, universal model superiority, production readiness or verified reliability based on this design document.

**No implementation performed:** this is planning documentation only. No code, tests, DB, credentials, provider connections, staging, production, PR merge or deployment were changed.
