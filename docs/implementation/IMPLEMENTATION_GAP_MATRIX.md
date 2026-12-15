# Implementation Gap Matrix — Phase 2A (2026-12-15)

Baseline verified this pass: repo `XuQ-Official-Organization/OpenCode`, default
branch `main` @ `cd26849`; PR #5 open/draft ("docs/final-multi-provider-architecture"
@ `11d43175…`, base `docs/free-zero-cost-24x7-research`, 16 files/1,915 additions);
PR #2 open/draft @ `c7c0663…`. Termux Bridge (`bridge/`, 21 modules, branch
`feat/termux-one-time-bridge`) inspected read-only and untouched. No other branches
or contributors observed. Local worktree: `feat/remote-coordinator` off `origin/main`.

Status key: COMPLETE / PARTIAL / NOT IMPLEMENTED / BLOCKED / UNVERIFIED / FAILED.
"Complete" requires a passing test, never a file's mere existence.
Evidence levels (Phase 3): L0 designed · L1 implemented · L2 unit-tested ·
L3 integration-tested (real components, controlled env) · L4 staging-verified ·
L5 production-verified. Mocks/doubles never count as provider integration.

| WS | Component | Status | Evidence / location | Depends on |
|----|-----------|--------|--------------------|-----------|
| WS-01 | OpenCode Server runtime (pinned build, supervision, auth, HTTPS/WS) | PARTIAL (L1–L2) | `src/supervisor.mjs` — pinned plan + preflight (standalone version-token match, incl. optional SHA-256 pin; CLI validates ingress/TLS config before daemon start and awaits confirmed stop on shutdown) + lifecycle: spawn stays **STARTING** until real readiness probe passes (`waitReady` fail-closed timeout kills child), bounded restart budget, crash detection. **Binary investigation (2026-12-15):** device binary is Android ARM64 ELF — unsuitable as Linux server; official Linux arm64/x64 pinned `2.5.1` required. Real daemon launch NOT IMPLEMENTED (needs G2 node). Snapshot restore wired (decrypt+hash verify before write; refuses while STARTING/RUNNING) — tested | G2 node, AN-01 |
| WS-02 | Provider registry | PARTIAL (L2) | `src/registry.mjs` — record validation, independence, eligibility; tests pass. Live discovery/quota polling absent (adapters below feed it at G3) | G2/G3 accounts |
| WS-03 | Adapter contract + concrete adapters | PARTIAL (L1–L2) | `src/adapters.mjs` contract (fail-closed; impl-thrown errors surfaced as secret-redacted copies preserving prototype/kind/status/cause) + **`src/adapters/cloudflare-d1.mjs`** (real REST client: query/batch/health, bearer auth, timeout, idempotent-only retry, typed errors) + **`src/adapters/cloudflare-r2.mjs`** (S3 SigV4 PUT/GET/HEAD/DELETE for ciphertext) — unit-tested request shaping with injected fetch. NOT claimed against real providers (L3 needs credentials, G3). Compute/tunnel adapters NOT IMPLEMENTED | G3 credentials |
| WS-04 | Compute pool (primary/standby/workers) | PARTIAL (logic L2; nodes BLOCKED) | `src/compute.mjs` — evidence-based node qualification (linux-only binary kind, x64 SSE4.2/popcnt/AVX/AVX2 flags must be measured, persistent disk ≥20GB, daemon allowed, no sleep, account/region/host captured as non-empty trimmed identities, strict-$0 free class enforced and recorded CRITICAL+ quota rejected; writer roles additionally require restore-verified persistence; finite-measurement discipline — NaN/Infinity disk sizes and malformed requirement overrides (allowedArch/minDiskGb/requiredCpuFlagsX64) fail closed, never qualifying or throwing) + safe drain planning (writer never drain-migrated). Tests pass incl. Android-binary hard-reject. No real nodes exist (G2) | G2 |
| WS-05 | Workload scheduler | PARTIAL | `src/scheduler.mjs` — placement + migration safety; 3 tests pass. Live health/quota feeds absent | WS-02/03 feeds, G2 |
| WS-06 | Task engine + durable ledger | PARTIAL (L2; L3-local for SQLite) | `src/ledger.mjs` (SQLite, restart-recovery tested) + **`src/adapters/d1-ledger.mjs`** — identical schema/CAS/approval/fencing semantics over the D1 adapter (`meta.changes`-checked single-statement CAS; schema export added to ledger.mjs); parity tests pass against a local SQLite-backed D1 transport double (L2). Real-D1 L3 verification (batch atomicity, primary sessions) at G3 | G3 staging |
| WS-07 | Primary/standby coordination | PARTIAL | `src/fencing.mjs` + ledger epoch CAS; promotion evaluator tests pass. Node guard (L2) and host termination (L3) NOT IMPLEMENTED | G2 host proof |
| WS-08 | Storage & portability | PARTIAL (L2–L3 local) | `src/backup.mjs` + `src/adapters/backup-remote.mjs` (encrypted backup -> ciphertext copy on an independent storage adapter -> verified restore; wrong-key refused) + D1 migrations (`migrations/d1/0001_init.sql`, generated from the ledger schema). **R2 is NOT required** (owner cannot enable it without a payment card): the R2 adapter is OPTIONAL/DISABLED legacy preserved for compatibility/tests, never a release prerequisite; required design is no-card node-local snapshots + authenticated peer-node encrypted copies (`docs/implementation/NO_R2_STORAGE_AND_BACKUP.md`). Tests L2 with in-memory storage doubles. Real peer-node/D1 L3 at G2/G3. Session DB never in object/D1 storage | G2/G3 |
| WS-09 | Networking & ingress | PARTIAL (config L2; server **L3 local**) | `src/ingress.mjs` validation + `src/ingress-server.mjs` — authenticated reverse proxy (constant-time **Basic** pairing-compat + Bearer, 401 challenge, per-IP rate limit, 1 MiB body cap -> 413, /healthz, HTTP proxy, WS upgrade only after auth, optional TLS). Worker (`workers/ingress/src/index.js`) enforces Bearer/Basic + 1 MiB cap and `/healthz` probes real upstream (degraded on failure); readiness-probe timeout is always cleared in `finally`, including fetch rejection, and a stalled-upstream abort regression test covers the timeout path. Tunnel config defaults to authenticated ingress `:8080` and **refuses direct daemon `:4096`** (auth-bypass guard). Endpoint validation is fail-closed (`daemonBind` must be explicitly `loopback`; hostname/stableDomain shape and port range validated when supplied) and `routesIndependent` requires positive identity evidence on both routes (missing/whitespace ids or a shared trimmed id never count as independent failover). Composed stack L3-local passes. Real tunnel/cert/domain/L4 at G3 | G2/G3, domain decision |
| WS-10 | Security & credential broker | PARTIAL (L2, audit-hardened) | `src/broker.mjs` strict server-side validation (`approvalFromRecord`; missing scope/expiry/actor/field => deny) + `github-app-broker.mjs` reads approval from ledger and consumes it **atomically before** exchange (replay denied, no network call); caller-supplied approval booleans refused; GitHub permissions server-derived per operation (caller may only narrow; excess denied pre-consumption); errors redacted (cycle-free `src/redact.mjs`: Bearer/Basic/JWT/SigV4/key=value/URL-userinfo/AWS-key-id/private-key shapes, wired into GitHub/D1/R2 adapter error messages AND retained causes, and supervisor preflight/health/process.error surfaces; CLI `fail()` deep-redacts every string field at the stdout boundary, and the local ingress destroys truncated responses plainly without the raw upstream error; bare commit SHAs untouched). Real RS256 JWT (expiry integer 1..600s, finite now, positive-integer appId — malformed claim inputs refused pre-signing) unit-tested. L3 needs user App key (G3, secret-injected, never committed) | G3 |
| WS-11 | Quota & cost enforcement | PARTIAL | `src/quota.mjs` thresholds + scheduler exclusion + `FREE_QUOTA_EXHAUSTED` ledger state; 1 test pass. Live quota polling absent | WS-02/03 adapters |
| WS-12 | Monitoring & observability | PARTIAL | `src/monitor.mjs` — fail-closed state derivation (malformed/negative quota -> UNAVAILABLE, never throws; invalid TTL marks all probes stale, non-array/null/unattributable probe and sample entries skipped, malformed states map reads UNAVAILABLE) + failure classification + `quotaTrend` burn-rate/exhaustion projection; tests pass. Live probers (UptimeRobot) account-gated | G2/G3 |
| WS-13 | Backup & disaster recovery | PARTIAL | Backup core + retention policy (`planRetention`: newest verified never pruned; malformed entries excluded from pruning consideration and invalid keepLatest/ttlMs sanitize fail-safe toward retention) + local DR drill (backup -> verify -> restore into fresh dir -> working ledger with approval flow intact) all tested. Cross-adapter-instance restore tested (ciphertext copied to an independent storage double restores and verifies; tampered copy refused with target preserved — real-provider evidence stays G3). `restore_verified` set only after verify passes | G2/G3 |
| WS-14 | Android integration | UNVERIFIED | AN-01…06 specified, NOT RUN; needs user's physical device + app build | User device |
| WS-15 | CI/CD & release validation | PARTIAL (CI **verified**) | `.github/workflows/coordinator-tests.yml` (tests only, no deploy) — check run `test` completed/success on PR #6 heads via API (2026-12-15; e.g. Actions run 49489276803, 16s). Zero npm dependencies. Local rehearsal runner PASS. Remaining: Android/real-provider suites at G2/G3 | G2/G3 suites |
| WS-16 | Documentation & operations | PARTIAL | 16 architecture docs (PR #5) + gap matrix/blueprint/onboarding + **`OPERATIONS_RUNBOOK.md`** (CLI, backup/DR drill, ingress/tunnel, Cloudflare staging sequence, incident response incl. `FAIL_CLOSED_NO_PROMOTE`, secret rotation procedure) + `NO_R2_STORAGE_AND_BACKUP.md` + `HERMES_AGENT_INTEGRATION.md` | WS-01…13 live ops at G3+ |
| WS-17 | Hermes Agent integration | NOT IMPLEMENTED (L0 design) | Mandatory subsystem. Investigation-grounded design in `docs/implementation/HERMES_AGENT_INTEGRATION.md` (local Hermes v0.23.6 canary CLI surface verified: `chat --query-file --oneshot`, kanban SQLite board, `pause` emergency stop; no invented APIs). Adapter NOT yet implemented — first increment: `src/hermes-adapter.mjs` (coordinator-ledger-bound, allow-listed toolsets, argv/query-file only, hard timeout/cancel, no credential copying into `~/.hermes/.env`, MCP disabled unless approved). No live execution authorized | adapter impl + L3 approval |

## Existing code inventory (avoiding duplication)
- `bridge/` (Termux Bridge, `feat/termux-one-time-bridge`): device enrollment,
  GitHub App auth, encrypted task store, replay journal — preserved untouched.
  WS-10 broker work will *reuse* bridge patterns, not duplicate them.
- No other implementation existed on `main` (README only) — the coordinator
  package is new, in `packages/remote-coordinator/`.

## Test evidence (this pass)
`npm test` in `packages/remote-coordinator/`: **155 tests, 155 pass, 0 fail** (local Node, `node:sqlite`; rehearsal runner excludes its own self-test from its suite step)
(local Node v24, `node:sqlite`). Coverage: quota thresholds, registry
eligibility/independence, scheduler placement/migration, fencing promotion gate,
ledger idempotency/CAS claim/approval flow/stale-epoch fencing/lease expiry/
happy path/revocation/quota records, adapter contract fail-closed, encrypted
backup roundtrip + tamper detection on a real ledger file, monitor fail-closed
derivation, supervisor plan/preflight/lifecycle, broker scope validation +
redaction, retention invariants, ingress validation + route independence,
file-backed ledger restart recovery, a local backup->restore DR drill, D1
adapter request-shaping + (legacy optional R2) SigV4 determinism, and real loopback ingress
HTTP/WS-upgrade integration (401 without auth, 429 rate-limit, proxying),
HTTPS TLS termination (runtime-minted test cert), supervisor
verified-snapshot restore with live-writer/clobber guards, a composed
local stack scenario (approve->snapshot->restore->daemon->HTTPS ingress->
complete), Cloudflare Worker handler tests, backup-remote wiring, and CLI
(init-db/backup/restore/quota/serve-refusal) tests, GitHub App JWT
signing/verification + policy-gated token exchange, and tunnel config
generation/validation. CLI entrypoint:
`packages/remote-coordinator/bin/remote-coordinator.mjs`.
Consolidated external onboarding: `EXTERNAL_ONBOARDING.md`.

## Master release checklist (Phase 3 §8; evidence levels L0–L5)
- [ ] Runtime L3+ (WS-01) — L1–L2; blocked on G2 Linux node (Android binary unsuitable, see WS-01)
- [x] Provider registry (WS-02) — L2
- [ ] Concrete adapters L3 (WS-03) — D1 at L1–L2 (R2 optional/disabled legacy, not required); real-provider test needs G3 credentials
- [ ] Compute pool (WS-04) — qualification/drain logic L2; real nodes BLOCKED G2
- [x] Scheduler core (WS-05) — L2 (live feeds at G3)
- [x] Durable ledger (WS-06) — SQLite L3-local + D1Ledger parity L2 (transport double); real-D1 L3 at G3
- [x] Fencing evaluator (WS-07) — L2; node-guard/host-proof at G2
- [ ] Storage/DB integration L3 (WS-08) — local backup L3-local; peer-node copies + D1 at G2/G3 (no R2 required)
- [ ] Hermes Agent integration (WS-17) — L0 design only; adapter implementation + policy/cancel tests pending, then L3 in approved env
- [x] Ingress component (WS-09) — L3 local; tunnel/TLS/domain at G3
- [x] Credential broker policy (WS-10) — L2; GitHub App exchange at G3
- [x] Zero-cost enforcement logic (WS-11) — L2; account-level at G3
- [x] Monitoring derivation (WS-12) — L2; live probers at G3
- [x] Backup/DR local (WS-13) — L3-local drill; cross-provider at G3
- [ ] Android integration (WS-14) — UNVERIFIED; needs user device + app build (AN-01)
- [x] CI remote-verified (WS-15) — GitHub check run `test` completed/success on PR #6 head `f4cda106` (Actions run 49496920980, 2026-12-15T08:24:01Z, verified via API); local rehearsal runner `bin/staging-rehearsal.mjs` PASS (suite + CLI scenarios). Note: each new head re-triggers CI
- [ ] Security review — partial (redaction/auth tests); independent review pending
- [ ] Staging verification / production approval / deployment / post-deploy — G3–G6, not authorized


## Canonical master-prompt workstream checklist (30) — mapped

| # | Workstream | Status (evidence) | Blocker/gate |
|---|---|---|---|
| 1 | Architecture reconciliation | PARTIAL (this doc + matrix) | none |
| 2 | Repository integration plan | PARTIAL (`ARCHITECTURE_RECONCILIATION_AND_INTEGRATION_PLAN.md`, conflict-aware, no-merge) | none |
| 3 | GitHub source implementation | PARTIAL (L2-L3local, CI green) | real-provider/runtime gates |
| 4 | GitHub App authentication | PARTIAL (RS256 JWT + real exchange code L2; permissions server-derived by approved operation, caller may only narrow and excess is denied pre-consumption; exchange response body read bounded (1 MiB cap, timeout armed); no live App key) | C3/G3 |
| 5 | Credential broker | PARTIAL (server-side approval+atomic consume, replay denied; exact numeric repository-ID binding enforced scope↔request, fails closed when absent; token repository_ids server-derived from approved scope, caller override refused; self-approval denied at ledger decision + broker validation, rejection audited) L2 | C3/G3 |
| 6 | Durable task ledger | PARTIAL (SQLite L3local, D1 adapter L2; acquireLease requires an enrolled, unrevoked worker via EXISTS — nonexistent worker cannot claim (nullable-subquery regression fixed, both ledgers); lease renewal AND checkpoint/complete/startRunning reject expired leases even before the sweep, inclusive boundary, both ledgers; D1 enrollment/revocation, task creation, validation routing, approval request/decision, lease claim, fenced checkpoint/complete/startRunning, cancel, epoch-CAS, reconcile, and expiry-sweep mutations each commit with their audit rows in atomic batches (worker revocation now audited in both ledgers, exactly on successful CAS) — audit rows are post-state-derived and changes()-guarded (the expiry sweep computes its single audit count in-statement from transitioned rows; identical-timestamp replays for validate/acquire/checkpoint/cancel/epoch-CAS/revoke and a concurrent identical-timestamp double sweep never duplicate success audits — changes()=1 mirrors SQLite's in-code changes checks, connection-local changes() semantics to be re-verified on real D1 at G3; failure-injection rollback tested for fenced writes, reconcile, and the sweep), crash-window healed by idempotent reconcileDecidedApprovals in both ledgers) | real D1 L3 |
| 7 | SQLite session ownership | PARTIAL (single-writer guards/restore rules) L2 | real daemon G2 |
| 8 | D1 implementation | PARTIAL (adapter+migration+parity tests; migration file regenerated from canonical SCHEMA_STATEMENTS and verified: applies cleanly, column parity, full approval flow on migration-only DB) L2 | CF `auxqent@gmail.com` + staging |
| 9 | R2 implementation (OPTIONAL/DISABLED — not required) | PARTIAL-LEGACY (encrypted upload/download/verify code preserved for compatibility/tests; SigV4 canonical query string sorted/encoded, strict RFC 3986 segment encoding, payload-hash pinning, malformed object keys (empty/dot segments) refused before fetch, bounded idempotent retry re-signing per attempt (network/502/503/504 only, 4xx never), timeout-vs-network error distinction, download body read bounded by adapter timeout; snapshot IDs validated as single path segments) L2. **Excluded from the required release path**: owner cannot enable R2 (payment card required); `buildDeploymentPlan` emits it only as an optional disabled-by-default step when explicitly supplied; no default Worker binding. Required backup path = no-card node-local + peer-node copies (WS-08) | none for release (separate item approval if ever enabled) |
| 10 | Worker ingress | PARTIAL (auth/health contract: /livez liveness-only, /healthz readiness probes upstream and never advertises ready when daemon is down — Worker and local ingress parity; 1MiB cap enforced on both ingresses: declared-length refusal plus capped streaming request bodies with backpressure (local ingress streams chunks to daemon instead of buffering whole bodies)/WS upgrade pass-through after auth/upstream timeout bounded to headers so streaming survives (client cancellation linked to the pending upstream fetch on both ingresses and, on the local ingress, retained through response streaming — mid-stream disconnect cancels the upstream response stream, regression-tested with real loopback servers)/HTTPS-origin + ALLOWED_HOSTS policy/edge EDGE_RATE_LIMITER binding consumed when configured — malformed verdict fails closed, binding error/absent limit() falls back to the bounded isolate limiter, limiting precedes auth explicitly for unauthenticated traffic (isolate limiter is fallback-only, never claimed distributed; its memory is bounded in both ingresses: no per-key timestamp growth beyond max+1 and oldest-key eviction at the tracked-key cap, eviction regression-tested; zone ruleset via buildRateLimitPlan)) L2 | staging |
| 11 | Tunnel configuration | PARTIAL (config generator targets ingress :8080, refuses :4096; OpenTunnel plan validates hostname shape and mysqlDsnEnv as env-name-only — DSN values refused, never embedded) L1-L2 | staging node+CF |
| 12 | DNS and stable endpoint | PARTIAL (pure `buildDnsPlan` generator: proxied CNAME to `<tunnelId>.cfargotunnel.com`, injection-refusing validation, rollback = delete that exact record; live record creation GATED G3) L2 | domain decision + G3 approval |
| 13 | OpenCode runtime | NOT IMPLEMENTED (real pinned Linux daemon) | G2 node |
| 14 | Supervisor | PARTIAL (preflight sha256, STARTING->ready probe, restart budget, bounded graceful shutdown: STOPPING until exit observed, SIGTERM→SIGKILL escalation; unconfirmed stop fails closed — child ref retained, state stays STOPPING, start refused, concurrent stop() memoized to one signal sequence; spawn-level `error` events transition to CRASHED instead of wedging STARTING; numeric config validated at wiring (non-finite/negative maxRestarts/timeouts refused — no NaN unlimited-restart trap; waitReady overrides validated likewise)) L2 | real daemon G2 |
| 15 | Scheduler | PARTIAL (capability/quota/health fail-closed placement; unknown/missing free class and malformed provider records rejected, negative load treated as unmeasured; least-loaded-first fair ordering by activeTasks with unmeasured last; no paid fallback; circuit-breaker gating: OPEN/HALF_OPEN/malformed circuitState rejected, CLOSED admitted, trials admitted only by explicit coordinator policy never placement; declared workloadClasses enforced when present (malformed/mismatched fail closed, absent keeps measured-flag behavior); id-less provider records never selected, non-array provider lists read as none, migrationPlan pauses (never throws/REASSIGNs) on malformed workload/placement) L2 | live feeds |
| 16 | Provider registry | PARTIAL (areIndependent fail-closed: requires complete valid account/region/host/networkPath/storageSystem/controlPlane evidence on BOTH records — non-empty after trim, pairwise different ignoring padding — plus upstreamDependencies present on both with no shared entry (explicit empty = disjoint); missing/malformed/whitespace-only = unknown ≠ independent; validateProviderRecord rejects whitespace/non-string scalar fields and non-string workloadClasses entries; eligibleProviders skips malformed records and fails closed [] on non-array list/invalid class, never throwing into dispatch) L2 | live feeds |
| 17 | Provider qualification | PARTIAL (compute.mjs measured qualification) L2 | real node reports |
| 18 | Fencing | PARTIAL (epoch CAS + evaluator requiring strict ===true layered proofs, malformed input fails closed FAIL_CLOSED_NO_PROMOTE; optional freshness enforcement: when {now, maxProofAgeMs} supplied (or *At timestamps present) every relied-upon proof must be fresh — stale/future/missing/malformed denied; provenance remains G3 wiring obligation; host-proof missing) L2 | G2 host proof |
| 19 | Backup and restore | PARTIAL (encrypted+verified local; restore refuses RUNNING/STARTING/STOPPING-unconfirmed live writers, atomic temp+rename publish for backup payload, supervisor restore, remote restore, and CLI restore, failed restore preserves target byte-identical, retention never prunes last remaining backup, no plaintext temp residue on failure; remote wiring L2 incl. cross-adapter-instance restore + tamper refusal on the receiving adapter) | staging |
| 20 | Monitoring | PARTIAL (fail-closed derivation incl. malformed/negative quota -> UNAVAILABLE, invalid TTL -> all stale, malformed probe/sample/state inputs skipped-or-UNAVAILABLE never throwing; quotaTrend; evaluateCircuitBreaker: consecutive-failure threshold -> OPEN with cooldown -> HALF_OPEN trial-eligible, success resets, failed trial re-opens, malformed events/config/clock fail closed to OPEN) L2 | live probers |
| 21 | Quota enforcement | PARTIAL (planner fail-closed on unknown quota state in all 5 states; ledger dispatch backstop refuses lease acquisition at recorded CRITICAL+ in both ledgers, rejections audited) L2 | live quota |
| 22 | Security | PARTIAL (auth/redaction/bounds/replay/separation-of-duties guards; audit_log append-only triggers in both ledgers; review pending) | indep. review+staging |
| 23 | Android compatibility | UNVERIFIED | AN-01 device+build |
| 24 | CI | VERIFIED (PR #6 head green; local 155 pass; workflow triggers cover packages/remote-coordinator/**, workers/ingress/**, migrations/**, docs/**, .github/** + syntax-check step for Worker and all coordinator sources + zero-dependency gate (strict-$0 supply chain) + dependency-free secret-scan step over tracked files with values never printed) | keep green per head |
| 25 | Local integration tests | VERIFIED (155 pass, composed stack/ingress/backup) | — |
| 26 | Staging integration | NOT IMPLEMENTED | C1+C2+auth |
| 27 | Production readiness | NOT IMPLEMENTED | staging+review |
| 28 | Deployment | PARTIAL (pure `buildDeploymentPlan` generator: ordered gated steps with exact per-environment approval phrase + per-step rollback, protected-resource and cross-environment names refused, target-account pinned; live deployment NOT IMPLEMENTED) L2(code) | explicit approval |
| 29 | Post-deployment verification | NOT IMPLEMENTED | deploy |
| 30 | Operational documentation | PARTIAL (runbook/onboarding/blueprint/matrix/reconciliation) | live ops evidence |

Source-of-truth reconciliation: see `docs/implementation/ARCHITECTURE_RECONCILIATION_AND_INTEGRATION_PLAN.md`.
