# Architecture Reconciliation & Conflict-Aware Integration Plan (2026-12-15)

Purpose: establish **one canonical source-of-truth hierarchy** across PRs #2–#6
and a conflict-aware plan to integrate implementation work without merging
overlapping PRs. No PR is merged by this document.

## Live baseline (verified)
- Repo: `XuQ-Official-Organization/OpenCode` (default `main` @ `cd26849`, README only).
- PRs (open/draft, unmerged): #2 `c7c06639` (base main), #3 `328ff7d6` (base PR#2),
  #4 `acccad98` (base PR#3), #5 `11d43175` (base PR#2), #6 `515a2211` (base main).
- CI (PR #6 head): check `test` completed/success (Actions run 49496920980).
- Cloudflare identity observed by connector: `elianssotero11@gmail.com` (NOT the
  required `auxqent@gmail.com`) — no CF resources inspected/mutated.
- Termux Bridge untouched.

## Canonical source-of-truth hierarchy (authoritative)

| Tier | Document / artifact | Role | Status |
|---|---|---|---|
| T0 | This reconciliation + `IMPLEMENTATION_GAP_MATRIX.md` + `OPERATIONS_RUNBOOK.md` + `EXTERNAL_ONBOARDING.md` (PR #6) | Canonical implementation/control plane: what is built, evidence, gates, ops | **AUTHORITATIVE for implementation state** |
| T1 | PR #5 `docs/architecture/*` (16 files, head `11d43175`) | **Canonical finalized architecture** (Provider-Neutral Model E). Supersedes #3/#4 content | **AUTHORITATIVE for design** |
| T2 | PR #2 research (`FREE_ZERO_COST_24X7_OPENCODE_RESEARCH.md`, audit) | Evidence/input research; constraints feed T1 | Reference (not design authority) |
| T3 | PR #6 code (`packages/remote-coordinator`, `workers/ingress`, migrations) | Implementation realizing T1 under T0 controls | **AUTHORITATIVE for code** (draft) |

## Superseded / overlapping documents (do not delete; do not merge blindly)

| PR | Artifact | Disposition | Reason |
|---|---|---|---|
| #3 | `FINAL_REMOTE_SERVER_EXECUTION_PLAN.md` | **SUPERSEDED by PR #5 copy** | Same filename exists in #4/#5; #5 is the finalized 16-doc set. Keep #3 as history only. |
| #4 | `FINAL_OPENCODE_APP_SERVER_ARCHITECTURE.md`, `FINAL_REMOTE_SERVER_EXECUTION_PLAN.md`, `FREE_ZERO_COST_24X7_OPENCODE_RESEARCH.md` | **SUPERSEDED by PR #5** | #4 stacks on #3 and duplicates/overlaps files that #5 finalizes; #5 is the canonical architecture baseline. |
| #2 | research docs | **RETAINED as evidence** | Inputs to T1; not an implementation spec. |

Conflict note: #3 base=#2, #4 base=#3, #5 base=#2 (parallel to #3/#4) — **merge
conflict risk is HIGH** if merged directly. #6 is independent (base main, code
only). Therefore: **no PR merges**; reconcile by treating #5 as design truth and
#6 as implementation truth, then cherry-pick/port only via reviewed, conflict-aware
follow-up commits on a single integration branch when authorized.

## Architecture → implementation traceability (T1 → T3)

| T1 decision (PR #5) | Implementation (PR #6) | Evidence |
|---|---|---|
| Single active writer + CAS leases/epoch | `ledger.mjs` / `d1-ledger.mjs` (epoch CAS, fenced writes, lease acquire/renew/expire) | unit tests (coordinator/integration/d1-ledger) L2 |
| No multi-server same SQLite | `supervisor.mjs` refuses STARTING/RUNNING overwrite; loopback-only daemon; restore refuses while running | tls-restore/integration tests L2 |
| Fail-closed promotion (`FAIL_CLOSED_NO_PROMOTE`) | `fencing.mjs` evaluator + ledger epoch increment | coordinator tests L2 |
| Durable task ledger / Redis not authoritative | SQLite ledger + D1 schema/migration; Redis absent | ledger + migration + tests L2 |
| Encrypted backups, restore-verified | `backup.mjs` + `backup-remote.mjs` (AES-256-GCM, sha256, verify-before-restore) | backup/stack/phase3 tests L2-L3local |
| Authenticated ingress; tunnel not auth | `ingress-server.mjs` (Bearer+Basic constant-time, 401, 1MiB cap, WS auth) + Worker + tunnel config refuses `:4096` | ingress/phase3/audit-fixes tests L2-L3local |
| Quota states NORMAL→…→UNAVAILABLE, no paid fallback | `quota.mjs` + scheduler exclusion + monitor | coordinator/monitor tests L2 |
| Provider-neutral adapters / capability registry | `adapters.mjs` contract + registry/compute/scheduler | adapters/registry/compute tests L2 |
| GitHub App broker, least privilege, no key distribution | `broker.mjs` + `github-app-broker.mjs` (RS256 JWT, server-side approval, atomic consume) | broker-exchange/audit-fixes tests L2 |
| Cloudflare = correlated failure domain | documented in matrix/runbook/onboarding; no independence claim in code | docs |
| Approval-gated sensitive ops / idempotency | ledger approvals + CAS transitions + idempotency key | coordinator/integration tests L2 |

## Gaps remaining to satisfy master-prompt acceptance (honest)

- **Real-provider L3/L4:** D1/R2/Worker/Tunnel on `auxqent@gmail.com` CF (identity
  mismatch currently blocks) — no resource inspection/mutation done.
- **Real runtime L3:** pinned OpenCode `v2.5.1` on qualified $0 Linux node behind
  authenticated ingress (G2 node missing). Daemon-standin is test-only.
- **Android L4:** official app pairing/connect/streaming/reconnect/session on real
  device+build (AN-01) — UNVERIFIED.
- **Staging/security/production (G4–G8):** not authorized, not executed.
- **Credential hygiene:** exposed-local-secret rotation pending explicit approval.

## Conflict-aware integration plan (no merges now)

1. **Freeze authority:** PR #5 = design authority; PR #6 = implementation authority; #2 evidence; #3/#4 superseded. Record in PR #6 docs (this file). (DONE)
2. **No merge/cherry-pick of #3/#4/#5 into #6.** If integration is later authorized,
   create a fresh `integration/model-e` branch from `main`, import PR #5 docs as a
   single reviewed commit, then rebase/port PR #6 code with conflict resolution tests.
3. **Keep PRs open/draft** with this disposition noted; do not delete history.
4. **Gate-by-gate execution:** (a) confirm `auxqent@gmail.com` CF + read-only inspect,
   (b) G2 node qualification, (c) real D1/R2/Worker/Tunnel staging + real daemon,
   (d) Android AN-01, (e) security review, (f) explicit prod approval/deploy/verify.
5. **Evidence rule:** every claim maps to command/CI/run/artifact; mocks never equal
   real-provider or Android proof.

## Safety
No PR merged. No production/staging resources created or modified. No paid service.
No Termux Bridge change. No secrets in chat.


## Current identity and Cloudflare inventory reconciliation — 2026-12-17

The earlier statement that the Cloudflare identity mismatch blocks all inspection is superseded by the latest read-only connector verification. The authenticated profile is `elianssotero11@gmail.com`; its account list includes the selected `Auxqent@gmail.com's Account` record (ID in `CLOUDFLARE_READINESS.md`). Read-only inspection confirms exactly two existing Workers (`auxqent-ai-office`, `auxqent-ai-studio`) and two D1 databases (`auxqent-ai-office-preview-db`, `xuq-nexus-db`). These are protected and untouched; no Session-1 Cloudflare resources exist. This proves account visibility/read access only, not Owner role, write permission, or authorization to create resources. Owner-only role confirmation remains deferred; all writes remain explicitly gated. See `SESSION_1_EXECUTION_LOG.md` for timestamped evidence and current CI status.
