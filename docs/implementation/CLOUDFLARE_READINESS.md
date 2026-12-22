# Cloudflare Readiness Review — Per-Resource Specification

**Status:** PREPARED ONLY — zero resources created on Cloudflare. Every item below is a code-generated plan + exact execution spec awaiting G3/G6 explicit user approval and the target-account owner's own Cloudflare actions.

**Target account:** `70b7e76c34c4b61ce0a861be747ddb43` (account display name "Auxqent@gmail.com's Account"). The Cloudflare connector profile is authenticated as `elianssotero11@gmail.com`; do not confuse profile email with account display name. Read-only inventory reverified 2026-12-18: exactly 2 protected Workers + 2 protected D1s, zero Session-1 resources, nothing modified. D1 list metadata reports zero tables for the AI Office preview DB, but D1 Studio independently confirms 52 tables; treat the Studio schema result as authoritative and never repurpose that database. Current account-membership detail: both `auxqent@gmail.com` and connector `elianssotero11@gmail.com` are accepted members; connector member has 2FA enabled and assigned `Super Administrator - All Privileges`, `Developer Platform Admin`, `Developer Platform Editor`, `Workers Admin`, `D1 Admin`, `Cloudflare Tunnel: Admin`, and API Token Provisioning groups. This establishes broad account-wide administrative capability, not primary ownership or authorization. Do not use that access for gated writes without the user's explicit approval.

**Evidence level:** L2 code + L3-local tests; no V4/V5 (staging/production) verification. Nothing here claims live integration.

**D1 runtime architecture:** The current coordinator runs as a Node process on the compute node and reaches Cloudflare D1 through `createD1Adapter()` (Cloudflare D1 REST API; API token held only in the node's private secret store) plus `D1Ledger`. The Cloudflare ingress Worker is a separate authenticated proxy and does not currently read/write D1. Therefore a `DB` binding on the ingress Worker is NOT required for the current architecture. `createCloudflareD1BindingAdapter()` is an optional native-binding bridge for a future coordinator hosted inside a Workers runtime; it is not wired into the current ingress Worker. Do not request or attach the unused binding as a release prerequisite.

**Protected resources (NEVER touched/modified/reused):** Workers `auxqent-ai-office`, `auxqent-ai-studio`; D1 `auxqent-ai-office-preview-db`, `xuq-nexus-db`. Session-1 resources use NEW environment-isolated names (`oc-ledger-staging`, `opencode-ingress-staging`, …).

---

## Resource 1 — D1 database: coordination ledger (staging)

| Field | Value |
|---|---|
| Resource type | D1 database |
| Name (staging) | `oc-ledger-staging` |
| Name (production) | `oc-ledger-prod` (environment-isolated; must contain `prod`) |
| Account | `70b7e76c34c4b61ce0a861be747ddb43` |
| Creation command | `wrangler d1 create oc-ledger-staging` (user-run at G3) |
| Recorded output | `database_id` (UUID) → written into wrangler.toml `[[d1_databases]]` database_id; preview id optional |
| Schema applied | `migrations/d1/0001_init.sql` — GENERATED from canonical `SCHEMA_STATEMENTS` in `src/ledger.mjs`; never hand-edited; applied via `wrangler d1 execute oc-ledger-staging --file=migrations/d1/0001_init.sql` |
| Schema validation | `test/migration.test.mjs` proves migration file matches `SCHEMA_STATEMENTS` column-for-column and suffices for the full approval flow without `D1Ledger.init()` |
| Real-D1 evidence gap | `D1Ledger` atomicity (`batch()` = one transaction, connection-local `changes()` semantics, identical-timestamp replay guards) is L2 (SQLite transport double). Re-verification against real D1 is G3-gated |
| Permissions needed | Cloudflare: D1 Edit (or equivalent least-privilege read/write scope) for database creation/query/migration. Store the API token only in the compute node's private secret store; never in the ingress Worker vars or source. |
| Expected result | Empty `workers`, `tasks`, `approvals`, `writer_epoch`, `audit_log`, `snapshots`, `quota_records` tables; append-only `audit_log` triggers present; `writer_epoch` seeded `(id=1, epoch=0)` |
| Rollback | Delete only `oc-ledger-staging` if created by this plan and holds no promoted data; forward-fix migration only — never drop audit/task tables in place |
| Security impact | Ledger holds coordination facts only (task ids, repo owner/name/branch/base-commit, operation, state, fencing epoch) — NEVER OpenCode session content (session SQLite stays node-local). Self-approval denied at SQL layer. Fenced writes require `meta.changes === 1`. |

---

## Resource 2 — Worker ingress: `opencode-ingress-staging`

| Field | Value |
|---|---|
| Resource type | Cloudflare Worker (script) |
| Name (staging) | `opencode-ingress-staging` (must contain `staging`) |
| Name (production) | `opencode-ingress-prod` (must contain `prod`) |
| Source | `workers/ingress/src/index.js` (prepared, unapplied) |
| wrangler.toml | `workers/ingress/wrangler.toml` — `name = "opencode-ingress"`, `main = "src/index.js"`, `workers_dev = false`, `compatibility_date = "2026-12-15"`, target-account-pinned via deploy plan |
| Deploy command | `wrangler deploy --env staging` (or equivalent env-specific) at G3/G6 with explicit approval |
| Health contract | Worker `GET /livez` = Worker liveness only. Worker `GET /healthz` probes Node ingress readiness with the private origin token. Node `GET /livez` is public process liveness; Node `GET /healthz` requires origin auth and probes the daemon with its daemon-only Basic credential. Worker health routes are rate-limit-exempt. |
| Auth enforcement | Worker injects the private `ORIGIN_AUTH_TOKEN` header on every proxied request. Node ingress validates and strips it, then preserves the client's OpenCode `Authorization` and `Cookie` for the daemon. OpenCode itself enforces Basic/pairing and paired-session tokens. The Worker does not replace client auth with the private origin token. |
| Body cap | 1 MiB (`MAX_BODY_BYTES`); oversize declared bodies refused immediately; streamed bodies counted with crossing-chunk withheld, never a complete oversize body delivered; never-ending source cancelled at cap |
| Upstream | Origin = authenticated Node ingress on the compute node, reached through its HTTPS Render service URL or an HTTPS tunnel hostname (`ORIGIN_URL` placeholder `https://origin.example.invalid` until G3); this is origin-only, not the Android public endpoint. Origin MUST be HTTPS/WSS and non-loopback; non-HTTPS origin, URL userinfo, query, fragment, or path components are rejected before proxying |
| WebSocket | Upgrade only after auth; raw TCP pipe to upstream; connect phase timeout-bounded |
| Rate limiting | `EDGE_RATE_LIMITER` binding when configured (distributed edge enforcement per client IP); isolate-local Map fallback bounded (max 4096 IPs, oldest evicted) — best-effort backstop, never distributed protection |
| Permissions needed | Cloudflare: Workers write (deploy script), secrets write (`wrangler secret put`), D1 binding write, (optional) ratelimits binding write |
| Expected result | Worker serves authenticated proxy + health endpoints; `wrangler` deploy succeeds; wrangler.toml consistency guard (`test/worker-config.test.mjs`) passes: every `env.*` read declared, secrets never in `[vars]`, gated bindings commented, protected names absent |
| Rollback | Redeploy the previous Worker version via `wrangler rollback` / deployments list; unbind DNS record if applied |
| Security impact | Defense in depth: Node ingress enforces private origin auth and OpenCode enforces client Basic/pairing auth. Public deployment requires a non-empty exact `ALLOWED_HOSTS` allow-list; empty/malformed values fail closed (403), omission is local-development-only. `UPSTREAM_TIMEOUT_MS` bounds header fetch (502 on stall, streaming continues after). `NO_TLS_VERIFY: false` (TLS verified to origin). |

---

## Resource 3 — Worker environment variables (`[vars]`)

| Var | Value (staging placeholder) | Notes |
|---|---|---|
| `ORIGIN_URL` | `https://origin.example.invalid` | .invalid placeholder until G3; real value = Render service HTTPS URL or tunnel HTTPS hostname (never raw IP); this is the protected origin, not the app endpoint |
| `ORIGIN_HEALTH_PATH` | `/healthz` | Worker probes Node ingress readiness; Node `/healthz` then probes daemon `/api/info` with daemon Basic auth |
| `UPSTREAM_TIMEOUT_MS` | `15000` | Header-fetch timeout; streaming continues after |
| `ALLOWED_HOSTS` | `""` | Placeholder only: public deployment must set a non-empty comma-separated exact list of public Worker hostnames; empty/malformed fails closed (403); omission is local-development-only |
| `MAX_BODY_BYTES` | `1048576` | 1 MiB body cap |
| `RATE_LIMIT_MAX` | `120` | Per-isolate fallback max req/min |
| Permissions needed | Cloudflare: vars write on the Worker environment |
| Rollback | Edit vars via `wrangler var put` / dashboard; redeploy previous version if needed |
| Security impact | `ORIGIN_URL` non-HTTPS → Worker rejects proxy (403). The Worker is the public endpoint; it injects `x-origin-auth` and preserves client OpenCode Basic auth. The Render/tunnel hostname is origin-only. Secrets never in [vars] (enforced by `worker-config.test.mjs`). |

---

## Resource 4 — Worker secrets (never in git)

| Secret | Purpose | Set via |
|---|---|---|
| `ORIGIN_AUTH_TOKEN` | Shared private Worker-to-Node ingress secret (minimum 32 characters); Node ingress validates and strips it before proxying to the daemon. | `wrangler secret put ORIGIN_AUTH_TOKEN` (G3/G6, user-owned value) |
| OpenCode daemon password/session credentials | Used only by the compute node and daemon. Never configure these on the public Worker. | Store in the compute node's private secret store; never commit or place in Worker vars. |
| OpenCode Basic username | Optional daemon-side username (default `opencode`); compute-node only, not a Worker secret. | Configure only in the compute node's private daemon settings if needed. |
| Permissions needed | Cloudflare: secrets write on the Worker environment |
| Rollback | `wrangler secret delete` + redeploy previous Worker version |
| Security impact | Worker-to-Node origin token is never exposed to clients and is stripped before daemon proxying. Client OpenCode credentials are preserved and validated by OpenCode. Do not substitute a client token for the private origin token. |

---

## Resource 5 — Optional native D1 binding `DB` (NOT REQUIRED for current Node coordinator)

| Field | Value |
|---|---|
| Binding name | `DB` |
| `database_name` | `oc-ledger-staging` |
| `database_id` | UUID from `wrangler d1 create` (filled at G3) |
| `preview_database_id` | UUID for preview (optional, filled at G3) |
| Status | COMMENTED OUT; optional future Workers-runtime adapter only. The current ingress Worker does not reference `env.DB`. |
| Permissions needed | None for current release path. Only if the coordinator is later hosted inside Workers: Cloudflare D1 binding attach plus native-binding adapter integration/tests. |
| Rollback | Keep commented out; no rollback required for current architecture. |
| Security impact | Do not expose D1 through the public ingress. Current Node coordinator authenticates to the D1 REST API with a least-privilege API token stored only in the node secret store; D1 holds coordination metadata only, never OpenCode session content. Native binding adapter is not active. |

---

## Resource 6 — R2 bucket binding `BACKUPS` (OPTIONAL/DISABLED — NOT required)

| Field | Value |
|---|---|
| Status | NOT part of required release path; commented-out template in wrangler.toml |
| Reason | Account owner cannot enable R2 (Cloudflare requires a payment card). Strict-$0 policy |
| Required backup path | No-card node-local encrypted snapshots + authenticated peer-node encrypted copies (`src/backup.mjs`, `src/checkpoint.mjs`, `src/adapters/backup-peer.mjs`, `src/adapters/peer-node-server.mjs`) |
| If ever supplied | Validated (name shape, protected names, environment isolation) → emitted as `create-r2-bucket-optional` step with `optional: true`, disabled by default, requires separate explicit item-specific approval |
| Rollback | Delete only `oc-backups-staging` objects by exact key, with approval; bucket deletion destructive |
| Security impact | R2 adapter preserves ciphertext-only (AES-256-GCM). SigV4 signing deterministic. Never activated by default. |

---

## Resource 7 — Edge rate limiting (`EDGE_RATE_LIMITER` binding + zone ruleset)

| Field | Value |
|---|---|
| Binding name | `EDGE_RATE_LIMITER` (Workers `[[ratelimits]]`) |
| namespace_id | CALLER-SUPPLIED, verified unique in target account; NO hardcoded defaults (collision risk) |
| limit/period | 120 req / 60s (global per-IP), 10 req / 60s (auth endpoints stricter) |
| Health exemption | /healthz and /livez allowed (unauthenticated probe traffic) |
| Zone ruleset | `http_ratelimit` phase; rules: health allow, auth block (10/min), global block (120/min) per `cf.connecting_ip` |
| Generation | `buildRateLimitPlan({environment, namespaceId, ...})` in `src/tunnel-config.mjs` — emits wrangler snippet + zone ruleset JSON |
| Permissions needed | Cloudflare: ratelimits binding write; zone ruleset write (once a zone exists) |
| Rollback | Remove `[[ratelimits]]` binding + redeploy previous Worker version; delete zone ruleset by generated name only |
| Security impact | Without binding: per-isolate fallback limiter only (best-effort, never distributed protection). Health probes exempt so liveness can't flap the service. |

---

## Resource 8 — Cloudflare Tunnel + DNS CNAME

| Field | Value |
|---|---|
| Tunnel | User-managed via `cloudflared` on the compute node (G3); credentials file path only (env name, never value) |
| Tunnel origin | `http://127.0.0.1:8080` (authenticated local ingress) — NEVER daemon `:4096` (auth bypass refused by `buildCloudflaredConfig`) |
| Tunnel 404 catch-all | Present (returns 404 for unmatched hostnames) |
| DNS record | Proxied CNAME: `<hostname>` → `<tunnelId>.cfargotunnel.com`, TTL auto |
| DNS plan | `buildDnsPlan({hostname, tunnelId})` — pure generator; creating/applying the record is G3 live write with explicit approval |
| Rollback | Delete exact DNS record (name+type+content) — never touch unrelated zone records |
| Security impact | Tunnel hostname is NOT authentication. Cloudflare Worker is the public endpoint and injects `ORIGIN_AUTH_TOKEN` to the origin; Node validates/strips it and preserves the client's OpenCode Basic/pairing/session authorization for the daemon. The Android app uses Basic username `opencode` plus `OPENCODE_SERVER_PASSWORD`; it never receives the origin token. TLS terminates at Cloudflare edge; Node ingress-to-daemon remains loopback-only. |

---

## Resource 9 — OpenTunnel relay (optional alternative to cloudflared tunnel)

| Field | Value |
|---|---|
| Mode | `hosted` (vendor relay) or `self-hosted` (user's qualified host + MySQL-compatible DB) |
| Origin | `http://127.0.0.1:8080` (ingress) |
| DSN | Supplied via env VAR NAME ONLY (`mysqlDsnEnv`) — never embedded in plan/config |
| Self-hosted warning | Relay must run on a qualified G2 host — NOT independent infrastructure if co-located with the daemon |
| Hosted warning | Third-party dependency (vendor binary + hosted MySQL); verify terms at G3 |
| Status | Plan descriptor only (`buildOpenTunnelPlan`); no resources created |

---

## Resource 10 — Observability (logs/traces, optional at G3)

| Field | Value |
|---|---|
| Logs | `[observability.logs] enabled = true`, head sampling 0.1, invocation logs true |
| Traces | `[observability.traces] enabled = true`, head sampling 0.05 |
| Status | COMMENTED OUT in wrangler.toml; enabled at G3 with approval |
| Permissions needed | Cloudflare: observability write |
| Security impact | Logs must not capture Authorization headers or request bodies; redaction at the ingress boundary (Worker does not echo secrets) |

---

## Deployment plan generator (`src/deploy-plan.mjs`)

- Pure function: `buildDeploymentPlan({environment, accountId, workerName, d1Name, r2Bucket, hostname, tunnelId})`
- `accountId` MUST equal `70b7e76c34c4b61ce0a861be747ddb43` (target account pin) — refuses any other account
- Resource names must contain `staging`/`prod` env token; protected names (`auxqent-ai-*`, `xuq-nexus-db`) refused
- Returns ordered gated steps: `create-d1` → `apply-d1-migration` → [`create-r2-bucket-optional`] → `deploy-worker` → `route-tunnel-dns` → `bind-and-smoke-test`
- Every step carries the exact item-specific approval phrase (`staging approved` / `production approved`) and a rollback
- `storage: "no-card: encrypted node-local snapshots + authenticated peer-node copies"` note
- **Generated plan only — no resource created.** Execute a step solely after the user supplies the exact approval phrase.

---

## Automated test evidence (pre-G3; local doubles only unless explicitly stated)

| Artifact | Purpose | Evidence |
|---|---|---|
| `bin/staging-rehearsal.mjs` | One-command local verification battery: full suite (excl. self-test) + CLI scenario checks (init-db → backup → restore, quota CRITICAL, serve preflight refusal exit 2) | `verdict: PASS`, 6/6 checks pass (verified 2026-12-16) |
| `npm test` | 444 tests, 0 fail (GitHub Actions Node 24, `node:sqlite`, exact head `b31011f9abba67ab7a50ae1e713b4f73c04f7da3`) | `pass 444 / fail 0`; push run `50297374413` + PR run `50297382768` SUCCESS (2026-12-18) |
| CI .github/workflows/coordinator-tests.yml | Syntax-check Worker + sources + tests; bounded ingress/Worker regression diagnostics; zero-dependency gate; tracked-file secret scan; migration validation; full coordinator suite; native OpenCode Linux x64/ARM64 runtime smoke | Exact head `b31011f9abba67ab7a50ae1e713b4f73c04f7da3`: push run `50297374413` and PR run `50297382768` both SUCCESS; 444/444 tests and x64 + ARM64 runtime smoke pass. Every new head still requires fresh CI. |
| `test/migration.test.mjs` | D1 migration file matches `SCHEMA_STATEMENTS` column-for-column; full approval flow on migration-only DB | Passes standalone |
| `test/worker-config.test.mjs` | wrangler.toml↔Worker env-read consistency: all `env.*` declared, secrets never [vars], gated bindings commented, protected names absent, target-account pin, .invalid origin placeholder | Passes |

---

## Approval gates (all require explicit user approval — none authorized here)

| # | Gate | Resource/action | Approval phrase needed |
|---|---|---|---|
| G3a | Create D1 DB `oc-ledger-staging` | Cloudflare settings/DB write | `staging approved` |
| G3b | Apply D1 migration 0001_init.sql | Cloudflare DB write | `staging approved` |
| G3c | Deploy Worker `opencode-ingress-staging` + bind D1 | Cloudflare settings/secrets/deploy | `staging approved` |
| G3d | Inject GitHub App private key into secret store | Privileged GitHub App credentials | `staging approved` (secret injection) |
| G3e | Register webhook on real GitHub App | External service write | `staging approved` |
| G3f | Create tunnel + DNS CNAME route + public endpoint | DNS/tunnel/public-endpoint activation | `staging approved` |
| G3g | Staging smoke probes (D1 parity flow, backup/restore roundtrip, Worker auth/401 + /healthz) | Live traffic / compute | `staging approved` |
| G6  | Production deploy (`oc-ledger-prod`, `opencode-ingress-prod`) | Production deployment | `production approved` |
| —   | Render sign-up (user's own action) | Account creation on user's behalf | user performs personally |
| —   | Android device + app build (AN-01) | External verification | user performs personally |
| —   | PR #6 merge | PR merge/draft→ready | explicit approval |

**No Cloudflare write, no D1 change, no Worker deploy, no secret injection, no webhook registration, no tunnel/DNS activation, no production deploy, no PR merge is authorized by this work. Everything above is prepared-and-gated.**

## Additional Cloudflare blockers and Free-plan qualification — 2026-12-18 (read-only)

### Public Worker hostname blocker

- Live account inventory contains **0 zones** and **0 tunnels**.
- Prepared `workers/ingress/wrangler.toml` currently has `workers_dev = false`, no configured routes/custom domain, and placeholder origin `https://origin.example.invalid`.
- Therefore no public hostname is currently configured for this Worker. Before G3, the owner must choose either (a) explicitly enable/use the Worker `workers.dev` subdomain (if account eligibility/subdomain setup permits), or (b) attach a suitable domain/zone and configure a route/custom domain. Do not assume a zone exists; do not purchase a domain or change `workers_dev` without a separate reviewed decision and approval. Public deployment also requires a real non-empty `ALLOWED_HOSTS` list.
- No zone, tunnel, DNS record, Worker route, or custom domain was created or modified.

### D1 Free-tier constraints and adapter review

Official D1 documentation checked 2026-12-18:

- Free: maximum 10 databases/account; 500 MB/database; 5 GB total account storage; 5 million rows read/day; 100,000 rows written/day; 50 queries per Worker invocation; 30-second maximum SQL query duration.
- Each individual D1 database is single-threaded and backed by one Durable Object. The coordination ledger must remain compact, indexed, and write-efficient; D1 is not the OpenCode session database or workspace file store.
- D1 `batch()` runs statements in order in one SQLite transaction and commits all together; any statement/commit failure rolls back the batch. D1 rejects explicit transaction-control statements. The current D1 adapter's batch contract and ledger's single-statement CAS approach align with the documented model at source level.
- Current local D1 tests use a SQLite-backed transport double (L2), not a real Cloudflare database. Real D1 REST behavior, `changes()` within a batch, migration/trigger compatibility, concurrency, quota exhaustion, and rollback remain G3-gated L3 tests. Do not mark D1 integration complete before that evidence exists.
- Current account inventory lists two D1 databases; the two existing databases remain protected and untouched. No Session-1 D1 database has been created.

Official references:
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/sql-api/sql-statements/
- https://developers.cloudflare.com/d1/worker-api/d1-database/

