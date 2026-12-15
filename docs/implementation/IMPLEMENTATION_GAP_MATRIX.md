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
| WS-01 | OpenCode Server runtime (pinned build, supervision, auth, HTTPS/WS) | PARTIAL (L1–L2) | `src/supervisor.mjs` — pinned plan + preflight + lifecycle (crash detection, health hook). **Binary investigation (2026-12-15):** device binary is Android ARM64 ELF (machine 183, interpreter `/system/bin/linker64`) — the `.dynamic section header not found` failure is a loader/format mismatch; Android builds are unsuitable as Linux server binaries. Official Linux arm64/x64 builds (pinned `2.5.1`, SHA256SUMS) required on a qualified node. Real daemon launch NOT IMPLEMENTED. Session-snapshot restore wired into supervisor (`restoreSnapshot`: in-memory decrypt+hash-verify before write; refuses while RUNNING and refuses clobber without force) — tested | G2 node, AN-01 |
| WS-02 | Provider registry | PARTIAL (L2) | `src/registry.mjs` — record validation, independence, eligibility; tests pass. Live discovery/quota polling absent (adapters below feed it at G3) | G2/G3 accounts |
| WS-03 | Adapter contract + concrete adapters | PARTIAL (L1–L2) | `src/adapters.mjs` contract (fail-closed) + **`src/adapters/cloudflare-d1.mjs`** (real REST client: query/batch/health, bearer auth, timeout, idempotent-only retry, typed errors) + **`src/adapters/cloudflare-r2.mjs`** (S3 SigV4 PUT/GET/HEAD/DELETE for ciphertext) — unit-tested request shaping with injected fetch. NOT claimed against real providers (L3 needs credentials, G3). Compute/tunnel adapters NOT IMPLEMENTED | G3 credentials |
| WS-04 | Compute pool (primary/standby/workers) | PARTIAL (logic L2; nodes BLOCKED) | `src/compute.mjs` — evidence-based node qualification (linux-only binary kind, x64 SSE4.2/popcnt/AVX/AVX2 flags must be measured, persistent disk ≥20GB, daemon allowed, no sleep, account/region/host captured; writer roles additionally require restore-verified persistence) + safe drain planning (writer never drain-migrated). Tests pass incl. Android-binary hard-reject. No real nodes exist (G2) | G2 |
| WS-05 | Workload scheduler | PARTIAL | `src/scheduler.mjs` — placement + migration safety; 3 tests pass. Live health/quota feeds absent | WS-02/03 feeds, G2 |
| WS-06 | Task engine + durable ledger | PARTIAL (L2; L3-local for SQLite) | `src/ledger.mjs` (SQLite, restart-recovery tested) + **`src/adapters/d1-ledger.mjs`** — identical schema/CAS/approval/fencing semantics over the D1 adapter (`meta.changes`-checked single-statement CAS; schema export added to ledger.mjs); parity tests pass against a local SQLite-backed D1 transport double (L2). Real-D1 L3 verification (batch atomicity, primary sessions) at G3 | G3 staging |
| WS-07 | Primary/standby coordination | PARTIAL | `src/fencing.mjs` + ledger epoch CAS; promotion evaluator tests pass. Node guard (L2) and host termination (L3) NOT IMPLEMENTED | G2 host proof |
| WS-08 | Storage & portability | PARTIAL (L2–L3 local) | `src/backup.mjs` + R2 adapter + `src/adapters/backup-remote.mjs` (encrypted backup -> R2 ciphertext -> verified restore; wrong-key refused) + D1 migrations (`migrations/d1/0001_init.sql`, generated from the ledger schema). Tests L2 with in-memory R2 double. Real R2/D1 L3 at G3. Session DB never in object/D1 storage | G2/G3 |
| WS-09 | Networking & ingress | PARTIAL (config L2; server **L3 local**) | `src/ingress.mjs` validation + **`src/ingress-server.mjs`** — authenticated reverse proxy in front of loopback daemon (timing-safe bearer check, per-IP rate limit → 429, open minimal `/healthz`, HTTP proxy, WS upgrade pipe only after auth; optional in-process TLS termination (`tls:{key,cert}` -> https server, plain HTTP to the TLS port fails) — real loopback HTTP/HTTPS/socket integration tests pass (upstream is a labeled double for the not-yet-available Linux daemon; test cert minted at runtime, no key material committed). Tunnel deployment + real cert/domain at G3; stable domain BLOCKED (role 11). **Phase B:** `workers/ingress/` Worker (auth+proxy+security headers+/healthz, unit-tested, L1–L2) + wrangler.toml prepared; composed-stack test passes L3-local; `src/tunnel-config.mjs` generates cloudflared YAML (loopback origin enforced, 404 catch-all) + OpenTunnel plan descriptors — code prep only, nothing deployed. Hardening: 1 MiB request-body cap -> 413 before proxying; CLI `serve` composes supervisor + authenticated ingress (optional TLS files) after preflight | G2/G3, domain decision |
| WS-10 | Security & credential broker | PARTIAL (L2) | Ledger approval gate + `src/broker.mjs` policy + **`src/adapters/github-app-broker.mjs`** — real RS256 GitHub App JWT (≤600s expiry, signature verified in tests) + installation-token exchange that REFUSES before any network call when policy denies, scoped by repo/branch/base SHA/env. HTTP layer unit-tested with injected fetch; L3 needs user's App key (G3, secret-injected, never committed) | G3 |
| WS-11 | Quota & cost enforcement | PARTIAL | `src/quota.mjs` thresholds + scheduler exclusion + `FREE_QUOTA_EXHAUSTED` ledger state; 1 test pass. Live quota polling absent | WS-02/03 adapters |
| WS-12 | Monitoring & observability | PARTIAL | `src/monitor.mjs` — fail-closed state derivation + failure classification + `quotaTrend` burn-rate/exhaustion projection; tests pass. Live probers (UptimeRobot) account-gated | G2/G3 |
| WS-13 | Backup & disaster recovery | PARTIAL | Backup core + retention policy (`planRetention`: newest verified never pruned) + local DR drill (backup -> verify -> restore into fresh dir -> working ledger with approval flow intact) all tested. Cross-provider restore NOT IMPLEMENTED. `restore_verified` set only after verify passes | G2/G3 |
| WS-14 | Android integration | UNVERIFIED | AN-01…06 specified, NOT RUN; needs user's physical device + app build | User device |
| WS-15 | CI/CD & release validation | PARTIAL (CI **verified**) | `.github/workflows/coordinator-tests.yml` (tests only, no deploy) — check run `test` completed/success on PR #6 heads via API (2026-12-15; e.g. Actions run 49489276803, 16s). Zero npm dependencies. Local rehearsal runner PASS. Remaining: Android/real-provider suites at G2/G3 | G2/G3 suites |
| WS-16 | Documentation & operations | PARTIAL | 16 architecture docs (PR #5) + gap matrix/blueprint/onboarding + **`OPERATIONS_RUNBOOK.md`** (CLI, backup/DR drill, ingress/tunnel, Cloudflare staging sequence, incident response incl. `FAIL_CLOSED_NO_PROMOTE`, secret rotation procedure) | WS-01…13 live ops at G3+ |

## Existing code inventory (avoiding duplication)
- `bridge/` (Termux Bridge, `feat/termux-one-time-bridge`): device enrollment,
  GitHub App auth, encrypted task store, replay journal — preserved untouched.
  WS-10 broker work will *reuse* bridge patterns, not duplicate them.
- No other implementation existed on `main` (README only) — the coordinator
  package is new, in `packages/remote-coordinator/`.

## Test evidence (this pass)
`npm test` in `packages/remote-coordinator/`: **69 tests, 69 pass, 0 fail** (rehearsal runner excludes its own self-test from its suite step: 68 there)
(local Node v24, `node:sqlite`). Coverage: quota thresholds, registry
eligibility/independence, scheduler placement/migration, fencing promotion gate,
ledger idempotency/CAS claim/approval flow/stale-epoch fencing/lease expiry/
happy path/revocation/quota records, adapter contract fail-closed, encrypted
backup roundtrip + tamper detection on a real ledger file, monitor fail-closed
derivation, supervisor plan/preflight/lifecycle, broker scope validation +
redaction, retention invariants, ingress validation + route independence,
file-backed ledger restart recovery, a local backup->restore DR drill, D1/R2
adapter request-shaping + SigV4 determinism, and real loopback ingress
HTTP/WS-upgrade integration (401 without auth, 429 rate-limit, proxying),
HTTPS TLS termination (runtime-minted test cert), supervisor
verified-snapshot restore with live-writer/clobber guards, a composed
local stack scenario (approve->snapshot->restore->daemon->HTTPS ingress->
complete), Cloudflare Worker handler tests, R2 backup wiring, and CLI
(init-db/backup/restore/quota/serve-refusal) tests, GitHub App JWT
signing/verification + policy-gated token exchange, and tunnel config
generation/validation. CLI entrypoint:
`packages/remote-coordinator/bin/remote-coordinator.mjs`.
Consolidated external onboarding: `EXTERNAL_ONBOARDING.md`.

## Master release checklist (Phase 3 §8; evidence levels L0–L5)
- [ ] Runtime L3+ (WS-01) — L1–L2; blocked on G2 Linux node (Android binary unsuitable, see WS-01)
- [x] Provider registry (WS-02) — L2
- [ ] Concrete adapters L3 (WS-03) — D1/R2 at L1–L2; real-provider test needs G3 credentials
- [ ] Compute pool (WS-04) — qualification/drain logic L2; real nodes BLOCKED G2
- [x] Scheduler core (WS-05) — L2 (live feeds at G3)
- [x] Durable ledger (WS-06) — SQLite L3-local + D1Ledger parity L2 (transport double); real-D1 L3 at G3
- [x] Fencing evaluator (WS-07) — L2; node-guard/host-proof at G2
- [ ] Storage/DB integration L3 (WS-08) — local backup L3-local; R2/D1 at G3
- [x] Ingress component (WS-09) — L3 local; tunnel/TLS/domain at G3
- [x] Credential broker policy (WS-10) — L2; GitHub App exchange at G3
- [x] Zero-cost enforcement logic (WS-11) — L2; account-level at G3
- [x] Monitoring derivation (WS-12) — L2; live probers at G3
- [x] Backup/DR local (WS-13) — L3-local drill; cross-provider at G3
- [ ] Android integration (WS-14) — UNVERIFIED; needs user device + app build (AN-01)
- [x] CI remote-verified (WS-15) — GitHub check run `test` completed/success on PR #6 head (verified via API); local rehearsal runner `bin/staging-rehearsal.mjs` PASS (suite + CLI scenarios). Note: each new head re-triggers CI
- [ ] Security review — partial (redaction/auth tests); independent review pending
- [ ] Staging verification / production approval / deployment / post-deploy — G3–G6, not authorized
