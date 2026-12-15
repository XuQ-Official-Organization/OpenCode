# Provider Qualification Matrix

**Document:** `docs/architecture/PROVIDER_QUALIFICATION_MATRIX.md` (Supporting Document 8)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5 draft)
**Rule:** QUALIFIED requires evidence on every applicable axis (card/billing, persistence, duration, CPU/RAM/disk, network, sustainability). Marketing tiers earn nothing. Detail + sources: `MULTI_PROVIDER_INFRASTRUCTURE_RESEARCH.md`; cost interrogation: `ZERO_COST_COMPLIANCE_MATRIX.md`.

---

## 1. Headline verdict

> **NO QUALIFIED COMPUTE PROVIDER AVAILABLE** for the persistent OpenCode Server node under the strict no-card, permanent-free rules, as of 2026-12-15.
>
> This is a *finding*, not a gap to paper over: every researched persistent-host candidate is trial-gated, card-gated, sleeping/ephemeral, capacity-unassured, or application/renewal-gated. The architecture therefore treats compute as an **externally-supplied, conditionally-qualified dependency** (sponsored/community/donated/owned) behind gates G2/G3, and never rates configured-but-unqualified services as cooperation.

## 2. Node technical minimum (what "qualified compute" must satisfy)

Derived from the official runtime (Compatibility Matrix): persistent Linux host; long-lived background process support (no sleep/idle-kill); persistent writable disk for SQLite + workspaces (sizing: measured in staging; planning floor ≥20 GB free beyond OS, to be validated RT-01); inbound reachability only via our ingress (loopback bind) + outbound HTTPS to GitHub/provider APIs; x86-64 with SSE4.2/popcnt/AVX/AVX2 **or** ARM64 with the arm64 build; restart survival (process supervisor + data on disk); snapshot/export rights on exit; no payment method attachable/required; terms permitting the workload.

## 3. Qualification matrix (compute)

| Provider | Persistent daemon | Disk persistence | Sleep/idle | Card/billing gate | Permanent-free | Confidence | Verdict |
|---|---|---|---|---|---|---|---|
| OCI Always Free | Yes* (*capacity errors documented) | 200 GB volume | **7-day idle reclamation** | Verification may apply (cohort-unverified) | Shape yes; capacity no | Medium | **UNQUALIFIED** (comparator) |
| AWS (new) | Trial-window only | Trial-window | Account closes ≤6 mo | Conversion-gated | **No — $100+$100 credits/6 mo** | High | **UNQUALIFIED** |
| Azure | Subscale shapes | Subscale | Trial expiry | Activation unverified per cohort | Trial-based | Low–Med | **UNQUALIFIED** |
| GCP | e2-micro class | Capped | Always-free caps | **Billing account required** | Partial/subscale | Medium | **UNQUALIFIED** |
| Fly.io | Yes | Yes | No | **Card + pay-as-you-go** | No | High | **UNQUALIFIED** |
| Northflank Sandbox | Yes ("always on") | Yes | No | **Payment method explicitly required** | $20/mo resources then billed | High | **UNQUALIFIED (strict)** |
| Render Free | **No** | **Ephemeral** | **Spin-down** | None for free | Preview tier (vendor: not production) | High | **UNQUALIFIED (core)** |
| Railway Free | **No** | Ephemeral-class | **Sleeps 5–10 min idle** | None per pricing page | $5/mo credits | Medium | **UNQUALIFIED (core)** |
| Koyeb | Unverified | Unverified | Unverified | Unverified | Unverified | Low | **EXPERIMENTAL** |
| Deno Deploy | No (edge JS) | No | n/a | — | **Sunset Apr 2027** | High | **UNQUALIFIED** |
| Cloudflare Workers | No (edge) | No | n/a | None (Free) | Free tier | High | **QUALIFIED — coordination only** |
| GitHub Actions | No (ephemeral CI) | No | Job timeouts | Allowances | CI allowances | High | **QUALIFIED — CI/restore-tests only** |
| Sponsored/community (e.g. Simafri-class) | Yes if terms allow | Yes if granted | Grant-dependent | None — *selection condition* | Renewal-dependent | Low until paperwork | **CONDITIONALLY QUALIFIED** |
| University/nonprofit programmes | Varies | Varies | Varies | Varies | Programme-dependent | Low (see §5) | **EXPERIMENTAL** |
| Owned/donated hardware | Yes | Yes | No (power/ISP-bound) | None | Hardware-life-bound | Medium | **CONDITIONALLY QUALIFIED** |

## 4. Qualification matrix (storage / database / network / monitoring)

| Service | Role | Key constraint | Verdict |
|---|---|---|---|
| Cloudflare R2 | Encrypted snapshots/artifacts | Free allowance (verify exact GB-month at signup); object store ≠ POSIX FS | CONDITIONALLY QUALIFIED |
| Cloudflare D1 | Task ledger | 5M reads/day, 100K writes/day, 5 GB (prior-pass check; re-verify at G2); `batch()` atomic (Ledger Spec) | CONDITIONALLY QUALIFIED |
| Supabase / Neon / Turso | Ledger alternatives | Pause-on-inactivity / scale-to-zero / Supabase-acquisition terms risk | CONDITIONALLY QUALIFIED (alternatives) |
| Backblaze B2 | 2nd encrypted copy ≤10 GB | First 10 GB free; **pay-method requirement unverified → drop if required** | CONDITIONALLY QUALIFIED iff G2 passes, else UNQUALIFIED |
| GitHub repos/releases | Docs + CI artifacts | Not a backup store; never private snapshots/secrets | CONDITIONALLY QUALIFIED (docs only) |
| OpenTunnel **hosted** relay | App ingress | Vendor-hosted on Fly.io w/ PlanetScale MySQL (`anomalyco/opentunnel` docs/server.md); free hosted terms/retention **UNVERIFIED** | CONDITIONALLY QUALIFIED (external dependency; T2-gated) |
| OpenTunnel **self-hosted** relay | App ingress | Needs own qualified host **+ MySQL-compatible DB**; same-node hosting = correlated failure | CONDITIONALLY QUALIFIED (only on a qualified host) |
| Cloudflare Tunnel | App ingress alt. | Needs Cloudflare account (+zone for hostname routes); `cloudflared` on node | CONDITIONALLY QUALIFIED (T2-gated) |
| Tailscale Personal | Node mesh | $0: 6 users, 3 ACL groups, 50 tagged resources (extra $1/mo — never enable) | CONDITIONALLY QUALIFIED |
| NetBird Free | Node mesh alt. | 5 users / 100 machines, €0 | CONDITIONALLY QUALIFIED |
| ZeroTier Personal | Node mesh alt. | 10 devices, non-commercial | CONDITIONALLY QUALIFIED (personal) |
| Headscale / WireGuard | Self-hosted mesh | Control/peers must host somewhere persistent | CONDITIONALLY QUALIFIED / EXPERIMENTAL |
| UptimeRobot Free | External monitors | 50 monitors, 5-min, no card | CONDITIONALLY QUALIFIED |

## 5. University / nonprofit / open-source programme survey (new in finalization)

Candidates considered for completeness; **none is qualified today** — eligibility is the blocker in every case, and no application was submitted (ADR-003/G2):

- **OSU Open Source Lab (OSUOSL)** — hosts open-source projects (VMs/build infrastructure) under application with project-eligibility criteria. Our use (a personal remote dev server) likely fails project criteria; treat as **UNVERIFIED eligibility**, evidence: https://osuosl.org (re-check criteria at G2 if pursued).
- **Hyperscaler nonprofit programmes** (Google for Nonprofits, Azure for Nonprofits, AWS nonprofit credits, TechSoup donations) — require registered-nonprofit status/verification. The operating entity here is an individual/GitHub org, not a registered nonprofit → **UNQUALIFIED on current facts**; revisit only if a qualifying legal entity exists.
- **University research cloud** (e.g. NSF ACCESS / Internet2 NET+ class programmes) — eligibility is institution-bound (students/faculty/projects); an individual applicant has no path → **UNQUALIFIED on current facts**.
- **Community free-VPS/sponsorship hosts** (Simafri-class, prior passes) — remain the only **CONDITIONALLY QUALIFIED** category, pending written terms (workload permission, no payment method, renewal, exit rights) verified at G2.

Honest consequence: if no candidate passes G2 paperwork, the correct outcome is *deployment stays blocked* — not a quiet downgrade to a sleeping PaaS or trial credit.

## 6. Registry record template (normative)

`provider_id · type · service · workload_classes · cpu/ram/disk (measured, not marketed) · persistence_model · sleep_policy · card_required · billing_activation · permanent_free_class (A–G) · qualification · confidence · evidence_urls · checked_date · health · availability · credentials_ref (name only) · cost_risk · failure_policy · recovery_capability · required_tests · renewal_date (if C/F)`

*Implementation and deployment have NOT started. No sponsorship application has been submitted.*
