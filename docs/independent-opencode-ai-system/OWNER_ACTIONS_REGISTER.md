# Owner Actions Register (Master Prompt §10 — exact per-action detail)

Authoritative queue: `OWNER_QUEUE.json` (10 actions: 3 high, 7 normal).
This register adds the §10-required fields per action. **No blanket approval
is requested** — §18 STEP 8 presents one decision at a time, highest priority
first.

---

## HIGH PRIORITY

### OA-1 — PIN-001..012 device capture

> **STATUS: EXECUTED 2026-12-20.** Owner real-device capture complete via
> guided UI observation (sanitized, no secrets): app `ai.opencode.mobilecode`
> **0.9.11 beta** (Play Store, Anomaly Innovations). 6/6 identity pins +
> 5/6 behavioral pins recorded; **PIN-008 deferred** with rationale
> (dummy-URL test risks live session); protocol-level pins explicitly NOT
> captured — no wire-level claims. Record: `PIN_RECORD_OPENCODE_ANDROID.json`
> (consolidated) + `PIN_CAPTURE_EVIDENCE.json` (raw). Effect:
> **TC-NFR-UX-001-POS unblocked → 269/270** (evidence artifact updated,
> digest-valid); TC-FR-PRV-008-POS remains blocked (separate provider
> onboarding gate). Owner queue item resolved; 9 pending remain.

- **Exact owner decision:** Provide sanitized real-device capture evidence for
  OpenCode Android (`ai.opencode.mobilecode`, Anomaly Innovations, Dec 11 2026
  build) per `PIN_CAPTURE_CHECKLIST.md` — app identity, package, version/
  versionCode/build, channel, install source, pairing flow, server/session/
  message/streaming/reconnect/permission/error behavior.
- **Why owner-only:** Requires the physical device + installed app; cannot be
  captured from this environment; fabricating pins is prohibited.
- **Evidence:** `OPENCODE_ANDROID_COMPAT_RESEARCH.md` (official listing
  verified); synthetic pin manifest marked `SYNTHETIC-PIN-PENDING-OWNER-CAPTURE`;
  blocked cases TC-FR-PRV-008-POS / TC-NFR-UX-001-POS carry explicit reasons.
- **Dependencies:** None (first action).
- **Risk if delayed:** System remains unverified against the real client;
  2/270 target cases stay blocked; wire compatibility unproven.
- **Safest default:** Keep synthetic pins + fail-closed bridge (current state).
- **Expected outcome:** 12 verified pin records → conformance re-run →
  potentially 270/270.
- **Next step after approval:** Validate capture completeness → reconcile with
  listing → update 12 pin records → run 12 compatibility checks → re-run target
  suite → report 268→270 delta honestly.

### OA-2 — Credential rotation decision

> **STATUS: DECIDED 2026-12-20.** Owner: no known credential exposure from prior sessions; recorded explicitly. No rotation performed (none known to be needed). Canary traps + secret scanning remain active; verification scans re-runnable on request.
- **Exact owner decision:** Decide whether previously identified potentially
  exposed credentials must be rotated (classes only; NO values repeated).
- **Why owner-only:** Rotation touches owner-held accounts/services; §3.2
  prohibits credential activation/changes without explicit approval.
- **Evidence:** Prior-session exposure report (values never stored in repo);
  canary-trap machinery (`v1-canary-trap`) + secret scanning ready to verify
  post-rotation cleanliness.
- **Dependencies:** Owner knowledge of which services were exposed.
- **Risk if delayed:** Potential exposure window stays open.
- **Safest default:** Treat as suspected-exposed until owner decides; no
  automated rotation ever.
- **Expected outcome:** Rotated (or explicitly accepted) credential classes.
- **Next step after approval:** Owner performs rotation in their providers;
  Session 2 re-runs secret scans + canary verification on request.

### OA-3 — Baseline security-fix batch approval

> **STATUS: EXECUTED 2026-12-20.** Owner approved the batch; all 9 findings
> implemented exactly per spec in 7 baseline files; 15 new regression tests
> (`test/oa3-baseline-fixes.test.mjs`); full regression passed: 238/238 unit,
> 269/270 target (no regressions), 270/270 evidence, CHECK_OK. Migrations
> 0001–0009 untouched. Dispositions moved to RESOLVED in
> `AUDIT_RECONCILIATION_AND_READINESS.md` (§OA-3 Execution Addendum has per-file
> changes + documented interpretation notes). Nothing pushed/merged/deployed.

- **Exact owner decision:** Approve the EXACT batch specified in
  `BASELINE_FIX_BATCH_SPEC.md` (SEC-001..004, AI-003, AI-004, WRK-002, WRK-003,
  DATA-005 baseline remediations). Approval is batch-scoped; it does NOT
  authorize staging, production, or anything else (§8).
- **Why owner-only:** Changes touch baseline tracked files, which preservation
  rules forbid without explicit owner approval.
- **Evidence:** All findings reproduced with cited file:line paths in
  `AUDIT_RECONCILIATION_AND_READINESS.md` §2; exact proposed changes,
  regression tests, rollback, and compatibility analyzed per finding in
  `BASELINE_FIX_BATCH_SPEC.md`.
- **Dependencies:** None for preparation (done); approval gates implementation.
- **Risk if delayed:** Legacy baseline paths keep known deficiencies (v1-layer
  mitigations already tested where applicable; deployments using baseline
  adapters/server directly remain exposed).
- **Safest default:** Current state — v1 layer enforced, baseline untouched.
- **Expected outcome:** Authorized baseline fixes + full regression + register update.
- **Next step after approval:** Implement approved batch exactly → run 223+
  regression → update finding dispositions → commit.

## NORMAL PRIORITY

### OA-4 — Tier-B evaluation budget

> **STATUS: DEFERRED by owner 2026-12-20 (Session 2 closure).** $0 policy stays closed; no superiority claims made. Revisit only if a future phase wants Tier-B comparison evidence.
- **Exact owner decision:** Approve (or deny) a defined budget+scope for paid
  reference-model evaluation (vs Astra 6.3 / Fable 5.2 baselines).
- **Why owner-only:** §3.1 prohibits paid inference without explicit approval.
- **Evidence:** `validateBenchmarkClaim` blocks paid/reference claims
  (tested); free-only alternative prepared: local deterministic Tier-A
  (1.0/1.0) + ablation proof (1.0 vs 0.778/0.722) + rolling adversarial suites.
- **Dependencies:** None; independent of others.
- **Risk if delayed:** No empirical superiority claim possible (none is made).
- **Safest default:** $0 — free-only evaluation stays canonical.
- **Expected outcome:** Defined budget → Tier-B harness → comparable evidence.
- **Next step after approval:** Run authorized benchmark scope only; record
  claims via `recordBenchmarkClaim` with paidReferenceRequested=true.

### OA-5 — Staging & production authorization (SEPARATE approvals)

> **STATUS: DEFERRED by owner 2026-12-20 (Session 2 closure).** No staging environment exists yet; Phase 11 (independent reviewer) must precede production. Staging and production remain SEPARATE future approvals.
- **Exact owner decision:** (a) authorize staging writes; later (b) authorize
  production deployment. Distinct approvals; (a) ≠ (b).
- **Why owner-only:** §3.2 protected operations.
- **Evidence:** `STAGING_READINESS_PREP.md` complete (artifacts, env template,
  migration plan, health/monitoring, rollback, runbook); Phase 12 package in
  `PHASE12_PRODUCTION_PACKAGE.md`; nothing deployed, no PR merged (verified:
  PR #7 OPEN/UNMERGED via GitHub read-only).
- **Dependencies:** Staging verification ideally after OA-1 (client pins) and
  OA-3 (security batch); Phase 11 independent review before production.
- **Risk if delayed:** No live verification of deployed behavior.
- **Safest default:** Local-only (current).
- **Expected outcome:** Authorized staging run → report; authorized production
  → deploy + post-deployment verification.
- **Next step after approval:** Execute staging prep §7 sequence; report.

### OA-6 — External MCP activation

> **STATUS: PENDING — owner statement recorded 2026-12-20.** Owner: "Pwede din hindi required pero kung mas malakas ang may MCP pwede din. O in short both." — i.e., MCP is not required, owner is open to it if it strengthens the system. NO specific MCP server was approved; nothing activated. Item stays pending until the owner names a specific server and approves it explicitly.
- **Exact owner decision:** Approve specific MCP integrations, permissions,
  and execution boundaries (per-server, allowlist-scoped).
- **Why owner-only:** §3.2; external execution disabled by default policy.
- **Evidence:** `v1-mcp` isolation machinery tested (per-server credentials,
  disjoint tool scopes, disabled-by-default).
- **Dependencies:** OA-9 (sandbox) strongly recommended before live execution.
- **Risk if delayed:** MCP tooling stays inert (safe).
- **Safest default:** Disabled (current).
- **Expected outcome:** Named servers + scopes enabled under v1-mcp isolation.
- **Next step after approval:** Enable only approved servers; audit every call.

### OA-7 — Workspace recovery

> **STATUS: CLOSED as not needed 2026-12-20 (owner).** Historical item; no functional impact. Original Session 2 workspace stays archived.
- **Exact owner decision:** Approve (or deny) recovery plan for the original
  Session 2 workspace (`ses_d8516462bffe…` — missing/archived).
- **Why owner-only:** Historical continuity material; §9 of the prior master
  prompt forbids resume/repair/overwrite without a separate approved plan;
  original snapshot must not be overwritten.
- **Evidence:** Recovery plan prepared: preserve original snapshot read-only,
  verify destination identity, import via `v1-portability` bundles into an
  isolated store, never resume the archived session, audit every step.
- **Dependencies:** None.
- **Risk if delayed:** Historical material stays archived (safe).
- **Safest default:** Preserve-as-is (current).
- **Expected outcome:** Isolated recovered copy OR explicit permanent archive.
- **Next step after approval:** Execute recovery plan with integrity checks.

### OA-8 — Topology / Q6 decision

> **STATUS: DEFERRED by owner 2026-12-20 (Session 2 closure).** No capacity/SLO/RPO/RTO claims made. Revisit with the staging/topology phase.
- **Exact owner decision:** Answer the Q6 topology question from the owner
  decision register (exact text to be retrieved from
  `OWNER_DECISION_REGISTER.md` — not invented here) covering no-card
  host/storage/backup topology + Q6 capacity/SLO/RPO/RTO acceptance.
- **Why owner-only:** Infrastructure spend/ownership decisions; §3.1/§3.2.
- **Evidence:** Register retrieval step included in next-step; local drills
  already documented (DR-001 tested) but numeric capacity/SLO claims require
  real topology measurement.
- **Dependencies:** OA-5 staging topology informs this.
- **Risk if delayed:** No numeric capacity/RPO/RTO claims possible (none made).
- **Safest default:** Local isolated drills only (current).
- **Expected outcome:** Chosen topology + measured Q6 numbers or explicit deferral.
- **Next step after approval:** Retrieve exact Q6 text from register, present
  alternatives with failure-domain/cost/availability/security analysis.

### OA-9 — Execution sandbox

> **STATUS: EXECUTED 2026-12-20.** Owner approved. Live sandboxed execution runners built (`src/v1-live-runners.mjs`): typecheck/tests/verifier gates run real whitelisted commands (argv, no shell) in fresh temp sandboxes — env allowlist (inherited secrets stripped), hard timeout, secret-scanned output, path-escape refusal, diff-without-content refusal, fail-closed everywhere. Verifier = independent fresh sandbox + own execution. 12 regression tests (`test/v1-live-runners.test.mjs`) incl. two end-to-end pipeline runs (completed + dead-letter). $0: local execution only. Full regression: 250/250 unit, 269/270 target, 270/270 evidence, CHECK_OK.
- **Exact owner decision:** Approve the sandbox design (`PHASE12_PRODUCTION_PACKAGE.md`
  §9 + design summary: isolation policy, filesystem permissions, network
  egress policy, resource limits) for live six-gate pipeline runners.
- **Why owner-only:** Code execution environment activation is protected.
- **Evidence:** Design prepared; injectable-runner contracts tested
  (BLOCKED_GATE_NO_RUNNER fail-closed); no execution has occurred.
- **Dependencies:** None; enables OA-6 and pipeline Gates 3/4 live operation.
- **Risk if delayed:** Pipeline runs with deterministic/mock runners only.
- **Safest default:** No execution (current).
- **Expected outcome:** Approved sandbox → live typecheck/test runners.
- **Next step after approval:** Stand up sandbox per approved design; wire
  runners; regression-test.

### OA-10 — Session 1 wire integration (G2/G3/U4)

> **STATUS: DEFERRED by owner 2026-12-20 until the Session 1 24/7 server is ready.** Owner will notify when built; then resolve G2/G3/U4 + approve the wire. This is the "katawan" connection.
- **Exact owner decision:** Resolve Session 1 gates G2 (qualified node), G3
  (staging accounts/credentials), U4 (identity) and approve external-profile
  integration for the live Session 1 wire.
- **Why owner-only:** Cross-session dependency; Session 1 infrastructure is
  owner-controlled; §2 boundary forbids silent mixing.
- **Evidence:** Gates documented in `audit/SESSION1_GATES.md` references
  (BLOCKERS_AND_APPROVALS.md, MASTER_CHECKLIST.md); ExternalAdapter fails
  closed without them (tested); Session 1 code untouched (git-proven).
- **Dependencies:** G2/G3/U4 resolution is owner-side; Session 2 side ready.
- **Risk if delayed:** No live Session 1 wire (Session 1 server compatibility
  at code/schema level is already proven; wire level is not).
- **Safest default:** Keep adapters fail-closed (current).
- **Expected outcome:** Authorized wire integration or explicit continued deferral.
- **Next step after approval:** Retrieve exact Session 1 contracts, propose
  integration boundary for review — no silent merge.

---

**Approval discipline (§10):** approvals are per-action; one approval never
implies another. **Current single next decision presented to owner (STEP 8):
OA-1 (PIN capture)** — highest priority, unblocks 270/270 and wire pins.