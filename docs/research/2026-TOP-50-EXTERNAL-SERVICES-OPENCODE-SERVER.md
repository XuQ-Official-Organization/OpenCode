# Top 50 Best External Services para sa Customized 24/7 OpenCode App Server (2026 Guide)

> **Canonical research supplied by the project owner — preserved as the fixed research baseline.**
>
> Source: [Gemini shared research](https://share.gemini.google/rNG3Ya77ZUTV)
>
> **Evidence handling:** This document records the research exactly as supplied in the conversation on 2026-12-16. The rankings, prices, quotas, card requirements, product availability, dates, and compatibility claims have not yet been independently re-verified against every provider's current official documentation. Treat them as research assertions and qualification candidates, not as proof that a service is currently available or suitable. Do not provision or activate any service based only on this table. Where claims conflict or a provider's terms are unclear, preserve the conflict and mark it for verification rather than silently resolving it.
>
> **Project boundary:** This research is the external-service baseline for the OpenCode workstreams described in `docs/PROJECT_SEPARATION_AND_SESSION_CHARTER.md`. Permanent Session 1 hosting, Session 2 AI-system workloads, and Session 3 temporary development infrastructure remain separate. A temporary sandbox or a wake-on-demand PaaS is not automatically a permanent 24/7 Session 1 host.

## 1. Executive summary

Kung lilipat ka mula sa OpenCode App at Termux Local Server patungo sa isang customized 24/7 OpenCode App Server nang hindi nagbabayad, ang pinakamahalagang realidad sa pagtatapos ng 2026 ay ito: ayon sa mga 2026 industry audits ng free hosting tiers, halos lahat ng card-free container PaaS ay may automatic idle sleep (5–15 minuto) at walang persistent disk, habang ang mga cloud VM na tunay na nananatiling gising 24/7 ay karaniwang humihingi ng credit o debit card para sa identity verification. Gayunpaman, makakabuo ka pa rin ng libre, mabilis i-integrate, at maaasahang OpenCode server setup kung gagamitin mo ang tamang kombinasyon ng external services na may simpleng sign-up at direktang integration.

Naka-rank at naka-grupo sa ulat na ito ang Top 50 External Services (batay sa mga na-check na free-tier data noong huling bahagi ng 2026) na compatible sa client-server architecture ng OpenCode (`opencode serve` at `opencode web`). Dahil hindi iisang libreng serbisyo ang makakapagbigay ng buong 24/7 compute, UI, at storage stack nang walang limitasyon, hinati ang listahan sa limang praktikal na kategorya: Container & App PaaS (Rank 1–11), Always-Free Cloud VMs & Shell VPS (Rank 12–16), AI Agent Sandboxes & Cloud Dev Environments (Rank 17–27), Free Tunnels & Remote Control Relays (Rank 28–38), at Serverless Edge Proxies, Web UI Hosts, Automation & Databases (Rank 39–50).

Para sa pinakamabilis na rekomendasyon: kung wala kang credit o debit card, ang Render (Rank 1) o Railway (Rank 2) ang pinakamainam na pangunahing backend para sa `opencode serve` (gigising kapag may request), na dapat ipares sa Cloudflare Pages (Rank 40), Cloudflare Workers (Rank 39), at Cloudflare D1 (Rank 41) upang manatiling 24/7 online ang iyong custom app UI at session history. Kung mayroon kang card para sa verification (walang singil basta nasa loob ng free quota), ang Oracle Cloud Always Free (Rank 12) at Google Cloud e2-micro (Rank 13) ang nangungunang opsyon para sa totoong 24/7 Linux servers na hindi natutulog. Kung nais mo namang i-expose nang 24/7 ang kasalukuyan mong Termux/local machine nang zero cloud compute cost, pinakamabilis ang Cloudflare Tunnel (Rank 28) o Telegram Bot API (Rank 38).

## 2. Teknikal na Kinakailangan ng OpenCode App Server

Upang matiyak na hindi mabibigo ang integration pagkatapos ng sign-up, kailangang tumugma ang external service sa apat na pangunahing pangangailangan ng OpenCode server. Gumagana ang OpenCode sa isang client/server model kung saan ang `opencode serve` (headless API) o `opencode web` (API kasama ang browser UI) ang humahawak ng sessions, permissions, plugins, at file tools para sa mga client tulad ng OpenCode Mobile, Desktop, TUI, o sarili mong web frontend.

- **Memory at Runtime:** Ayon sa dokumentasyon at FAQ ng OpenCode, nangangailangan ito ng Linux, macOS, o WSL2 environment (karaniwang naka-package sa Node.js 20+/24, Bun, o Docker/OCI container) na may minimum 512 MB RAM at 100 MB storage para sa binary at cache. Sa isang talakayan ng komunidad sa r/opencodeCLI, tinatayang mas mainam ang 8 GB hanggang 16 GB RAM kung magpapatakbo ng maraming sabay-sabay na heavy OpenCode sessions.
- **HTTP, SSE, at Terminal WebSockets:** Ang anumang PaaS, reverse proxy, o tunnel na haharap sa `opencode serve` ay kailangang mag-forward ng ordinaryong HTTP requests, Server-Sent Events (SSE) para sa real-time streaming, at WebSocket upgrades (wss:) para sa terminal. Kapag pinuputol ng serbisyo ang SSE o WebSocket upgrades, nag-iiwan ito ng tila naka-hang na tasks at sirang terminal.
- **Authentication at CORS:** Kailangang i-set ang `OPENCODE_SERVER_USERNAME` at `OPENCODE_SERVER_PASSWORD`, panatilihing intact ang Authorization header sa proxy, at i-configure ang `--cors` (o `server.cors` sa `opencode.json`) kapag iba ang domain ng iyong custom frontend.
- **Database Persistence (`opencode.db`):** Ang mga conversation session at state ay lokal na naka-save sa SQLite file (`~/.local/share/opencode/opencode.db`, na maaaring ilipat gamit ang `OPENCODE_DB`). Ang mga free container host na walang persistent disk ay magbubura ng history tuwing magre-restart o natutulog.

## 3. Category 1: Container and App PaaS (Ranks 1–11)

Ang mga Platform-as-a-Service (PaaS) sa kategoryang ito ay direktang nagpapatakbo ng Docker image o Git Repository na naglalaman ng `opencode serve` nang walang server administration. Ang pangunahing kompromiso sa mga libreng tier sa pagtatapos ng 2026 ay ang idle sleep timer at limitadong persistent storage.

| Rank | Service | Free Tier Limits at Specs (Late 2026) | Sleep / Timeout Rules | Card Needed? | OpenCode Compatibility & Setup Notes |
|---:|---|---|---|---|---|
| 1 | Render | 750 instance-hrs/mo, 512 MB RAM, 0.1 CPU, 5 GB/mo bandwidth; 1 free Postgres (1 GB, 30-day expiry) | Spins down after 15 min idle; ~1 min wake; filesystem wiped on restart | No (per Render & Dec 2026 audit; suspends if greater than 5 GB; 1 blog claims card for compute) | High (Wake-on-Demand): Tugma sa Docker/Node opencode serve. Tandaan: ibinaba ang free bandwidth mula 100 GB patungong 5 GB noong Apr 2026. |
| 2 | Railway | $5 one-time trial (30 days), tapos Free plan $5/mo usage (no rollover); 1 project, up to 3 services (1 vCPU, 0.5 GB RAM each), 0.5 GB volume, 10 GB bucket | Trial does not sleep; Free plan sleeps after 5–10 min without outbound traffic and stops when $5 runs out | No (trial at Dec 2026 Free plan; 1 Nov 2026 guide cites $1/mo post-trial) | High (Best No-Card DX): May 0.5 GB volume para ma-save ang opencode.db (basta huwag mag-expire ang credits nang greater than 30 araw). |
| 3 | Zeabur | $0 Free plan, 1 free service (per Appwrite blog); Git/template/container deploy | Auto-sleep when idle | No | Moderate–High: Madaling one-click/Git deployment, bagama't hindi nakapubliko ang eksaktong RAM/CPU caps sa plan page. |
| 4 | Google Cloud Run | Always Free (per billing account): 180k vCPU-s, 360k GiB-s, 2M reqs/mo (~50–200 hrs/mo); 1 GiB NA egress; 0.5 GB Artifact Registry | Scales to zero by default; max 60 min per HTTP request | Yes (billing account required) | High (Best Scale-to-Zero): Kayang-kaya ang Dockerized OpenCode, ngunit may egress charges sa labas ng North America at mabilis mapuno ang 0.5 GB image registry. |
| 5 | Azure Container Apps | Monthly free grant: 180k vCPU-s, 360k GiB-s, 2M reqs/mo + $200 credit (30 days) | Scales to zero | Yes (+ phone number & $1 hold) | High: Kasing-flexible ng Cloud Run para sa HTTP containers at background workers, ngunit mas mahigpit ang verification. |
| 6 | Fly.io (Machines & Sprites) | Free plan (Nov 23, 2026): $1 credit for 7 days (no card), then $5/mo credit (with card); up to 3 Machines (512 MB shared ~$3.69/mo), 5 GB volumes, 1 Developer Postgres | Configurable; Sprites (Firecracker microVMs) have no execution time limit | No for 7-day trial; Yes for $5/mo allowance | Very High (If Card Added): Isang 512 MB Machine (~$3.69/mo) ay pasok sa $5/mo credit nang tuloy-tuloy kung maliit lang ang bandwidth at storage. |
| 7 | Northflank | Sandbox: 2 free services, 1 DB, 2 cron jobs (up to $20/mo resources + 1 BYOC cluster up to 12 vCPU / 48 GB per Rework guide) | Strictly not for production | Conflicting (docs say card to prevent abuse; Sandbox guide says no card) | Moderate: Maganda kung paghihiwalayin ang OpenCode server at database containers, basta tanggap ang posibleng card prompt. |
| 8 | Leapcell | Hobby $0/mo (checked Dec 12, 2026): 20 projects (up to 3 vCPUs each), 100k invocations, 3 GB-hrs/mo, 1 free Postgres | Serverless scale-to-zero (less than 250ms cold start); 900s max duration | No stated card wall in pricing snapshot | Moderate: Napakabilis na cold start para sa stateless API endpoints, pero 15-min max execution lang bawat request. |
| 9 | Koyeb | 1 free web instance/org (512 MB RAM, 0.1 vCPU, 2 GB SSD; Frankfurt/Washington), 5 compute-hrs Postgres; no volumes | Scales to zero after 1 hr idle; wakes in seconds | Yes ($29 hold; sign-up defaults to $29/mo Pro in late 2026) | Low–Moderate (2026 Catch): Maganda ang 1-hour idle window, pero tinanggal ang card-free Hobby plan noong 2026 at nagde-default sa $29/mo Pro. |
| 10 | IBM Code Engine | Published monthly free grant unifying apps, jobs, functions, and container builds | Scale-to-zero container model | Standard cloud billing account | Moderate: Maaasahang enterprise serverless container host, bagama't walang detalyadong quota sa nasuring sanggunian. |
| 11 | Scaleway Serverless Containers | Scale-to-zero container hosting billed for active compute duration (EU provider) | Scales to zero | Standard cloud sign-up | Moderate: Tugma sa OCI/Docker images ng OpenCode; tandaan lang na EU-centric ang latency. |

Sa mga card-free PaaS, pinakapraktikal pa rin ang Render (Rank 1) at Railway (Rank 2) para sa direktang pag-deploy ng OpenCode Docker image. Gayunpaman, parehong may mahalagang babala: sa Render, nabawasan ang libreng bandwidth sa 5 GB bawat buwan (mula 100 GB) noong Abril 23, 2026 at nabubura ang lokal na storage tuwing matutulog ang service; sa Railway naman, may 0.5 GB persistent volume ngunit kailangang i-budget ang $5 buwanang credit dahil hihinto ang serbisyo hanggang sa susunod na cycle kapag naubos ito.

## 4. Category 2: Always-Free Cloud VMs and Shell VPS (Ranks 12–16)

Kung ang priyoridad mo ay isang totoong 24/7 always-on server na may sariling persistent disk para sa `opencode.db` at git repositories nang walang sleep cycle, makikita ito sa hanay ng Infrastructure-as-a-Service (IaaS) virtual machines at shell hosts. Ang pangunahing kapalit ng 24/7 uptime ay card/phone verification sa mga malalaking cloud provider.

| Rank | Service | Free Tier Limits at Specs (Late 2026) | Sleep / Expiry Rules | Card Needed? | OpenCode Compatibility & Setup Notes |
|---:|---|---|---|---|---|
| 12 | Oracle Cloud Always Free | Arm Ampere A1: 2 OCPUs + 12 GB RAM total (halved June 15, 2026) + up to 2 AMD micro VMs (1/8 OCPU, 1 GB RAM); 200 GB disk; 10 TB egress/mo | True 24/7; idle instances (less than 20% CPU/net/mem for 7 days) may be reclaimed | Yes (+ phone; no prepaid/virtual cards) | Highest (24/7 Benchmark): Kayang magpatakbo ng Docker, opencode serve, at reverse proxy nang sabay-sabay. Catch: madalas ang "out of host capacity" sa Arm. |
| 13 | Google Cloud e2-micro | 1 non-preemptible e2-micro VM/mo, 30 GB-mo persistent disk, 1 GB NA egress; US regions only (us-west1, us-central1, us-east1) | True 24/7 forever | Yes (billing account) | High: Walang sleep cycle at may 30 GB disk para sa persistent OpenCode backend (i-deploy ang Node/binary nang direkta para magaan sa RAM). |
| 14 | AWS Free Tier (EC2 / Free Plan) | $100 + up to $100 credits + 30+ always-free services within monthly limits | New Free plan (since July 15, 2025) closes after 6 months or when credits run out | Mixed (Dec 2026 FAQ says mostly no card; other audits report yes) | Moderate (6-Month Window): Mainam sa unang 6 na buwan para sa EC2, pero hindi pang-forever free unless mag-upgrade sa Paid plan. |
| 15 | Azure Free Account (VMs) | $200 credit (30 days) + 12-mo free VMs + 65+ always-free services | 12 months for free VMs | Yes (+ phone & $1 hold) | Moderate (12-Month Window): Isang buong taon ng maaasahang Linux VM kung makakapasa sa card at phone verification. |
| 16 | serv00 | 3 GB SSD, unlimited data transfer, up to 100 websites & 16 DBs, SSH access for small bots, no ads | Free non-profit; always-on shell | No stated card requirement | Moderate (Shared Shell): Libre at walang card para sa maliliit na bots via SSH, ngunit shared shell ito at walang Docker—i-test muna ang OpenCode compatibility. |

Para sa Oracle Cloud Always Free (Rank 12), tandaan na kahit binawasan ito sa 2 OCPUs at 12 GB RAM noong Hunyo 15, 2026, sapat na sapat pa rin ito para sa tuloy-tuloy na OpenCode server at Docker Compose stack. Siguraduhin lamang na hindi bababa sa 20% ang utilization nito nang pitong sunod-sunod na araw upang hindi ma-reclaim ng Oracle ang iyong instance.

## 5. Category 3: AI Agent Sandboxes and Cloud Dev Environments (Ranks 17–27)

Kung ang iyong customized OpenCode server ay naka-disenyo upang mag-spin up ng coding workspace on demand sa bawat task o prompt (sa halip na nakatenggang 24/7 daemon), ang mga agent sandbox at cloud IDE sa ibaba ay may built-in SDKs o mabilis na container startup.

| Rank | Service | Free Tier Limits at Specs (Late 2026) | Sleep / Session Limit Rules | Card Needed? | OpenCode Compatibility & Setup Notes |
|---:|---|---|---|---|---|
| 17 | E2B | Hobby: $100 one-time credit; Firecracker MicroVMs, any Linux-compatible runtime | 5-min default timeout (adjustable); 1-hr max continuous run on Hobby; keeps paused sandboxes | No stated card wall for Hobby credit | Proven Native Fit: Ginagamit ng Critique Coding Agent API sa produksyon upang patakbuhin ang persistent opencode serve multi-turn sessions. |
| 18 | Modal | Starter: $30/mo recurring credits; 3 seats, up to 250 containers, 10 GPU concurrency; gVisor | Serverless; 5-min default lifetime, up to 24-hr max timeout | Not stated in Starter comparisons | High (Monthly Credits): Pinakamalaking umuulit na buwanang credit ($30/mo) para sa automated agent runs at container snapshots. |
| 19 | Daytona | $200 free compute credit; Docker/OCI containers or Linux VMs | Idle containers auto-stop after 15 min (can be turned off); bills disk while stopped | Wallet top-up ($500) needed for open internet | Moderate (Network Catch): Tier 1–2 ay nakakaabot lang sa registries, git hosts, at AI APIs (walang open internet); public repo archived Oct 2026. |
| 20 | GitHub Codespaces | Personal Free: 120 core-hrs/mo (60 hrs on 2-core) + 15 GB-mo storage (180/20 on Pro) | 30-min default idle timeout (up to 240 min); hard stop after 12 hrs active | No ($0 spend limit) | High (Interactive Sessions): Zero-config sa GitHub repo gamit ang devcontainer, pero pang-60 oras/buwan lang sa 2-core machine. |
| 21 | Vercel Sandbox | Free on Hobby; Firecracker MicroVMs, custom OCI images | Max 45 min per session on Hobby | No | Moderate: Nakakapagpatakbo ng custom OCI image para sa mga maikling AI coding task (less than 45 minuto). |
| 22 | Runtime | 100 free hours; Firecracker MicroVMs, any Linux-compatible runtime | No execution time limit; auto-pauses when idle | Not stated | High: Walang session cap at mabilis mag-pause/resume hanggang 100 libreng oras. |
| 23 | InstaBox | 4 vCPU, 8 GiB RAM, 20 GiB disk, 5 snapshots, 100 GiB egress/mo | Pauses after 30 min idle; 120-min run cap (grows up to 480 min with usage) | Not stated | High (Strong Hardware): May 8 GiB RAM—sapat para sa mabibigat na multi-session OpenCode workloads sa loob ng active session window. |
| 24 | Lightning AI | Up to 30 credits to start, 50 GB persistent storage, 2 seats, up to 2 GPUs | 1 Studio can run 24/7, but must be restarted every 4 hours | No | Moderate–High: Malaking tulong ang 50 GB persistent storage at no-card sign-up; kailangan lang ng manual restart kada 4 na oras. |
| 25 | Freestyle | Free tier; full Linux KVM VMs | Configurable execution time | Not stated | Moderate: Nagbibigay ng full KVM Linux VM isolation kung ayaw mo ng container-level restrictions. |
| 26 | Upstash Box | Free with 5 CPU-hrs/mo; Node.js, Python, Go, Ruby, Rust containers | No max time limit; pauses when idle | No stated card wall | Moderate: Partikular na ginawa para sa background coding agents sa Node.js/Rust/Python hanggang 5 CPU-hours/buwan. |
| 27 | CodeSandbox | Free tier; Firecracker MicroVMs; JS/TS/frameworks + SDK | Configurable | Not stated | Moderate: Maganda para sa web projects at programmatic agent sandboxes gamit ang SDK. |

## 6. Category 4: Free Tunnels and Remote Control Relays (Ranks 28–38)

Kung gagamit ka ng backend na walang public domain, o kung gusto mong panatilihing tumatakbo ang OpenCode sa Termux o isang lumang home device habang ang custom app mo ay naka-host sa labas, ang mga serbisyong ito ay nagbibigay ng encrypted public HTTPS at WebSocket access nang hindi nagbabayad ng VPS.

| Rank | Service | Free Tier Limits at Specs (Late 2026) | Timeout / Interstitial Rules | Sign-up Needed? | OpenCode Compatibility & Setup Notes |
|---:|---|---|---|---|---|
| 28 | Cloudflare Tunnel (cloudflared) | Unlimited bandwidth; up to 1,000 tunnels & 50,000 routes; 100 MB request body cap | Quick tunnels need no account (disposable); Named tunnels stay persistent | Optional (No for quick; Yes for named) | Highest (Official OpenCode Pick): Opisyal na rekomendado sa OpenCode docs para sa public HTTPS, SSE, at WebSocket forwarding nang 24/7. |
| 29 | Tailscale Funnel | Personal plan free (up to 6 users); automatic HTTPS (ts.net) | Persistent; keeps device IP off public internet | Yes (Tailscale account) | Highest (Official OpenCode Pick): Inirerekomenda ng OpenCode docs para sa pribadong Tailscale access o public HTTPS URL. |
| 30 | Pinggy | Unlimited bandwidth; HTTP(S), TCP, TLS, UDP + 1 remote terminal | 60-min free tunnels; one-time screening page on browsers (API/curl direct) | No sign-up & No install (uses ssh -p 443) | High (Zero-Install): Isang SSH command lang mula sa Termux o Linux server ay may live HTTPS/WS endpoint at QR UI ka na. |
| 31 | ngrok | 1 GB data transfer & 20,000 HTTP/S requests/mo; 1 stable free dev domain | Interstitial warning page on HTTP/S endpoints | Yes (account + token) | Moderate: May stable free domain, pero mabilis maubos ang 1 GB at 20k requests kung heavy streaming. |
| 32 | zrok | 5 GB/day data transfer (NetFoundry managed) or self-hosted | Keeps running | Yes (for managed) | Moderate: Napakagenerous ng 5 GB bawat araw para sa karamihan ng OpenCode coding sessions. |
| 33 | LocalXpose | 2 concurrent HTTP(S) tunnels | Keeps running | Yes (loclx client) | Moderate: Simpleng fallback tunnel kung kailangan ng hanggang dalawang sabay na HTTP endpoints. |
| 34 | Localtunnel | Free open-source npm package (localtunnel) | Keeps running (best-effort relay) | No | Moderate: Madaling patakbuhin via npx kung may Node.js na, pero hindi kasing-tatag ng Cloudflare Tunnel. |
| 35 | localhost.run | Free SSH tunnel; rotating domain, speed-limited | Rotating domain per session | No (SSH only) | Low–Moderate: Pang-emergency zero-install test lamang dahil nagpapalit ang URL kada disconnect. |
| 36 | OpenTunnel (opencode pair --remote) | Built-in native remote pairing endpoint in supported OpenCode builds | One-time pairing link expires in 5 min (session lasts 30 days) | No extra account | High (Native): Direktang feature ng OpenCode 2 shared service; panatilihin lang naka-on ang OpenCode auth. |
| 37 | KKCode QR Tunnel (@kkcode-app/agent) | `npx -y @kkcode-app/agent@latest` starts opencode serve + outbound tunnel + QR | Temporary disposable quick-tunnel URLs | No extra account | High (Mobile-Ready): Instant setup kung gusto mo ng QR-scan connection nang hindi nagko-configure ng reverse proxy. |
| 38 | Telegram Bot API (@BotFather + opencode-telegram-bot) | Free Telegram Bot Token + `npx @grinev/opencode-telegram-bot` | Persistent polling while local opencode serve is online | Yes (Telegram @BotFather) | High (Zero Open Ports): Ginagawang 24/7 remote terminal ng OpenCode ang Telegram nang hindi binubuksan ang iyong local server sa public internet. |

## 7. Category 5: Serverless Edge Proxies, Web UI Hosts, Automation and Databases (Ranks 39–50)

Sa custom OpenCode architecture gaya ng opencode-web, hindi kailangang i-asa sa iisang free container ang pag-serve ng frontend UI, authentication, rate limiting, at session history. Kapag ginamit mo ang mga 24/7 edge at database services sa ibaba, mananatiling palaging online ang iyong app interface kahit ang compute node mo ay nag-i-scale to zero o nasa local machine.

| Rank | Service | Free Tier Limits at Specs (Late 2026) | Sleep / Cap Rules | Card Needed? | Role in Customized OpenCode App Server |
|---:|---|---|---|---|---|
| 39 | Cloudflare Workers | 100,000 reqs/day (snapshot cites 3M/mo & 8.3 CPU-hrs/mo), 10 ms CPU/req, 100 Workers, 3,000 build min/mo | Does not sleep; zero separate egress charges | No | 24/7 API Proxy & Auth Gateway: Tagapagpatupad ng CORS, auth, at rate-limiting sa harap ng iyong OpenCode container. |
| 40 | Cloudflare Pages | Unlimited sites, requests, & bandwidth; 500 builds/mo (20k files, 25 MiB max/file) | Does not sleep | No | 24/7 Custom Web UI Host: Pinakamainam na host ng React/Vite custom frontend (hal., pk-opencode-webui o opencode-web). |
| 41 | Cloudflare D1 | Up to 5 GB SQLite database included on Workers Free | Always accessible via Workers | No | Session & Config Database: Ginagamit sa opencode-web design para sa user accounts, session metadata, at structured message history. |
| 42 | Vercel (Hobby) | 100 GB transfer, 1M edge reqs, 1M invocations, 4 hrs Active CPU/mo, 50 domains/project; 4.5 MB payload cap | Does not sleep; non-commercial & personal Git only; 3 prod deploys retained | No | Frontend + Light Proxy API: Magandang host ng Next.js/React OpenCode UI at serverless auth helpers. |
| 43 | Netlify | 300 credits/mo hard cap (20 credits/GB bandwidth, 15 credits/prod deploy) | Does not sleep, pauses service at 0 credits | No | Frontend + Functions: Sapat para sa personal custom OpenCode web dashboard kung hindi mabigat ang build/transfer. |
| 44 | AWS Amplify (Hosting & SSR) | Basic tier: 1M requests/mo, 5 CPU-hours/mo, 100 GB egress/mo | Does not sleep (within monthly limits) | Standard AWS account | Full-Stack SSR UI Host: Malaking 100 GB egress allowance para sa SSR-based OpenCode web UI. |
| 45 | Azure Static Web Apps | 100 GB bandwidth/mo, 0.5 GB storage (0.25 GB max/app), 2 custom domains, managed Azure Functions | Does not sleep | Standard Azure account | Static UI + Serverless Glue: Mainam na kapares kung Azure Container Apps ang iyong backend compute. |
| 46 | GitHub Pages | 1 GB site size, 100 GB/mo soft bandwidth, 10 builds/hr | Does not sleep; public repos & non-commercial only | No | Zero-Cost Static Web Client: Libre at walang maintenance para sa static OpenCode UI (huwag maglalagay ng API keys sa client code). |
| 47 | Firebase Hosting | 10 GB storage, 360 MB/day transfer (~10 GB/mo), free SSL | Does not sleep | No | Static UI Host: Maaasahang CDN para sa personal mobile-web OpenCode controller. |
| 48 | Val Town | Free tier: 100,000 runs/day, 15-min cron intervals, 1-min runtime/run, 3-day logs, MCP integration | Serverless (runs on demand / cron) | No stated card wall | Webhook & Automation Glue: Maganda para sa MCP endpoints, keep-alive pings, o notification webhooks para sa OpenCode. |
| 49 | Supabase | Checked Oct 2026: 2 active projects, 500 MB DB/project, 5 GB egress, 1 GB file storage | Always accessible within free quotas | No stated requirement in Oct 2026 check | User Auth & Postgres Archive: Pang-OIDC/user login at cloud backup ng session logs at project settings. |
| 50 | Upstash Redis | Checked Nov 2026: 1 Redis DB, 250 MB data, 500k commands/mo, 10 GB bandwidth/mo | Always-on serverless Redis | No | Rate Limiting & Session Cache: Pang-cache ng active session pointers at rate-limiting sa harap ng opencode serve. |

## 8. Mga Sikat na Platform na Hindi Compatible, Masyadong Maliit, o Sarado na sa 2026

Upang hindi masayang ang oras mo sa mga lumang rekomendasyon sa internet, narito ang mga tanyag na platform na hindi akma sa isang 24/7 OpenCode App Server sa pagtatapos ng 2026:

| Platform | 2026 Status / Limitasyon | Bakit Hindi Inirerekomenda sa Top 50 |
|---|---|---|
| SnapDeploy | 4 containers, 100 hrs/mo, 512 MB RAM, no card | Pinipigilan ng free tier ang WebSocket connections at hindi nagigising ng API/script calls (browser visit lang), kaya babagsak ang OpenCode terminal at headless API wakes. |
| Back4App Containers | 1 free container, 256 MB RAM, 60-min lifetime per deploy | Mas mababa ang 256 MB RAM sa 512 MB minimum ng OpenCode, at 60 minuto lang ang itinatagal kada deploy. |
| alwaysdata Free | 1/4 CPU, 256 MB RAM, 1 GB SSD | Mas mababa ang 256 MB RAM sa 512 MB minimum ng OpenCode. |
| Replit | Free mode: max 60 projects, 30 hrs chat; deployments ay nasa Core ($20/mo) | Walang 24/7 external server hosting sa Free mode. |
| Heroku | Tinanggal ang free tier noong Nov 2022; Eco $5/mo (natutulog), Basic $7/mo | Walang libreng tier. |
| Hugging Face Spaces | Inilipat ang Docker at Gradio Spaces sa PRO ($9/mo) noong July 2026 | Static at 2 ZeroGPU Gradio Spaces na lang ang libre. |
| Deno Deploy | Magsu-shut down nang tuluyan sa April 2027 matapos sumali sa Cloudflare | Sunset status; pinapayuhang huwag nang magsimula ng bagong proyekto rito. |
| Ona Cloud (dating Gitpod) | Nag-shut down ang hosted Ona Cloud noong October 31, 2026 | Enterprise self-hosted runners na lang ang natira. |
| Firebase Studio | Disabled ang paggawa ng bagong workspace mula June 22, 2026 | Hindi na bukas sa mga bagong user. |
| Glitch / Cyclic.sh / Deta Space | Sarado na lahat (Cyclic May 2024, Deta Oct 2024, Glitch July 2025) | Tuluyan nang nagsara. |
| DigitalOcean App Platform | Free para sa 3 static sites lang (1–3 GiB transfer); paid containers mula $5/mo | Walang libreng container/backend tier. |
| PythonAnywhere | WSGI apps only; no Docker; nag-e-expire pagkatapos ng 1 buwang idle (Jan 2026) | Hindi makakapagpatakbo ng OpenCode server. |
| Google Cloud Shell / Kaggle / Deepnote / Streamlit / StackBlitz | Ephemeral browser terminal, 9–12 hr notebooks, Python UI only, o browser-only WebContainers | Hindi pang-persistent 24/7 backend daemon. |
| Coolify / Dokploy | 100% free open-source self-hosted PaaS software | Software installer lang ito; kailangan mo pa rin ng sariling VPS o free Oracle/GCP VM para i-host ito. |

Karagdagang tala: May iba pang developer platforms tulad ng Upsun (may opisyal na OpenCode tutorial gamit ang nodejs:24 at persistent SQLite mount), Sevalla, at ClawRun, ngunit walang beripikadong datos ng permanenteng $0 free-tier limits para sa mga ito sa mga 2026 benchmarks na nasuri.

## 9. Mga Praktikal na Integration Playbooks (Sign Up, Integrate, Run)

Upang magamit mo agad ang Top 50 nang walang labis na configuration, piliin ang blueprint na akma sa iyong sitwasyon:

### Playbook A: Walang Credit Card (Always-On Custom UI + Wake-on-Demand Backend)

1. I-deploy ang `opencode serve` sa Railway (Rank 2) o Render (Rank 1): Mag-sign in gamit ang GitHub, ituro ang iyong repo na may OpenCode Dockerfile, itakda ang `OPENCODE_SERVER_PASSWORD` at LLM API keys sa environment variables, at i-bind sa `$PORT`. Kung Railway ang gamit, i-mount ang 0.5 GB volume para sa `OPENCODE_DB` upang manatili ang SQLite history.
2. I-host ang iyong Custom UI at Proxy sa Cloudflare Pages (Rank 40) + Workers (Rank 39) + D1 (Rank 41): Ilagay ang frontend (hal., pk-opencode-webui o sarili mong React/Vite UI) sa Pages, at gamitin ang Workers + D1 para sa user auth, rate-limiting, at backup ng chat transcripts.
3. Resulta: Laging bukas 24/7 ang iyong App UI at history; magigising ang backend container sa loob ng ilang segundo hanggang 1 minuto kapag nagpadala ka ng bagong coding prompt.

### Playbook B: May Verification Card (Totoong 24/7 Dedicated Cloud Server)

1. Mag-create ng Always-Free VM sa Oracle Cloud (Rank 12) o Google Cloud e2-micro (Rank 13): Piliin ang Ubuntu LTS at i-install ang Bun, Node.js 24, o Docker.
2. Patakbuhin ang `opencode serve` sa background: Itakda ang `OPENCODE_SERVER_USERNAME`, `OPENCODE_SERVER_PASSWORD`, at persistent directory para sa `opencode.db`.
3. Ikonekta gamit ang Cloudflare Tunnel (Rank 28) o Tailscale Funnel (Rank 29): Awtomatiko nitong ipapasa ang HTTPS, SSE, at terminal WebSockets nang walang router port forwarding o manual SSL setup.

### Playbook C: Hybrid Termux / Local Node + Zero-Cost Cloud Control

1. Panatilihin ang `opencode serve` sa Termux o spare home device, o gumamit ng E2B (Rank 17) / Modal (Rank 18) para sa burst agent tasks.
2. I-bridge gamit ang Cloudflare Tunnel (Rank 28) o Telegram Bot API (Rank 38): Gamit ang libreng Telegram bot token mula sa @BotFather at `npx @grinev/opencode-telegram-bot`, makokontrol mo 24/7 ang iyong local OpenCode instance mula sa kahit saan nang hindi nagbabayad ng kahit pisong cloud compute.

## 10. Mga Sanggunian (Sources)

1. xCloud Host — Best Free Docker Hosting: https://xcloud.host/best-free-docker-hosting/
2. SnapDeploy — State of Free Hosting: https://snapdeploy.dev/state-of-free-hosting
3. OpenVibes — Free VPS Directory: https://openvibes.si/freevps
4. OpenCode Docs — Start Here and Installation (_llms-txt): https://getopencode.app/_llms-txt/start-here-and-installation.txt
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
35. DevActivity — Navigating GitHub Codespaces Limits: https://devactivity.com/insights/navigating-github-codespaces-limits-a-developer-guide-to-uninterrupted-learning-and-productivity/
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

---

## 11. Implementation interpretation and qualification guardrails

This section is an implementation-facing interpretation added by the project documentation maintainers. It does not alter the research rankings or silently validate their claims.

### 11.1 The user's non-negotiable operating objective

The target remains a customized OpenCode App Server that is remotely reachable and operational 24/7 without requiring the Android phone or Termux local server to remain online as the permanent host. The architecture must use cooperating external services where their real capabilities fit. Prefer genuinely free, card-free, no-billing-activation services. Do not activate paid plans, paid trials, billing, or services with a payment obligation without explicit approval. A trial or finite credit is not a permanent free tier.

### 11.2 Service role classification

- **Persistent compute candidate:** A Linux VM or a service proven to support a continuously running compatible daemon, durable storage, required memory/CPU, outbound networking, and required protocol behavior. A candidate is not qualified merely because it runs Docker.
- **Wake-on-demand compute:** A PaaS/serverless service that can start a workload after a request. It can be a useful fallback or development host, but it does not satisfy strict always-running daemon semantics by itself.
- **Ephemeral agent sandbox:** A task-scoped execution environment. Use for isolated coding jobs, not as the sole permanent coordinator or durable OpenCode server.
- **Tunnel/relay:** Provides network reachability to an already-running origin. It does not host or keep the origin alive. A tunnel to Termux does not satisfy the requirement that the Android phone can be offline.
- **Edge/UI/API:** Hosts static UI, authentication, request routing, policy enforcement, and lightweight APIs. It does not replace the OpenCode Linux runtime.
- **Database/object storage/cache:** Stores suitable structured metadata, snapshots, or cache entries. It must not be assumed to transparently replace OpenCode's local SQLite database without an explicit application-level persistence and consistency design.

### 11.3 Qualification gates before adopting any provider

For each provider, record evidence and date for all applicable items:

1. Signup eligibility from the Philippines; email, phone, identity, card, billing-account, waitlist, invite, and payment requirements.
2. Current official free-plan limits, quota reset, expiration, inactivity, suspension, and overage behavior.
3. Actual Linux/architecture/runtime support, daemon/background-process policy, CPU/RAM, process limits, execution timeout, and outbound network access.
4. Persistent disk semantics, mount lifecycle, snapshot/backup behavior, data deletion on restart/sleep, and capacity.
5. HTTP streaming/SSE behavior, WebSocket upgrade support, idle proxy timeout, request duration/body limits, TLS, custom domains, and rate limits.
6. Deployment path from GitHub, build quotas, build environment, image size limits, logs, health checks, restart policy, and rollback support.
7. Security controls: secrets management, isolation, network ingress/egress, identity/RBAC, audit logs, encryption, abuse controls, and incident response.
8. Regional availability and measured latency from the intended user region.
9. Service continuity: provider status history, account suspension risk, free-tier policy-change risk, and recovery/migration path.
10. A reproducible live integration test using a disposable non-production environment before qualification.

### 11.4 Fail-closed ranking and evidence levels

Do not treat the supplied rank as the final engineering rank. Keep the supplied rank as the research ordering, then separately assign a qualification state:

- **L0 — Research candidate:** Listed in this report; no independent evidence collected.
- **L1 — Official-plan evidence:** Current provider terms/pricing and eligibility reviewed and dated.
- **L2 — Technical capability evidence:** Runtime, storage, network, protocol and quota capabilities verified from official docs or controlled tests.
- **L3 — Integration tested:** Disposable environment successfully runs the relevant OpenCode workload and passes SSE/WebSocket, auth, persistence, restart, quota, and recovery tests.
- **L4 — Operationally qualified:** Monitoring, alerting, backup, failover, security review, and recovery runbooks tested.
- **L5 — Production approved:** Explicit owner approval, production change record, post-deployment verification, and rollback evidence.

Unknown is not equivalent to supported. Missing proof of persistence, daemon support, independent failure domains, or protocol compatibility must remain UNKNOWN and must block production placement where required.

### 11.5 Important engineering caveats

- The stated 512 MB minimum is a reported baseline, not a guarantee that 512 MB is enough for the customized server, runtime, Git operations, multiple sessions, tools, or concurrent agents. Measure memory under realistic workloads and preserve headroom.
- A 24/7 edge UI does not mean the compute backend is 24/7. Clearly expose backend sleeping, waking, unavailable, quota-exhausted, and degraded states.
- Do not use keep-alive pings to evade provider free-tier restrictions or abuse policies. Use only provider-permitted scheduling and wake mechanisms.
- Never expose `opencode serve` directly to the public internet without strong authentication, authorization, rate limits, TLS, and safe proxy header handling. Do not place provider or LLM secrets in browser code.
- SQLite durability requires a real persistent filesystem or a deliberate, tested export/backup/restore design. D1, Postgres, Redis, and object storage are not drop-in SQLite replacements.
- SSE and WebSocket compatibility must be tested end-to-end through the complete proxy/tunnel path, not inferred from a provider's generic HTTP support.
- Do not assume a provider's free quota, trial, credit, or promotional plan continues indefinitely. Add quota exhaustion, account suspension, policy change, and provider outage to the failure model.
- Do not assume multiple products from one provider are independent failure domains. Verify account, region, network, control plane, storage, and upstream dependencies.
- Do not create multiple accounts or rotate identities to evade free-tier limits. Stay within each provider's terms.

### 11.6 Preliminary architecture direction

The report's no-card playbook (Render or Railway + Cloudflare Pages/Workers/D1) is a candidate wake-on-demand architecture, not yet proof of a strict permanent 24/7 compute server. Its UI and edge layer can remain reachable while backend compute sleeps; backend wake latency and durable OpenCode state must be explicitly handled.

The report's card-verified VM playbook (Oracle or Google Cloud) is a candidate always-on Linux architecture, but the user has already rejected Oracle because it requires a payment card. Do not make Oracle the default recommendation or ask the user to provide a card. Google Cloud also requires a billing account according to the supplied research, so it is not a card-free path.

The hybrid Termux/tunnel playbook is a development or temporary-access option only. It cannot be the permanent Session 1 architecture because it depends on the phone/local device remaining online.

A multi-provider design should combine only verified complementary roles: persistent compute (if qualified), edge gateway/UI, durable backups, monitoring/alerts, and isolated burst sandboxes. The system must remain usable when any one free provider sleeps, exhausts quota, or becomes unavailable, subject to the documented free-tier capacity limits.

### 11.7 Initial provider investigation order (not a deployment order)

1. **Card-free persistent-compute search:** Re-evaluate Render, Railway, Zeabur, serv00, Lightning AI, E2B, Runtime, InstaBox, and any other candidates from the report. Separate always-running daemon capability from finite sandbox execution.
2. **Edge/UI/control plane:** Verify Cloudflare Pages, Workers, and D1 limits, API compatibility, and data responsibilities using official current documentation.
3. **Tunnel/remote access:** Verify Cloudflare Tunnel and Tailscale Funnel behavior, plan limits, and security requirements. These are access layers, not compute hosts.
4. **Durability and backup:** Evaluate Supabase and other storage/database candidates only for the exact data they can safely store; design export, integrity, encryption, read-back, and restore tests.
5. **Burst execution:** Evaluate E2B, Modal, Codespaces, Vercel Sandbox, and other sandboxes for bounded task execution with explicit timeout and budget controls.
6. **Fallback and resilience:** Qualify independent providers and test outage, quota exhaustion, sleep/wake, checkpoint recovery, and failover before assigning production roles.

### 11.8 Approval and cost controls

The following actions remain approval-gated and are not authorized by this research document: creating provider accounts; accepting terms on the user's behalf; enabling billing or payment methods; activating paid trials or paid services; provisioning cloud resources; creating tunnels or DNS routes; injecting, rotating, or changing secrets; writing staging or production data; deploying production; or enabling external MCP execution. Read-only research, documentation, code preparation, and local/CI testing may proceed without such approval.

---

## 12. Research change log

- **2026-12-16:** Project owner supplied the full “Top 50 Best External Services para sa Customized 24/7 OpenCode App Server (2026 Guide)” research text in chat and designated it as the fixed research baseline. This document captures the supplied rankings, service tables, exclusions, playbooks, and 46 references, with an additional implementation interpretation and verification guardrails.
- **Pending:** Independent source-by-source verification of plan limits, signup/card requirements, availability, compatibility, and legal/acceptable-use constraints.
- **Pending:** Provider qualification tests and evidence-level updates. No provider becomes production-approved solely by appearing in this report.

## 11.9 Session 1 availability target: multi-provider, zero-mandatory-cost

**Decision (2026-12-16):** Continue Session 1 with a remotely hosted, multi-provider architecture. Do not make the Android phone or a Termux/local server the permanent production host merely because free cloud compute is difficult to qualify. Local hosting remains an optional development or emergency fallback, not the required architecture.

### Availability objective

The target is **best-effort 24/7 remote availability**, not a contractual or guaranteed 100% uptime promise. Free-tier providers may sleep, impose quotas, interrupt workloads, change plan terms, or become unavailable. Federation, standby capacity, quota-aware scheduling, durable checkpoints, and tested recovery can reduce downtime, but cannot eliminate it when all eligible free compute is unavailable.

Keep these two claims distinct:
- **24/7-capable / best-effort:** the service is designed to be reachable at any time and to recover or fail over when qualified capacity is available.
- **Guaranteed 24/7:** uninterrupted service with assured compute and support. This must not be claimed for a zero-cost free-tier design without a provider-backed SLA and sufficient independently available capacity.

### Initial capacity planning target (not a qualification result)

Aim initially for:
- **1 active primary compute provider**;
- **2–3 qualified independent standby compute providers**;
- **2–4 additional qualified recovery/burst compute providers**;
- **2–3 suitable storage/backup destinations**;
- **2 independent network/ingress options**, where technically and financially eligible.

This is a planning range, not a requirement to integrate a fixed number of providers. It does not mean every provider runs the OpenCode daemon simultaneously. Only providers that pass workload-specific qualification may be assigned compute roles. If fewer than these targets qualify under the no-card/no-billing/zero-mandatory-cost constraints, report the actual number and the resulting availability risk; do not lower qualification standards to reach a numerical target.

### Why not 100+ providers?

Provider count alone does not create high availability. Many services are not compute hosts, do not support persistent daemons, share upstream infrastructure, or have incompatible sleep and quota policies. One hundred unqualified or correlated providers can provide less resilience than a small set of genuinely independent, tested providers.

Prioritize:
1. verified ability to run the required persistent OpenCode workload;
2. genuinely independent account, region, host, network, storage, and control-plane failure domains;
3. safe durable state replication and read-back verification;
4. fencing and single-writer correctness;
5. available quota and predictable recovery behavior;
6. sustainable free registration without mandatory card, billing, or paid upgrade.

### Role separation

- Compute providers run the OpenCode server only when persistent-process, runtime, networking, and quota evidence supports it.
- Storage providers hold only data types they are verified to support; a database, object store, and persistent block volume are not interchangeable.
- Edge/serverless services provide gateway, authentication, routing, or bounded request processing only where their execution limits permit.
- Tunnels provide connectivity, not compute.
- CI runners and ephemeral sandboxes are bounded development/recovery tools unless persistent production hosting is explicitly verified.

### Operating rules

- Do not automatically fail over a persistent server workload to an ephemeral sandbox or serverless function.
- Do not promote a standby until checkpoint consistency, durable replication, lease validity, and fencing checks pass.
- Do not equate provider health with remaining quota.
- Unknown quota or failure-domain independence remains UNKNOWN, never unlimited or independent by assumption.
- When no qualified free compute is available, report service degradation/outage honestly; do not silently depend on the user's phone.
- Re-verify free-tier terms and provider capabilities before onboarding and periodically thereafter.

**Conclusion:** Session 1 should pursue a small, evidence-qualified federation (initial planning target: roughly 5–7 compute candidates that actually qualify), rather than 100+ nominal integrations. The goal is maximum achievable availability at zero mandatory cost, with explicit acknowledgment that uninterrupted 24/7 uptime cannot be guaranteed by free-tier services alone.

