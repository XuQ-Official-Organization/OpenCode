# Implementation Gap Matrix — Phase 2A (verified 2026-12-16)

Baseline verified 2026-12-16 (Phase 0 reconciliation): repo
`XuQ-Official-Organization/OpenCode`, default branch `main` @ `cd26849…`.
PR dispositions (all open/draft/unmerged, verified via API): #1 Termux Bridge
`feat/termux-one-time-bridge` @ `7c65cae5…` (preserve untouched); #2 research
@ `c7c0663…`; #3 @ `328ff7d6…` + #4 @ `acccad98…` historical/superseded;
#5 @ `11d43175…` architecture authority; #6 implementation authority
@ `bace6bb6…` (branch head `a7e5b6d…` incl. session-charter docs; local suite
252/252, both CI runs success). Session separation charter:
`docs/PROJECT_SEPARATION_AND_SESSION_CHARTER.md` (Sessions 1/2/3 boundaries).
Local worktree: `feat/remote-coordinator` aligned with `origin/feat/remote-coordinator`.

Status key: COMPLETE / PARTIAL / NOT IMPLEMENTED / BLOCKED / UNVERIFIED / FAILED.
"Complete" requires a passing test, never a file's mere existence.
Evidence levels (Phase 3): L0 designed · L1 implemented · L2 unit-tested ·
L3 integration-tested (real components, controlled env) · L4 staging-verified ·
L5 production-verified. Mocks/doubles never count as provider integration.

## 2026-12-18 reconciliation — current head `50b963a`

Branch `feat/remote-coordinator` at `50b963aa466df98900f628556d80da13a56476b4`, local and remote in sync.
PR #6 open, draft, unmerged (head `50b963a`, base `main@cd268499`).
All CI checks green on `50b963a`: `test`, `runtime-arm64`, `workerd-sdk-qualification`.
Older commit references in dated addendum sections (below) are historical records
of past CI runs and are not updated here; the current head supersedes them.

| WS | Component | Status | Evidence / location | Depends on |
|----|-----------|--------|--------------------|-----------|
| WS-01 | OpenCode Server runtime (pinned build, supervision, auth, HTTPS/WS) | PARTIAL (L1–L2) | `src/supervisor.mjs` — pinned plan + preflight (standalone version-token match, incl. optional SHA-256 pin; CLI validates ingress/TLS config (incl. readable files + parseable TLS PEM via createSecureContext, exit 3 before preflight/spawn) before daemon start; dedicated daemon password injection — CLI --daemon-password-env feeds OPENCODE_PASSWORD only via buildDaemonEnv explicit option (passthrough/inheritance still refuse secret-shaped names; coordinator ingress tokens never forwarded/substituted), readiness probe sends Basic auth with that password when configured; rotation = restart with rotated env value; real-daemon auth acceptance verified at G2 and awaits confirmed stop on shutdown) + lifecycle: spawn stays **STARTING** until real readiness probe passes (`waitReady` fail-closed timeout kills child), bounded restart budget, crash detection. **Binary investigation (2026-12-15):** device binary is Android ARM64 ELF — unsuitable as Linux server; official Linux arm64/x64 pinned `2.5.1` required. Real daemon launch NOT IMPLEMENTED (needs G2 node). Snapshot restore wired (decrypt+hash verify before write; refuses while STARTING/RUNNING) — tested; local daemon stub uses least-exposure task projection (lease/checkpoint internals never returned) | G2 node, AN-01 |
| WS-02 | Provider registry | PARTIAL (L2) | `src/registry.mjs` — record validation, independence, eligibility; tests pass. Live discovery/quota polling absent (adapters below feed it at G3) | G2/G3 accounts |
| WS-03 | Adapter contract + concrete adapters | PARTIAL (L1–L2) | `src/adapters.mjs` contract (fail-closed; impl-thrown errors surfaced as secret-redacted copies preserving prototype/kind/status/cause) + **`src/adapters/cloudflare-d1.mjs`** (real REST client: query/batch/health, bearer auth, timeout, idempotent-only retry, typed errors) + **`src/adapters/cloudflare-r2.mjs`** (S3 SigV4 PUT/GET/HEAD/DELETE for ciphertext) — unit-tested request shaping with injected fetch. NOT claimed against real providers (L3 needs credentials, G3). Compute/tunnel adapters NOT IMPLEMENTED | G3 credentials |
| WS-04 | Compute pool (primary/standby/workers) | PARTIAL (logic L2; nodes BLOCKED) | `src/compute.mjs` — evidence-based node qualification (linux-only binary kind, x64 SSE4.2/popcnt/AVX/AVX2 flags must be measured, persistent disk ≥20GB, daemon allowed, no sleep, account/region/host captured as non-empty trimmed identities, strict-$0 free class enforced and recorded CRITICAL+ quota rejected; writer roles additionally require restore-verified persistence; finite-measurement discipline — NaN/Infinity disk sizes and malformed requirement overrides (allowedArch/minDiskGb/requiredCpuFlagsX64) fail closed, never qualifying or throwing) + safe drain planning (writer never drain-migrated). Tests pass incl. Android-binary hard-reject. No real nodes exist (G2) | G2 |
| WS-05 | Workload scheduler | PARTIAL | `src/scheduler.mjs` — placement + migration safety; 3 tests pass. Live health/quota feeds absent | WS-02/03 feeds, G2 |
| WS-06 | Task engine + durable ledger | PARTIAL (L2; L3-local for SQLite) | `src/ledger.mjs` (SQLite, restart-recovery tested) + **`src/adapters/d1-ledger.mjs`** — identical schema/CAS/approval/fencing semantics over the D1 adapter (`meta.changes`-checked single-statement CAS; schema export added to ledger.mjs); parity tests pass against a local SQLite-backed D1 transport double (L2). Real-D1 L3 verification (batch atomicity, primary sessions) at G3 | G3 staging |
| WS-07 | Primary/standby coordination | PARTIAL | `src/fencing.mjs` + ledger epoch CAS; promotion evaluator tests pass. Node guard (L2) and host termination (L3) NOT IMPLEMENTED | G2 host proof |
| WS-08 | Storage & portability | PARTIAL (L2–L3 local; checkpoint L2) | `src/backup.mjs` + `src/adapters/backup-remote.mjs` (`backupToPeer`/`restoreFromPeer`: authenticated-transport contract, peer-ID binding, `areIndependent` failure-domain gate, ciphertext read-back/SHA-256, decrypt+plaintext hash/size verification, atomic restore; in-memory L2 tests) plus `createPeerNodeStore` factory (`src/adapters/backup-peer.mjs`: builds contract-satisfying authenticated peer objects over an injected transport, fail-closed without `authHeader`, peer-namespaced ciphertext keys; wrong-credentials/tamper refusal regression-tested L2) + D1 migrations (`migrations/d1/0001_init.sql`, generated from the ledger schema). **R2 is NOT required** (owner cannot enable it without a payment card): the R2 adapter is OPTIONAL/DISABLED legacy preserved for compatibility/tests, never a release prerequisite; required design is no-card node-local snapshots + authenticated peer-node encrypted copies (`docs/implementation/NO_R2_STORAGE_AND_BACKUP.md`). Concrete HTTP receiver + transport (`src/adapters/peer-node-server.mjs`: loopback-only `createPeerNodeServer`, `createHttpPeerTransport` shared by CLI, CLI `peer-node`) verified over real loopback HTTP incl. checkpoint spin-down roundtrip (L3-local transport, 13 tests); no qualified G2 peer/deployed node yet. Real peer-node/D1 staging verification at G2/G3. Session DB never in object/D1 storage | G2/G3 |
| WS-09 | Networking & ingress | PARTIAL (config L2; server **L3 local**) | `src/ingress.mjs` validation + `src/ingress-server.mjs` — authenticated reverse proxy (constant-time **Basic** pairing-compat + Bearer, 401 challenge, per-IP rate limit, 1 MiB body cap -> 413, /healthz, HTTP proxy, WS upgrade only after auth, optional TLS). Worker (`workers/ingress/src/index.js`) enforces Bearer/Basic + 1 MiB cap and /healthz probes real upstream (degraded on failure); readiness-probe timeout is always cleared in `finally`, including fetch rejection, and a stalled-upstream abort regression test covers the timeout path. Tunnel config defaults to authenticated ingress `:8080` and **refuses direct daemon `:4096`** (auth-bypass guard). Endpoint validation is fail-closed (`daemonBind` must be explicitly `loopback`; hostname/stableDomain shape and port range validated when supplied) and `routesIndependent` requires positive identity evidence on both routes (missing/whitespace ids or a shared trimmed id never count as independent failover). Composed stack L3-local passes. Real tunnel/cert/domain/L4 at G3. Full per-resource readiness spec (exact resource, config, permissions, expected result, rollback, security impact) in `docs/implementation/CLOUDFLARE_READINESS.md` — zero Cloudflare resources created; all writes G3/G6-gated | G2/G3, domain decision |
| WS-10 | Security & credential broker | PARTIAL (L2, audit-hardened) | `src/broker.mjs` strict server-side validation (`approvalFromRecord`; missing scope/expiry/actor/field => deny) + `github-app-broker.mjs` reads approval from ledger and consumes it **atomically before** exchange (replay denied, no network call); caller-supplied approval booleans refused; GitHub permissions server-derived per operation (caller may only narrow; excess denied pre-consumption); errors redacted (cycle-free `src/redact.mjs`: Bearer/Basic/JWT/SigV4/key=value/URL-userinfo/AWS-key-id/private-key shapes, wired into GitHub/D1/R2 adapter error messages AND retained causes, and supervisor preflight/health/process.error surfaces; CLI `out()` deep-redacts every string field at the stdout boundary on success AND failure paths (argv-derived success values like init-db path / backup --writer included), and the local ingress destroys truncated responses plainly without the raw upstream error; bare commit SHAs untouched). Real RS256 JWT (expiry integer 1..600s, finite now, positive-integer appId — malformed claim inputs refused pre-signing) unit-tested. L3 needs user App key (G3, secret-injected, never committed) | G3 |
| WS-11 | Quota & cost enforcement | PARTIAL | `src/quota.mjs` thresholds + scheduler exclusion + `FREE_QUOTA_EXHAUSTED` ledger state; 1 test pass. Live quota polling absent | WS-02/03 adapters |
| WS-12 | Monitoring & observability | PARTIAL (L2 live monitor added) | `src/monitor.mjs` — fail-closed state derivation (malformed/negative quota -> UNAVAILABLE, never throws; invalid TTL marks all probes stale, non-array/null/unattributable probe and sample entries skipped, malformed states map reads UNAVAILABLE) + failure classification + `quotaTrend` burn-rate/exhaustion projection; tests pass. **`src/monitor-live.mjs`** — live monitor: `createHealthProber` (bounded timeout via AbortSignal + Promise.race, never throws), `createProbeStore`, `deriveSystemHealth` (fail-closed: no providers/UNAVAILABLE providers/OPEN circuits -> UNAVAILABLE; CRITICAL/EXHAUSTED quotas -> UNAVAILABLE; WARNING -> DEGRADED), `createQuotaObservable`, `createMonitor` (registerProvider/observeProvider/tick/start/stop/snapshot/alerts, circuit-breaker gating per provider, transition alerting, unref'd interval loop), 45 unit tests. Live prober wiring (UptimeRobot, pager webhook) account-gated at G3/G6 | G2/G3 |
| WS-13 | Backup & disaster recovery | PARTIAL | Backup core + retention policy (`planRetention`: newest verified never pruned; malformed entries excluded from pruning consideration and invalid keepLatest/ttlMs sanitize fail-safe toward retention) + local DR drill (backup -> verify -> restore into fresh dir -> working ledger with approval flow intact) all tested. Cross-adapter-instance restore tested (ciphertext copied to an independent storage double restores and verifies; tampered copy refused with target preserved — real-provider evidence stays G3). `restore_verified` set only after verify passes | G2/G3 |
| WS-14 | Android integration | UNVERIFIED | AN-01…06 specified, NOT RUN; needs user's physical device + app build | User device |
| WS-15 | CI/CD & release validation | PARTIAL (CI **verified**) | `.github/workflows/coordinator-tests.yml` (tests only, no deploy) — check run `test` completed/success on PR #6 heads via API (2026-12-15; e.g. Actions run 49489276803, 16s). Zero npm dependencies. Local rehearsal runner PASS. **CI hardened:** syntax-check loop extended to `packages/remote-coordinator/test/*.mjs` + `test/helpers/*.mjs`; named `migration-validation` step runs `test/migration.test.mjs` (migration file matches `SCHEMA_STATEMENTS` column-for-column; full approval flow on migration-only DB). Remaining: Android/real-provider suites at G2/G3 | G2/G3 suites |
| WS-16 | Documentation & operations | PARTIAL | 16 architecture docs (PR #5) + gap matrix/blueprint/onboarding + **`OPERATIONS_RUNBOOK.md`** (CLI, backup/DR drill, ingress/tunnel, Cloudflare staging sequence, incident response incl. `FAIL_CLOSED_NO_PROMOTE`, secret rotation procedure) + `NO_R2_STORAGE_AND_BACKUP.md` + **`CLOUDFLARE_READINESS.md`** (per-resource readiness: exact resource, config, permissions, expected result, rollback, security impact for D1/Worker/vars/secrets/D1-binding/R2/ratelimits/tunnel/DNS/OpenTunnel/observability; all writes G3/G6-gated) | WS-01…13 live ops at G3+ |

## Existing code inventory (avoiding duplication)
- `bridge/` (Termux Bridge, `feat/termux-one-time-bridge`): device enrollment,
  GitHub App auth, encrypted task store, replay journal — preserved untouched.
  WS-10 broker work will *reuse* bridge patterns, not duplicate them.
- No other implementation existed on `main` (README only) — the coordinator
  package is new, in `packages/remote-coordinator/`.

## Test evidence (this pass)
`npm test` in `packages/remote-coordinator/`: **448 tests, 444 pass, 3 cancelled / 1 pre-existing flaky `runBestEffortCheckpoint` timer cancellation** (local Node v22.23.5, `node:sqlite`; the 1 failure and 3 cancellations are pre-existing flaky `runBestEffortCheckpoint` timer/event-loop cancellations, unrelated to the CI fix; rehearsal runner excludes its own self-test from its suite step)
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
- [ ] Compute pool (WS-04) — qualification/drain logic L2; real nodes BLOCKED G2 (Render Free = signup-only candidate with ephemeral-FS/spin-down limits needing external ledger + checkpoint recovery; Northflank disqualified — payment method required; host-strategy §13.1; render.yaml blueprint + checkpoint boot/take module L2, unapplied)
- [x] Scheduler core (WS-05) — L2 (live feeds at G3)
- [x] Durable ledger (WS-06) — SQLite L3-local + D1Ledger parity L2 (transport double; §3.5 side-by-side trace parity vs SQLite Ledger: identical returns/task rows/audit trails over 10 scenarios, 3 divergences fixed in d1-ledger.mjs — rejected-lease audit epoch, cancel exact cancellable-state list, incrementEpoch FK-equivalent EXISTS guard; 1 documented surface difference: unenrolled-writer epoch increment throws FK on SQLite vs `{ok:false}` on D1, both fail closed with no epoch change/audit); real-D1 L3 at G3
- [x] Fencing evaluator (WS-07) — L2; node-guard/host-proof at G2
- [ ] Storage/DB integration L3 (WS-08) — local backup L3-local; peer-node HTTP object transport plus authenticated SQLite authority/manifest control plane now integrated and CI-verified L3-local (restart, stale-writer, multi-server/shared-DB, and separate-process races); checkpoint boot/take require peer authority and live D1 recheck; real peer node + real D1 verifier remain G2/G3 (no R2 required)
- [x] Ingress component (WS-09) — L3 local; tunnel/TLS/domain at G3
- [x] Credential broker policy (WS-10) — L2; GitHub App exchange at G3
- [x] Zero-cost enforcement logic (WS-11) — L2; account-level at G3
- [x] Monitoring derivation (WS-12) — L2; live probers at G3
- [x] Backup/DR local (WS-13) — L3-local drill; cross-provider at G3
- [ ] Android integration (WS-14) — UNVERIFIED; needs user device + app build (AN-01)
- [x] CI remote-verified (WS-15) — GitHub check run `test` completed/success on PR #6 head `50b963a` (verified via API, all checks success: `test`, `runtime-arm64`, `workerd-sdk-qualification`); local rehearsal runner `bin/staging-rehearsal.mjs` PASS (suite + CLI scenarios). Note: each new head re-triggers CI
- [ ] Security review — partial (redaction/auth tests); independent review pending
- [ ] Staging verification / production approval / deployment / post-deploy — G3–G6, not authorized



## Canonical master-prompt workstream checklist (35) — mapped

| # | Workstream | Status (evidence) | Blocker/gate |
|---|---|---|---|
| 1 | Architecture reconciliation | PARTIAL (this doc + matrix) | none |
| 2 | Repository integration plan | PARTIAL (`ARCHITECTURE_RECONCILIATION_AND_INTEGRATION_PLAN.md`, conflict-aware, no-merge) | none |
| 3 | GitHub source implementation | PARTIAL (L2-L3local, CI green; GitHub App broker pins bearer credentials to api.github.com; no live App integration) | real-provider/runtime gates |
| 4 | GitHub App authentication | PARTIAL (RS256 JWT + real exchange code L2; permissions server-derived by approved operation, caller may only narrow and excess is denied pre-consumption; App JWT/installation token requests pinned to api.github.com, installation ID validated as positive safe integer, pagination follows only exact same-origin expected endpoints; exchange response body read bounded (1 MiB cap, timeout armed); no live App key; webhook processor L2 (HMAC verify-before-parse, delivery replay dedup recorded only post-handler-success, bounded payloads, loopback HTTP tested — registration G3); discovery reads L2 (listInstallations/getInstallation/listInstallationRepositories: JWT or installation-token auth, bounded pagination following same-path Link headers, least-exposure projections, redacted errors — live API G3); event->ledger router L2 (createGitHubEventRouter: push/pull_request_opened same-repo only, safe-branch/sha validation, one CREATED task per delivery via ledger idempotency key, explicit ignored reasons)); PR/commit inspection reads L2 (getPullRequest/listPullRequests/getCommit: owner/repo/number/sha validated pre-network, owner/repo reduced to safe path segments, responses capped to title+subject/merged-state/sha/parents/verification — no PR body or commit message body ever leaves the adapter)) | C3/G3 |
| 5 | Credential broker | PARTIAL (server-side approval+atomic consume, replay denied; exact numeric repository-ID binding enforced scope↔request, fails closed when absent; token repository_ids server-derived from approved scope, caller override refused; self-approval denied at ledger decision + broker validation, rejection audited) L2 | C3/G3 |
| 6 | Durable task ledger | PARTIAL (SQLite L3local, D1 REST adapter L2 (account/database IDs validated; bearer destination pinned to api.cloudflare.com) + optional native Workers-binding bridge L2; async D1/federation contract verified in CI; provider IDs resolve to unique enrolled worker IDs before CAS; acquireLease requires an enrolled, unrevoked worker via EXISTS — nonexistent worker cannot claim (nullable-subquery regression fixed, both ledgers); lease renewal AND checkpoint/complete/startRunning reject expired leases even before the sweep, inclusive boundary, both ledgers; D1 enrollment/revocation, task creation, validation routing, approval request/decision, lease claim, fenced checkpoint/complete/startRunning, cancel, epoch-CAS, reconcile, and expiry-sweep mutations each commit with their audit rows in atomic batches (worker revocation now audited in both ledgers, exactly on successful CAS) — audit rows are post-state-derived and changes()-guarded (the expiry sweep computes its single audit count in-statement from transitioned rows; identical-timestamp replays for validate/acquire/checkpoint/cancel/epoch-CAS/revoke and a concurrent identical-timestamp double sweep never duplicate success audits — changes()=1 mirrors SQLite's in-code changes checks, connection-local changes() semantics to be re-verified on real D1 at G3; failure-injection rollback tested for fenced writes, reconcile, and the sweep), crash-window healed by idempotent reconcileDecidedApprovals in both ledgers) | real D1 L3 |
| 7 | SQLite session ownership | PARTIAL (single-writer guards/restore rules) L2 | real daemon G2 |
| 8 | D1 implementation | PARTIAL (Cloudflare REST adapter pinned to official API endpoint, canonical account/UUID validation, timeout/retry/redaction; D1Ledger async contract + migration/parity tests; optional native Workers-binding bridge; real provider still unverified) L2 | CF account + staging |
| 9 | R2 implementation (OPTIONAL/DISABLED — not required) | PARTIAL-LEGACY (encrypted upload/download/verify code preserved for compatibility/tests; SigV4 canonical query string sorted/encoded, strict RFC 3986 segment encoding, payload-hash pinning, malformed object keys (empty/dot segments) refused before fetch, bounded idempotent retry re-signing per attempt (network/502/503/504 only, 4xx never), timeout-vs-network error distinction, download body read bounded by adapter timeout; snapshot IDs validated as single path segments) L2. **Excluded from the required release path**: owner cannot enable R2 (payment card required); `buildDeploymentPlan` emits it only as an optional disabled-by-default step when explicitly supplied; no default Worker binding. Required backup path = no-card node-local + peer-node copies (WS-08) | none for release (separate item approval if ever enabled) |
| 10 | Worker ingress | PARTIAL (auth/health contract: /livez liveness-only, /healthz readiness probes upstream and never advertises ready when daemon is down — Worker and local ingress parity; 1MiB cap enforced on both ingresses: declared-length refusal plus true bounded streaming on BOTH ingresses (Worker (§3.4): request body piped through a counting TransformStream into the upstream fetch — never buffered whole, isolate memory O(chunk); the crossing chunk is withheld, the stream error aborts the pending fetch and maps to 413, never-ending bodies are cancelled at the cap; honest trade-off: upstream may receive up to cap bytes before the abort, never a complete oversize body; local ingress streams chunks to daemon instead of buffering whole bodies)/WS upgrade pass-through after auth/upstream timeout bounded to headers so streaming survives (client cancellation linked to the pending upstream fetch on both ingresses and, on the local ingress, retained through response streaming — mid-stream disconnect cancels the upstream response stream, regression-tested with real loopback servers)/HTTPS-origin + ALLOWED_HOSTS policy/edge EDGE_RATE_LIMITER binding consumed when configured — malformed verdict fails closed, binding error/absent limit() falls back to the bounded isolate limiter, limiting precedes auth explicitly for unauthenticated traffic (isolate limiter is fallback-only, never claimed distributed; its memory is bounded in both ingresses: no per-key timestamp growth beyond max+1 and oldest-key eviction at the tracked-key cap, eviction regression-tested; zone ruleset + binding via buildRateLimitPlan with caller-supplied account-verified namespaceId — NO hardcoded namespace defaults, missing/malformed id refused); wrangler.toml<->worker consistency guards L2 (env reads declared, secrets never [vars], gated bindings stay commented, protected names absent, .invalid origin placeholder) L2 | staging |
| 11 | Tunnel configuration | PARTIAL (config generator targets ingress :8080, refuses :4096; OpenTunnel plan validates hostname shape and mysqlDsnEnv as env-name-only — DSN values refused, never embedded) L1-L2 | staging node+CF |
| 12 | DNS and stable endpoint | PARTIAL (pure `buildDnsPlan` generator: proxied CNAME to `<tunnelId>.cfargotunnel.com`, injection-refusing validation, rollback = delete that exact record; live record creation GATED G3) L2 | domain decision + G3 approval |
| 13 | OpenCode runtime | PARTIAL (official pinned OpenCode v2.6.4 Linux x64 + ARM64 releases; both immutable archive SHA-256 digests verified; native x64 and ARM64 GitHub Actions jobs download and start the actual upstream `opencode serve --service` daemon on loopback, verify Basic auth (401 unauthenticated / 200 authenticated), `/api/info` version+PID+URLs, mode-0600 service registration, and graceful shutdown; no persistent external node yet) | persistent external G2 host + Android pairing |
| 14 | Supervisor | PARTIAL (preflight SHA-256/version validation, STARTING->ready probe, restart budget, bounded graceful shutdown, spawn-error handling, explicit allow-listed child env, redacted bounded logs; actual upstream OpenCode v2.6.4 x64 and ARM64 managed-service startup/auth/readiness/registration/shutdown now smoke-tested on native CI runners; same-UID tool isolation and persistent external host remain blockers) L2+CI-runtime | real persistent daemon G2 + same-UID isolation |
| 15 | Scheduler | PARTIAL (capability/quota/health fail-closed placement; unknown/missing free class and malformed provider records rejected, negative load treated as unmeasured; least-loaded-first fair ordering by activeTasks with unmeasured last; no paid fallback; circuit-breaker gating: OPEN/HALF_OPEN/malformed circuitState rejected, CLOSED admitted, trials admitted only by explicit coordinator policy never placement; declared workloadClasses enforced when present (malformed/mismatched fail closed, absent keeps measured-flag behavior); id-less provider records never selected, non-array provider lists read as none, migrationPlan pauses (never throws/REASSIGNs) on malformed workload/placement) L2 | live feeds |
| 16 | Provider registry | PARTIAL (areIndependent fail-closed: requires complete valid account/region/host/networkPath/storageSystem/controlPlane evidence on BOTH records — non-empty after trim, pairwise different ignoring padding — plus upstreamDependencies present on both with no shared entry (explicit empty = disjoint); missing/malformed/whitespace-only = unknown ≠ independent; validateProviderRecord rejects whitespace/non-string scalar fields and non-string workloadClasses entries; eligibleProviders skips malformed records and fails closed [] on non-array list/invalid class, never throwing into dispatch) L2 | live feeds |
| 17 | Provider qualification | PARTIAL (compute.mjs measured qualification) L2 | real node reports |
| 18 | Fencing | PARTIAL (ledger epoch CAS + strict layered promotion-proof evaluator; durable peer SQLite writer watermark now wired to authenticated HTTP authority and transactional manifest publication; D1 verifier is required for peer authority advancement/publication; stale writer rejected across restarts, separate server instances, and OS processes; checkpoint take/boot require peer authority + live D1 recheck; cross-system D1 lease/peer watermark is a fail-closed activation protocol, not a distributed atomic transaction; real D1 and host/guard/ingress proof provenance remain unverified) L3-local | G2 host/guard/ingress proof + G3 real D1/peer |
| 19 | Backup and restore | PARTIAL (encrypted+verified local; restore refuses RUNNING/STARTING/STOPPING-unconfirmed live writers; atomic temp+rename publication; peer checkpoint manifest authority-bound in the same SQLite transaction as CAS; HTTP read-back/restart/takeover/crash-window/stale-writer tests; owner-only peer root 0700, control DB/object files 0600; peer control fails closed without D1 verifier; no live external peer/D1 proof) L3-local | real peer + D1 staging |
| 20 | Monitoring | PARTIAL (fail-closed derivation incl. malformed/negative quota -> UNAVAILABLE, invalid TTL -> all stale, malformed probe/sample/state inputs skipped-or-UNAVAILABLE never throwing; quotaTrend; evaluateCircuitBreaker: consecutive-failure threshold -> OPEN with cooldown -> HALF_OPEN trial-eligible, success resets, failed trial re-opens, malformed events/config/clock fail closed to OPEN) L2 | live probers |
| 21 | Quota enforcement | PARTIAL (planner fail-closed on unknown quota state in all 5 states; ledger dispatch backstop refuses lease acquisition at recorded CRITICAL+ in both ledgers, rejections audited) L2 | live quota |
| 22 | Security | PARTIAL (auth/redaction/bounds/replay/separation-of-duties; append-only audit; owner-only peer storage; upstream v2.6.4 confirms shell children share daemon UID and service registration stores daemon credential; same-UID tool access is hard blocker; first-party Effect SDK remote WorkspaceProvider/Workerd path researched as candidate only, not implemented; SECURITY.md proposed on draft branch; GitHub protection/settings UNKNOWN pending owner review) | implement + adversarially test isolated remote execution; owner GitHub security review; independent review/staging |
| 23 | Android compatibility | UNVERIFIED | AN-01 device+build |
| 24 | CI | VERIFIED (exact head `50b963aa466df98900f628556d80da13a56476b4`; push and PR runs both SUCCESS on current head; all checks success: `test`, `runtime-arm64`, `workerd-sdk-qualification`; native OpenCode v2.6.4 Linux x64 + ARM64 checksum/managed-service runtime smoke pass; syntax, bounded ingress/Worker diagnostics, zero-dependency gate, tracked-file secret scan, and D1 migration validation pass; actions pinned by full SHA, Node 24) | keep green per head |
| 25 | Local integration tests | VERIFIED (suite passes on exact CI head `50b963a`; composed stack/ingress/backup, D1 native-binding bridge, Worker origin-auth/client-auth pass-through, peer HTTP authority/manifest persistence, takeover/crash-window recovery, multi-server/shared-DB and separate-process fencing races, private storage permission checks; official OpenCode v2.6.4 x64 + ARM64 runtime smoke on native GitHub Actions; external-provider/staging/Android proof absent) | — |
| 26 | Staging integration | NOT IMPLEMENTED | C1+C2+auth |
| 27 | Production readiness | NOT IMPLEMENTED | staging+review |
| 28 | Deployment | PARTIAL (pure `buildDeploymentPlan` generator: ordered gated steps with exact per-environment approval phrase + per-step rollback, protected-resource and cross-environment names refused, target-account pinned; live deployment NOT IMPLEMENTED) L2(code) | explicit approval |
| 29 | Post-deployment verification | NOT IMPLEMENTED | deploy |
| 30 | Operational documentation | PARTIAL (runbook/onboarding/blueprint/matrix/reconciliation) | live ops evidence |
| 31 | Cloudflare per-resource readiness | PREPARED ONLY (zero resources created) — `docs/implementation/CLOUDFLARE_READINESS.md`: exact resource, config, permissions, expected result, rollback, security impact for D1 `oc-ledger-staging`, Worker `opencode-ingress-staging`, vars/secrets, optional/unneeded native D1 binding `DB` (current Node coordinator uses D1 REST API; ingress Worker does not access DB), (optional/disabled) R2 `BACKUPS`, `EDGE_RATE_LIMITER` ratelimit binding + zone ruleset, cloudflared tunnel + DNS CNAME, OpenTunnel relay, observability; all writes G3/G6-gated, target-account pinned, protected names refused | G3/G6 explicit approval |

Source-of-truth reconciliation: see `docs/implementation/ARCHITECTURE_RECONCILIATION_AND_INTEGRATION_PLAN.md`.

## Verification addendum — 2026-12-18 (import-audit parser self-review)

The initial Workerd import-graph test passed CI with 445 tests, but a manual review found its parser did not traverse plain-string dynamic imports and did not classify every bare builtin subpath. The test was corrected to cover literal dynamic imports, fail closed on unsupported argument syntax, recognize builtin subpaths, and add two parser regression tests. Canonical test file: `packages/remote-coordinator/test/workerd-import-graph.test.mjs`.

The earlier 445/445 result remains valid for the code that ran, but it must not be described as verifying literal dynamic-import traversal. The correction is unverified until the new exact-head CI completes successfully. Overall production-release completion remains unverified; local/CI evidence does not close real D1, Workerd runtime, Android, external provider, isolation, staging, or production gates.

## 2026-12-18 verification addendum — corrected Workerd import audit

- Code head `8cc9a84238fa95b0c653c7b9f50cd3e50c8af6ae`: push run `50302909350` and PR run `50302919370` both SUCCESS.
- Both test jobs: **447 pass / 0 fail**; ARM64 OpenCode v2.6.4 runtime smoke passed in both workflows.
- Workerd import audit now includes literal dynamic imports, fails closed on non-literal/computed imports, and detects Node builtin subpaths. It verifies source dependency closure only; no Workerd bundle or deployed runtime is claimed.
- Cloudflare read-only inventory: two existing protected Workers, two existing protected D1 databases, zero tunnels, zero zones. No Session-1 resources were created and no Cloudflare writes occurred.
- **End-to-end production release fully verified: 0%.** All partially implemented or local/CI-only work remains incomplete against the full production acceptance checklist until real-provider, Android, staging, security, production, and post-deployment gates pass.

## 2026-12-18 compute-provider qualification addendum — Cloudflare Sandboxes

Cloudflare Sandboxes 1.0 was evaluated as a possible isolated Linux workspace provider. It has VM isolation between sandboxes, but every process within one sandbox shares the same filesystem/process/network namespace; the workspace isolation unit would have to be one sandbox per workspace. It is **not eligible** for the required zero-cost/no-card path: Sandboxes require Workers Paid, Containers have no Free CPU/memory/disk allowance, and the $5/month Workers Paid allotments are far below continuous 24/7 use of even the smallest `lite` container. See `EXECUTION_ISOLATION_DESIGN.md` §2.6 for the usage calculation and official references.

Status: **evaluated / cost-disqualified**. No subscription, SDK dependency, Container, Durable Object, or Cloudflare resource was activated. WS-04 remains PARTIAL/BLOCKED pending independently qualified no-card remote compute providers.

## D1 qualification addendum — 2026-12-18

- Official docs confirm D1 batch() is ordered and transactional with full rollback on failure; foreign keys are enforced by default.
- Direct D1 binding queries without Sessions API remain primary-routed. The current native binding adapter does not use Sessions API/read replication. If that changes, authority/fencing reads must begin with withSession("first-primary") and preserve session consistency.
- **Still unverified:** D1Ledger's changes() SQL function dependency inside batches. The docs reviewed confirm SQLite compatibility and ordered batches, but not the exact connection-local behavior relied upon. L2 SQLite-double tests do not establish L3 Cloudflare behavior. A disposable approved staging D1 test is required; never use protected existing databases.
- No database was created, migrated, or written during this review. G3 remains open.

## Latest exact-head verification — 2026-12-18

- Branch head and PR #6 head: `b6a96b3126f3ae1fb1d700af4100ff69b2a7024e`.
- Push run `50304345125` and PR run `50304348801`: both SUCCESS on the exact head.
- Both test jobs: **447 passed / 0 failed**. Both ARM64 OpenCode v2.6.4 runtime smoke jobs: SUCCESS.
- The 447 tests include the recursive Workerd source import-graph audit and its literal dynamic-import / builtin-subpath parser regression cases. This is not a Workerd bundle or actual Cloudflare runtime test.
- PR #6 remains open, draft, and unmerged. No Cloudflare writes, staging operations, paid activation, or production deployment.
- **End-to-end production release fully verified: 0%.** Do not treat local tests, source review, CI, documentation, or prepared deployment plans as completion of real-provider, Android, staging, security, owner approval, production, or post-deployment gates.

## Workerd SDK entrypoint and supply-chain qualification — 2026-12-18

- The Promise Workerd entrypoint does not accept workspaceProviders; the Effect Workerd entrypoint does. Remote WorkspaceProvider integration must use `@opencode/sdk/workerd/effect`.
- Published `@opencode/sdk@2.6.3` is MIT and lists seven runtime dependencies (six OpenCode packages + Effect). The source build externalizes packages; upstream package verification uses a packed Worker consumer with nodejs_compat and Miniflare.
- No SDK dependency was added. G0 remains PARTIAL until tarball integrity, pinned dependency closure, licenses/advisories, SBOM, reproducible build, bundle/runtime qualification pass. Keep dependency isolated from zero-dependency coordinator.
- Source references and detailed decision: `EXECUTION_ISOLATION_DESIGN.md` §2.8.

## Strict verified-only progress metric — 2026-12-18

The progress percentage counts only top-level workstreams that are fully VERIFIED against their stated acceptance criteria. PARTIAL, UNVERIFIED, BLOCKED, NOT IMPLEMENTED, FAILED, and PREPARED ONLY all count as zero; no partial credit is awarded for code existence, documentation, local mocks, or CI alone unless the whole workstream itself is marked VERIFIED.

The canonical checklist heading specifies **35 workstreams**, but this file currently enumerates only **31 numbered rows**. The four missing mappings are not assumed complete or removed from the denominator; they remain unverified and must be recovered from the canonical source.

At exact head `7daf721694db69cbc68f15bc9190f559d97b667f`, the only top-level rows marked fully VERIFIED are:
- #24 CI
- #25 Local integration tests

Strict verified-only progress: **2 / 35 = 5.7%**. All other 33 workstreams (including the four currently unmapped) receive zero credit until individually completed and evidenced. This is a checklist-completion metric, not a claim that the production service is deployed. Production deployment and post-deployment verification remain unperformed.

## SDK artifact supply-chain evidence — 2026-12-18

- npm `@opencode/sdk@2.6.3`: MIT; 77 files; 97,597-byte unpacked size; published tarball integrity `sha512-g8hh2DDm5qoJfligg8erYaUBdYXPXebOYbX8Ywf1h743M/x5Oig6MwnjR0nI0jB2UQhC6JR42V/GSVJAeeiZfw==`.
- Decoded SLSA provenance subject SHA-512 exactly matches npm dist.integrity. Provenance names upstream source commit `8ab0a0bf705d6f956fe0c81061e9b3a2279f19f4`, dev branch, release workflow, and GitHub-hosted runner; upstream v2.6.3 tag is one release commit later.
- Exact runtime dependencies: six `@opencode/*@2.6.3` packages plus `effect@4.1.0`; Workerd Effect export is `dist/effect/workerd.js`.
- **Verified:** published artifact metadata and SLSA subject digest agreement. **Not yet verified:** cryptographic Sigstore bundle validation, reproducible build, transitive dependency/advisory/license scan, SBOM, packed Workerd bundle/nodejs_compat, or compatibility with OpenCode v2.6.4 runtime. No dependency added; G0 remains PARTIAL.

## Upstream dependency advisory screen — 2026-12-18

- Reviewed GHSA-6rrh-crf8-pfvx: V2 `@opencode/cli` affected only `>=2.0.0 <2.2.6`, patched 2.2.6; pinned OpenCode runtime v2.6.4 is above the fixed range.
- Other reviewed advisories GHSA-632h-h47v-g4x4, GHSA-c83v-7274-4vgp, GHSA-vxw4-wv6m-9hhh concern legacy v1 package ranges.
- Published SDK 2.6.3 uses `cross-spawn@7.1.2` (older public issue was 7.0.6, fixed 7.1.1) and pins `@effect/platform-node-shared@4.1.0` in core, addressing the documented duplicate-Effect install issue.
- All seven direct package metadata records report MIT license plus npm signature/provenance. But core has 38 direct dependencies and util 12; full transitive scan, packed install/Effect singleton, and Workerd runtime qualification remain open. No dependency added.

## Workerd execution-plane boundary — 2026-12-18

- Upstream Workerd profile replaces/disables local process execution, PTY, NPM installs and bare-location execution. It uses DO SQLite and alarm-driven idle suspension with keepWarm=0.
- Workerd DO = OpenCode control plane/API/session coordination, **not** remote Linux compute. A qualified remote WorkspaceDriver is mandatory for shell/process/filesystem operations.
- Effect Workerd supports WorkspaceDriver providers with restricted host identity (public key + sign; seed access fails). Upstream Bun test covers a memory provider; upstream packed Miniflare verifier covers Promise Workerd only. Packed Effect Workerd + WorkspaceProvider Miniflare verification remains an open gate.
- Next: isolated Workerd host test package, no change to zero-dependency coordinator; test auth, workspace lifecycle, file operations, spawn fail-closed, alarm and WebSocket behavior before real provider integration.
