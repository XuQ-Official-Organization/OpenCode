# Provider Selection and Topology (Finalized)

**Document:** `docs/architecture/PROVIDER_SELECTION_AND_TOPOLOGY.md` (Supporting Document 16 — added at the "Finalized Multi-Provider Free Infrastructure Architecture" pass)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` · **PR:** #5 (draft, unmerged)
**Status:** Design completed · **No provider below is VERIFIED** under the strict definition (official evidence *and* successful testing) because staging has not run; labels used here: **VERIFIED / CONDITIONALLY QUALIFIED / UNVERIFIED / UNSUITABLE / BLOCKED**. Implementation and deployment have NOT started.
**Companions:** `PROVIDER_QUALIFICATION_MATRIX.md` (evidence), `ZERO_COST_COMPLIANCE_MATRIX.md` (billing), `FINAL_ARCHITECTURE_GAP_AND_QUALIFICATION_REPORT` mapping in `FINAL_ARCHITECTURE_GAP_ANALYSIS.md` §7.

---

## 1. Definitive provider topology

```mermaid
flowchart TB
  subgraph CF["Cloudflare account (ONE failure domain — see §4)"]
    W["Workers Free<br/>coordinator helpers · quota cron"]
    D1[("D1 — task ledger<br/>+ writer epoch")]
    R2[("R2 — encrypted snapshots")]
  end
  subgraph EXT["Independent providers"]
    OT["OpenTunnel hosted relay<br/>(vendor Fly.io/MySQL)"]
    TS["Tailscale Personal<br/>node mesh"]
    UR["UptimeRobot Free<br/>external probes"]
    GHA["GitHub Actions<br/>CI + restore-tests"]
    B2[("Backblaze B2 ≤10 GB*<br/>2nd encrypted copy")]
    D2[("Turso Free (alt. ledger)<br/>Supabase-governed")]
  end
  subgraph NODES["Compute slots (BLOCKED pending G2)"]
    N1["PRIMARY node slot<br/>sponsored/owned · own disks"]
    N2["STANDBY node slot<br/>independent provider"]
    N3["WORKER slots<br/>isolated, per-task"]
  end
  APP["Android App"] -->|"stable name<br/>pairing+auth"| OT
  APP -.->|"alt. ingress"| W
  OT -->|"blind TLS"| N1
  W -.->|"CF Tunnel origin"| N1
  N2 -.->|"promoted only<br/>Fencing Spec §3"| N1
  W <--> D1
  W <--> TS
  TS <--> N1 & N2 & N3
  N1 -->|"encrypted snapshots"| R2
  N1 -.->|"2nd copy (if eligible)"| B2
  UR -->|"probe"| OT
  GHA -->|"restore-test"| R2
  D1 -.->|"human-approved<br/>registry swap only"| D2
```

\* B2 only if gate G2 proves an account can be held ≤10 GB with **no payment method**; otherwise this edge is deleted and R2 + local copy remain.

## 2. Final provider selection matrix (16 roles)

| # | Role | Selected (primary) | Secondary (independent) | Additional alternatives | Exact service / workload | Free allocation (checked 2026-12-15) | Restrictions | Persistence | Networking | Compatibility evidence | Account / payment | Quota-exhaustion behaviour | Failover / replacement | Portability | Dependency risks | Qualification |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Primary OpenCode Server compute | **Qualified-node slot (provider TBD at G2)** | — (standby is role 2) | Owned/donated hardware | Long-lived Linux host for pinned `opencode serve` (V2) | n/a until granted | Must pass Doc 8 §2 minimums (persistent disk, no sleep, AVX-class CPU or arm64 build) | Node-local disk (db+config+state) | Loopback daemon; ingress via tunnel; outbound HTTPS | Official runtime docs (Compat. Matrix) | **None permitted** (ADR-001) | Pause writes; never relocate writer to unqualified host | Fencing-spec promotion to role 2 | Snapshot export is the portability path | Renewal/no-SLA if sponsored | **BLOCKED** |
| 2 | Standby OpenCode Server compute | **Second qualified-node slot, different provider/account** | Replacement slot provisioned ad-hoc (G2) | — | Cold standby; snapshot-restore + epoch claim on promotion | n/a until granted | Same minimums; must be failure-independent of role 1 | Own disks; seeded from verified snapshots | Same ingress pattern, own tunnel origin | Fencing Spec (design) | None permitted | Stay cold; rebuild when capacity returns | Itself the failover for role 1 | Same snapshot lineage | Correlation if same sponsor/account — prohibited by policy | **BLOCKED** |
| 3 | Worker compute | **Qualified worker slots (G2)** | GitHub Actions **for CI-class ephemeral jobs only** | Render/Railway free (stateless helpers only, experimental) | Isolated per-task worktrees under ledger leases | Actions: public-repo minutes/private allowances | Workers: same host minimums minus daemon duties; Actions: job timeouts, no inbound | Ephemeral-by-design (checkpoints to R2) | Mesh-only to coordinator; egress allowlist | Ledger Spec + Doc 13 | None permitted | Tasks re-lease elsewhere or pause (`FREE_QUOTA_EXHAUSTED`) | Lease expiry → re-claim (Op-4→Op-2) | Checkpoint artifacts | Actions ≠ general workers (category boundary) | Worker slots **BLOCKED**; Actions-CI **CONDITIONALLY QUALIFIED** |
| 4 | Persistent application storage | Role-1/2 node's own disk | Role-2 disk (via snapshot) | — | `opencode.db` + config + state + workspaces | Node-granted disk (≥ planning floor, measured staging) | Node-local only; never object-store-backed live SQLite | Yes (owned volume) | Local | Official paths (troubleshooting) | Bundled with node | Snapshots queue locally (bounded), alert | Restore onto standby disk | Encrypted snapshot export | Dies with node → snapshots externalize risk | **CONDITIONALLY QUALIFIED** (inherits role 1/2 BLOCKED) |
| 5 | Session backup storage | **Cloudflare R2** | Local Termux copy (transfer/restore only) | B2 (role 6) | Encrypted snapshot objects + manifests | Free allowance (verify exact GB-month at signup; no egress fees) | Object store ≠ POSIX FS; lifecycle caps required | Durable objects | HTTPS API from nodes | Prior-pass pricing/docs check | Cloudflare Free; no card (verify G2); paid-plan activation prohibited | Uploads fail→retry/local queue; promotion still possible from older verified snapshots | Newest verified generation seeds promotion | Full export via API | Cloudflare-account correlation (§4) | **CONDITIONALLY QUALIFIED** |
| 6 | Secondary encrypted backup | **Backblaze B2 ≤10 GB — iff G2 proves no payment method required** | Local copy (already role 5 secondary) | Second R2 bucket in a *separate* Cloudflare account (operational overhead; still same provider) | Second ciphertext copy, hard lifecycle cap | First 10 GB free; then $6.95/TB-mo (prior-pass check) | 10 GB hard cap + 80% alerts | Durable objects | HTTPS API | Prior-pass check (https://www.backblaze.com/cloud-storage/pricing) | **Card/invoice per prior check → likely UNQUALIFIED; G2 decides** | Cap breach ⇒ delete oldest (lifecycle), never pay | R2 remains primary; loss of B2 = reduced redundancy, not outage | Full export via API | Billing-creep if account billable | **UNVERIFIED → CONDITIONALLY QUALIFIED iff G2 passes, else UNSUITABLE (dropped)** |
| 7 | Coordination database | **Cloudflare D1** | **Turso Free** | Supabase Free; Neon Free | Ledger + writer epoch (small tables, Ledger Spec) | D1: 5M reads/day, 100K writes/day, 5 GB (re-verify G2). Turso: 100 DBs, 5 GB, 500M reads/mo, no card (checked 2026-12-15) | D1 `batch()` atomic; replicas never for fencing. Turso now Supabase-governed (terms risk) | Managed durability | Workers binding / HTTPS | D1 API docs (batch/session semantics, checked) | Free plans; no card | Queries fail → coordinator fails closed (safe outage) | Human-approved registry swap + migration; never mid-incident auto-migrate | SQL export | Single-account Cloudflare correlation (§4) | **CONDITIONALLY QUALIFIED** |
| 8 | Durable task ledger | D1 tables (role 7) | Turso/Supabase/Neon port (schema is portable SQL) | **Upstash Redis — transport/cache only, never source of truth** (Free: 250 MB, 500K cmds/mo, persistence yes, **strong consistency: No** — checked 2026-12-15) | Tasks/leases/approvals/audit/epoch | As role 7; Upstash commands metered | Idempotency + CAS discipline (Ledger Spec) | As role 7 | As role 7 | D1 docs; Upstash pricing page | Free; Upstash card only on upgrade (stay Free) | Pause leases; workers checkpoint-then-stop | Epoch re-read on recovery; stale writers fenced | SQL-level portability by design | Ledger loss = F13 entry condition | **CONDITIONALLY QUALIFIED** |
| 9 | Secure ingress | **OpenTunnel hosted relay** (`anomalyco/opentunnel`) | **Cloudflare Tunnel** | Self-hosted OpenTunnel (needs qualified host + MySQL DB) | App HTTPS/WSS → node loopback daemon | Hosted: vendor Fly.io free relay (terms **UNVERIFIED**). CF Tunnel: Free zone/tunnel quotas | Blind TLS (hosted); route ≠ auth; RT-06/AN-02 must pass | n/a (stateless relay) | Public TLS → bridge → node | Upstream README/server docs; `opencode pair --remote` | Hosted: none stated (verify G2). CF: Free account (+zone) | Relay down ⇒ app offline, node intact (F4); switch to alternate ingress | Origin/route cutover behind stable name (Doc 11) | Config-as-code rebuild | Vendor dependency (hosted) or host correlation (self-hosted) | **CONDITIONALLY QUALIFIED** (AN-02 + G2 terms) |
| 10 | Private networking | **Tailscale Personal** | **NetBird Free** | Headscale (self-hosted, needs host); ZeroTier Personal (non-commercial) | Node↔coordinator↔admin mesh | Tailscale $0: 6 users, unlimited user devices, 3 ACL groups (extra tagged $1/mo — never enable). NetBird €0: 5 users/100 machines | Mesh only — never the app path | n/a | WireGuard-based mesh | Prior-pass pricing checks | Free tiers; no card | Enrolment caps fail closed; existing nodes unaffected | Re-enrol nodes on alternate mesh (planned migration, not mid-incident) | Nodes portable via re-enrolment | SaaS control-plane dependency | **CONDITIONALLY QUALIFIED** |
| 11 | DNS & stable endpoint | **User domain on Cloudflare DNS** (e.g. `oc.<domain>`) | Tunnel hostname as de-facto endpoint (weaker continuity) | Free-subdomain DNS (reputation/terms risk — not selected) | Stable name for pairing (`--url`) + monitors | Zone free **once a domain is owned** | Domain registration itself may cost money → **blocked until user supplies a domain** or accepts tunnel-hostname endpoint | n/a | DNS resolution only (not security) | Doc 11 design | Registrar may require payment → G2 decision | Resolution failure = availability-only loss (SE-04) | Fallback: tunnel URL with full auth | Name is portable across ingresses | Registrar/account correlation | **BLOCKED** (no domain yet) → CONDITIONALLY QUALIFIED thereafter |
| 12 | Monitoring & health checks | **UptimeRobot Free** | GitHub Actions scheduled probes | Node-agent heartbeats (in-mesh) | External ingress + readiness probes | 50 monitors, 5-min interval, no card (prior-pass check) | Detection only — never recovery | n/a | HTTPS probes | Pricing page (prior pass) | Free; no card | Monitors beyond cap simply absent — design stays ≤50 | Alternate probe path (Actions) covers gaps | Probe definitions in registry | 5-min granularity bound | **CONDITIONALLY QUALIFIED** |
| 13 | Quota monitoring | **Ledger cron probes** (Workers cron reading provider usage APIs/pages) | Manual dashboard review (monthly Z-audit) | UptimeRobot keyword monitors on status endpoints | Per-provider quota burn + 80% pre-alerts | Within Workers/D1 free allowances | Probes are quota-cheap by design; thresholds §3 | Ledger rows | API/HTTPS | Doc 5 §4–5 design | Bundled with roles 7/12 | `FREE_QUOTA_EXHAUSTED` pause; redistribute eligible work early | Scheduler re-placement (Doc 1 §5.3) | n/a | Probe failure must itself alert (dead-man's switch) | **CONDITIONALLY QUALIFIED** |
| 14 | CI/CD & automated validation | **GitHub Actions** | — | — | PR CI, restore-test jobs, doc lint/secret sweep | Public-repo minutes; private allowances (keep tiny) | Ephemeral; timeouts; no secrets beyond OIDC-scoped | Artifacts only (metadata) | GitHub-hosted | Prior-pass checks | GitHub account; overage billed on paid plans — stay in allowances | Jobs fail closed at quota | n/a (non-critical path) | Workflow-as-code | GitHub-account correlation with broker targets | **CONDITIONALLY QUALIFIED** (CI role only) |
| 15 | Recovery orchestration | **Coordinator (Workers) + runbooks** invoking adapters | Human-executed runbooks (always available fallback) | GitHub Actions restore-test workflow | Promotion/failover sequencing per Fencing Spec | Coordination allowances | Promotion automation gated on FZ suite; human path always exists | Ledger-audited | Mesh + provider APIs | Fencing/Recovery specs (design) | Bundled | Fail closed; page human | n/a (it *is* the recovery path) | Runbooks in repo | Coordinator outage = safe outage (guards self-fence) | **CONDITIONALLY QUALIFIED** (design; untested) |
| 16 | Logging & audit storage | **Ledger `audit_log` + encrypted R2 exports** | Node-local journald/files (inside snapshots) | GitHub Actions artifacts (metadata only) | Append-only events; node logs role-tagged (`role=server`) | Within D1/R2 allowances | Metadata-only by construction; heap dumps treated as secrets | Ledger durability + exports | Mesh/API | Official log paths (troubleshooting) | Bundled | Export lag acceptable; ledger remains record | Restore from ledger/export | Export portability | Same-account correlation w/ ledger | **CONDITIONALLY QUALIFIED** |

**Not selected (researched, rejected for any primary role):** Netlify Free (300-credit serverless/functions/blob — **UNSUITABLE** for the daemon; possible static-helper use only, EXPERIMENTAL, unused by default); Vercel Hobby (Fluid 4 CPU-h/mo, Sandbox/Daemons-Beta 5 CPU-h/mo, 1 GB Blob — usage-capped and *cannot purchase overage on Hobby*, an admirable fail-closed; still ~2 orders of magnitude short of 24/7 → **UNSUITABLE** for server/worker roles, helper-only at most); Render/Railway free, Deno Deploy (sunset Apr 2027), Fly.io, AWS/Azure/GCP trials, Northflank (payment method) — see Qualification Matrix. Upstash Redis Free is retained **only** as a non-authoritative transport/cache alternative (no strong consistency on Free — never fencing truth).

## 3. Capability matrix (labels per this prompt §7)

| Capability | Primary candidate | Secondary | Free allocation | Restrictions | Tested? | Replacement procedure | Label |
|---|---|---|---|---|---|---|---|
| Compute (server) | Qualified-node slot (G2) | 2nd slot | n/a | §2 minimums | No | Provision another qualified slot; snapshot-restore | **BLOCKED** |
| Compute (workers) | Qualified slots | GitHub Actions (CI jobs) | Allowances | Category boundaries | No | Re-lease tasks | **BLOCKED** (slots) / CONDITIONALLY QUALIFIED (CI) |
| Persistent storage | Node disk | Snapshot restore | Node-granted | Local only | No | Restore on new node | CONDITIONALLY QUALIFIED |
| Database (ledger) | D1 | Turso | §2 rows 7–8 | Replica/fencing rules | No | Human-approved migration | CONDITIONALLY QUALIFIED |
| Object storage | R2 | B2*/local | Free allowances | Ciphertext only | No | Re-upload; alternate destination | CONDITIONALLY QUALIFIED |
| Networking (mesh) | Tailscale | NetBird | Free tiers | Never app path | No | Re-enrol (planned) | CONDITIONALLY QUALIFIED |
| Ingress | OpenTunnel hosted | CF Tunnel | Free/terms TBD | AN-02 gate | No | Cutover behind stable name | CONDITIONALLY QUALIFIED / UNVERIFIED (hosted terms) |
| DNS | User domain @ Cloudflare | Tunnel hostname | Zone free; domain may cost | G2 | No | Provider transfer / fallback URL | **BLOCKED** (no domain) |
| Orchestration | Workers coordinator | Human runbooks | Free allowances | Untested automation limits | No | Manual procedure | CONDITIONALLY QUALIFIED |
| Monitoring | UptimeRobot | Actions probes | 50×5-min | Detection only | No | Alternate probe path | CONDITIONALLY QUALIFIED |
| CI/CD | GitHub Actions | — | Allowances | Ephemeral | No (in this system) | n/a | CONDITIONALLY QUALIFIED |
| Recovery | Coordinator+runbooks | Manual | Bundled | FZ-gated automation | No | Manual F13 order | CONDITIONALLY QUALIFIED |

## 4. Correlated failure domains (independence honesty)

| Domain | Components sharing it | Consequence | Mitigation in design |
|---|---|---|---|
| Cloudflare **account** | Workers (coordination+quota cron), D1 (ledger), R2 (backups), CF Tunnel alt., DNS zone | Account suspension kills control plane + backups + alt. ingress together | Ledger secondary = Turso (different account); ingress primary = OpenTunnel (different vendor); local backup copy survives; DNS fallback = tunnel URL. **Residual:** simultaneous Cloudflare-account loss still degrades control plane to human-runbook mode — documented, accepted at $0. |
| Server **node host** | Session DB, workspaces, (self-hosted relay if co-located), local snapshot queue | Host loss = writer loss | Never co-locate self-hosted relay with sole writer if independence is claimed; external encrypted snapshots bound loss (RPO target). |
| **GitHub account/org** | CI, restore-tests, broker targets, this documentation | Account restriction halts CI + git ops | Ledger/audit live outside GitHub; restore-test alternate = node-local job. |
| **Sponsor/account** for slots 1–3 | Primary + standby if same sponsor | Correlated compute loss | Policy: standby must be a *different* provider/account/region than primary; registry enforces independence annotation. |
| **Single user identity** | All accounts registered to one person | Person-level failure (lost credentials) | Access-recovery runbooks (Doc 13 §5); key custody documented. |

Two components are counted as independent backups **only** if they share none of: host, account, region, network path, storage system. By that rule R2+B2 (different vendors/accounts) count; R2+second-R2-bucket (same account) do **not** fully count and are labelled accordingly.

## 5. Cooperation procedures (summary; normative detail in companion specs)

- **Capacity/quota discovery:** node agents + Workers-cron probes refresh registry rows (health, quota headroom, expiries) on cadence; scheduler reads registry only — never provider marketing pages at runtime.
- **Workload distribution:** server-role workloads → slots 1/2 only (single-writer); task workloads → leased workers by capability/quota; backup/monitoring/recovery workloads → their role providers. Unsafe migration (writer role to unqualified host, task without checkpoint) ⇒ pause, record, alert.
- **Quota exhaustion playbook:** detect at 80% (Warning) → redistribute eligible stateless/task work → Critical (95%) → stop new leases on that provider → Exhausted → `FREE_QUOTA_EXHAUSTED` state; resume on reset (human-recorded for monthly quotas). No paid transition exists in code.
- **Simultaneous-failure order (F13):** ledger authority → verified data copy → compute promotion → ingress cutover → task resumption. One recovery at a time, in dependency order.
- **Activation of a new provider:** registry record with evidence+date → qualification label → adapter conformance (health/capacity/quota) → staging acceptance for its role → enabled for that role only. Removal is the reverse (drain → revoke → record).

## 6. Thresholds (monitoring/quota states)

`NORMAL` <70% quota · `WARNING` 70–85% (alert, start redistribution of eligible work) · `CRITICAL` 85–100% (stop new leases/placements on provider; writer continues) · `EXHAUSTED` hard limit (fail-closed pause) · `UNAVAILABLE` provider error/suspension (F11/F13 handling). Health states mirror: HEALTHY / DEGRADED / DOWN / UNKNOWN. (Normative home: `ZERO_COST_COMPLIANCE_MATRIX.md` §4 as amended.)

*Selections are explicit; BLOCKED roles are labelled, not filled with invented providers. Implementation and deployment have NOT started.*
