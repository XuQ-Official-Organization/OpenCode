# Final OpenCode App Server Architecture

**Document:** `docs/architecture/FINAL_OPENCODE_APP_SERVER_ARCHITECTURE.md`
**Date:** 2026-12-15
**Branch:** `docs/final-multi-provider-architecture` (documentation only, unmerged)
**Status discipline:** Research completed · Design completed · **Code not implemented · Tests not run · Staging not verified · Production not approved · Production not deployed**
**Scope guard:** This document is exclusively about remotely hosted infrastructure for the official OpenCode Android App server. It is not about Claude Fable, Astra, AI-model orchestration, or any separate AI platform. "Multi-provider" means infrastructure providers only (compute, storage, networking, relay, orchestration, backup, monitoring, recovery).
**Prior evidence base:** `FREE_ZERO_COST_24X7_OPENCODE_RESEARCH.md` Passes 1–24 (same branch family, PR #2). This finalized set supersedes planning summaries in Pass 24 where they conflict; it does not alter verified facts recorded there.
**Implementation boundary:** No implementation has started. No cloud resources created, no accounts created, no DNS/secrets changed, no Termux Bridge modified, no pull request merged. See §15.

---

## 1. Project scope

### 1.1 In scope

- A remotely hosted, official `opencode serve` runtime reachable from the official OpenCode Android App.
- Persistent sessions, workspaces, configuration, audit records, and task state held remotely, independent of the phone.
- Multi-provider infrastructure cooperation: a provider registry, compute adapters, a durable task ledger, single-writer fencing, encrypted backups, private networking, monitoring, and recovery procedures.
- Strict zero-cost operation (§10), best-effort 24/7 availability, secure connectivity, and explicit failure behaviour.

### 1.2 Explicitly out of scope

- Making the Android phone a server, gateway, relay, or always-on node; running a permanent Termux server; consuming phone compute/battery for server execution or requiring the phone to stay powered on.
- AI model providers, model benchmarking, paid AI fallback, and any capability programme (previously "Phase B") before Phase A is implemented, connected, tested, secured, and verified. Native OpenCode provider configuration may remain an ordinary feature inside OpenCode; it is not the focus here.
- Combining with unrelated repositories or infrastructure projects.
- Any claim of guaranteed 24/7 availability. No verified strict-$0 provider contract supports that claim (§11, Document 2).

### 1.3 Capability language (used consistently in all six documents)

| Tier | Meaning |
|---|---|
| Guaranteed | Backed by a provider contract/SLA *and* tested in staging. Nothing in this design is in this tier at strict $0. |
| Best-effort | Designed to run continuously when free resources and providers cooperate; interruptions are expected and handled, not promised away. |
| Conditional | Works only if named conditions hold (account terms, quota, capacity, on-device test). |
| Experimental | Insufficient evidence or untested; a practical test is specified before reliance. |
| Unsupported | Cannot work with the stated platform constraints (e.g. a long-lived daemon on an edge-functions-only runtime). |

## 2. Architecture principles

1. **Phone is a client only.** The Android app connects over a secured endpoint; closing the app, rebooting the phone, or killing Termux must not affect the server.
2. **One app-facing writer.** Exactly one OpenCode Server instance owns the live session database at any time. Federation never shares one live SQLite file read-write across instances.
3. **Integrity over availability.** When ownership is ambiguous, the system fails closed (stops accepting writes) rather than risking split-brain corruption.
4. **Provider neutrality by registry + adapter, not by assumption.** Every provider is inventoried with limits, health, eligibility, and failure policy (§5.2). No component hardcodes a single host.
5. **Zero cost is a safety property.** Paid features must be disabled or absent, quotas must fail closed, and trial credits must never be presented as permanent infrastructure.
6. **Backups are not recovery.** A backup counts only after a restore succeeds (§8).
7. **Monitoring is not availability.** Health checks detect; they do not heal. Recovery is a separate, tested procedure.
8. **Least privilege for workers.** Workers receive short-lived, repo-scoped, task-scoped credentials from a broker; they never receive the GitHub App private key or unrestricted tokens.
9. **Evidence before reliance.** Every provider claim carries a source URL and check date; unverified claims are labelled and gated by a named practical test.
10. **Design before implementation.** Nothing in this set authorizes deployment; execution requires explicit user approval after review (Document 3, gates G0–G6).

## 3. System overview

The design is **Model E (Hybrid)** selected from Models A–D (§4): one authoritative OpenCode Server (Model A) with a prepared cold standby (Model B), designed so independent worker nodes can join under a durable ledger (Model C), coordinated by a provider-neutral placement layer (Model D) *only where qualified nodes exist*. At strict $0 today, no qualified always-on compute node was verified (Document 2), so the honest deployed shape — once a node is approved and obtained — is Model A/B best-effort, with C/D components implemented in staging but not relied upon for availability until qualified nodes pass acceptance tests.

```mermaid
flowchart LR
  subgraph Phone["Android phone (client only)"]
    APP["Official OpenCode<br/>Android App"]
  end
  subgraph Ingress["Secure ingress (provider-neutral)"]
    OT["OpenTunnel pairing relay<br/>(self-hosted relay preferred)"]
    CF["Cloudflare Tunnel<br/>(alternative, conditional)"]
  end
  subgraph Control["Control plane"]
    REG["Provider Registry"]
    ORCH["Compute Orchestration<br/>Layer (adapters)"]
    LEDGER[("Task ledger<br/>Cloudflare D1 (Free)<br/>or equivalent eligibility-checked DB")]
    BROKER["Credential Broker<br/>(short-lived, repo-scoped)"]
  end
  subgraph Compute["Compute providers (adapters)"]
    W1["Node A — primary OpenCode Server<br/>(single writer, own disks)"]
    W2["Node B — cold standby<br/>(own disks, promoted only via ledger lease)"]
    W3["Workers A/B… (independent nodes,<br/>isolated worktrees)"]
  end
  subgraph Data["Independent data services"]
    R2[("Cloudflare R2<br/>encrypted backups")]
    B2[("Backblaze B2 ≤10 GB cap<br/>second encrypted copy*")]
    LOCAL[("Local copy on user device<br/>(transfer/restore only)")]
  end
  MON["UptimeRobot Free monitors<br/>+ ledger cron health probes"]
  GHA["GitHub Actions<br/>(CI / restore-test jobs only)"]
  APP -->|"HTTPS/WSS + pairing + Basic auth"| OT
  APP -.->|"HTTPS/WSS (conditional)"| CF
  OT --> W1
  CF -.-> W2
  ORCH --> REG
  ORCH --> LEDGER
  ORCH --> W1
  ORCH --> W2
  ORCH --> W3
  BROKER --> W1
  BROKER --> W3
  W1 -->|"encrypted snapshots"| R2
  W1 -->|"encrypted snapshots"| B2
  W2 --> R2
  MON -->|"probe"| OT
  MON -->|"probe"| W1
  GHA -->|"restore-test / CI"| R2
```

\* B2 second copy is conditional on the account/payment-method terms in Document 5; if a payment method is required merely to hold the account, B2 drops out under the strict no-card rule and R2 + local copy remain.

## 4. Model selection (summary; full comparison in Document 2 §7)

| Model | Verdict |
|---|---|
| A — Primary + independent services | **Viable best-effort core.** One OpenCode Server, separate storage/network/monitoring/backup providers. |
| B — Primary + cold standby | **Viable best-effort addition.** Second node on an independent provider, promoted only through snapshot-restore + ledger lease with fencing. |
| C — Distributed workers | **Designed, conditionally usable.** Independent workers under ledger leases; adds throughput/isolation only when qualified nodes exist. Never multi-writer on the session DB. |
| D — Provider-neutral orchestration | **Designed as a thin registry/adapter/placement layer.** Full autonomous multi-cloud scheduling is rejected: unjustified complexity and cost-risk at $0. |
| **E — Hybrid (selected)** | A + B now (when a node is approved), C/D components built in staging and enabled per qualified node. This is the strongest evidence-based selection; it does not fabricate a cluster. |

## 5. Component architecture

### 5.1 OpenCode Server Core (official runtime)

- Runtime: official `opencode serve`, version **pinned** (evidence base checked release `v2.5.1`, 2026-12-09, with `SHA256SUMS`; the exact version must be re-confirmed against the installed Android app in staging test T1, Document 3).
- Auth: Basic auth, username always `opencode`; password from `OPENCODE_PASSWORD` environment/secret store. If the variable is unset the server generates a new password per start, breaking pairings — therefore production configuration **must** set a stable secret. A plaintext server password was previously observed in a local Termux log; rotation and log scrubbing are approval-gated housekeeping, values are never reproduced in documents.
- Readiness: `GET /api/info` (unauthenticated liveness/readiness probe behind ingress; detailed API is authenticated).
- Persistence (Docker or bare-metal equivalent): `/root/.local/share/opencode` (sessions/state) and `/root/.config/opencode` (config) on volumes owned by that node only.
- Pairing: official pairing links expire in 5 minutes; a paired app stays paired until the server password changes. The OpenTunnel route URL is **not** authentication.
- Upgrades: controlled — pin version, snapshot before upgrade, verify checksum, keep previous version until post-upgrade checks pass, rollback by restoring snapshot + prior binary.
- Compatibility: verify against the *actual installed* Android app version on-device (test T1/T2). Experimental APIs are marked as such; no invented API capabilities.

### 5.2 Infrastructure Provider Registry

A versioned inventory (documented in Document 2; implemented in staging as data, not code yet) with one record per provider service:

`id · type (compute/storage/network/orchestration/monitoring) · supported services · resources · free-tier limits · health · availability · eligibility (QUALIFIED / CONDITIONALLY QUALIFIED / UNQUALIFIED / EXPERIMENTAL) · credentials reference (name only, never value) · cost-risk class · failure policy · recovery capability · source URLs · checked date · required practical test`.

No provider is hardcoded into components; adapters read this registry. Changing a provider means adding/requalifying a record, not redesigning the system.

### 5.3 Compute Orchestration Layer

Responsibilities: maintain registry health; check workload eligibility (runtime type, duration, disk, arch, quota headroom); place the primary server, standby, and workers; detect failure; perform *controlled* failover (promote standby only via §7 protocol). Implementation form at $0: small stateless services on platforms that can host them (e.g. Cloudflare Workers Free for API/ledger access) calling provider adapters (SSH/API/agent per node). **Serverless platforms must not be asked to run the OpenCode daemon** — they coordinate; nodes execute.

### 5.4 Persistent Data Layer (ownership model)

| Data class | Owner (single writer) | Store | Notes |
|---|---|---|---|
| OpenCode sessions / live state | The one promoted OpenCode Server node | Node-local SQLite under its own data dir | Never shared live across nodes; replicated only via consistent snapshots |
| Configuration | Primary node; standby receives via snapshot | Node-local config dir | Secrets injected from secret store, not committed |
| Workspace files | Node executing the task | Node-local isolated worktree | Results/artifacts pushed back as checkpoints; no shared live FS |
| Task ledger | Coordinator (D1 Free in reference design) | Remote relational DB | Tasks, leases, fencing tokens, idempotency keys (§6) |
| Approval records | Coordinator/ledger | Ledger + immutable audit log | Human approvals for sensitive ops; never weakened |
| Audit records | Coordinator | Append-only store | Token metadata only (id, scopes, expiry), never token values or keys |
| Credentials | Broker + secret store | Per-node references | GitHub App private key stays central; workers get short-lived installation tokens |
| Backups | Backup agent on primary | R2 (+ conditional B2) + local copy | Encrypted before leaving the trusted node (§8) |

Rules: single-writer ownership per data class; fencing token on every ownership change; snapshots taken with the DB quiesced or via SQLite backup API/`VACUUM INTO` to a consistent file, checksummed, then encrypted.

### 5.5 Task Coordination

Durable state machine in the ledger: `CREATED → VALIDATED → AUTHORIZED → APPROVED (if sensitive) → SCHEDULED → LEASED → RUNNING → CHECKPOINTED → SUCCEEDED | FAILED | DEAD_LETTER | CANCELLED`. Every transition is compare-and-set with (a) an **idempotency key** per logical operation, (b) a **lease** (expiry + heartbeat) per assignment, and (c) a **monotonically increasing fencing token**; writes carrying a stale token are rejected. Retries are bounded; exhaustion moves the task to dead-letter for human review, never to a paid fallback.

### 5.6 Security and Credential Management

See §9 for the full model. Headlines: HTTPS/WSS everywhere; no public unauthenticated :4096; per-node revocable credentials; central GitHub App private key never distributed to workers; short-lived repo-scoped installation tokens minted per task with repo/owner/branch/commit authorization re-validated at claim time; audit log records metadata only.

### 5.7 Backup and Disaster Recovery

Nightly (and pre-upgrade / pre-promotion) consistent snapshots → checksum → client-side encryption → upload to R2 and, conditionally, B2 (≤10 GB hard cap) → restore-test job decrypts a copy in isolation and verifies integrity + boot-readiness. Retention: keep N daily + M weekly snapshots within free quotas; lifecycle rules delete expired objects (free-tier storage is finite). Full procedures: Document 4.

### 5.8 Monitoring and Health Management

External probes (UptimeRobot Free: 50 monitors, 5-minute interval, no card required — checked 2026-12-15) watch ingress + `/api/info`; ledger cron probes watch quota consumption and backup freshness; per-node agents report health/capacity to the registry. Alerting: provider-native email/push to the user. Monitoring **detects and notifies**; recovery actions are the Document 4 procedures, triggered by a human or by the staging-proven automation only.

## 6. Task coordination detail

- **Creation/validation:** Task record includes repo owner/name, branch, base commit SHA, requested operations, data class, and idempotency key. Validation rejects malformed or unauthorized requests before scheduling.
- **Authorization:** Checked at creation *and* re-checked at lease claim (installation still valid, repo/branch/commit still match). Tokens are minted only for the claimed task's scope.
- **Approval:** Sensitive operations (push, PR create/update, merge, release, deploy, prod data/secret changes, paid AI, external MCP) require recorded human approval. Approval is an auditable ledger transition, not a chat message.
- **Scheduling:** Placement considers provider eligibility, health, quota headroom, arch, and capability tags. Ineligible placement = task waits or dead-letters; it never silently escalates to a paid resource.
- **Execution:** Worker claims via lease+fencing, works in an isolated worktree clone, checkpoints results/artifacts to object storage, and commits status transitions with its fencing token. Stale-token writes are rejected and logged (split-brain guard).
- **Retry/cancel/recovery:** Lease expiry without heartbeat → task returns to schedulable with attempt count incremented; interrupted execution resumes from checkpoint or restarts idempotently; cancellation is a fenced transition workers must honour between checkpoints.

## 7. Single-writer, split-brain, and promotion protocol

1. Exactly one node holds the **writer lease** in the ledger for the session DB, with fencing token `F`.
2. Standby promotion (failure of primary, or manual): (a) verify primary lease expired/revoked; (b) increment fencing token; (c) restore latest verified snapshot onto standby's *own* disks; (d) start standby with the *same* server password; (e) repoint ingress (route/DNS) to standby; (f) announce new writer with token `F+1`. Any late write from the old primary carrying `F` is rejected by the ledger and by ingress routing.
3. **Never** file-sync a live SQLite DB between nodes (no rsync/Dropbox-style replication of the live file); only consistent snapshots move.
4. Network partition: minority partition cannot obtain/renew the lease and must refuse writes (fail closed). Data reconciliation after recovery = discard/branch the minority's uncommitted worktrees; the promoted writer's ledger history is authoritative; divergent checkpoints are quarantined for human inspection, never auto-merged into the session DB.

## 8. Backup and disaster recovery (summary)

- Schedule: daily automated snapshot each node that is writer; pre-change snapshots around upgrades, promotions, and config edits.
- Consistency: SQLite online-backup/`VACUUM INTO` snapshot file + workspace tarball + config (secrets excluded, re-injected at restore) → SHA-256 manifest → encryption (age/XChaCha20-Poly1305 or equivalent, key held by user/secret store, never with the backup).
- Destinations: R2 (primary, free-tier 10 GB-month class limits — verify at account creation), B2 second copy only if Document 5 conditions pass (≤10 GB, hard lifecycle cap, fail-closed), plus a local Termux copy for transfer convenience (not a server component).
- Verification: a backup is **UNVERIFIED** until a scheduled restore-test (GitHub Actions or a node-local job) decrypts, checksums, boots OpenCode against the restored data, and records the result. Restore failure pages the user and freezes promotion from that snapshot.
- Recovery objectives (best-effort, to be measured in staging): RPO ≤ 24 h (snapshot interval) once daily backups run; RTO = time to restore + promote on standby, target < 1 h, *not* guaranteed. See Document 4.

## 9. Security architecture

- **Ingress security:** App → OpenTunnel (blind TLS relay; self-hosted relay via `OPENTUNNEL_API` is the production-preferred form) or conditionally Cloudflare Tunnel → node. TLS terminates only at the node/relay design point documented per route; the relay must not be able to read credentials (blind TLS property of OpenTunnel). OpenCode Basic auth + pairing still required; route URL alone grants nothing.
- **No public unauthenticated port 4096.** The node's :4096 binds loopback or private mesh only; the only public path is the authenticated ingress.
- **Zero-trust mesh for nodes:** Worker↔coordinator traffic over Tailscale Personal ($0; ≤6 users, unlimited user devices, 3 ACL groups — never enable paid tagged resources) or NetBird Free (5 users/100 machines) or self-hosted Headscale/WireGuard where a node exists. Mesh membership is per-node revocable.
- **Credential broker:** Holds the GitHub App private key centrally (secret store). Mints installation tokens scoped to one repo + one task + short TTL; logs token *metadata* (installation id, repo, scopes, expiry, task id) only. Push/PR/merge/release/deploy remain human-approved regardless of token possession (tokens enable the git operation; policy gates its use).
- **Worker isolation:** One worktree + one checkout per task; no access to other tasks' data, no broker key, no lateral movement credentials; egress allowlisted where feasible.
- **Android:** Official app only; pairing QR/link flow; password rotation invalidates pairings and is the revocation lever for the app-facing credential.
- **Audit:** Append-only records for approvals, token mints, lease/promotion events, backup/restore results, and security events (auth failures, fencing rejections).

## 10. Zero-cost enforcement

Normative matrix: Document 5. Principles applied here:

- Every provider classified QUALIFIED / CONDITIONALLY QUALIFIED / UNQUALIFIED / EXPERIMENTAL with billing-risk fields (card required? billing activation? auto-upgrade? overage behaviour? fail-closed when quota exhausted?).
- Trial/promo credits (AWS $200/6-mo, Azure trials, Railway $5 trial, etc.) are **never** counted as permanent infrastructure.
- Any component that would require payment-method attachment under the strict rule is UNQUALIFIED (Document 5), even if the free tier is generous (e.g. Northflank Sandbox explicitly requires a valid payment method).
- Quota exhaustion ⇒ task pauses with `FREE_QUOTA_EXHAUSTED`, monitors alert, nothing auto-upgrades.

## 11. Limitations and honest verdict

- **Guaranteed 24/7 at strict $0: NOT achievable** from any verified provider or combination checked 2026-12-15. Best-effort 24/7 *design* is complete; availability depends on sponsored/community/conditionally-qualified nodes whose capacity, reclamation, and quota policies are outside our control.
- No qualified strict-$0 always-on compute node was found in Pass 16-style requalification extended by Document 2: hyperscaler free tiers are trials or card-gated, PaaS free tiers sleep/ephemeral/limit duration, edge/serverless cannot run the daemon, community/sponsored capacity carries renewal and no-SLA risk.
- Android compatibility of the exact installed app build against a remote pinned server is **unverified until on-device staging test T1/T2 runs** (it cannot be honestly claimed from docs alone).
- Cloudflare Tunnel as Android ingress is conditional pending the same on-device test; OpenTunnel is the primary candidate with a self-hosted relay for production.

## 12. Network architecture

```mermaid
flowchart TB
  APP["Official Android App<br/>(phone, client only)"] -->|"HTTPS/WSS, pairing, Basic auth"| RELAY["OpenTunnel relay<br/>self-hosted preferred / official pairing relay"]
  RELAY -->|"TLS to node<br/>:4096 loopback/private only"| NODE["OpenCode Server node<br/>single writer"]
  APP -.->|"conditional alternative"| CFT["Cloudflare Tunnel<br/>(cloudflared on node)"]
  CFT -.-> NODE
  NODE <-->|"private mesh: Tailscale Personal / NetBird Free / Headscale / WireGuard"| COORD["Coordinator + workers<br/>(never app-facing)"]
  COORD --> LEDGER[("Ledger DB")]
  NODE -->|"encrypted backups only"| OBJ[("R2 (+ conditional B2)")]
```

DNS: a user-owned domain is optional (custom hostname for the tunnel route); requirements and provider failure behaviour are in Document 4. No DNS change is made without explicit approval.

## 13. Data flow (task lifecycle)

```mermaid
sequenceDiagram
  participant U as User (Android App)
  participant S as OpenCode Server (single writer)
  participant L as Ledger
  participant B as Broker
  participant W as Worker node
  U->>S: task request (repo/branch/commit)
  S->>L: create + validate + idempotency key
  alt sensitive operation
    L-->>U: approval request recorded
    U->>L: human approval (auditable)
  end
  L->>W: lease (expiry + fencing token) via scheduler
  W->>B: request token (task-scoped)
  B-->>W: short-lived repo-scoped installation token
  W->>W: isolated worktree execution + checkpoints
  W->>L: fenced status/result writes (stale token rejected)
  L-->>S: result available to app
  S-->>U: sessions/results persist remotely
```

## 14. Architecture decisions (index)

Full records in Document 6 (ADR-001…). Headline decisions: strict no-card is absolute; OCI rejected-for-strict-$0 (comparator only); sponsorship applications not submitted during research; minimal custom coordinator preferred over autonomous orchestrators; OpenTunnel primary ingress (self-hosted relay for production); Cloudflare Tunnel conditional on on-device test; mesh = Tailscale Personal or NetBird Free; ledger on D1 Free (eligibility-checked alternatives documented); encrypted backups to R2 + conditional B2≤10 GB + local copy; UptimeRobot Free monitoring; Model E hybrid with A/B as the honest $0 deployed shape.

## 15. Deliverables & approval boundary

This finalized set comprises six documents (Document 1 = this file):

1. `FINAL_OPENCODE_APP_SERVER_ARCHITECTURE.md` (this file)
2. `MULTI_PROVIDER_INFRASTRUCTURE_RESEARCH.md`
3. `FINAL_REMOTE_SERVER_EXECUTION_PLAN.md`
4. `MULTI_PROVIDER_FAILURE_AND_RECOVERY.md`
5. `ZERO_COST_COMPLIANCE_MATRIX.md`
6. `ARCHITECTURE_DECISION_RECORDS.md`

Acceptance checklist (§16 of the Master Prompt) is assessed in Document 3 §10. **Explicit confirmation: implementation and deployment have NOT started.** No accounts, resources, DNS, secrets, or production settings were created or modified for this design; documentation lives only on `docs/final-multi-provider-architecture` in an unmerged PR, awaiting user review and explicit approval before any execution.

## 16. Sources (checked 2026-12-15 unless noted)

- OpenCode official docs & releases: https://opencode.ai/docs/ · https://api.github.com/repos/anomalyco/opencode/releases/latest (v2.5.1)
- OpenTunnel: https://github.com/okwn/opentunnel (MIT; blind TLS; `OPENTUNNEL_API` self-hosted relay) — verify repo URL at implementation gate G1.
- Cloudflare Tunnel / D1 / Workers AI pricing: https://www.cloudflare.com/plans/ · https://developers.cloudflare.com/d1/platform/pricing/
- Tailscale pricing: https://tailscale.com/pricing · NetBird pricing: https://netbird.io/pricing
- UptimeRobot pricing: https://uptimerobot.com/pricing/
- Provider pricing/terms verified 2026-12-15 in Document 2 (AWS, Azure, Railway, Render, Northflank, Deno, Supabase, Neon, Turso, Oracle, Backblaze, Fly.io, Koyeb).

*Unverified items are not silently promoted: on-device Android compatibility, Cloudflare Tunnel on Android, and every provider's account-creation/payment-method behaviour must be re-checked at the gates in Document 3.*
