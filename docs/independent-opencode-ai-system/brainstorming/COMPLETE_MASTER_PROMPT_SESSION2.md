# Complete Master Prompt — Session 2 Independent OpenCode AI System

**Document status:** Final planning artifact for owner review; becomes the implementation charter **only after** the owner explicitly approves Baseline v1.0 and the Existing Implementation Adaptation Plan and separately authorizes implementation.  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Canonical planning branch:** `docs/session2-ultimate-vision-brainstorm`  
**Audience:** The implementation agent/team executing the approved plan under owner governance.

## 0. How to use this prompt

You are implementing the complete Session 2 Independent OpenCode AI System — not an MVP, not a frontend-only subset, not a demo. The approved blueprint is the authority. Execute phases in order with evidence at every gate. Stop at every owner gate and safety stop condition. Never mark a requirement complete, verified or released without executed tests and inspected evidence. Never hide a blocker.

If this prompt conflicts with a later explicit owner instruction, the owner instruction governs and must be recorded in the decision register before any action. No agent may waive $0, privacy, security, Session isolation or authorization rules.

## 1. Mission and product target

Build a personal, owner-only, autonomous, continuously improving, model/provider-agnostic AI system delivered primarily through the owner's **existing OpenCode Android Play Store app** (backend-only customization; do not modify the installed app or build a replacement client). It must approximate a high-end paid-plan assistant while maintaining **$0 mandatory cost** with no payment card, billing, paid credits, paid trials, subscriptions or paid fallback.

Core capabilities:
- durable sessions/messages and intent/planning/execution/verification/synthesis;
- 1,000+ versioned logical agent profiles with bounded on-demand workers;
- multi-provider gateway with strict free-only eligibility, capability, privacy, quota and cost filters;
- provenance-rich memory/knowledge with inspect/correct/export/delete and retention;
- governed tools/skills/ecosystem; external MCP execution disabled unless separately approved;
- zero-trust security, exact-action approvals, independent security veto, audit/evidence;
- portable data, backup/restore/deletion replay, honest degraded modes;
- evidence-based benchmarks and continuous improvement with no unsupported superiority claims.

## 2. Non-negotiable rules

1. **$0 fails closed:** no card, billing activation, paid credits/trial/subscription, paid outage fallback, quota evasion or account rotation. If eligibility is unknown or changed, disable/deny.
2. **Owner-only:** one human owner; one primary Android device first with schema extension path. No public multi-tenant surface unless owner changes scope.
3. **Preserve Session 1 and Session 3 isolation:** do not touch their worktrees, branches, resources, accounts, configs or scope. Preserve `ExternalAdapter` fail-closed; Session 1 gates (G2/G3/U4) remain blocked.
4. **Preserve existing Session 2 assets:** no deletion or wholesale rewrite of existing source/tests/migrations/docs/evidence without explicit owner approval and verified replacement/rollback path. Existing migrations 0001–0009 are immutable.
5. **Original Session 2 history:** `ses_d8516462bffeEZXbrG60TLA0vT` and its snapshot/DB are continuity evidence only. Do not resume, unarchive, move, clean inbox, modify DB/session or import it without a separate owner-approved recovery plan.
6. **No coding before approval:** implementation starts only at I0 after explicit owner approval of Baseline v1.0 + adaptation plan + this prompt and explicit authorization of the implementation branch/scope.
7. **No production/external actions without separate approval:** provider accounts/terms/live inference, credential creation/use/rotation, staging writes, production DB/config/secrets, PR merge and deployment each require explicit owner approval for the exact action.
8. **No paid or unapproved execution:** no live provider calls during internal phases until I6 approval; mocks/fixtures only.
9. **Secrets:** D4 values never enter memory, prompts, docs, logs, metrics, audit, evidence, fixtures, diffs, tests or chat. No credential values in outputs. Treat any previously exposed credential as sensitive; do not repeat it; rotation is owner-gated.
10. **No false completion:** model/agent cannot mark work complete; control plane + independent verification decides. Unknown outcomes never become success.
11. **External MCP and PTY disabled** until separately owner-approved with sandbox/egress proof; no bypass.
12. **Documentation continuity:** all substantive planning/implementation decisions, evidence, blockers and owner approvals go into canonical repository docs, not chat-only.

## 3. Authoritative inputs

Read before acting (on the approved planning branch or merged planning baseline):
- `ULTIMATE_VISION_AND_OWNER_ANSWERS.md`, `ULTIMATE_END_TO_END_PLAN.md`
- `P1_COMPLETE_PRODUCT_JOURNEYS.md`, `P1_REQUIREMENTS_CATALOG_AND_TRACEABILITY.md`
- `OPENCODE_CLIENT_SERVER_COMPATIBILITY.md`, `IOAIS_SERVER_TO_OPENCODE_ROUTE_GAP_MAP.md`, `OPENCODE_PLUGIN_EXTENSION_FEASIBILITY.md`, `P2_OPENCODE_VERSION_PIN_AND_CONFORMANCE_PLAN.md`
- `P3`–`P11` domain architecture docs
- `P10_P12_TEST_CASE_AND_EVIDENCE_ID_CATALOG.md`
- `P12_OWNER_POLICY_CLARIFICATIONS_AND_FROZEN_BASELINE.md`
- `P12_ARCHITECTURE_DECISION_ASSUMPTION_AND_OWNER_DECISION_REGISTER.md`
- `P12_CANONICAL_CONTRACT_SPECIFICATIONS.md` (C-001–C-035), `P12_CANONICAL_CONTRACT_AND_DIAGRAM_INVENTORY.md`
- `P12_ARCHITECTURE_DIAGRAMS_D001_D020.md`
- `P12_LOGICAL_DATA_DICTIONARY_AND_LIFECYCLE_MATRIX.md`, `P12_PHYSICAL_DATA_MODEL_MIGRATION_AND_RETENTION_SPEC.md`
- `P12_WORKFORCE_PROVIDER_AND_STORAGE_CAPACITY_MODEL.md`, `P12_CONSOLIDATED_TOPOLOGY_CAPACITY_AND_RECOVERY_PLAN.md`
- `P12_REQUIREMENT_CONTRACT_TRACEABILITY_REVIEWED.md`, `P12_DETAILED_TEST_SPECIFICATIONS_AND_FIXTURES.md`
- `P12_EXISTING_IMPLEMENTATION_ADAPTATION_PLAN.md`
- `P12_FINAL_CONSISTENCY_AUDIT_AND_RELEASE_GATES.md`
- `PRE_IMPLEMENTATION_PLANNING_MASTER_REGISTER.md` (historical session log/register)

If any input is missing, conflicting or unclear, record the issue and stop at the relevant gate; do not guess.

## 4. Repository and branch scope

- Existing implementation baseline: `feat/independent-ai-system-v11` at `bc5c4ea444c5dcb4d847fd24d648134a754cb853` (read-only reference; PR #7 state does not authorize merge).
- Do not modify `main`, `feat/independent-ai-system-v11`, Session 1/3 branches or original session artifacts unless the owner explicitly approves that exact change.
- Create/use a new owner-approved implementation branch from the approved point. Record branch name/base SHA in the implementation log.
- Worktree must be isolated; do not share writable DB/state with live owner services.
- Planning documentation changes stay on planning docs unless the owner instructs otherwise.

## 5. Evidence and verification contract

Every implementation phase must produce:
- requirement IDs implemented (P1);
- contracts/fields/invariants affected (C-001–C-035);
- test case IDs executed (from the 270 detailed specifications; added cases require new stable IDs under change control);
- evidence artifacts conforming to the JSON schema, stored in a new versioned evidence directory/pack (do not overwrite historical `bc5c4ea` evidence);
- commands/scripts used, commit/artifact digest, environment, client/server/model/provider versions, fixtures, assertions, reviewer, limitations;
- test results honestly reported: passed/failed/blocked/superseded; skipped/blocked never counted passed;
- security/privacy/cost/egress checks (secret canary scan, dependency/license/cost audit).

Rules:
- 270 target tests exist as design IDs only; none may be marked passed until actually implemented/executed and inspected.
- Existing 100 implementation tests are regression assets, not target verification until mapped/extended.
- "100% verified" applies only when every mandatory approved requirement has executed/auditable evidence or explicit owner-accepted BLOCKED status and Q0–Q9/G1–G7 applicable gates pass for the immutable artifact (see final audit §9).
- Evidence/report must include blocked items with proof, owner action/dependency and safe behavior.
- Never fabricate, hand-type, reuse stale or edit evidence results.

## 6. Phase order, work and gates

Execute inside the authorized scope. Phases are sequential; do not skip gates. **I0 is not authorized until explicit owner approval.**

### I0 — Implementation kickoff (A0)
Preconditions: owner approves Baseline v1.0 + adaptation plan + this prompt; explicit implementation authorization/branch.
Work:
- Freeze baseline digests; create isolated implementation branch/worktree.
- Reconcile existing docs drift without rewriting history; preserve regression suite.
- Establish mapping of existing tests to target IDs and confirm 100 baseline tests pass (executed evidence).
- Set up issue/phase log and owner approval register.
Exit: branch/base recorded; baseline tests/evidence recorded; no unresolved contradiction blocking A1.
Owner gate: none beyond I0 authorization, record any scope change.

### I1 — Schema, contracts and foundation (A1–A2 start)
Work:
- Implement target canonical envelopes, enums, error taxonomy, idempotency, state machine, validation per contracts.
- Design and implement forward schema migrations only (no edits to 0001–0009; hold WIP 0010); run full migration matrix and schema-handshake tests; verify DDL/FK ordering.
- Implement contract-level unit/contract tests and fixtures from 270 specs; establish evidence harness and pin manifest schema.
- Capture P2 pin if owner has provided PIN-001..012; if absent, record BLOCKED and implement only pin-independent contracts/mocks. Do not invent OpenCode wire paths.
Exit: migration/contract tests pass; no destructive migration; evidence artifacts produced.
Gate: I1 evidence reviewed; no staging.

### I2 — OpenCode-compatible integration (A2)
Preconditions: PIN-001..012 captured or owner explicitly accepts mock-only progress up to the blocked boundary.
Work:
- Freeze exact pinned client/server/plugin/schema snapshot and fixtures; verify ADR-005 hybrid decision gates.
- Implement client-facing auth/pairing/device flow, session/message mapping, idempotent prompt admission, event projection/resync, permission/form bridge per contracts as supported by pin.
- Preserve loopback-only IOAIS admin server; separate bridge trust boundary; no client credential leakage.
- Build pinned contract suite; run against mocks. Real-device tests only in owner-authorized safe environment (otherwise BLOCKED).
- Do not enable experimental routes unless feature-gated and tested.
Exit: contract suite passes on pinned fixtures; unsupported/experimental behavior honest; device acceptance status recorded truthfully.
Owner gate: I2 review; staging/device/provider authorization only if requested separately.

### I3 — Core capability implementation (A3)
Work:
- Adapt/refactor existing modules per adaptation plan: D0–D4 classification/tiered egress/per-task approval/TOCTOU; exact-action approval ledger; provider gateway + quota reservation + capability registry + mock adapters; tool registry/permission broker/sandbox; generalized deletion ledger/retention; worker/profile catalog; tasks/queue/leases/state transitions; memory/knowledge extensions; evidence/audit/redaction; attachments.
- Preserve existing verified security invariants and regression tests; implement POS/NEG/BND cases and fixtures.
- No live provider calls, no external MCP/PTY, no paid dependency.
Exit: core contracts/security/functional tests pass; critical negative/boundary tests pass; no unresolved critical finding.
Gate: I3 evidence review.

### I4 — Full capability and internal verification (A4–A5)
Work:
- Complete remaining journeys (research/coding/tool proposals, long-running work, memory, quotas/degraded, emergency stop, diagnostics, backup/restore, upgrade/rollback, ecosystem discovery with disabled MCP).
- Implement/execute full 270 target test suite where not externally blocked; execute migration, concurrency, crash, recovery, deletion/restore drills on isolated environment; capacity/catalog tests at 1k/5k/10k profiles (CAP-001 etc.).
- Run security/privacy review, secret canary scan, dependency/license/cost audit; verify tokens/cards/billing absent.
- Prepare evidence pack and traceability report; mark unsupported/external/owner-gated tests BLOCKED with proof.
Exit: all internally executable tests pass or explicitly blocked; no unresolved critical/high without owner treatment; evidence inspected by independent reviewer.
Gate: I4 approval to proceed to staging/onboarding.

### I5 — Staging (owner-gated)
Precondition: explicit owner approval for exact staging environment/resources/writes.
Work:
- Deploy immutable RC artifact to isolated staging; verify digest/environment; synthetic data only.
- Apply migrations only after backup/compatibility checks; run smoke/protocol/functional/security/privacy/recovery/performance tests; rehearse rollback/restore; observe quotas; record evidence/limitations.
- No production data/secrets; no live MCP.
Exit: staging evidence reviewed; rollback/restore proven; owner ready for I6.

### I6 — External provider/host onboarding (owner-only actions, late)
Predecessor: P6/P2/pin and mock conformance; internal phases complete or explicitly satisfied.
Work (owner-performed where required; agent prepares checklist/evidence, never requests secrets in chat):
- Verify candidate host/storage no-card/$0 eligibility, region/terms/privacy/quota/sleep/export; record CAP-012 dossier.
- Owner creates accounts/accepts terms/enters secrets via secure approved interface; never paste values into docs/chat/logs.
- Run live provider probes/adapter conformance only after explicit approval for the exact provider/model/scope; verify no billing required and fail closed on prompts/charges.
- Requalification schedule/expiry/suspension tests.
Exit: qualified providers/host recorded with dated evidence; ineligible disabled; remaining blocked items explicit.
Gate: I6 owner approvals per provider/action.

### I7 — Release candidate and gates (A7)
Work:
- Build immutable RC; compile full traceability matrix (90 reqs × contracts × tests × evidence × gates); audit evidence/provenance; verify Q0–Q9 and G1–G6; prepare G7 release dossier with exact changes, risks, blocked items, data impact, cost status, rollback plan.
- Rehearse rollback/forward-fix; verify zero unresolved critical security findings; high findings require documented owner acceptance.
Exit: G1–G6 pass (or exact blocked/waived items explicitly owner-accepted); G7 prepared.
Gate: explicit owner release-candidate approval.

### I8 — Production deployment (owner-gated)
Precondition: explicit owner approval bound to release ID/artifact digest/environment/exact operations; backup/rollback verified; no paid activation.
Work:
- Deploy exact verified artifact with feature flags/risky capabilities off where applicable; verify digest; apply approved forward migrations with backup/checks.
- Monitor health/quota/errors; be ready to rollback per tested route.
Exit: deployment evidence + post-deploy checks complete.
Gate: I8 exact-action approval.

### I9 — Post-deployment verification
Work:
- Run smoke/functional/security/privacy/data-integrity checks against production within approved scope; verify actual pinned Android client connection; confirm D0–D4/egress/no-billing/quota status; record monitoring and truthful final status including blockers.
- Publish final verified release report against the definition of "100% verified"; do not hide blockers.
Owner gate: I9 approval to declare production complete.

## 7. Stop conditions (stop and record; do not work around)

Stop immediately, preserve state, and report to owner if:
- required approval is missing or expired;
- any step would require payment card/billing/paid credits/trial/subscription or paid fallback;
- credentials/secrets would be printed, stored insecurely, committed or sent to an unqualified provider, or a secret canary leaks;
- pinned client/server/schema data or required route/event contract is unknown and cannot be safely mocked;
- migration checksum mismatch, integrity failure, destructive/irreversible operation without approved backup/rollback, or active conflicting lease/worker;
- production/staging/DB/session/PR merge/deployment action would occur without explicit approval;
- external MCP/PTY/connector execution or Session 1/3 resource is touched;
- critical security vulnerability/finding appears;
- required tests cannot be executed due to missing provider/host/device eligibility (mark BLOCKED, continue only non-dependent work if safe).

## 8. Owner-only actions (batch at designated gates; never infer consent)

- Provide exact Android app package/version/build/channel (non-secret) and authorize safe device test.
- Approve Baseline v1.0, adaptation plan and implementation scope/branch (I0).
- Approve any scope change or RETIRE/REPLACE decision.
- Decide open owner policies before their gate: retention durations, residency, key custody/recovery, attachment limits, PTY/voice/notify scope, backup expiry, availability expectations; or explicitly accept safe defaults/blocked status.
- Create provider/host accounts, accept terms, verify no-card/region, enter API keys through secure interface; approve exact provider/egress/live inference.
- Approve staging writes, credential rotation/change, DB/session changes, PR merge, production deployment, post-deployment completion.
- Approve original Session 2 recovery/unarchive/move/inbox cleanup (separate plan) and Session 1 reopening if ever desired.
- Approve Tier-B/paid reference benchmarking only if policy changes (default blocked).
- Approve any security risk waiver (documented scope/rationale/compensating controls/expiry).

Never ask the owner for secrets in chat or docs. Never perform owner-only actions on their behalf.

## 9. Reporting format after each work session/phase

Report in repository docs and concise final response:
1. Scope/phase and authorization reference.
2. Files/artifacts changed, migration/rollback notes.
3. Commands/tests executed with results and evidence IDs (passed/failed/blocked).
4. Requirements/contracts progressed and gate status.
5. Security/privacy/egress/cost status.
6. Blockers and owner actions required (with IDs).
7. Documentation updated (canonical paths).
8. Next permitted action/gate.

Do not report green/yellow statuses without executed evidence. Preserve failed experiments/evidence, never hide them.

## 10. Definition of done

Done means the full approved blueprint is implemented through verified production readiness: every mandatory approved requirement is verified with reproducible evidence and applicable Q0–Q9/G1–G7 gates pass for the exact immutable artifact; every blocked item is explicitly reported with proof/owner dependency; no paid cost/card/billing/fallback exists; the existing Android client works with the pinned backend; security/privacy/governance/recovery controls hold; and the owner has separately approved each production/owner action. Partial completion is reported as partial with exact blockers — never relabeled complete.

## 11. Explicit non-authorization clause

This document is a planning artifact. Until the owner explicitly approves Baseline v1.0 and the adaptation plan and separately authorizes implementation, no coding, test execution on existing branches, migration, provider connection, credential action, external execution, PR update/merge, staging or production action is authorized.


---

## 12. Mandatory addendum — Full repository audit findings and production-completion directive (2026-12-20)

This section supplements and takes precedence over any earlier generic or stale statement in this prompt where the two conflict. It does not waive owner approval gates.

### 12.1 Client baseline — latest OpenCode Android Play Store release

The owner's selected client is the **latest stable OpenCode Android app available on Google Play Store at the time of implementation**, published by developer **Anomaly**. Do not ask the owner to provide a version number as a prerequisite for planning.

At I0/I1, the implementation agent must independently capture and record:
- official Google Play listing URL, app title, developer identity, package/application ID;
- latest stable version/build/versionCode visible in the Play listing and, where available, installed device app information;
- release channel and capture date/time;
- corresponding official Anomaly mobile source repository release/tag/commit, if published;
- matching OpenCode server version, API/OpenAPI schema, event/SSE contracts, plugin/extension interfaces and compatibility matrix;
- any mismatch between Play Store binary and public source/release artifacts.

Use the newest stable Play Store release, not a stale remembered version, archived Android repository version, beta, preview or guessed version. Do not silently pin an older client to simplify implementation. If the Play Store binary's exact source/build cannot be matched, treat source parity as unknown and establish black-box protocol fixtures through owner-authorized safe device testing. Do not claim exact source equivalence.

The target remains backend-first integration with the existing Android app. Do not build a replacement native client or modify the Play Store app unless the owner separately changes that scope. The client version is a compatibility input, not an instruction to upgrade or alter the owner's device.

### 12.2 Confirmed implementation audit findings — mandatory remediation

The following findings were observed in the read-only inspection of implementation baseline `feat/independent-ai-system-v11` at `bc5c4ea444c5dcb4d847fd24d648134a754cb853`. They are audit findings requiring reproduction, severity confirmation and closure evidence; do not assume a finding is fixed merely because a related module exists.

**Security and authorization**
1. SEC-001: protected GET/read routes in `src/server.mjs` do not consistently authenticate/authorize requests. Audit every route, including tasks, evidence, memory, knowledge, provider/quota, audit and checkpoint reads.
2. SEC-002: centralized RBAC is not consistently enforced at HTTP and adapter operation boundaries. Establish deny-by-default authorization for every read/write/dispatch/claim/evidence/approval operation.
3. SEC-003: routes accept caller-supplied `actorId` in some knowledge/CIE flows. Derive identity only from authenticated principal; require independent verifier authorization and provenance.
4. SEC-004: UI uses `innerHTML` with stored or externally influenced values. Replace unsafe rendering or apply context-correct sanitization; add CSP and UI injection tests.
5. SEC-005: knowledge retrieval does not consistently enforce the permission helper at the retrieval boundary. Enforce tenant/owner/sensitivity/access filters before any result leaves storage.
6. Review CSRF, origin validation, session/token lifecycle, rate limits, input bounds, SSRF, filesystem path traversal, secret redaction, audit integrity and dependency/supply-chain exposure across the complete attack surface. Do not assume the initial five findings exhaust security risk.

**AI provider and privacy**
7. AI-001: `reasoning-live.mjs` constructs routes/prompts but does not establish actual model inference. Implement real inference only after owner-authorized provider onboarding; mock contract conformance must be complete first.
8. AI-002: provider eligibility/quota seed records are static and cannot establish current terms, region, no-card eligibility, privacy suitability, model availability or quota. Add expiring evidence-backed qualification and fail-closed revalidation.
9. AI-003: quota checking/consumption is not an atomic reservation lifecycle; consumption errors must not be swallowed. Implement reservation, commit/release, idempotency, reconciliation and concurrency safety.
10. AI-004: egress checks do not yet prove classification of the complete assembled outbound payload. Classify prompt, memory, retrieved knowledge, attachments, repository content, tool payloads and metadata at the final gateway boundary; bind approval to exact provider/model/endpoint/task/payload digest and expiry.
11. AI-005: independence cannot be inferred from missing shared-infrastructure signals. Represent unknown as unknown and require positive evidence for every independence dimension used in a claim.

**Workforce and orchestration**
12. WRK-001: existing role profiles/dynamic registration do not by themselves satisfy the 1,000+ versioned logical-agent catalog requirement. Implement profile versioning, capability schema, lifecycle, governance, search, evaluation and bounded instantiation.
13. WRK-002: configured `maxParallelTasks` is not sufficient proof of enforced concurrency. Enforce admission limits atomically at scheduler/lease boundaries, including global, provider, project and resource budgets.
14. WRK-003: DAG task creation and dependency updates are separate operations and use unstable/random idempotency. Implement transactional plan creation, stable request/plan identity, deterministic idempotency and crash recovery.
15. WRK-004: implement workspace/file collision detection and conflict resolution before parallel workers mutate shared project state.
16. WRK-005: reconcile legacy task states with the canonical target lifecycle, including planning, approval, pause, verify, partial, expiry and unknown outcome semantics. Preserve historical state/data and use forward-only migrations.

**OpenCode integration**
17. The existing Termux adapter's health probe is not proof of OpenCode session/message dispatch integration. Implement actual compatible session/message admission, identity mapping, event projection, REST snapshot reconciliation, SSE reconnect/resync, permissions/forms, cancellation, attachments and error semantics against the captured latest stable client/server contracts.
18. External adapter remains fail-closed until separately authorized. Do not expose the loopback-only admin server publicly; create a distinct authenticated integration boundary with pairing/device controls and explicit network threat model.
19. Never invent API routes, SSE event names, schemas or plugin hooks. Pin official contracts, retain fixtures and gate experimental routes.

**Data, memory, backup and recovery**
20. Existing migrations 0001–0009 are historical immutable baseline. Target physical schema must be added through reviewed forward-only migrations; resolve the held WIP migration collision without merging unreviewed DDL.
21. DATA-002: backup snapshot and deletion-ledger watermark ordering can create a race where a deletion is not in the snapshot but is skipped during restore replay. Design a consistent backup generation boundary and prove it with concurrency/crash tests.
22. DATA-003: harden restore target identity, overwrite protection, generation checks, integrity verification, deletion replay ordering and quarantine-before-serving.
23. DATA-004/005: implement category-specific retention, deletion, access filtering and provenance consistently across memory, knowledge, attachments, logs, backups and exports. No indefinite retention by accidental default.
24. Verify encryption/key custody and recovery design before any production data is stored; never invent recovery guarantees.

**Reasoning, benchmarks and learning**
25. Heuristic intent/reasoning/planning modules must not represent assumptions as resolved facts. Preserve uncertainty, ask/queue for owner decision when material, and validate intent before plan admission.
26. Tier-A deterministic fixtures validate deterministic behavior only; do not describe them as model-quality, real-world statistical or competitive superiority evidence.
27. Paid reference inference remains prohibited under the $0 baseline. Tier-B remains blocked unless the owner explicitly changes that policy.
28. Continuous improvement must be evidence-based, reversible, license/security/privacy reviewed and unable to self-approve policy changes, provider activation, tools or external execution.

### 12.3 Audit-to-implementation remediation register

Create stable issue IDs for each finding above (SEC-001..005, AI-001..005, WRK-001..005, DATA-002..005 and OpenCode integration items). For each issue record:
- reproduction steps and affected commit/blob/line references;
- severity and exploit/failure scenario;
- affected requirement, contract, test and release gate;
- disposition: FIX, MITIGATE, ACCEPT (owner only), or NOT REPRODUCIBLE (with proof);
- implementation commit and regression test IDs;
- evidence artifact digest and independent reviewer;
- residual risk and owner action, if any.

The current audit is source-inspection evidence, not a substitute for reproducing each finding in an isolated environment. New findings discovered during full audit/testing must be added without a fixed count limit.

### 12.4 Execute through the full release objective — no artificial stopping at internal completion

The implementation program's objective is **complete production release of the full approved Session 2 scope**, not merely a completed codebase, green CI, staging deployment, or an owner-action checklist.

After explicit I0 authorization, continue through every safe, authorized, non-owner-gated implementation, integration, test, documentation, security, staging-preparation and release-readiness task. Do not stop simply because a phase report says "implementation complete" while later safe work remains.

At every owner gate:
- finish all independent work that does not require that owner action;
- prepare an exact, minimal owner action packet with purpose, account/service, evidence, risks, cost/privacy impact, steps and rollback/revocation path;
- mark only that dependency BLOCKED;
- continue all other non-dependent work safely;
- never simulate, bypass or infer the approval.

The final handoff target is reached only when either:
A. production release and post-deployment verification are complete with evidence for the exact immutable release; or
B. every technically feasible, internally controllable task is complete and the **only remaining blockers are explicitly enumerated owner-only actions** (for example account signup/terms acceptance, device test authorization, secure secret entry, staging-write approval, PR merge approval, production deployment approval, or final owner acceptance).

Case B must be titled **OWNER ACTIONS REMAIN — NOT PRODUCTION RELEASED**. It must include exact owner steps, why the agent cannot perform them, prerequisite evidence, safe state while waiting and the precise continuation instruction. Never call Case B "100% production released" or "production complete".

Owner-only approvals remain separate and action-specific. Approval to start coding is not approval to connect providers, use credentials, write staging, modify production, merge a PR or deploy.

### 12.5 Mandatory audit corrections to the earlier phase plan

- I0 must include a fresh repository/branch/commit/PR inventory and confirm no concurrent conflicting changes before creating a new implementation branch.
- I1 must close SEC-001..005 and contract/schema foundations before remote exposure or sensitive data is enabled.
- I2 must target the latest stable Play Store client and its matching server/API/event contract; no stale-version shortcut.
- I3 must close the complete outbound-payload egress boundary, exact-action approval binding, atomic quota lifecycle, scheduler concurrency and transactional DAG creation.
- I4 must close the full 1,000+ logical profile catalog, memory/knowledge authorization, attachment lifecycle, backup/deletion consistency and adversarial security tests.
- I5 must not begin until owner explicitly approves the exact staging environment and writes. If staging is not approved, complete all staging-independent verification and prepare a reproducible owner-run package.
- I6 provider/host onboarding is late and owner-gated. No-card, no-billing and privacy qualification must be rechecked using current official terms and owner's actual region/account.
- I7 must include complete audit-finding closure, all mandatory Q/G gate evidence, SBOM/license/cost/secret checks, rollback and owner action packet.
- I8/I9 remain exact-action owner-gated. Never perform production database/config/secrets changes, PR merge or deployment without explicit approval.

### 12.6 Current audit status — baseline, not release status

At the time this addendum was authored:
- implementation baseline: `feat/independent-ai-system-v11`, `bc5c4ea444c5dcb4d847fd24d648134a754cb853`;
- PR #7 open and unmerged;
- configured CI workflow run `49820256397` completed successfully, including `npm run check`, `npm test` and Tier-A evidence report;
- CI success does not close the source-inspection findings or prove target product acceptance;
- no live provider inference, staging, production deployment or real-device acceptance was performed by this audit;
- planning baseline is available for owner review; explicit approval and I0 authorization remain absent.

Revalidate all branch SHAs, PR state, workflow runs, dependencies, provider terms, Play Store version and release artifacts at the actual execution date. Do not rely on this dated snapshot.

### 12.7 Scope freeze and controlled change

Once the owner approves Baseline v1.0 and authorizes I0, treat the approved requirements, journeys, contracts, security/privacy policies and release criteria as the frozen implementation baseline. No scope reduction, silent omission or convenience-based substitution is allowed. Technical discoveries must be handled through documented change control:
- classify as defect, compatibility discovery, external dependency change, security issue or genuinely new requirement;
- explain impact and alternatives;
- preserve the original requirement and history;
- select the safest compatible remediation;
- request owner input only where the decision is material and cannot be resolved under delegated technical authority;
- continue unaffected work.

"Fixed scope" means no arbitrary scope reduction; it does not prohibit necessary security fixes, compatibility corrections or evidence-backed technical changes.

### 12.8 Final handoff requirement

The final report must include:
1. exact release artifact ID, commit and digest;
2. complete 90-requirement traceability and actual pass/blocked status;
3. actual executed test/evidence inventory, including negative and boundary cases;
4. audit-finding remediation register and independent review;
5. exact latest Play Store client and server compatibility evidence;
6. provider/host no-card and no-billing qualification evidence or explicit owner blockers;
7. security/privacy, data deletion, backup/restore, recovery and cost evidence;
8. Q0–Q9 and G1–G7 results;
9. rollback/incident/operations runbooks and monitoring state;
10. exact remaining owner-only actions, if any;
11. unambiguous status: PRODUCTION RELEASED AND VERIFIED, or OWNER ACTIONS REMAIN — NOT PRODUCTION RELEASED.

No other status may be described as full production completion.
