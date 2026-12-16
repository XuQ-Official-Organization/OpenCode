# Top 50 External Services for a Customized 24/7 OpenCode App Server — 2026 Research Register

**Workstream:** Session 1 — Permanent 24/7 Customized OpenCode App Server  
**Research snapshot supplied:** 16 December 2026  
**Repository branch:** `feat/remote-coordinator`  
**Status:** Research inventory; NOT a verified provider qualification or deployment approval  
**Policy:** Zero mandatory cost; prefer ordinary free signup without payment card; no paid trial, surprise charge, billing activation, or required upgrade. No service is assumed to be always-on, persistent, independent, or production-safe until verified against current first-party terms and an actual integration test.

> **Evidence warning.** This document captures the complete 50-service candidate list, specifications, rankings, caveats, exclusions, playbooks, and source URLs supplied for the project. The supplied numerical quotas, card requirements, dates, service status, compatibility claims, and rankings are not independently verified merely by being recorded here. Provider plans change frequently. Treat all provider-specific figures below as **unverified research leads** until checked against current official pricing/docs and recorded with a check date, source excerpt, region, account eligibility, and test evidence. Several claims are internally inconsistent or technically over-broad; explicit cautions are included. No provider is approved for production by this document.

## 1. Executive summary and decision rules

A single free external service is unlikely to provide the complete compute, UI, networking, persistent storage, database, and recovery stack without restrictions. The candidate strategy is therefore multi-provider and capability-based:

- **Compute:** one or more qualified Linux runtimes capable of running the actual supported OpenCode server process.
- **Public ingress:** HTTPS reverse proxy or tunnel with correct HTTP streaming/SSE and WebSocket upgrade behavior.
- **Web UI:** static or edge-hosted UI, independent of compute availability.
- **Durable state:** persistent filesystem or a deliberately designed external persistence/backup layer. Do not assume a general-purpose database can transparently replace OpenCode's local SQLite database.
- **Coordination:** provider registry, health and quota evidence, scheduling, failure-domain awareness, durable lease/fencing, backup/restore, and auditable failover.
- **Resilience:** redundant independent providers, recovery checkpoints, quota-aware scheduling, standby qualification, and tested recovery. Redundancy is not established by merely registering multiple provider accounts.

### Fast candidate shortlist from the supplied research (not final approval)

| Need | Candidates to investigate first | Important qualification |
|---|---|---|
| Card-free, request-awakened container | Render (#1), Railway (#2) | Supplied report claims sleep/ephemeral limits; verify current card policy, monthly quota, persistence, wake behavior, SSE and WebSockets. |
| True always-on Linux VM | Oracle Cloud Always Free (#12), Google Cloud e2-micro (#13) | Both are reported to require payment-card/billing verification; therefore they do not meet the no-card preference. Oracle has already been rejected by the project owner due to card requirement. |
| Edge API/auth proxy | Cloudflare Workers (#39) | Edge runtime is not a Linux daemon host; CPU/runtime and request constraints apply. |
| Static web UI | Cloudflare Pages (#40), Vercel (#42), Netlify (#43), GitHub Pages (#46), Firebase Hosting (#47) | Hosting the UI does not keep the OpenCode backend alive. |
| Tunnel/remote access | Cloudflare Tunnel (#28), Tailscale Funnel (#29), Pinggy (#30), zrok (#32) | A tunnel only exposes a reachable origin; it does not host or keep that origin running. |
| Agent task sandboxes | E2B (#17), Modal (#18), Codespaces (#20), Vercel Sandbox (#21), Runtime (#22), InstaBox (#23) | Usually bounded/ephemeral task compute, not a permanent OpenCode daemon. |
| Database/cache/automation | Supabase (#49), Upstash Redis (#50), Cloudflare D1 (#41), Val Town (#48) | Auxiliary services only; do not misclassify as durable OpenCode runtime or filesystem storage. |

### Mandatory acceptance rules

1. **No card gate:** mark `CARD_FREE_CONFIRMED` only after current official signup/pricing evidence and a successful account-level signup path without card or billing activation. If the provider asks for a card, mark `CARD_REQUIRED` or `UNKNOWN`; do not bypass controls.
2. **Real runtime:** execute the project's pinned OpenCode build and verify its actual runtime requirements. Do not rely on generic claims such as “512 MB minimum”.
3. **Protocol compatibility:** test normal HTTP, long-lived SSE, reconnect/resume behavior, WebSocket upgrade, terminal I/O, auth header forwarding, timeouts, request body limits, and proxy buffering.
4. **Persistence:** verify durable writes across sleep, restart, redeploy, reschedule, host loss, and region migration. A volume quota is not enough; verify actual mount semantics, backup, and restore.
5. **Provider type:** classify each candidate as Linux compute, container PaaS, serverless function, database, object storage, CI runner, tunnel, frontend host, or automation. Do not schedule a daemon on a service that cannot host it.
6. **Quota:** unknown quota is not unlimited. Health recovery must not reset quota state. Track quota evidence separately from liveness and circuit state.
7. **Failure domains:** account, organization, region, host, network, storage, control plane, and upstream dependency independence must be evidenced. Missing data means `UNKNOWN`, not independent.
8. **Security:** never expose `opencode serve` publicly without strong authentication and an authenticated gateway. Never put provider credentials or AI API keys in browser code, public repositories, logs, or user-visible output.
9. **Commercial terms:** verify personal/non-commercial restrictions, acceptable-use policy, inactivity deletion, data residency, privacy, and whether free service may be reclaimed.
10. **Production readiness:** no candidate becomes production-eligible until it passes qualification, integration, security, restore, and operational tests.

## 2. OpenCode server technical requirements

OpenCode uses a client/server model. A headless server process (commonly `opencode serve`) or combined web/API mode (commonly `opencode web`) serves clients such as mobile, desktop, TUI, or a custom web frontend. Confirm command names, flags, environment variables, and supported behavior against the exact OpenCode version pinned by this repository; upstream documentation can change.

### 2.1 Runtime, memory, and storage

The supplied research states Linux/macOS/WSL2 support, Node.js 20+/24, Bun, or Docker/OCI, a 512 MB RAM and 100 MB storage baseline, and 8–16 GB RAM as a community recommendation for many concurrent heavy sessions. These figures are **not a universal production sizing guarantee**. Actual requirements depend on the OpenCode version, language servers, repository size, concurrent sessions, tools, indexing, subprocesses, and whether model inference runs locally or remotely.

Qualification must measure:
- peak and sustained RSS, CPU, process count, file descriptors, and disk I/O;
- memory headroom under concurrent sessions and repository indexing;
- binary/cache/repository growth and writable directory requirements;
- process supervision, restart policy, graceful shutdown, and signal handling;
- architecture compatibility (amd64/arm64) and native dependency availability.

### 2.2 HTTP, SSE, and WebSockets

Any public ingress or reverse proxy must preserve:
- ordinary HTTP methods, status codes, streaming bodies, and request headers;
- Server-Sent Events (SSE), including long-lived connections, flush behavior, idle timeout, buffering, and reconnect;
- WebSocket upgrade and bidirectional frames for terminal or interactive features;
- correct forwarded host/proto information and bounded request body handling.

Test the actual mobile app path through the full proxy/tunnel chain. A browser landing page loading successfully does not prove SSE or WebSocket compatibility.

### 2.3 Authentication and CORS

The supplied notes mention `OPENCODE_SERVER_USERNAME` and `OPENCODE_SERVER_PASSWORD`, plus `--cors` or `server.cors`. Treat these names and flags as version-specific until confirmed in the pinned OpenCode documentation/source.

Requirements:
- keep the server bound to a private interface/network where possible;
- require strong server authentication and an independently authenticated gateway;
- preserve the Authorization header end-to-end;
- configure a strict allowlist of frontend origins; do not use wildcard CORS with credentials;
- protect against CSRF, replay, brute force, request smuggling, and credential leakage;
- redact secrets from logs, errors, telemetry, and crash reports;
- never place API keys or server passwords in static frontend assets.

### 2.4 Database and durable state

The supplied research identifies a default SQLite database path near `~/.local/share/opencode/opencode.db` and says `OPENCODE_DB` may relocate it. Confirm the exact path and override semantics for the pinned release.

**Critical distinction:** Cloudflare D1, Supabase Postgres, and Upstash Redis are not automatically interchangeable with OpenCode's local SQLite database. They may support metadata, auth, indexes, caches, event records, or encrypted backup archives only through an explicit, tested adapter. Do not write directly into the live SQLite database from multiple nodes unless the database design and locking/replication model explicitly supports it.

A valid persistence design must define:
- one authoritative writer or a proven multi-writer database model;
- durable volume or transactional backup/checkpoint strategy;
- consistent snapshot boundary and writer epoch;
- encryption at rest and in transit;
- integrity hash and authenticated encryption;
- destination durability confirmation and read-back verification;
- restore drills and recovery point/recovery time objectives;
- retention, deletion, and data export behavior.

## 3. Category 1 — Container and App PaaS (Ranks 1–11)

These platforms may run a container or application without user-managed VM administration. The key questions are sleep behavior, persistent disk, resource limits, streaming, background-process policy, and card/billing requirements.

| Rank | Service | Supplied free-tier claim (late 2026; unverified) | Sleep / expiry claim | Card claim | OpenCode fit and cautions |
|---:|---|---|---|---|---|
| 1 | Render | 750 instance-hours/month; 512 MB RAM; 0.1 CPU; 5 GB/month bandwidth; one free Postgres (1 GB, 30-day expiry) | Spins down after 15 min idle; ~1 min wake; filesystem wiped on restart | No, according to supplied report; conflicting blog claim says card for compute | High for wake-on-demand Docker/Node. Verify bandwidth change, sleep, disk, SSE/WS, and current account signup. |
| 2 | Railway | $5 one-time 30-day trial; then claimed $5/month usage credit; one project, up to three services, 1 vCPU/0.5 GB RAM each, 0.5 GB volume, 10 GB bucket | Trial allegedly does not sleep; free service sleeps after 5–10 min without outbound traffic and stops when credit is exhausted | No, according to supplied report | High developer experience; volume could hold DB only if its lifecycle and quota are verified. Trial credit is not a perpetual free resource. |
| 3 | Zeabur | $0 Free plan; one free service, per supplied third-party blog; Git/template/container deploy | Auto-sleep when idle | No | Moderate–high candidate; published CPU/RAM limits unclear in supplied notes. |
| 4 | Google Cloud Run | Always Free per billing account: 180k vCPU-s, 360k GiB-s, 2M requests/month; 1 GiB North America egress; 0.5 GB Artifact Registry | Scale-to-zero; max 60 min per HTTP request (supplied claim) | Yes; billing account required | High for stateless/request-driven containers; billing and egress exposure make it unsuitable for strict no-card/no-billing policy. |
| 5 | Azure Container Apps | Monthly free grant: 180k vCPU-s, 360k GiB-s, 2M requests/month plus $200 credit for 30 days | Scale-to-zero | Yes, plus phone and claimed $1 hold | High container flexibility, but card/billing verification conflicts with preference. |
| 6 | Fly.io (Machines & Sprites) | Supplied claim: $1 credit for 7 days without card, then $5/month credit with card; up to three Machines, 512 MB shared instance ~$3.69/month, 5 GB volumes, one Developer Postgres | Configurable; Sprites microVMs claimed to have no execution-time limit | No for trial; yes for recurring allowance | Very high only if billing/card is accepted; not a strict card-free permanent option based on supplied notes. |
| 7 | Northflank | Sandbox: two free services, one DB, two cron jobs; up to $20/month resources and one BYOC cluster claim from third-party guide | Supplied note says not production | Conflicting: some docs reportedly require card; other guide says no card | Moderate; verify card gate, resource grant, and production restrictions. |
| 8 | Leapcell | Hobby $0/month; 20 projects (up to 3 vCPU each), 100k invocations, 3 GB-hours/month, one free Postgres | Scale-to-zero; <250 ms cold start; 900-second max duration | No card wall stated in supplied snapshot | Moderate for stateless endpoints; 15-minute request duration is not a permanent daemon. |
| 9 | Koyeb | One free web instance/org (512 MB RAM, 0.1 vCPU, 2 GB SSD; Frankfurt/Washington); 5 compute-hours Postgres; no volumes | Scale-to-zero after 1 hour idle; wakes in seconds | Yes, claimed $29 hold and Pro default | Low–moderate until current card policy is checked; no volume is a persistence concern. |
| 10 | IBM Code Engine | Published monthly free grant for apps, jobs, functions, and container builds; exact quota not captured | Scale-to-zero container model | Standard cloud billing account | Moderate serverless container candidate; quota and billing requirements unknown. |
| 11 | Scaleway Serverless Containers | Scale-to-zero containers billed for active compute duration; EU provider | Scale-to-zero | Standard cloud signup; exact card policy unknown | Moderate OCI/Docker compatibility; verify region latency, billing, and streaming limits. |

**Category 1 interpretation:** Render (#1) and Railway (#2) were proposed as the fastest card-free wake-on-demand candidates. The supplied report says Render's bandwidth fell from 100 GB to 5 GB/month on 23 April 2026 and its local filesystem is wiped on restart; it says Railway has a 0.5 GB persistent volume but usage credit may be exhausted. These are leads, not confirmed current terms. Neither should be called a permanent 24/7 compute host without verified uptime, quota, persistence, and cost evidence.

## 4. Category 2 — Always-Free Cloud VMs and Shell VPS (Ranks 12–16)

VMs can provide a genuine continuously running Linux process and persistent filesystem, but free-forever eligibility, card checks, capacity, reclamation, and account billing are critical.

| Rank | Service | Supplied free-tier claim (late 2026; unverified) | Sleep / expiry claim | Card claim | OpenCode fit and cautions |
|---:|---|---|---|---|---|
| 12 | Oracle Cloud Always Free | Ampere A1: 2 OCPUs + 12 GB RAM total (claimed halved 15 Jun 2026); up to two AMD micro VMs (1/8 OCPU, 1 GB RAM); 200 GB disk; 10 TB egress/month | True 24/7; instances below 20% CPU/network/memory for 7 days may be reclaimed (supplied claim) | Yes plus phone; prepaid/virtual cards reportedly rejected | Highest technical fit if qualified, but **already rejected by project owner due to card requirement**. Do not make it the default or ask the user to retry. Arm capacity can be unavailable. |
| 13 | Google Cloud e2-micro | One non-preemptible e2-micro/month; 30 GB-month persistent disk; 1 GB North America egress; listed US regions only | True 24/7, according to supplied report | Yes; billing account required | High VM fit but not compliant with strict no-card preference. |
| 14 | AWS Free Tier (EC2 / Free Plan) | $100 plus up to $100 credits; 30+ always-free services within limits | New Free plan reportedly ends after 6 months or when credits run out | Mixed/conflicting claims | Moderate short-term learning window; not a proven forever-free VM. |
| 15 | Azure Free Account (VMs) | $200 credit for 30 days, 12-month free VMs, 65+ always-free services | Free VM grant limited to 12 months | Yes plus phone and claimed $1 hold | Moderate temporary VM option; not forever-free and card-gated. |
| 16 | serv00 | 3 GB SSD, unlimited data transfer, up to 100 websites and 16 DBs, SSH for small bots, no ads | Free non-profit shared shell, described as always-on | No card requirement stated | Moderate shared-shell candidate; no Docker claim. Test supported architecture, process policy, memory, ports, and OpenCode dependencies before considering. |

**Category 2 interpretation:** Oracle and Google are technically attractive but fail the user's no-card preference as described. Oracle must remain excluded unless the user explicitly revises that constraint. serv00 is worth a read-only policy and compatibility investigation, not an assumption of full Linux VM capability. The supplied Oracle 20% utilization/reclamation rule must be checked against current official terms; do not design artificial CPU load to evade provider reclamation.

## 5. Category 3 — AI Agent Sandboxes and Cloud Dev Environments (Ranks 17–27)

These services can provide isolated, short-lived compute for task execution, build/test jobs, or burst workloads. They are generally not substitutes for a permanent daemon.

| Rank | Service | Supplied free-tier claim (late 2026; unverified) | Sleep / session claim | Card claim | OpenCode fit and cautions |
|---:|---|---|---|---|---|
| 17 | E2B | Hobby $100 one-time credit; Firecracker microVMs; Linux-compatible runtime | 5-min default timeout, adjustable; 1-hour max continuous run on Hobby; paused sandboxes retained | No card wall stated | Strong native sandbox candidate. Supplied report says Critique Coding Agent API uses persistent multi-turn OpenCode sessions; verify exact limits and lifecycle. |
| 18 | Modal | Starter $30/month recurring credits; 3 seats, up to 250 containers, 10 GPU concurrency; gVisor | Serverless; 5-min default lifetime, up to 24-hour max timeout | Not stated | High burst-task candidate if credits are recurring and terms fit; not a permanent free daemon without further proof. |
| 19 | Daytona | $200 free compute credit; Docker/OCI containers or Linux VMs | Idle containers stop after 15 min; disk billed while stopped | Wallet top-up ($500) reportedly required for open internet | Moderate; network restrictions are material. Supplied notes say public repo archived Oct 2026—must verify official repository status before use. |
| 20 | GitHub Codespaces | Personal Free: 120 core-hours/month (60 hours on 2-core) plus 15 GB-month storage (supplied claim) | 30-min default idle timeout (up to 240 min); hard stop after 12 hours active | No if $0 spend limit configured | High for interactive development and testing; limited monthly hours, not a persistent production server. |
| 21 | Vercel Sandbox | Free on Hobby; Firecracker microVMs; custom OCI images | Max 45 min/session on Hobby | No, according to supplied report | Moderate for short coding tasks; unsuitable as a permanent daemon. |
| 22 | Runtime | 100 free hours; Firecracker microVMs; Linux-compatible runtime | No maximum time limit claimed; auto-pauses idle | Not stated | High candidate for bounded burst tasks; validate actual product identity, quotas, and persistence. |
| 23 | InstaBox | 4 vCPU, 8 GiB RAM, 20 GiB disk, 5 snapshots, 100 GiB egress/month | Pauses after 30 min idle; 120-min run cap, allegedly grows to 480 min with usage | Not stated | High hardware for active sessions; session limits make it a burst worker, not always-on compute. |
| 24 | Lightning AI | Up to 30 starting credits, 50 GB persistent storage, 2 seats, up to 2 GPUs | One Studio can run 24/7 but must restart every 4 hours (supplied claim) | No, according to supplied report | Moderate–high for interactive workloads; verify restart policy, credit expiration, and no-card signup. |
| 25 | Freestyle | Free tier; full Linux KVM VMs | Configurable execution time claimed | Not stated | Moderate pending official plan details, runtime policy, and persistence verification. |
| 26 | Upstash Box | Free with 5 CPU-hours/month; Node.js, Python, Go, Ruby, Rust containers | No max time limit claimed; pauses idle | No card wall stated | Moderate background-agent candidate; 5 CPU-hours/month is a small burst allowance, not 24/7 compute. |
| 27 | CodeSandbox | Free tier; Firecracker microVMs; JS/TS/frameworks and SDK | Configurable, exact limits not supplied | Not stated | Moderate web-project/sandbox candidate; verify whether it can run the required long-lived process and its current plan. |

## 6. Category 4 — Free Tunnels and Remote Control Relays (Ranks 28–38)

Tunnels expose an origin through an encrypted endpoint. They do not create compute, keep a sleeping origin alive, provide durable storage, or guarantee that the local phone remains online. Any local Termux origin is unavailable when the phone sleeps, loses connectivity, reboots, or the Termux process is killed.

| Rank | Service | Supplied free-tier claim (late 2026; unverified) | Timeout / access claim | Signup claim | OpenCode fit and cautions |
|---:|---|---|---|---|---|
| 28 | Cloudflare Tunnel (`cloudflared`) | Unlimited bandwidth; up to 1,000 tunnels and 50,000 routes; 100 MB request body cap (supplied claims) | Quick tunnels disposable/no account; named tunnels persistent | Optional for quick; account for named | Highest tunnel candidate. Tunnel forwards traffic to an origin; it is not a 24/7 host. Verify streaming, WS, limits, and current terms. |
| 29 | Tailscale Funnel | Personal free plan up to 6 users; automatic HTTPS (`ts.net`) | Persistent Funnel claim; device IP hidden from public internet | Tailscale account | High remote access candidate; verify plan limits, Funnel availability, and actual OpenCode protocol behavior. |
| 30 | Pinggy | Unlimited bandwidth; HTTP(S), TCP, TLS, UDP and one remote terminal (supplied claim) | 60-minute free tunnels; browser screening page; API/curl direct | No signup/install claimed; SSH command | High quick test candidate; rotating/session constraints and screening interstitial may affect mobile clients. |
| 31 | ngrok | 1 GB transfer and 20,000 HTTP/S requests/month; one stable free dev domain | HTTP/S interstitial warning page | Account and token | Moderate fallback; interstitial can break API clients and 1 GB may be insufficient for streaming. |
| 32 | zrok | 5 GB/day managed data transfer or self-hosted | Keeps running claim | Signup for managed | Moderate; distinguish managed free quota from self-hosted infrastructure cost. |
| 33 | LocalXpose | Two concurrent HTTP(S) tunnels | Keeps running claim | Account/client | Moderate fallback; verify current limits and protocol handling. |
| 34 | Localtunnel | Free open-source npm package | Best-effort relay, described as persistent | No | Moderate development/testing fallback; not a production reliability guarantee. |
| 35 | localhost.run | Free SSH tunnel; rotating domain; speed-limited | Domain rotates per session | No; SSH only | Low–moderate emergency test option; reconnect and domain changes complicate mobile config. |
| 36 | OpenTunnel / `opencode pair --remote` | Supplied note describes native remote pairing in supported OpenCode builds | Pairing link expires after 5 min; session lasts 30 days (supplied claim) | No extra account | High only after confirming this exact feature/command exists in the pinned official OpenCode version. Do not assume feature availability from a third-party description. |
| 37 | KKCode QR Tunnel (`@kkcode-app/agent`) | `npx -y @kkcode-app/agent@latest` allegedly starts `opencode serve`, outbound tunnel, and QR | Temporary disposable quick-tunnel URLs | No extra account claimed | High convenience candidate; third-party package requires supply-chain, permissions, source, and endpoint security review before execution. |
| 38 | Telegram Bot API + `opencode-telegram-bot` | Free Telegram bot token via @BotFather; `npx @grinev/opencode-telegram-bot` | Polling continues while local OpenCode server is online | Telegram account/bot setup | High for chat-based control, not equivalent to the official OpenCode mobile app/API. Local origin still must stay online. Review bot permissions and command authorization. |

## 7. Category 5 — Serverless Edge Proxies, Web UI Hosts, Automation, and Databases (Ranks 39–50)

These services can keep an edge API, static UI, automation endpoint, or database reachable. They do not automatically host a Linux OpenCode daemon.

| Rank | Service | Supplied free-tier claim (late 2026; unverified) | Sleep / cap claim | Card claim | Role and cautions |
|---:|---|---|---|---|---|
| 39 | Cloudflare Workers | 100,000 requests/day (other supplied snapshot says 3M/month and 8.3 CPU-hours/month), 10 ms CPU/request, 100 Workers, 3,000 build minutes/month | Does not sleep; no separate egress charges claimed | No | API proxy/auth/rate-limit gateway. Not Linux compute; verify plan and CPU limits. |
| 40 | Cloudflare Pages | Unlimited sites, requests, bandwidth; 500 builds/month; 20k files; 25 MiB max/file | Does not sleep | No | Static custom web UI host. UI availability does not imply backend availability. |
| 41 | Cloudflare D1 | Up to 5 GB SQLite database included on Workers Free (supplied claim) | Accessible through Workers | No | Structured metadata/config/auth/archive layer. Not a transparent mounted replacement for `opencode.db`; design explicit sync/backup adapter. |
| 42 | Vercel Hobby | 100 GB transfer, 1M edge requests, 1M invocations, 4 hours Active CPU/month, 50 domains/project, 4.5 MB payload cap | Does not sleep; supplied note says non-commercial/personal Git only and 3 production deploys retained | No | Frontend and light proxy functions; verify commercial terms and API/runtime limits. |
| 43 | Netlify | 300 credits/month hard cap; 20 credits/GB bandwidth and 15 credits/production deploy | Does not sleep; pauses at zero credits | No | Frontend/functions; hard cap can interrupt service. |
| 44 | AWS Amplify Hosting/SSR | Basic tier: 1M requests/month, 5 CPU-hours/month, 100 GB egress/month | Does not sleep within limits | Standard AWS account | SSR UI host; billing account and quota exposure need verification. |
| 45 | Azure Static Web Apps | 100 GB bandwidth/month, 0.5 GB storage, 0.25 GB max/app, 2 custom domains, managed Azure Functions | Does not sleep | Standard Azure account | Static UI plus serverless glue; confirm account/card requirements and function limits. |
| 46 | GitHub Pages | 1 GB site size, 100 GB/month soft bandwidth, 10 builds/hour | Does not sleep; supplied note says public repos and non-commercial only | No | Static client only. Never place API keys or server credentials in browser assets. |
| 47 | Firebase Hosting | 10 GB storage, 360 MB/day transfer (~10 GB/month), free SSL | Does not sleep | No, according to supplied report | Static UI/CDN; verify current quota and account eligibility. |
| 48 | Val Town | 100,000 runs/day, 15-min cron interval, 1-min runtime/run, 3-day logs, MCP integration | Serverless/on-demand/cron | No card wall stated | Webhook/automation glue and notifications; not a keep-alive mechanism for an external sleeping host. |
| 49 | Supabase | Two active projects, 500 MB DB/project, 5 GB egress, 1 GB file storage (supplied Oct 2026 snapshot) | Available within free quotas; pause policy not captured | No requirement stated in supplied check | Auth/Postgres/archive layer; verify inactivity pause, backup, quotas, and data residency. |
| 50 | Upstash Redis | One Redis DB, 250 MB data, 500k commands/month, 10 GB bandwidth/month (supplied Nov 2026 snapshot) | Serverless/available within quota | No | Cache, rate limiting, ephemeral coordination; not durable session database or object storage. |

## 8. Platforms reported as unsuitable, too small, closed, or otherwise not preferred

The following statuses are copied from the supplied research and need current first-party confirmation before being treated as definitive.

| Platform | Supplied 2026 status/limitation | Why excluded from the initial Top 50 |
|---|---|---|
| SnapDeploy | 4 containers, 100 hours/month, 512 MB RAM, no card; reportedly blocks WebSockets and API/script wake | Potential incompatibility with OpenCode terminal and API wake behavior. Re-test only if official docs and a live trial contradict this. |
| Back4App Containers | One free container, 256 MB RAM, 60-minute lifetime per deploy | Reported memory below the supplied 512 MB baseline and short lifetime. |
| alwaysdata Free | 1/4 CPU, 256 MB RAM, 1 GB SSD | Reported memory below baseline; verify current plan. |
| Replit | Free mode allegedly max 60 projects/30 chat hours; deployments on Core ($20/month) | No persistent free external server hosting according to supplied report. |
| Heroku | Free tier removed Nov 2022; Eco $5/month (sleeps), Basic $7/month | No free backend tier according to supplied report. |
| Hugging Face Spaces | Docker/Gradio Spaces reportedly moved to PRO ($9/month) in July 2026; static and two ZeroGPU Gradio Spaces remain free | Reported paid Docker hosting; verify official plan. |
| Deno Deploy | Reported shutdown in April 2027 after Cloudflare acquisition | Sunset risk; do not start a long-lived dependency without an official current roadmap. |
| Ona Cloud (formerly Gitpod) | Hosted Ona Cloud reportedly shut down Oct 31, 2026; enterprise self-hosted runners remain | Hosted product reportedly unavailable. |
| Firebase Studio | New workspace creation reportedly disabled from June 22, 2026 | Reported unavailable for new users. |
| Glitch / Cyclic.sh / Deta Space | Reported closures: Cyclic May 2024, Deta Oct 2024, Glitch July 2025 | Reported closed. |
| DigitalOcean App Platform | Free for three static sites only; paid containers from $5/month | No free backend container tier according to supplied report. |
| PythonAnywhere | WSGI apps only, no Docker; expires after one month idle (Jan 2026 claim) | Reported unsuitable for long-running OpenCode process. |
| Google Cloud Shell / Kaggle / Deepnote / Streamlit / StackBlitz | Ephemeral shell/notebook sessions, Python UI, or browser WebContainers | Not a persistent daemon host under the supplied descriptions. |
| Coolify / Dokploy | Free open-source self-hosted PaaS software | Software only; requires a separate VM/server and its operating cost. |

Additional services named but not included due to insufficient verified $0 limits: **Upsun** (reported official OpenCode tutorial using `nodejs:24` and persistent SQLite mount), **Sevalla**, and **ClawRun**. Keep these in the discovery queue, not the qualified provider pool.

## 9. Practical integration playbooks from the supplied research

These are architecture sketches, not instructions to create accounts, activate resources, inject secrets, or deploy. All external writes and resource provisioning remain subject to the project's approval gates.

### Playbook A — No credit card: always-available UI + wake-on-demand backend

1. Investigate Render (#1) and Railway (#2) as request-awakened compute candidates. Deploy only after current terms, card requirements, quota, idle behavior, and protocol support are verified.
2. Package the pinned OpenCode server in a reproducible Docker image. Bind to the provider-assigned port (for example, `$PORT`) only where required by that platform.
3. Store secrets only in the provider's protected secret manager after explicit approval. Never hardcode `OPENCODE_SERVER_PASSWORD` or LLM provider keys in Git or the frontend.
4. If a persistent volume is offered, test mount semantics and crash/redeploy persistence before pointing `OPENCODE_DB` at it.
5. Host the custom UI on Cloudflare Pages (#40) or another qualified static host. Use a Worker (#39) as an authenticated gateway only after its request, CPU, streaming, and security limits are verified.
6. Use D1 (#41), Supabase (#49), or Redis (#50) only for explicitly defined auxiliary roles. They are not automatically a replacement for the OpenCode SQLite database.
7. Result expected: the UI and gateway may remain available while compute sleeps; the first request may incur cold-start delay. Do not describe this as an always-running 24/7 OpenCode daemon.

### Playbook B — Card verification accepted: dedicated Linux VM

1. Oracle (#12) or Google e2-micro (#13) were proposed as always-on VM candidates in the supplied research. Oracle is currently excluded by the owner's no-card preference and prior rejection. Google also reportedly requires billing/card verification.
2. If the owner explicitly revises the card constraint and approves a specific provider, qualify the VM region, architecture, CPU/RAM, persistent disk, reclamation rules, free quota, and billing alerts before provisioning.
3. Use a supported Ubuntu LTS image, pinned OpenCode build, process supervisor, firewall, and least-privilege service account.
4. Configure server auth and durable database directory. Never expose an unauthenticated OpenCode endpoint.
5. Add Cloudflare Tunnel (#28) or Tailscale Funnel (#29) only after protocol, authentication, and ingress policy tests.
6. Verify restore from an encrypted backup before considering the VM a production candidate.

### Playbook C — Hybrid Termux/local node + cloud control

1. A local Termux or spare home device may run `opencode serve` while it is powered, connected, and the process remains alive.
2. A tunnel such as Cloudflare Tunnel (#28) can provide remote ingress to that origin. It does not keep the phone alive or make the local process available when the device disconnects.
3. E2B (#17), Modal (#18), or other qualified sandboxes may execute bounded burst tasks. They are not assumed to be permanent primary compute.
4. Telegram (#38) can provide a chat-based control interface if the bot implementation is reviewed and the origin is reachable. It is not a replacement for the official OpenCode mobile app.
5. This is a development/fallback topology, not the target permanent Session 1 architecture because it depends on a local device.

## 10. Provider qualification and evidence workflow

Every candidate must have a record with these fields before it enters scheduling or failover:

| Field | Required evidence |
|---|---|
| Identity | Official product name, vendor, canonical docs/pricing URLs, product category |
| Free eligibility | Current date-stamped first-party pricing terms; account/region eligibility; trial vs recurring vs permanent grant |
| Card/billing | Signup flow evidence; card, phone, billing account, preauthorization, paid trial, upgrade, and spend-limit requirements |
| Compute capability | OS/runtime, architecture, CPU, RAM, process/background policy, ports, max duration, concurrency |
| Network | Inbound/outbound access, public endpoint, TLS, HTTP streaming, SSE, WebSocket, idle/request timeout, body limits |
| Persistence | Disk/volume type, size, lifecycle, mount, backup, snapshot, durability, data deletion and inactivity policy |
| Quotas | Compute, request, bandwidth, storage, build, egress, API limits, reset window, overage behavior |
| Reliability | Sleep, wake, cold start, region/host availability, reclamation, incident history, status page |
| Failure domain | Account, org, region, host, network, storage, control plane, upstream dependencies |
| Security/privacy | IAM, secret storage, encryption, data location, logs, retention, terms, acceptable use |
| Cost risk | What happens at quota exhaustion; auto-upgrade, auto-charge, suspension, deletion, and billing settings |
| Test evidence | Reproducible test IDs/logs for runtime, SSE, WS, auth, persistence, restart, backup, restore |
| Decision | `UNASSESSED`, `RESEARCHED`, `L1_CANDIDATE`, `L2_SANDBOX_TESTED`, `L3_INTEGRATION_TESTED`, `L4_STAGING_VERIFIED`, `L5_PRODUCTION_VERIFIED`, or `REJECTED` |

### Required test suite per compute provider

- Install and run the exact pinned OpenCode release on the advertised architecture.
- Run process for the maximum allowed duration and record idle behavior.
- Verify HTTP, SSE streaming over realistic long duration, SSE reconnect, WebSocket upgrade, terminal input/output, and auth header preservation.
- Test frontend-origin CORS and credential behavior.
- Restart, sleep/wake, redeploy, and host reschedule; inspect database and repository persistence.
- Run backup, corrupt/interrupt a copy, verify integrity checks fail closed, then restore and read back.
- Exhaust a safe test quota or simulate quota exhaustion; verify scheduler stops dispatching before provider limits create unexpected cost.
- Verify process supervision, health checks, alerting, and cleanup of timers/connections.
- Confirm no unexpected charges or auto-upgrades are enabled.
- Record region, timestamp, provider plan, software versions, test logs, and result hashes.

## 11. Architecture implications for the OpenCode multi-provider coordinator

The Top 50 list must be represented as a heterogeneous catalog, not as 50 equivalent compute providers.

### 11.1 Capability classes

- **Persistent Linux compute:** eligible only after verified daemon, storage, networking, and process-lifecycle support.
- **Ephemeral/container compute:** bounded task execution, builds, or burst workers.
- **Serverless/edge:** request handlers, auth, routing, webhooks, and lightweight coordination.
- **Database/cache/object storage:** structured records, ephemeral cache, encrypted archives, and checkpoints.
- **Frontend hosting:** static assets and web UI.
- **Tunnel/relay:** network ingress to an already-running origin.
- **CI/dev environment:** interactive development or bounded build/test execution.
- **Messaging automation:** user notification or constrained command interface.

### 11.2 Scheduler constraints

The scheduler must derive placement from fresh, verified provider evidence. It must never assume daemon support, persistent disk, architecture compatibility, no-sleep behavior, or unlimited quota based on a provider name or category.

Unknown capability means ineligible for workloads that require that capability. A serverless endpoint, database, storage bucket, CI runner, or tunnel must not be selected as an OpenCode Linux daemon host.

### 11.3 Federation and failover constraints

- A standby cannot be promoted solely because its health endpoint responds.
- A promotion requires verified independent failure domains, current quota eligibility, durable checkpoint availability, valid lease, atomic compare-and-swap of writer epoch, and fencing of the previous writer.
- Preserve the old writer identity before updating the active writer record and emit accurate audit events.
- Replication success requires a concrete snapshot/checkpoint identity, consistent writer epoch/version, encryption, integrity, durable destination confirmation, read-back verification, and recovery eligibility.
- A generic `healthy` event must never reset quota state to normal.
- The absence of a durable ledger must fail closed for production writer promotion.
- All provider records must be canonical and validated before registration.

## 12. Security and operational cautions

- Treat third-party packages and tunnel agents (including QR tunnel wrappers and Telegram bots) as supply-chain dependencies. Pin versions, inspect source, scan dependencies, restrict capabilities, and run in isolated accounts.
- Never use a keep-alive ping to violate provider terms, defeat reclamation, or disguise an ineligible workload.
- Never create multiple accounts to evade quotas or identity controls.
- Avoid using a public tunnel as the only security boundary. Enforce authentication, authorization, rate limits, audit logs, and origin restrictions.
- Use separate credentials per provider and environment; do not reuse the OpenCode server password as a provider credential.
- Keep paid fallback paths disabled. The system must stop safely rather than incur a charge when free quota is exhausted.
- Do not activate a new provider, tunnel, DNS record, D1 database, bucket, Worker, VM, or staging resource without the required explicit approval.
- Do not alter protected Cloudflare resources or reuse resources belonging to another project/session.
- No production database migration, production settings change, secret injection/rotation, deployment, or PR merge is authorized by this research document.

## 13. Source register supplied with the research

The URLs below were supplied with the source research. Their inclusion records provenance only; it does not imply that each page was opened, current, authoritative, or independently validated. Prefer first-party pricing, product docs, terms, and changelogs over comparison blogs. Record access date and quoted evidence during future verification.

1. xCloud Host — Best Free Docker Hosting: https://xcloud.host/best-free-docker-hosting/
2. SnapDeploy — State of Free Hosting: https://snapdeploy.dev/state-of-free-hosting
3. OpenVibes — Free VPS Directory: https://openvibes.si/freevps
4. OpenCode Docs — Start Here and Installation: https://getopencode.app/_llms-txt/start-here-and-installation.txt
5. CloudArena — Leapcell Pricing: https://cloudarena.dev/leapcell-pricing/
6. GitHub (deloreyj/opencode-web) — REQUIREMENTS.md: https://github.com/deloreyj/opencode-web/blob/main/REQUIREMENTS.md
7. SnapDeploy Blog — Free Docker Hosting 2026 Platforms Compared: https://snapdeploy.dev/blog/free-docker-hosting-2026-platforms-compared
8. Addo Zhang (Medium) — Remote Control Local OpenCode via Telegram: https://addozhang.medium.com/remote-control-local-opencode-via-telegram-a-practical-guide-to-opencode-telegram-bot-7d661b129bd2
9. OpenCode Docs — Remote Access: https://getopencode.app/docs/remote-access/
10. Pinggy Blog — Best Cloudflare Tunnel Alternatives: https://pinggy.io/blog/best_cloudflare_tunnel_alternatives/
11. Upsun Developer Blog — OpenCode on Upsun: https://developer.upsun.com/posts/ai/opencode-on-upsun
12. OpenCode Docs — Troubleshooting: https://opencode.ai/ja/docs/troubleshooting/
13. Developers Digest — OpenCode Developer Guide 2026: https://www.developersdigest.tech/blog/opencode-developer-guide-2026
14. OpenCode Tutorial — FAQ: https://opencode-tutorial.com/en/faq
15. Reddit (r/opencodeCLI) — Best VPS for OpenCode Minimum RAM: https://www.reddit.com/r/opencodeCLI/comments/1ql3jg2/best-vps-for-opencode-minimum-ram/
16. OpenCode Docs — Reverse Proxy Guide: https://getopencode.app/docs/guides/reverse-proxy/
17. KKCode Docs — Tunnel vs Anything Else: https://kkcode.app/doc/tunnel-vs-anything-else
18. OpenCode Tutorial — Config Docs: https://opencode-tutorial.com/en/docs/config
19. Render — Hosting Docker: https://render.com/hosting/docker
20. FlyWP Blog — Best Free Docker Hosting Platforms: https://flywp.com/blog/9769/best-free-docker-hosting-platforms/
21. Jesús Iniesta Blog — Best App Deployment Platforms 2026: https://jesusiniesta.es/blog/best-app-deployment-platforms-2026
22. Appwrite Blog — Best Free Hosting Platforms You Probably Haven't Tried in 2026: https://appwrite.io/blog/post/best-free-hosting-platforms-you-probably-havent-tried-in-2026
23. Exodus Elim Blog — The Cloud Run Free Tier Explained: https://exodus.elim.io/blog/the-cloud-run-free-tier-explained
24. Vercel — Serverless Computing Platforms: https://vercel.com/i/serverless-computing-platforms
25. Better Stack — Best Sandbox Runners Comparison: https://betterstack.com/community/comparisons/best-sandbox-runners/
26. Rework Resources — Best AI Agent Sandboxes 2026: https://resources.rework.com/tools/ai-data-infra/best-ai-agent-sandboxes-2026
27. GitHub Gist (bmaupin) — Free Hosting Notes: https://gist.github.com/bmaupin/d2d243218863320b01b0c1e1ca0cf5f3
28. Reddit (r/rust) — Leapcell Launch Thread: https://www.reddit.com/r/rust/comments/1nibwfl/we_just_launched_leapcell_deploy_20_rust_services/
29. Critique Blog — Coding Agent API Persistent Sessions: https://www.critique.sh/blog/coding-agent-api-persistent-sessions
30. Blaxel Blog — GitHub Codespaces Alternatives: https://blaxel.ai/blog/github-codespaces-alternatives
31. Boat.dev — Daytona vs GitHub Codespaces: https://boat.dev/compare/daytona-vs-github-codespaces
32. GitHub (daytonaio/daytona): https://github.com/daytonaio/daytona
33. GitHub — Pricing: https://github.com/pricing
34. GitHub Docs — GitHub Codespaces Billing: https://docs.github.com/en/billing/concepts/product-billing/github-codespaces
35. DevActivity — Navigating GitHub Codespaces Limits: https://devactivity.com/insights/navigating-github-codespaces-limits-a-developer-s-guide-to-uninterrupted-learning-and-productivity/
36. EnvHaven — ngrok Alternatives: https://envhaven.com/alternatives/ngrok
37. Cloudflare Docs — Workers CI/CD Builds Limits and Pricing: https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/
38. Flavio Copes — Hosting Free Tiers: https://flaviocopes.com/hosting-free-tiers/
39. GitHub (prokube/pk-opencode-webui): https://github.com/prokube/pk-opencode-webui
40. DEV Community (einarcesar) — Does OpenCode Support Hooks?: https://dev.to/einarcesar/does-opencode-support-hooks-a-complete-guide-to-extensibility-k3p
41. TheNanoSoft Blog — Supabase Free Tier Limits: https://thenanosoft.com/blog/supabase-free-tier-limits
42. AltFTool — Upstash Free Tier Overview: https://www.altftool.com/lookouts/free-domain-hosting/backend/upstash
43. Replit — Pricing: https://replit.com/pricing
44. Firebase Docs — Firebase Studio Pricing: https://firebase.google.com/docs/studio/pricing
45. Kaggle Discussions — Session Limits: https://www.kaggle.com/discussions/questions-and-answers/694955
46. ClawRun Docs: https://clawrun.sh/docs

## 14. Initial disposition for Session 1

- This is a **candidate discovery register**, not a selected deployment stack.
- Strict no-card/no-paid preference remains in force. Oracle, Google Cloud billing-based services, Azure, and any provider requiring a card or billing activation are not eligible under the current policy unless the owner explicitly changes it.
- Render and Railway remain candidates for controlled wake-on-demand tests only; neither is yet proven as a permanent 24/7 primary host.
- Cloudflare Pages/Workers and database services are auxiliary control-plane components, not Linux compute.
- Tunnels expose an origin but do not provide origin uptime.
- Sandboxes and CI/dev environments are burst capacity, not presumed always-on nodes.
- No provider in this table is automatically trusted, registered as production-eligible, or authorized for resource creation.
- Next safe engineering step: turn this register into a machine-readable provider catalog with evidence fields, verify the highest-priority no-card candidates against official current docs, then run isolated integration tests. Only verified capabilities may feed scheduling and failover.

**End of research register.**
