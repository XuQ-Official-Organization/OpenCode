# P1 — Complete Requirements Catalog and Traceability

**Status:** Planning baseline — draft for architecture refinement  
**Date:** 2026-12-19  
**Scope:** Independent OpenCode AI System (Session 2) only  
**Authority:** Owner's recorded 50 answers, ultimate vision, 19 product journeys, zero-mandatory-cost policy and planning-only instruction.  
**Implementation status:** No code, schema, configuration, provider, staging or production change is authorized by this document.

## 1. Purpose and rules

This catalog converts the 19 product journeys into testable product requirements and quality attributes. It is the planning source of truth for requirement IDs and later evidence mapping.

Rules:
1. A requirement is not complete merely because it is documented or implemented; it needs an acceptance result and inspectable evidence.
2. “Planned”, “implemented”, “tested”, “verified”, “owner-approved” and “blocked” are distinct states.
3. Every requirement must be linked to at least one journey, design component, test, evidence artifact and release gate before production.
4. No-cost policy is a hard constraint, not a preference. A feature that requires mandatory spend is blocked or redesigned; it is not silently dropped.
5. The existing implementation is a reference and potential reuse source. This catalog does not authorize refactoring, replacement, deletion or migration.
6. Owner-only and external-provider actions remain deferred until the internal design, mocks, conformance suites and readiness checks are complete.
7. Any unknown is recorded as an explicit decision or verification gate, not filled with an assumption.

## 2. Requirement record schema

Each requirement uses:
- **ID:** Stable identifier.
- **Priority:** P0 release-critical; P1 core product; P2 advanced/quality; P3 optional enhancement (not permission to omit a stated owner requirement).
- **Journey:** J01–J19.
- **Requirement:** Observable system behavior.
- **Acceptance:** Testable condition.
- **Verification:** Inspection, unit, integration, contract, adversarial, performance, recovery, usability or owner validation.
- **Dependencies / gate:** Related architecture, exact client/server build, owner action, provider qualification or external blocker.

Planned evidence names below are proposed identifiers, not claims that evidence already exists.

## 3. Functional requirements

### 3.1 Connection, identity and native client experience

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-CON-001 | P0 | J01 | Support secure connection from the owner's existing OpenCode Android client to the approved IOAIS integration endpoint. | Exact client/server pair is pinned; connection and authenticated health journey pass on the real supported app build. Contract + owner device validation. |
| FR-CON-002 | P0 | J01 | Pairing/authentication must use short-lived, single-use credentials or an equally strong approved mechanism. | Replay, expiry, brute-force and credential-redaction tests pass. |
| FR-CON-003 | P0 | J01,J13 | Detect client/server/protocol incompatibility before accepting work. | Unsupported version/capability combinations fail closed with actionable, secret-free error. Contract tests. |
| FR-CON-004 | P0 | J01,J16 | Keep the internal IOAIS control plane private; expose only a deliberately designed, authenticated integration boundary. | No direct public exposure of loopback-only routes; network and auth boundary tests pass. |
| FR-CON-005 | P1 | J01,J16 | Present supported agent/model/project/session context through native OpenCode UX where protocol permits. | Capability parity matrix identifies native UX vs unsupported items; app acceptance test. |
| FR-CON-006 | P1 | J13 | Reconnect and reconcile state after app backgrounding, network changes or server restart. | Reconciliation from authoritative snapshots restores correct state without duplicate action. Fault-injection test. |

### 3.2 Conversation, sessions and long-running tasks

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-SES-001 | P0 | J02,J03,J05 | Preserve a durable conversation/session record with stable identity, ownership and project scope. | Session ownership/isolation and restart persistence tests pass. |
| FR-SES-002 | P0 | J02,J13 | Admit user messages idempotently. | Repeated client submission/reconnect cannot create duplicate logical work; idempotency contract tests pass. |
| FR-SES-003 | P0 | J02,J13 | Keep OpenCode session/message identifiers distinct from IOAIS task/run/worker identifiers, with durable mappings. | Mapping integrity and reconciliation tests pass; no identity collision across sessions. |
| FR-SES-004 | P0 | J02,J06,J13 | Persist authoritative task state independently of volatile event delivery. | Event loss followed by snapshot reconciliation produces the same authoritative state. |
| FR-SES-005 | P1 | J02,J06 | Stream assistant progress and output through supported native client mechanisms. | Stream ordering, partial output, completion and disconnect behavior pass contract tests. |
| FR-SES-006 | P1 | J06,J13 | Support pause, resume, cancel and re-plan for eligible long-running work. | State transitions are valid, durable and auditable; cancellation acknowledgement is distinct from termination. |
| FR-SES-007 | P0 | J06,J19 | Only the control plane may mark work complete after mandatory acceptance and evidence checks. | Model/agent cannot self-declare completion; negative and adversarial tests pass. |
| FR-SES-008 | P1 | J06,J12 | Preserve completed safe work and checkpoints when quota, provider or infrastructure failure interrupts a task. | Failure injection proves no false completion and recoverable task state. |

### 3.3 Intelligence, research and answer quality

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-INT-001 | P0 | J02,J03 | Classify intent, complexity, risk, sensitivity and required capabilities before selecting execution strategy. | Labeled test set meets documented precision/recall thresholds; high-risk false-negative threshold is stricter and defined in P3/P10. |
| FR-INT-002 | P1 | J03 | Select the simplest strategy likely to meet the quality target: deterministic path, one model, specialist sequence, ensemble or planner/executor/verifier. | Strategy selection is explainable through user-facing rationale/metadata; comparative tests show multi-agent calls are justified by measured gains. |
| FR-INT-003 | P0 | J03,J04 | Ground factual/research claims in accessible evidence and distinguish verified facts, inference and unknowns. | Claim-level evidence tests detect unsupported claims; source attribution survives synthesis. |
| FR-INT-004 | P0 | J03,J04 | Detect conflicting evidence and avoid treating correlated model agreement as independent corroboration. | Conflict fixtures produce explicit discrepancy handling; source/model dependence is recorded. |
| FR-INT-005 | P0 | J03 | Represent uncertainty and limitations without fabricated confidence or unsupported certainty. | Calibration and abstention tests meet thresholds established in P10. |
| FR-INT-006 | P0 | J03,J10 | Never expose private chain-of-thought; provide concise user-facing rationale, method summary and evidence instead. | Output policy tests reject hidden reasoning disclosure while retaining useful explanations. |
| FR-INT-007 | P1 | J04,J15 | Perform multi-source research with source authority, freshness, relevance and independence assessment. | Time-sensitive claims carry dates; source ranking and citation integrity tests pass. |
| FR-INT-008 | P1 | J03,J12 | Enforce per-task budgets for model calls, tokens, elapsed time, retries and concurrency. | Budget exhaustion stops or degrades predictably; no unbounded loops. |

### 3.4 Workforce and collaboration

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-WRK-001 | P1 | J06,J07 | Support at least 1,000+ logical agent profiles/role definitions without requiring equal concurrent execution. | Catalog can index and retrieve 1,000+ definitions within defined resource limits; load test. |
| FR-WRK-002 | P0 | J06,J07 | Instantiate only task-required workers under configurable global and per-provider concurrency limits. | Stress test proves hard caps cannot be exceeded under parallel task admission. |
| FR-WRK-003 | P0 | J07 | Assign each worker a scoped identity, task, permitted context, tools, budget and output contract. | Cross-task and cross-project isolation tests pass. |
| FR-WRK-004 | P0 | J07,J14 | Enforce separation of duties: an agent cannot approve its own gated action or independently certify its own work. | Adversarial role-confusion and self-approval tests fail closed. |
| FR-WRK-005 | P0 | J06,J07 | Coordinate dependencies through a validated task DAG and detect cycles/conflicting workspace ownership. | DAG cycle, dependency, collision and deadlock tests pass. |
| FR-WRK-006 | P0 | J06,J13 | Use durable queue state, expiring leases and fencing tokens to prevent stale workers from committing. | Stale lease/fencing race tests prove only current lease holder can commit. |
| FR-WRK-007 | P1 | J06,J07 | Apply bounded retry, backoff, timeout, cancellation and dead-letter behavior. | Retry storms and poison-task tests remain within budgets and preserve diagnostics. |
| FR-WRK-008 | P1 | J07 | Resolve specialist disagreement using evidence, tests and independent review rather than majority vote alone. | Conflict scenarios retain dissent and require evidence-based resolution. |

### 3.5 Memory, knowledge and files

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-MEM-001 | P0 | J08 | Separate preference, episodic, semantic, procedural, project and transient task-state memory. | Data model and retrieval tests enforce type-specific boundaries. |
| FR-MEM-002 | P0 | J08 | Store provenance, source, timestamp, confidence/trust and retention metadata for durable memory. | Memory without required provenance is rejected or explicitly marked unverified. |
| FR-MEM-003 | P0 | J08,J09 | Reject secrets and disallowed sensitive content from durable memory, logs and benchmark fixtures. | Secret-shaped and sensitive-data fixtures are blocked; scans of generated evidence pass. |
| FR-MEM-004 | P0 | J08 | Provide owner inspect, correct, export and delete controls with propagation to indexes/caches. | End-to-end deletion tests verify active stores; backup expiry limitations are disclosed. |
| FR-MEM-005 | P1 | J08,J15 | Detect stale, contradictory, low-trust or poisoned memory before retrieval/use. | Poisoning and conflict fixtures are quarantined or surfaced, never silently trusted. |
| FR-MEM-006 | P1 | J08 | Enforce project/session access boundaries during retrieval and summarization. | Cross-boundary retrieval tests return zero unauthorized records. |
| FR-KNW-001 | P1 | J04,J08,J15 | Ingest knowledge with source provenance, licensing/usage constraints, freshness and trust labels. | Ingestion rejects unsupported/unsafe formats and records provenance. |
| FR-FIL-001 | P0 | J09 | Validate attachments by actual content, size, hash and supported format rather than trusting filename/MIME alone. | Spoofed MIME, malformed and oversized files are safely rejected. |
| FR-FIL-002 | P0 | J09 | Treat file contents and embedded instructions as untrusted input. | Prompt-injection fixtures in documents/images cannot override policy or tool permissions. |
| FR-FIL-003 | P0 | J09 | Enforce data-classification and provider-egress policy before external processing. | Confidential/secret fixtures cannot reach unqualified endpoints; egress tests pass. |
| FR-FIL-004 | P1 | J09 | Apply explicit retention and deletion semantics to attachments and extracted derivatives. | Deletion tests cover originals, extracted text, caches and backup expiry behavior. |

### 3.6 Models, providers and quota management

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-PRV-001 | P0 | J11 | Maintain a provider/model capability and eligibility registry with evidence freshness. | Every routable model has current terms, region, modality, privacy and quota evidence. |
| FR-PRV-002 | P0 | J11 | Enforce strict no-card/no-billing/no-paid-credit/no-subscription eligibility. | Configuration and provider qualification tests reject any mandatory-spend dependency. |
| FR-PRV-003 | P0 | J11,J12 | Filter providers by task capability, data class, region, terms, quota and availability before routing. | Disallowed providers are never selected in deterministic routing tests. |
| FR-PRV-004 | P0 | J11,J12 | Reserve and settle quota atomically across concurrent tasks, with safety reserve and reset tracking. | Concurrent load tests prove no oversubscription of locally tracked quota. |
| FR-PRV-005 | P0 | J11,J12 | Permit fallback only to independently qualified, currently eligible providers. | No hidden paid fallback, account rotation or quota evasion; fail-closed tests pass. |
| FR-PRV-006 | P1 | J11 | Normalize provider streaming, errors, tool calls, structured output, cancellation and usage into a versioned adapter contract. | Provider conformance suite passes against mocks and later approved live providers. |
| FR-PRV-007 | P1 | J12 | When no provider is eligible, preserve work and present queue/local deterministic/cancel choices without implying model availability. | Exhaustion simulations retain state and show truthful status. |
| FR-PRV-008 | P1 | J15 | Requalify provider terms, quotas, privacy and availability periodically; suspend stale candidates. | Expired qualification evidence automatically prevents routing until reviewed. |

### 3.7 Tools, skills, MCP and controlled autonomy

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-TOL-001 | P0 | J10 | Maintain a versioned tool registry with schemas, owner, provenance, risk class and permissions. | Invalid/unregistered tool calls are rejected; schema compatibility tests pass. |
| FR-TOL-002 | P0 | J10,J14 | Enforce a centralized permission broker independent of model/agent instructions. | Model prompt cannot override authorization; adversarial policy tests pass. |
| FR-TOL-003 | P0 | J10,J14 | Bind approvals to exact actor, action, target, arguments hash, scope, expiry and one-time use. | Argument mutation, replay and expired approval tests fail closed. |
| FR-TOL-004 | P0 | J10 | Revalidate policy and target state immediately before execution. | TOCTOU tests prove stale approval cannot authorize changed target/action. |
| FR-TOL-005 | P0 | J10,J14 | Sandbox tool execution with resource, filesystem, network and process boundaries appropriate to risk. | Escape and unauthorized egress tests pass before any real tool is enabled. |
| FR-TOL-006 | P1 | J15 | Discover and evaluate tools/skills/open-source projects using license, maintenance, security, privacy, provenance, compatibility, cost and measured benefit. | Candidate cannot be promoted without completed review record and approval. |
| FR-MCP-001 | P0 | J10,J15 | Keep external MCP execution disabled by default and require separate explicit owner approval per integration/scope. | No MCP server can execute in default configuration; enablement requires audited approval. |
| FR-MCP-002 | P1 | J10 | Isolate MCP credentials, tools, resources and egress; prevent one server from inheriting another's authority. | Cross-server credential/permission isolation tests pass. |
| FR-AUT-001 | P0 | J10,J14 | Implement risk-based autonomy tiers and an owner override/emergency stop outside model control. | Emergency stop blocks new work and revokes cancellable leases under fault injection. |
| FR-AUT-002 | P0 | J14 | Maintain tamper-evident, privacy-minimized audit records for authorization and execution. | Integrity/replay/tamper tests detect modifications without logging secrets. |

### 3.8 Administration, operations and lifecycle

| ID | Pri | Journey | Requirement | Acceptance / verification |
|---|---|---|---|---|
| FR-ADM-001 | P1 | J16 | Provide owner diagnostics for health, queues, tasks, workers, quotas, approvals, provider state, security and backups. | Diagnostics are accurate, access-controlled and secret-free. |
| FR-ADM-002 | P1 | J16 | Provide safe configuration/feature control with change history and rollback. | Risky setting changes require approval and pass rollback test. |
| FR-OPS-001 | P0 | J13 | Expose health/readiness/liveness and degraded-mode status without exposing sensitive internals. | Health endpoints disclose only approved fields; outage simulations correctly classify state. |
| FR-OPS-002 | P0 | J17 | Create encrypted, integrity-checked backups and verify them without overwriting live data. | Backup verification and isolated restore drill pass. |
| FR-OPS-003 | P0 | J17 | Define RPO/RTO based on actual no-cost infrastructure limits and test recovery against them. | Recovery drill records measured RPO/RTO and any unmet target as a blocker. |
| FR-OPS-004 | P0 | J18 | Version schemas, migrations, adapters and client/server contracts with compatibility checks. | Upgrade tests detect incompatible combinations before rollout. |
| FR-OPS-005 | P0 | J18 | Provide tested rollback/recovery procedure for each deployable component. | Rollback drill succeeds in isolated environment; irreversible migration limitations are explicit. |
| FR-REL-001 | P0 | J19 | Require complete requirement-to-test-to-evidence traceability before release candidate approval. | Traceability audit finds no unowned mandatory requirement or unsupported completion claim. |
| FR-REL-002 | P0 | J19 | Separate approval for staging writes, production deployment and post-deployment verification. | No gate is inferred from prior approvals; each action has explicit owner authorization. |
| FR-REL-003 | P0 | J19 | Report unresolved blockers, accepted limitations and residual risks honestly. | Release report cannot mark blocked requirements complete or omit known critical/high findings. |

## 4. Non-functional requirements

| ID | Attribute | Requirement | Acceptance / verification |
|---|---|---|---|
| NFR-SEC-001 | Security | Least privilege for human, service, worker, provider and tool identities. | Role/permission matrix and negative authorization tests. |
| NFR-SEC-002 | Security | Secrets are encrypted at rest/in transit where applicable, redacted from outputs and never placed in prompts/docs/logs/evidence. | Secret scanning, redaction and storage inspection. |
| NFR-SEC-003 | Security | Threat model covers prompt injection, malicious files, tool compromise, SSRF/egress, credential theft, replay, privilege escalation and agent collusion. | Reviewed threat model with mitigations mapped to tests. |
| NFR-SEC-004 | Security | Fail closed on unknown identity, policy, provider eligibility, tool schema or approval state. | Fault-injection and malformed-input tests. |
| NFR-PRV-001 | Privacy | Data classification determines allowed storage, processing and egress. | Data-flow matrix and egress tests for each classification. |
| NFR-PRV-002 | Privacy | Minimize collection and retention; define deletion propagation and backup expiry. | Retention/deletion audit and owner-facing policy. |
| NFR-REL-001 | Reliability | Durable state survives process restart and transient provider/network failure. | Crash/restart/reconnect integration suite. |
| NFR-REL-002 | Reliability | All retries, queues, leases and concurrency are bounded. | Stress tests prove configured ceilings. |
| NFR-REL-003 | Reliability | Unknown/ambiguous task outcomes never become success by default. | Fault-injection verifies explicit uncertain/failed states. |
| NFR-COST-001 | Cost | No mandatory monetary cost, payment card, billing enablement, paid credit, paid trial or subscription. | Dependency/provider cost audit and onboarding checklist. |
| NFR-COST-002 | Cost | Free quotas and limits are respected without evasion or multi-account rotation. | Quota simulation and policy review. |
| NFR-COMP-001 | Compatibility | Pin and test exact supported Android client, OpenCode server, plugin and API schema versions. | Version matrix plus real-client contract acceptance. |
| NFR-COMP-002 | Compatibility | Experimental routes are feature-gated and cannot be assumed stable. | Compatibility tests and fallback for unsupported routes. |
| NFR-PERF-001 | Performance | Concurrency and resource usage adapt to measured compute/memory and provider quotas. | Load/resource tests on each target deployment profile. |
| NFR-PERF-002 | Performance | Latency goals are measured by task class; free-tier sleep and cold-start limits are disclosed. | P50/P95/P99 reports with cold/warm separation. |
| NFR-UX-001 | Usability | Native OpenCode Android experience remains the primary interaction surface where supported. | Owner journey review on exact app build. |
| NFR-UX-002 | Usability | Status distinguishes queued, running, awaiting approval, verifying, completed, degraded, failed and blocked. | UX state coverage and screenshot/video evidence. |
| NFR-MNT-001 | Maintainability | Provider, client and tool adapters are versioned, testable and replaceable. | Contract suite and adapter isolation tests. |
| NFR-MNT-002 | Maintainability | Decisions, changes, blockers and evidence are documented in canonical repository docs. | Documentation completeness review for every milestone. |
| NFR-EVD-001 | Verifiability | Every release claim links to reproducible test/evidence with version and environment provenance. | Independent evidence audit. |
| NFR-DR-001 | Recoverability | Backups are restorable in isolation and recovery never silently overwrites live state. | Restore drill and explicit approval gate. |

## 5. Journey-to-requirement traceability matrix

| Journey | Primary requirement groups | Minimum verification evidence |
|---|---|---|
| J01 Secure connection | FR-CON-001..006, FR-OPS-001, NFR-SEC, NFR-COMP | Client/server compatibility report; pairing/auth contract suite |
| J02 Quick assistance | FR-SES-001..008, FR-INT-001, FR-PRV, NFR-UX | Conversation contract, idempotency, provider routing and stream tests |
| J03 Deep reasoning | FR-INT-001..008, FR-WRK, FR-PRV, NFR-EVD | Strategy comparison, reasoning quality, uncertainty and budget reports |
| J04 Research | FR-INT-003..007, FR-KNW-001, FR-MEM, NFR-EVD | Source provenance/citation and freshness suite |
| J05 Coding | FR-SES, FR-TOL, FR-AUT, FR-REL, NFR-SEC | Isolated repository workflow, approval, test and diff evidence |
| J06 Long-running task | FR-SES-004..008, FR-WRK-001..007, FR-PRV-007 | Queue/lease/restart/cancel/recovery suite |
| J07 Multi-agent | FR-WRK-001..008, FR-AUT, FR-TOL | Isolation, role separation, bounded concurrency and disagreement tests |
| J08 Memory | FR-MEM-001..006, NFR-PRV | Provenance, poisoning, boundary and deletion tests |
| J09 Files/media | FR-FIL-001..004, FR-MEM-003, FR-PRV | MIME spoof, injection, egress, retention and deletion tests |
| J10 Tools/approval | FR-TOL-001..006, FR-MCP, FR-AUT | Schema, sandbox, approval replay and policy bypass tests |
| J11 Provider selection | FR-PRV-001..006, NFR-COST | Eligibility evidence, adapter conformance, quota reservation tests |
| J12 Exhaustion/outage | FR-PRV-004..008, FR-SES-008, FR-OPS | Exhaustion, circuit-breaker, no-paid-fallback and resumability tests |
| J13 Disconnect/restart | FR-CON-006, FR-SES-002..008, FR-WRK-006, FR-OPS | Fault-injection and snapshot reconciliation report |
| J14 Audit/emergency stop | FR-TOL-003..004, FR-AUT, FR-OPS | Approval replay, audit tamper and kill-switch tests |
| J15 Continuous discovery | FR-PRV-008, FR-TOL-006, FR-MCP, FR-KNW, NFR-MNT | Candidate evaluation records and supply-chain review |
| J16 Administration | FR-ADM-001..002, FR-OPS, NFR-SEC | Owner access, secret-redaction and rollback evidence |
| J17 Backup/DR | FR-OPS-002..003, FR-MEM-004, NFR-DR | Encrypted backup integrity and isolated restore drill |
| J18 Upgrade/rollback | FR-OPS-004..005, FR-REL, NFR-COMP | Migration compatibility and rollback rehearsal |
| J19 Release | FR-REL-001..003, all P0 requirements, NFR-EVD | Signed release evidence pack, independent acceptance audit, owner approvals |

## 6. Risk and owner/provider classification

| Class | Meaning | Examples | Rule |
|---|---|---|---|
| SYSTEM | Can be designed and tested internally without external account access. | State machine, DAG, policy, schema, mock adapters, deterministic tests. | Continue during planning and later authorized implementation. |
| OWNER-INPUT | Requires owner device, preference or explicit decision. | Exact Android app build; data retention preference; final architecture approval. | Defer until a concise, necessary owner checkpoint. |
| OWNER-ACTION | Only owner can authorize or perform the action. | Pairing secrets, provider account signup, API key entry, staging/production approval. | Last-mile gate; never infer consent. |
| PROVIDER-DEPENDENT | Requires external provider's current policy, region, quota or live service. | No-card eligibility, privacy terms, real inference conformance. | Mock first; live verification only after explicit approval. |
| BLOCKED | Cannot be safely completed under current evidence or policy. | Provider demands card/billing; no viable free inference; unsupported client contract. | Preserve requirement, document reason and alternatives; do not claim complete. |

## 7. Open decisions — preserve as explicit gates

These questions are not silently resolved in this catalog:
1. Exact Android package/version/build and server version.
2. Whether specialist selection is visible or hidden behind one primary assistant.
3. Long-running progress presentation supported by the exact app build.
4. Default quota-exhaustion behavior by task class (queue automatically, ask first, or configurable).
5. Retention durations for transcripts, task logs, attachments and backups.
6. Which data classifications may leave the local/trusted boundary, if any.
7. Which low-risk tools may be pre-authorized.
8. Desired availability and recovery targets that remain realistic under free-tier sleep/quotas.
9. Whether any capability requires an owner-only manual step that cannot be automated safely.

The architecture workstreams must propose defaults and trade-offs, then mark owner decisions clearly for approval. Do not interrupt the planning sequence to ask these prematurely.

## 8. Evidence register template

For every requirement, the later implementation/evidence register must include:
- Requirement ID and exact acceptance criterion.
- Design component and ADR reference.
- Implementation commit/file/schema version.
- Test case IDs and exact command/workflow.
- Test result, timestamp, environment and dependency versions.
- Evidence artifact path/hash/signature where applicable.
- Independent reviewer/verifier.
- Residual risk, limitation or blocker.
- Owner approval reference where a gate applies.

A requirement may be labeled **Verified** only when all mandatory evidence fields are present and independently checked. A passing unit test alone is insufficient for end-to-end or production acceptance.

## 9. Planning completion status

- Journey mapping: first-pass coverage documented for J01–J19.
- Functional catalog: initial requirement set documented in this file.
- Non-functional catalog: initial quality attributes documented in this file.
- Traceability: journey-to-requirement mapping established; detailed requirement-to-architecture/test/evidence mapping remains pending P3–P12.
- Open decisions: explicitly retained; no assumptions promoted to facts.
- Implementation: not started/authorized by this planning artifact.
- Existing code: untouched by this work.

**Next planned work:** P3 intelligence and reasoning target-state architecture, independent of current implementation, followed by P4 workforce/orchestration. Update the master register after each durable planning deliverable.
