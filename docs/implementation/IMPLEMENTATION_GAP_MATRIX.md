# Implementation Gap Matrix — Phase 2A (2026-12-15)

Baseline verified this pass: repo `XuQ-Official-Organization/OpenCode`, default
branch `main` @ `cd26849`; PR #5 open/draft ("docs/final-multi-provider-architecture"
@ `11d43175…`, base `docs/free-zero-cost-24x7-research`, 16 files/1,915 additions);
PR #2 open/draft @ `c7c0663…`. Termux Bridge (`bridge/`, 21 modules, branch
`feat/termux-one-time-bridge`) inspected read-only and untouched. No other branches
or contributors observed. Local worktree: `feat/remote-coordinator` off `origin/main`.

Status key: COMPLETE / PARTIAL / NOT IMPLEMENTED / BLOCKED / UNVERIFIED / FAILED.
"Complete" requires a passing test, never a file's mere existence.

| WS | Component | Status | Evidence / location | Depends on |
|----|-----------|--------|--------------------|-----------|
| WS-01 | OpenCode Server runtime (pinned build, supervision, auth, HTTPS/WS) | BLOCKED | No server code in repo; pinned `v2.5.1` known from research. Runtime module not yet written (needs qualified node for validation, AN-01) | G2 node, AN-01 |
| WS-02 | Provider registry | PARTIAL | `packages/remote-coordinator/src/registry.mjs` — record validation, independence, eligibility; 2 tests pass. Live discovery/quota polling absent | G2 accounts |
| WS-03 | Adapter contract + framework | PARTIAL | `src/adapters.mjs` — declared-capability contract, fail-closed; 1 test pass. Concrete adapters (compute/D1/R2/tunnel) NOT IMPLEMENTED | G2 |
| WS-04 | Compute pool (primary/standby/workers) | BLOCKED | Roles 1–3 BLOCKED per ADR-016/018. Scheduler treats capacity as measured input; no nodes invented | G2 |
| WS-05 | Workload scheduler | PARTIAL | `src/scheduler.mjs` — placement + migration safety; 3 tests pass. Live health/quota feeds absent | WS-02/03 feeds, G2 |
| WS-06 | Task engine + durable ledger | PARTIAL | `src/ledger.mjs` — SQLite schema, CAS claim/renew, approval gate, fencing epoch, expiry sweep, audit; 9 tests pass (in-memory + file-capable). D1 network adapter NOT IMPLEMENTED | G3 staging |
| WS-07 | Primary/standby coordination | PARTIAL | `src/fencing.mjs` + ledger epoch CAS; promotion evaluator tests pass. Node guard (L2) and host termination (L3) NOT IMPLEMENTED | G2 host proof |
| WS-08 | Storage & portability | NOT IMPLEMENTED | Ownership matrix designed (Doc 9); no snapshot/backup code | G2/G3 |
| WS-09 | Networking & ingress | BLOCKED | OpenTunnel/CF-Tunnel candidates selected on paper; stable domain BLOCKED (user input). No ingress code | G2, domain decision |
| WS-10 | Security & credential broker | PARTIAL | Approval binding + sensitive-op gate implemented in ledger; central broker, token minting NOT IMPLEMENTED. Bridge auth (existing) untouched | G3 |
| WS-11 | Quota & cost enforcement | PARTIAL | `src/quota.mjs` thresholds + scheduler exclusion + `FREE_QUOTA_EXHAUSTED` ledger state; 1 test pass. Live quota polling absent | WS-02/03 adapters |
| WS-12 | Monitoring & observability | NOT IMPLEMENTED | Audit log in ledger only; probes (UptimeRobot) account-gated | G2/G3 |
| WS-13 | Backup & disaster recovery | NOT IMPLEMENTED | Manifests/restore untested by design claim rule; no code | G2/G3 |
| WS-14 | Android integration | UNVERIFIED | AN-01…06 specified, NOT RUN; needs user's physical device + app build | User device |
| WS-15 | CI/CD & release validation | PARTIAL | `.github/workflows/coordinator-tests.yml` added (tests only, no deploy). Bridge's 197-test suite pre-existing on its branch | — |
| WS-16 | Documentation & operations | PARTIAL | 16 architecture docs (PR #5) + this blueprint set; runbooks pending implementation | WS-01…13 |

## Existing code inventory (avoiding duplication)
- `bridge/` (Termux Bridge, `feat/termux-one-time-bridge`): device enrollment,
  GitHub App auth, encrypted task store, replay journal — preserved untouched.
  WS-10 broker work will *reuse* bridge patterns, not duplicate them.
- No other implementation existed on `main` (README only) — the coordinator
  package is new, in `packages/remote-coordinator/`.

## Test evidence (this pass)
`npm test` in `packages/remote-coordinator/`: **18 tests, 18 pass, 0 fail**
(local Node v24, `node:sqlite` in-memory). Coverage: quota thresholds, registry
eligibility/independence, scheduler placement/migration, fencing promotion gate,
ledger idempotency/CAS claim/approval flow/stale-epoch fencing/lease expiry/
happy path/revocation/quota records, adapter contract fail-closed.
