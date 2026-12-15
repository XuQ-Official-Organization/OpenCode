# Multi-Provider Infrastructure Research

**Document:** `docs/architecture/MULTI_PROVIDER_INFRASTRUCTURE_RESEARCH.md`
**Date:** 2026-12-15 (all limits below checked on this date from official pages unless marked otherwise)
**Branch:** `docs/final-multi-provider-architecture` · **Status:** Research completed · Design completed · Code not implemented · Tests not run · Staging not verified · Production not deployed
**Method:** Official primary sources first (provider pricing/docs/terms, official OpenCode repo/docs). Marketing claims alone never qualify a provider. Where a page was truncated or behaviour depends on account creation, the claim is marked *unverified* with a named practical test (Document 3). Classification vocabulary: QUALIFIED / CONDITIONALLY QUALIFIED / UNQUALIFIED / EXPERIMENTAL, always judged against the strict rule: **no card, no billing activation, no paid fallback, no trial-as-permanent, fail-closed at quota**.

---

## 1. Compute and hosting providers

OpenCode Server needs a long-lived Linux process (official `opencode serve`), persistent disks, outbound network (git, provider APIs), and restart survival. Platforms that sleep, run only short requests, or provide ephemeral filesystems fail this requirement regardless of price.

### 1.1 Oracle Cloud Infrastructure (OCI) Always Free — UNQUALIFIED (strict $0); comparator only
- Official Always Free shape limits (checked in prior passes against Oracle docs): 1,500 OCPU-h + 9,000 GB-h/month (≈2 OCPU/12 GB), 200 GB block volume, home-region commitment, documented "out of host capacity" allocation errors, and 7-day idle reclamation (p95 CPU<20% AND network<20% AND, for A1, memory<20%).
- Why unqualified under the strict rule: capacity is not assured (allocation failures are documented behaviour), idle instances can be reclaimed, region is locked, and account activation may involve payment verification depending on region/cohort — a cohort-dependent fact that must not be assumed away. generous ≠ guaranteed.
- Role in this architecture: **comparator only** (the benchmark other providers are measured against). It becomes usable only if the user explicitly relaxes the no-card rule AND capacity is actually allocated AND reclamation risk is accepted — three separate approvals (ADR-002).
- Sources: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm · https://www.oracle.com/cloud/free/

### 1.2 AWS Free Tier — UNQUALIFIED (trial-credit model)
- Current official offer (checked 2026-12-15, https://aws.amazon.com/free/): new customers get **$100 credit immediately, up to $100 more for exploration, over 6 months; the account closes on its own after 6 months or when credits run out; no charges unless converted to a paid plan.**
- Assessment: this is a *trial credit* (Class D in prior taxonomy), not permanent free infrastructure. Any residue of "always free" service-specific offers does not change the account-level 6-month closure for new cohorts. Building a permanent server on expiring credit violates §4 of the Master Prompt.
- Role: none for the permanent node. Could theoretically host a short experiment, but experiments requiring a payment instrument at conversion are out of scope.

### 1.3 Microsoft Azure free offers — UNQUALIFIED (trial + activation-gated)
- Azure advertises $200 credit for 30 days plus a subset of always-free services (checked 2026-12-15 via https://azure.microsoft.com/en-us/pricing/free-services; page render was partial — limits unverified in detail).
- Assessment: trial credit is not permanent; account activation/payment verification behaviour is cohort/region dependent and therefore *unverified* for a no-card promise. Even the always-free VM shape (B1s-class, hours-capped) is far below OpenCode needs and non-guaranteed.
- Role: none under strict $0. Requalification would require official terms proving no-card permanent capacity — not found.

### 1.4 Google Cloud free offerings — UNQUALIFIED (card-gated trial + always-free subscale)
- GCP offers a free trial credit plus an "always free" e2-micro-class VM in specific regions with usage caps, historically requiring a billing account/payment method to activate.
- Assessment: payment-method activation violates the strict rule; the always-free shape is subscale for a persistent OpenCode + workspaces workload and region/egress constrained. (Prior-pass finding; re-verify terms at gate G1 if ever revisited.)
- Sources: https://cloud.google.com/free

### 1.5 Fly.io — UNQUALIFIED (paid platform, card required)
- Fly.io is pay-as-you-go with a card required; allocations are billed. No permanent free tier qualifies a persistent OpenCode node.
- Role: rejected for strict $0. Useful only as a priced comparator.

### 1.6 Render Free — EXPERIMENTAL for stateless helpers; UNQUALIFIED for OpenCode core
- Official docs (https://render.com/docs/free, checked 2026-12-15): free web services/Postgres/Key-Value exist for preview/hobby use, *explicitly "Do not use them for production applications"*, free instances spin down after inactivity and have ephemeral filesystems (service restarts lose local state) and monthly bandwidth/minute allowances.
- Assessment: a sleeping, ephemeral instance cannot be the single-writer OpenCode node. A free Render service *could* in theory host a stateless webhook/health helper if quotas allow — classified EXPERIMENTAL pending quota verification; not relied upon in the selected design.

### 1.7 Railway — EXPERIMENTAL (sleeping free tier; trial credits are not permanent)
- Official pricing (https://railway.com/pricing, checked 2026-12-15): **Free Trial** = $0 + $5 one-time credit/30 days, ≤2 vCPU/1 GB, ≤2 replicas. **Free** = $0 with $5/month usage credits, ≤1 vCPU/0.5 GB, 1 replica, and services are *serverless: they sleep after 5–10 minutes without outbound traffic*.
- Assessment: sleep-after-idle contradicts a persistent server; $5 credits are a capped subsidy, not a capability guarantee, and usage beyond credits behaves per plan terms (must fail closed — unverified). 0.5 GB is subscale. EXPERIMENTAL at best for a stateless helper; UNQUALIFIED as the OpenCode node.

### 1.8 Koyeb — EXPERIMENTAL (insufficient verified evidence)
- Koyeb has offered small free instances whose sleep/quota details were not re-verified from official primary pages on 2026-12-15 in this pass.
- Assessment: EXPERIMENTAL. Required test before any reliance: official terms for sleep behaviour, persistent disk, card requirement, and overage behaviour. Not selected.

### 1.9 Northflank Sandbox — UNQUALIFIED under strict no-card (payment method explicitly required)
- Official pricing (https://northflank.com/pricing, checked 2026-12-15): **Sandbox — Free, "A valid payment method is required to help prevent abuse"**, up to $20/month of resources, 2 services/2 jobs/1 database, "Always on, no sleeping".
- Assessment: the always-on shape is technically attractive, but the explicit payment-method requirement violates the strict rule outright (Class E: free-only-with-payment-method). Additionally, usage beyond $20/mo is billed — auto-charge risk exists unless hard caps are proven. → UNQUALIFIED (strict), CONDITIONALLY usable only if the user explicitly changes the no-card rule and accepts billing guardrails. This is the clearest "technically fits, policy rejects" case in the set.

### 1.10 Cloudflare Workers — QUALIFIED for coordination only; UNQUALIFIED for OpenCode core
- Workers run short-lived JS/WASM at the edge with CPU-time limits and no persistent filesystem and no arbitrary binaries/daemons. They cannot host `opencode serve`.
- Role (qualified): stateless control-plane helpers — ledger API front-end, token-broker API edge, health/cron probes (Workers Free limits apply; overage fails on Free per prior check). This is genuine multi-provider cooperation: Workers coordinate, nodes execute.
- Sources: https://developers.cloudflare.com/workers/platform/pricing/

### 1.11 Deno Deploy — UNQUALIFIED for core (edge-only; sunset announced)
- Official pricing page (https://deno.com/deploy/pricing, checked 2026-12-15) carries: **"Deno Deploy will be sunset in April 2027"** with a migration announcement to Cloudflare.
- Assessment: edge JS runtime (cannot run the OpenCode daemon) *plus* a dated platform sunset. UNQUALIFIED for any role in the permanent design; do not build on it.

### 1.12 GitHub Actions — QUALIFIED for CI/restore-tests only; UNQUALIFIED as hosting
- Ephemeral runners (job timeouts, no persistent server, no inbound connections to a daemon). Public-repo minutes and private-repo quotas are CI allowances, not hosting capacity. OIDC gives short-lived credentials — excellent for security, useless as a persistent node.
- Role (qualified): pull-request CI, scheduled restore-test jobs (decrypt+verify snapshot), documentation checks. Never a server, never a secret-bearing long-lived worker.

### 1.13 Community / sponsored / donated compute — CONDITIONALLY QUALIFIED (only path to a strict-$0 node found)
- Prior passes identified sponsorship/community programmes (e.g. Simafri — https://www.simafri.com/fr/ checked 2026-12-15 — and similar hosts) offering free VPS-class capacity under application/renewal terms, plus the generic option of user-owned or donated always-on hardware.
- Assessment: this is the **only** category that can satisfy "persistent process + persistent disk + no card" at $0 today, and it carries renewal risk, no SLA, possible acceptable-use constraints, and provider-vanishing risk. Classification: CONDITIONALLY QUALIFIED, conditions = (i) written terms permit the workload, (ii) no payment method required, (iii) renewal process documented, (iv) exit/snapshot rights confirmed. **No application was submitted in this research phase** (approval gate, ADR-003). Donated/user-owned hardware is CONDITIONALLY QUALIFIED with physical/power/ISP failure modes documented in Document 4.
- Honest consequence: until such a node is obtained and passes acceptance tests, the deployed architecture cannot run. This is a blocked-on-external-dependency state, not a design gap.

### 1.13a Netlify / Vercel / Upstash (researched at provider-finalization pass, 2026-12-15)
- **Netlify Free** (https://www.netlify.com/pricing/): $0 "forever" with a **300-credit** meter (production deploy 15cr; Functions/Agent Runners/Database compute 10cr/GB-hour; server compute 3cr/GB-hour; bandwidth 20cr/GB; requests 2cr/10k). Serverless functions + Blob/DB products — no persistent daemon host. Auto-recharge credit packs exist on *paid* plans (Personal/Pro). Verdict: **UNSUITABLE** for OpenCode Server/worker roles; at most an experimental static/helper host (unused by default).
- **Vercel Hobby** (https://vercel.com/pricing): $0/mo; Fluid Functions 4 Active CPU-hours/mo + 360 GB-hrs memory; Sandbox 5 CPU-hours/mo; **Daemons (Beta) 5 CPU-hours/mo**; Blob 1 GB/mo; 100 GB/mo fast transfer. Official FAQ: Hobby accounts "are limited to the usage caps and **cannot purchase additional usage**" — exemplary fail-closed, but ~5 CPU-hours is two orders of magnitude below 24/7 (~730 h). Verdict: **UNSUITABLE** for persistent roles; helper/cron experiments at most (unused by default).
- **Upstash Redis Free** (https://upstash.com/pricing/redis): $0 — 250 MB data, 500K commands/mo, 10 GB bandwidth, **1 database**, persistence **Yes**, platforms AWS/GCP/Vercel; upgrade to paid requires entering a credit card (official FAQ). **Strong consistency: No** on Free (feature table). Verdict: **CONDITIONALLY QUALIFIED as non-authoritative transport/cache only** (queue/notify), **UNSUITABLE as ledger/fencing truth**. Selection recorded in `PROVIDER_SELECTION_AND_TOPOLOGY.md` roles 3/8.

### 1.14 Compute summary

| Provider | Persistent daemon? | Card/billing gate | Permanent-free? | Verdict |
|---|---|---|---|---|
| OCI Always Free | Yes (when capacity exists) | Verification may apply; cohort-dependent | Shape is permanent; capacity/reclamation not guaranteed | UNQUALIFIED (strict), comparator |
| AWS Free Tier | Yes during trial | Conversion-gated | **No — 6-mo credit, account closes** | UNQUALIFIED |
| Azure free | Subscale shapes | Activation/payment verification (unverified per cohort) | Trial-based | UNQUALIFIED |
| GCP free | Subscale e2-micro | Billing account required | Trial + capped always-free | UNQUALIFIED |
| Fly.io | Yes | Card + pay-as-you-go | No | UNQUALIFIED |
| Render Free | **No (sleeps, ephemeral)** | No card for free instances (per docs) | Preview tier, not production | EXPERIMENTAL (helpers) / UNQUALIFIED (core) |
| Railway Free | **No (sleeps 5–10 min idle)** | No card for trial/free per pricing page | $5 credits, capped | EXPERIMENTAL / UNQUALIFIED (core) |
| Koyeb | Unverified | Unverified | Unverified | EXPERIMENTAL |
| Northflank Sandbox | Yes ("always on") | **Payment method required (explicit)** | $20/mo resources, then billed | UNQUALIFIED (strict no-card) |
| Cloudflare Workers | No (edge functions) | No card for Free | Free tier with hard limits | QUALIFIED (coordination only) |
| Deno Deploy | No | — | **Sunset Apr 2027** | UNQUALIFIED |
| GitHub Actions | No (ephemeral CI) | GitHub account | CI allowances only | QUALIFIED (CI/restore-test only) |
| Sponsored/community/donated | Yes (if terms allow) | None (target condition) | Renewal-dependent | CONDITIONALLY QUALIFIED |

## 2. Storage providers

Object storage is **not** a writable POSIX filesystem and must never back a live SQLite session DB. The design uses object storage for encrypted snapshots/artifacts only, and a relational DB for the small, structured ledger.

### 2.1 Cloudflare R2 — CONDITIONALLY QUALIFIED (encrypted backup destination #1)
- Object storage with a free tier (10 GB-month class storage allowance; no egress fees — verify exact current free allowances at account creation, https://developers.cloudflare.com/r2/pricing/).
- Conditions: account under Free plan terms with no paid plan activation; lifecycle expiry rules configured so usage cannot drift into billable territory silently; encryption client-side before upload.
- Role: primary encrypted-snapshot + checkpoint artifact store.

### 2.2 Cloudflare D1 — CONDITIONALLY QUALIFIED (task ledger)
- SQLite-compatible serverless DB. Free limits (checked in prior passes): 5M rows read/day, 100K rows written/day, 5 GB total storage; queries fail when limits are hit (fail-closed — desirable).
- Conditions: ledger schema kept small (task/lease/audit rows, no blobs); read/write budgets monitored; prepared for provider swap via the registry if limits tighten.
- Critical boundary: D1 holds the *ledger*, never the OpenCode session DB; the two SQLite databases have different owners and consistency needs and must never be conflated or shared live.

### 2.3 Supabase Free — CONDITIONALLY QUALIFIED (ledger alternative)
- Official pricing (https://supabase.com/pricing, checked 2026-12-15): Free = $0/month including 500 MB database size per project; projects on paid plans are not paused for inactivity (implying Free projects **are** paused after inactivity — exact pause window to verify at use). Two free projects class allowance in prior checks.
- Assessment: viable ledger alternative; pause-on-inactivity is a real availability caveat for a control-plane DB and must be handled by health probes + documented unpause procedure. Not selected as primary (D1's fail-closed limits fit better); kept as registry alternative.

### 2.4 Neon Free — CONDITIONALLY QUALIFIED (ledger alternative)
- Official pricing (https://neon.tech/pricing, checked 2026-12-14/15): Free plan with scale-to-zero Postgres, usage-capped compute; storage/compute metering detailed on the page; paid plans are pay-as-you-go hourly.
- Assessment: scale-to-zero adds cold-start latency to ledger writes and quota behaviour must be monitored; viable alternative if D1 limits prove insufficient. Not primary.

### 2.5 Turso (now part of Supabase) — CONDITIONALLY QUALIFIED (ledger alternative, with ownership note)
- Official pricing (https://turso.tech/pricing, checked 2026-12-15): **Free $0/month — 100 databases, 5 GB storage, 500M rows read/month, 10M rows written/month, 3 GB syncs/month**, no credit card required; page states "Turso is now part of Supabase. Your use of Turso is governed by the Supabase Terms of Service."
- Assessment: generous free allowances fit a ledger well; the Supabase acquisition means terms/roadmap risk (watch for plan changes). SQLite wire-compatibility is attractive, but the live session DB still never lives there. CONDITIONALLY QUALIFIED as an alternative ledger; D1 remains primary for kill-switch simplicity within the Cloudflare-centric control plane.

### 2.6 Backblaze B2 — CONDITIONALLY QUALIFIED only under a hard ≤10 GB cap; UNQUALIFIED if a card is required to hold the account
- Prior-pass verification: first 10 GB free, then $6.95/TB/month; egress free up to 3× stored then $0.01/GB; account/payment by card or invoice.
- Assessment: fits *only* as a second encrypted copy strictly ≤10 GB with lifecycle caps and alerts at 80% — and only if an account can be held without attaching a payment method. If B2 requires a card merely to hold the account, it is UNQUALIFIED under the strict rule and drops out (R2 + local copy remain). This condition must be verified at gate G2 before any B2 use; the design must not depend on B2.
- Source: https://www.backblaze.com/cloud-storage/pricing

### 2.7 GitHub repositories/releases — CONDITIONALLY QUALIFIED for docs/artifacts; UNQUALIFIED for private backups
- Repos/releases are excellent for this documentation set and for public artifacts. They are not a backup service: size limits, retention/abuse enforcement, and the impossibility of guaranteeing privacy posture make them unsuitable for encrypted private snapshots (even encrypted, metadata + account risk). Releases must never hold secrets or session data.
- Role: documentation host (this PR), CI artifacts for restore-tests.

### 2.8 Storage summary

| Service | Role | Verdict |
|---|---|---|
| Cloudflare R2 | Encrypted snapshots/artifacts (#1) | CONDITIONALLY QUALIFIED |
| Cloudflare D1 | Task ledger | CONDITIONALLY QUALIFIED |
| Supabase Free | Ledger alternative | CONDITIONALLY QUALIFIED (pause risk) |
| Neon Free | Ledger alternative | CONDITIONALLY QUALIFIED (scale-to-zero) |
| Turso Free | Ledger alternative (now Supabase-governed) | CONDITIONALLY QUALIFIED |
| Backblaze B2 | Second encrypted copy ≤10 GB | CONDITIONALLY QUALIFIED *iff* no payment method required; else UNQUALIFIED |
| GitHub repos/releases | Docs + CI artifacts | CONDITIONALLY QUALIFIED (never private backups/secrets) |

## 3. Networking and connectivity providers

Requirement restated: the official Android App must reach the remote server over HTTPS/WSS with authentication; :4096 must never be publicly exposed unauthenticated; the phone must not run any relay/gateway VPN app as a server component (using the official OpenCode app's own HTTPS client is the phone-side requirement).

### 3.1 OpenTunnel — CONDITIONALLY QUALIFIED (primary ingress candidate) — CORRECTED HOSTING ANALYSIS
- Correct upstream (verified 2026-12-15): **https://github.com/anomalyco/opentunnel** (MIT, actively pushed 2026-12-15, ~644 stars). The previously cited `okwn/opentunnel` returns **404** and is withdrawn everywhere.
- Mechanism (upstream README/docs): blind TLS tunnel — each client gets `<id>.opentunnel.xyz`, TLS terminates *locally on the client/node*, the relay "never holds the certificate private key or sees HTTP plaintext"; route URLs are unguessable but **"it is not authentication"** (verbatim). Pairing integration: `opencode pair --remote` turns remote access on through the OpenTunnel route.
- **Hosting dependency (the correction):** the *hosted* service is one vendor-run Rust binary on **Fly.io with PlanetScale MySQL** (upstream `docs/server.md`) — i.e. someone else's paid-backed infrastructure behind a free hosted relay whose terms/retention are UNVERIFIED. A *self-hosted* relay (`OPENTUNNEL_API`) needs **our own qualified host plus a MySQL-compatible database**; co-locating it with the OpenCode node makes relay+server failures correlated. A relay is therefore **not independent infrastructure unless its host is qualified and failure-independent** (Doc 11 §4).
- Conditions: on-device Android test (AN-02) passes for the chosen hosting form; hosted-relay terms verified at G2 **or** self-hosted relay placed on a qualified, failure-independent host; relay outage = F4.

### 3.2 Cloudflare Tunnel (cloudflared) — CONDITIONALLY QUALIFIED (alternative ingress, test-gated)
- Free tunnel product; requires a Cloudflare account and (for hostname routes) a zone/DNS. `cloudflared` runs on the server node — so the node must be persistent anyway; the tunnel solves *ingress*, not compute.
- Conditions: on-device Android test proves the official app works through the tunnel (QUIC/HTTP2/WebSocket behaviour, connection upgrade handling); DNS changes are approval-gated. If T2 fails, Cloudflare Tunnel is dropped without redesign (ingress is provider-neutral).

### 3.3 Tailscale Personal — CONDITIONALLY QUALIFIED (node mesh/admin; not app ingress)
- Pricing (checked prior passes, https://tailscale.com/pricing): Personal $0, up to 6 users, unlimited user devices, 3 ACL groups, 50 tagged resources (additional tagged resources $1/month each — **never enable**).
- Role: private mesh between coordinator, workers, and admin access. Not the Android-app path: the app must connect via the public secured ingress, requiring no phone-side VPN agent to be kept alive.

### 3.4 NetBird Free — CONDITIONALLY QUALIFIED (node mesh alternative)
- Free €0 tier: 5 users, 100 machines (https://netbird.io/pricing). Same role/boundary as Tailscale; choose one mesh, not both, to limit operational surface.

### 3.5 ZeroTier Personal — CONDITIONALLY QUALIFIED (mesh alternative, non-commercial)
- Free: 10 devices, 1 network, non-commercial terms (prior-pass check). Acceptable for personal infrastructure; commercial use would break terms — our use is personal. Alternative only.

### 3.6 Headscale — CONDITIONALLY QUALIFIED (self-hosted control plane)
- Open-source Tailscale-compatible control server; removes SaaS dependency but must itself be hosted somewhere persistent (chicken-and-egg: needs the node first). Role: optional self-hosted mesh control once a node exists.

### 3.7 WireGuard (raw) — EXPERIMENTAL
- Kernel userspace tunnels need a reachable public endpoint per peer; NAT traversal pain for workers behind carrier-grade NAT makes this operationally fragile without a relay. EXPERIMENTAL; only inside the mesh-coordinator design if chosen.

### 3.8 Networking summary

| Option | App ingress? | Node mesh? | Verdict |
|---|---|---|---|
| OpenTunnel (self-hosted relay) | **Primary** | — | CONDITIONALLY QUALIFIED (T2-gated) |
| Cloudflare Tunnel | Alternative | — | CONDITIONALLY QUALIFIED (T2-gated) |
| Tailscale Personal | No (by design) | Yes | CONDITIONALLY QUALIFIED |
| NetBird Free | No | Yes (alternative) | CONDITIONALLY QUALIFIED |
| ZeroTier Personal | No | Yes (alternative) | CONDITIONALLY QUALIFIED |
| Headscale | No | Yes (self-hosted) | CONDITIONALLY QUALIFIED |
| WireGuard raw | No | Fragile | EXPERIMENTAL |

## 4. Orchestration and distributed workloads

Evaluated patterns (prior Pass 20–21 tool-reuse findings, reaffirmed): autonomous multi-agent orchestrators (Cezar/Wemux-class patterns) were studied for *patterns* (worker registration, leases, result collection) but **not adopted** — they assume paid/hosted compute, add attack surface, and obscure the approval model. Selected: a **minimal custom coordinator** — registry + adapters + D1 ledger + lease/fencing + broker — small enough to audit, sized to free tiers. Job queues (Cloudflare Queues class) may be used as *transport only*; the ledger remains the system of record (queues are at-least-once and must never be the source of truth for fencing).

Serverless placement boundary (hard rule): **Workers/edge/functions coordinate; they never execute OpenCode.** Any design that asks them to run a daemon is Unsupported and rejected.

## 5. Monitoring and recovery providers

- **UptimeRobot Free** — CONDITIONALLY QUALIFIED: 50 monitors, 5-minute checks, no credit card required (https://uptimerobot.com/pricing/, checked prior pass). Role: external detection of ingress/node health. Limits: 5-min granularity, monitor-count cap — sufficient for this design; never mistaken for recovery.
- **GitHub Actions scheduled jobs** — CONDITIONALLY QUALIFIED for restore-test + backup-freshness probes (cron in Actions is best-effort/delayable; acceptable for daily verification, not for paging-grade detection).
- **Provider-native health** (node agent → registry; ledger quota probes) — QUALIFIED as designed components (self-hosted, $0).
- Log collection at $0: node-local journald/files → encrypted snapshot inclusion; no paid log SaaS. Alerting via free email/push channels of the chosen monitors.

## 6. Official OpenCode compatibility evidence (summary — superseded in detail by Supporting Document 7)

From official docs/releases/source (checked 2026-12-15):
- **Selected model (ADR-014):** V2 client–server; shared background service owns sessions/config/permissions/tools; foreground `opencode serve` (`--hostname/--port/--cors/--service/--stdio`); **pairing requires the shared service** (`opencode pair`, one-time links, `--remote` via OpenTunnel); clients attach with `--server <url>`. Full resolution + compatibility matrix: `OPENCODE_ANDROID_COMPATIBILITY_MATRIX.md`.
- Auth: Basic (`opencode` + injected `OPENCODE_PASSWORD`); generated-per-start fallback (prior-pass finding, re-confirm RT-03). Readiness `GET /api/info` is reached via authenticated service discovery in official tooling — unauthenticated network reachability **UNVERIFIED** (RT-04); earlier "unauthenticated probe" phrasing is withdrawn.
- Persistence: `~/.local/share/opencode/opencode.db` (`OPENCODE_DB`), `~/.config/opencode/service.json` (private), `~/.local/state/opencode/service.json` (registration), logs `~/.local/share/opencode/log/`.
- CPU: Linux x86-64 needs SSE4.2/popcnt/AVX/AVX2 or the linux-arm64 build (documented SIGILL mode) — node eligibility criterion.
- Latest release `v2.5.1` (2026-12-09) with linux-arm64/x64/x64-baseline/musl assets + `SHA256SUMS` (GitHub Releases API, verified at finalization; repo `anomalyco/opencode`, MIT, not archived, default branch `dev`).
- API: **Experimental** HttpApi, 215 operations/617 schemas (OpenAPI 3.1) — pin + smoke-test; experimental routes re-validated per upgrade.
- Android: **exact installed app build/version UNVERIFIED** — compatibility is pending on-device tests AN-01…AN-06. No claim is made beyond documented behaviour. Earlier "5-minute pairing expiry" is withdrawn as unverified (official CLI help: one-time links).

## 7. Model comparison (Models A–E)

| Criterion | A: Primary + indep. services | B: + Cold standby | C: Distributed workers | D: Provider-neutral orchestration | E: Hybrid (selected) |
|---|---|---|---|---|---|
| Cost (strict $0) | $0 if node qualified | $0 if 2nd node qualified | $0 only with qualified worker nodes | $0 coordination possible | $0; components gated per qualified node |
| Complexity | Low | Medium | High | High | Medium (staged) |
| Reliability | Single point: node+provider | Survives one node/provider loss (best-effort) | Survives worker loss; primary still SPOF for sessions | Depends on pool depth | Best achievable at $0 |
| Consistency | Strong (single writer) | Strong via snapshot+lease protocol | Strong *only* with fencing discipline | Risk of split-brain if rushed | Strong by construction (§7 of Doc 1) |
| Security | Smallest surface | +1 node to secure | More nodes/credentials | Adapter/API surface | Staged exposure |
| Failover | Manual restore | Snapshot-restore promote | Task re-lease | Relocation | B-protocol promote |
| Recovery time | Restore-bound (slow) | Restore+promote (target <1 h, unproven) | Task-level fast; session-level = B | Varies | Session = B; task = C |
| Free-tier fit | Needs 1 qualified node — **none verified yet** | Needs 2 independent nodes | Needs N nodes | Needs pool | Honest: A/B when nodes exist; C/D staged |

**Selection rationale:** Model E. It is the only model that (a) does not pretend unqualified providers are a pool, (b) keeps single-writer integrity, and (c) gains C/D benefits exactly when — and only when — qualified capacity exists. "Multiple configured providers" without qualified nodes would be theatre; this design refuses that.

## 8. Rejected options register

- AWS/Azure/GCP free tiers as permanent nodes — trial credit / card-gated / subscale (above).
- Fly.io, any pay-as-you-go PaaS — card + billing risk.
- Northflank Sandbox under strict no-card — explicit payment-method requirement (revisit only on rule change).
- Render/Railway free web services as the OpenCode node — sleep + ephemeral constraints (helpers only, experimental).
- Deno Deploy — edge-only + announced sunset April 2027.
- GitHub as backup store for private snapshots, GitHub Actions as hosting — wrong tool category.
- File-sync replication of live SQLite — corruption risk (rejected outright, all models).
- Autonomous orchestrator adoption — complexity/attack-surface/cost mismatch vs minimal coordinator.
- Public :4096 exposure under any "validated security design" rationale — rejected; ingress+auth only.

## 9. Unverified claims and required practical tests

| # | Unverified claim | Practical test (Document 3) |
|---|---|---|
| U1 | Official Android app (exact installed build) pairs & works vs remote pinned server via OpenTunnel | T1/T2 on-device staging |
| U2 | Cloudflare Tunnel path works with the Android app | T2 variant; drop if fails |
| U3 | Sponsored/community node terms permit OpenCode workload, no card, exit rights | G2 application review; paperwork before any workload |
| U4 | B2 account can be held ≤10 GB without payment method | G2 account-terms check; else drop B2 |
| U5 | R2/D1 free allowances at account creation match published pages | G2 re-check + quota probes |
| U6 | Restore/promote RTO target (<1 h) achievable on standby hardware class | T12–T14 restore drills |
| U7 | Railway/Render/Koyeb helper suitability | Only if a helper is ever needed; default: unused |
| U8 | Turso/Supabase/Neon ledger behaviour under our write patterns | Only if D1 proves insufficient; load test in staging |

## 10. Final provider selection

- **Compute (OpenCode node): NO QUALIFIED COMPUTE PROVIDER AVAILABLE** under strict rules as of 2026-12-15 (formal verdict: `PROVIDER_QUALIFICATION_MATRIX.md` §1, ADR-016) — blocked on a CONDITIONALLY QUALIFIED sponsored/community/donated node (or an explicit user rule change enabling a comparator such as OCI/Northflank with billing guardrails). University/nonprofit programmes were surveyed at finalization and are eligibility-blocked on current facts (Qualification Matrix §5). Cold standby: second independent node, same conditions.
- **Coordination:** Cloudflare Workers Free (stateless helpers) + D1 Free ledger (Turso/Supabase/Neon as documented alternatives).
- **Storage:** R2 encrypted snapshots (#1); B2 ≤10 GB second copy iff G2 passes; local copy for transfer.
- **Ingress:** OpenTunnel (hosting form decided per Doc 11 §4 — hosted vendor relay with terms verified at G2, or self-hosted on a qualified failure-independent host + MySQL-compatible DB); Cloudflare Tunnel alternative (AN-02-gated).
- **Mesh:** Tailscale Personal *or* NetBird Free (choose one at implementation).
- **Monitoring:** UptimeRobot Free + ledger probes + Actions restore-tests.
- **CI:** GitHub Actions.

*Research completed 2026-12-15. Implementation and deployment have NOT started. No provider account was created for this research.*
