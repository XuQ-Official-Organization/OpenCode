# Phase 0 — Repository Baseline & Audit Report (2026-12-16)

Method: direct local inspection + reproduced test run + independent
recomputation of evidence hashes/signature. No prior claim was trusted.

## A. Verified baseline
- Repo: `XuQ-Official-Organization/OpenCode`, origin main = `cd26849`
  (matches the remote inspection in the Master Prompt §3).
- Session 2 worktree `work/OpenCode-s2`, branch `feat/independent-ai-system-v11`,
  HEAD `5c6190f` at audit start (now +Phase-0 fixes). **Update 2026-12-16:**
  the Owner explicitly authorized pushing exact commit `565d813`; it was
  pushed (no history change) and remote SHA verified equal via `ls-remote`
  and the GitHub API. Remote CI run 49747629634 on `565d813`:
  **completed / success** (https://github.com/XuQ-Official-Organization/OpenCode/actions/runs/49747629634).
  PR status remains UNVERIFIED (no PR opened; opening one needs no merge —
  merge stays approval-gated).
- Session 2 working tree: clean at audit start.
- Session 1 (`work/OpenCode-impl`, `feat/remote-coordinator` @ `e7a9856`):
  has its own in-progress modifications (Session 1's own work). This session
  issued zero writes there. Protected paths untouched and unverified-changed
  only by Session 1 itself.
- Incubator `work/session2-acceleration`: same 9 uncommitted entries as
  before (incl. Hermes-removal deletions) — preserved byte-for-byte.
- `gh` CLI unavailable in this environment → PR list could not be inspected
  via CLI. CI workflow file is content-verified
  (`.github/workflows/ioais-core-tests.yml`) and its remote execution is now
  VERIFIED via the GitHub Actions API (run 49747629634, success, on `565d813`).
- Worktrees: OpenCode (feat/termux-one-time-bridge), OpenCode-impl,
  OpenCode-research, OpenCode-s2.

## B. File inventory (Session 2 system)
- `packages/independent-ai-system/src/` — 23 modules: adapter, audit,
  backup, benchmarks, checkpoints, cie, db, ecosystem, egress,
  evidence-pack, external-adapter, intent, ledger, memory, orchestrator,
  planner, rbac, reasoning, registry, server, state-machine, termux-adapter,
  workforce (+ index).
- `migrations/` — 0001_core … 0006_security_veto (+0007 added by this audit).
- `test/` — phase2…phase8, phase9, phase10-11 suites (+phase0-contract added).
- `ui/index.html`, `scripts/{ui,tier-a-report,evidence-pack}.mjs`.
- `docs/independent-opencode-ai-system/` — 22 canonical docs + evidence/ +
  this audit/.
- Runtime DBs: none committed (package `.gitignore` covers `data/`, `*.db*`).
  Evidence-pack DB lives outside the repo (tmp path) by design.
- Dependencies: **zero** runtime/dev dependencies in package.json
  (`node:sqlite`, Node ≥22.5; audit environment Node v24.x). No lockfile
  needed; supply-chain surface is the Node standard library only.

## C. Duplicates / conflicts found
- No duplicate queue/registry/quota/approval implementations inside the
  package (single sources: adapter.mjs, registry.mjs, workforce.mjs).
- Document naming diverges from Master Prompt §12 required names — mapped,
  not duplicated, in `MASTER_ARCHITECTURE.md` (document map).
- Prototype in `work/session2-acceleration` intentionally preserved separate.

## D. Test reproduction (this audit)
- `npm test` → **63/63 pass** reproduced before fixes; **69/69** after
  Phase-0 contract fixes (6 new tests in `test/phase0-contract.test.mjs`).
- Suite is real-DB (temp SQLite files), real HTTP (loopback ephemeral port),
  no network, no mocks of the control plane itself (MockAdapter only stubs
  the external session ref). One pack-generation run earlier recorded 62/63
  under CPU contention from an interrupted background loop; two subsequent
  standalone runs and the pack run were clean 63/63. Recorded honestly here
  as a flake observation (UNVERIFIED root cause; no failure reproduced since).

## E. Evidence pack independent verification
Recomputed from `evidence/RELEASE_EVIDENCE.json` with fresh Node crypto
(not the pack's own verifier): canonical hash matches `packHash` ✓,
`signingKeyId` = sha256(publicKey)[0:16] ✓, Ed25519 signature valid ✓.
Limitation (honest): the pack DB is generated fresh by
`scripts/evidence-pack.mjs` (seeded providers + one real journey + Tier-A),
so pack counts evidence the harness, not long-run operations. Test summary
inside the pack comes from the script's own executed `node --test` run.

## F. Bugs found & fixed by this audit
1. **Checkpoint genesis verification broken**: `ioais_checkpoints.seq_head`
   was INTEGER; SQLite affinity coerced the 64-zero genesis audit hash to
   integer `0`, so `verifyCheckpoint` could never validate checkpoints signed
   on an empty audit log. Fixed by migration `0007_checkpoint_seqhead_text.sql`
   (forward rebuild to TEXT, restores genesis head). Regression test added.
2. Contract error codes from §6.2 were declared but unused:
   `EVENT_GAP`, `ADAPTER_UNSUPPORTED`, `APPROVAL_DENIED`, `CHECKPOINT_CORRUPT`
   — now implemented and tested (`adapter.mjs`, `checkpoints.mjs`, server).
3. Cookie-auth mutations lacked an Origin check (CSRF relied only on
   SameSite=Strict) — now cross-origin Origin is rejected; loopback mutation
   rate limit (600/min) added. Tests added.
4. Degraded mode (§6.2) was report-only — `setDegraded()` now actually
   refuses dispatch while reads/enqueue continue; owner/administrator-gated
   and audited; exposed at `POST /api/admin/degraded`.

## G. Still unverified / partial (see BLOCKERS_AND_APPROVALS.md)
PR status, live provider probes/quotas, native Android
app (web console only), Session 1 integration, Tier-B benchmarks, production
deployment. **Update:** S3 client-asserted identity is FIXED (server-side
token principal registry, `test/phase-s3.test.mjs`); residuals are the
legacy all-roles single-token mode and caller-supplied worker/verifier
execution labels — see `SECURITY_AND_DEPS.md` S3. Non-loopback production
remains BLOCKED on TLS/IdP + separate approval.
