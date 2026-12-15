# Zero-Cost Compliance Matrix

**Document:** `docs/architecture/ZERO_COST_COMPLIANCE_MATRIX.md`
**Date:** 2026-12-15
**Branch:** `docs/final-multi-provider-architecture` · **Status:** Research/design completed · No accounts created · No payment methods attached · No charges incurred or possible under this design as written
**Rule restated:** TOTAL ZERO COST. No required credit cards, paid subscriptions, paid hosting/storage/bandwidth/AI, automatic paid upgrades, paid fallbacks, surprise charges, automatic expansion, or trial credits presented as permanent infrastructure. A service advertised as "free" is never classified permanent-free on marketing alone.

---

## 1. Cost classification taxonomy

| Class | Meaning | Treatment |
|---|---|---|
| A | Permanent-free (no expiry, no card) | Usable if other criteria pass |
| B | Quota-free (permanent but hard-capped; fails closed at cap) | Usable with quota monitors + fail-closed design |
| C | Sponsorship/grant with renewal | Usable only conditionally; renewal risk documented |
| D | Trial/promo credits | **Never** counted as infrastructure |
| E | Free only with payment method attached | **UNQUALIFIED under strict rule** |
| F | Community-donated, no SLA | Conditional; exit plan mandatory |
| G | Paid / pay-as-you-go | Rejected |

Qualification overlay (Master Prompt §4): QUALIFIED / CONDITIONALLY QUALIFIED / UNQUALIFIED / EXPERIMENTAL.

## 2. Per-service interrogation (the 12 questions)

For every candidate service the following were investigated: ① card required? ② billing activation required? ③ payment method required? ④ usage limits? ⑤ inactivity suspension? ⑥ deletion/reclamation? ⑦ bandwidth limits? ⑧ persistent storage included? ⑨ genuinely free indefinitely? ⑩ unexpected charges possible? ⑪ paid features disablable/absent? ⑫ fails closed at quota exhaustion?

| Service (role) | ①②③ Card/billing/payment | ④ Limits | ⑤⑥ Suspension/reclaim | ⑨ Permanent? | ⑩ Surprise-charge risk | ⑪⑫ Disable/fail-closed | Class + Verdict |
|---|---|---|---|---|---|---|---|
| Sponsored/community VPS (primary node candidate) | None — *condition of selection* | Per written grant (CPU/RAM/disk/egress caps) | Renewal-dependent; reclaim on non-renewal | No — renewable grant | None if no payment method exists to charge | No paid features exist; scheduler pauses at caps | **C/F — CONDITIONALLY QUALIFIED** (terms verified at G2; exit plan mandatory) |
| User-owned/donated hardware (node candidate) | None | Physical/ISP limits | Power/ISP/hardware failure | As long as hardware lives | None | N/A; fail-closed by design | **F — CONDITIONALLY QUALIFIED** |
| OCI Always Free (comparator) | Payment verification *may* apply by cohort — unverified per-account | 1,500 OCPU-h + 9,000 GB-h/mo; 200 GB volume | **7-day idle reclamation; home-region lock; capacity errors** | Shape permanent; capacity not | Low inside limits; account conversion risk outside design | Limits fail by reclamation, not clean pause | **UNQUALIFIED (strict)** — comparator only (ADR-002) |
| AWS Free Tier (new accounts) | Conversion to Paid plan is the only charge path; account still payment-instrument associated at signup in practice | $200 credits over 6 months total | **Account closes at 6 months or credit exhaustion** | **No (Class D)** | Charges begin only on conversion — but conversion pressure is the trap | Credit exhaustion = closure, not pause | **D/G — UNQUALIFIED** |
| Azure free offers | Activation/payment verification cohort-dependent (unverified) | $200/30-day credit + subset always-free (subscale shapes) | Trial expiry | No (credit) | Trial-conversion risk | Expiry, not pause | **D — UNQUALIFIED** |
| GCP free | **Billing account (payment method) required** | Trial credit; always-free e2-micro caps | Trial expiry; always-free region/egress caps | Partial (subscale) | Overage billed once billing account exists | Caps exist but billing relationship already formed | **E/D — UNQUALIFIED** |
| Fly.io | **Card required** | Billed per allocation | N/A (paid) | No | **Yes — pay-as-you-go** | Requires spend limits vigilance | **G — UNQUALIFIED** |
| Northflank Sandbox | **Valid payment method explicitly required** | Up to $20/mo resources included | "Always on" (no sleep) | Free resources, but E-class gate | **Yes — usage beyond $20/mo billed to the method** | Hard-cap proof required; not assumed | **E — UNQUALIFIED (strict)** ⭐ technically fits, policy rejects |
| Render Free | No card for free instances (per docs) | Bandwidth/minutes allowances; spin-down | **Sleep + ephemeral FS** | Preview tier ("not for production" per vendor) | Low on Free; upgrade pressure only | Sleeps (wrong kind of fail) | **B (helpers) — EXPERIMENTAL; UNQUALIFIED as node** |
| Railway Free/Trial | No card required (per pricing page) | $5/mo credits (Free) / $5 one-time 30 d (Trial); 0.5–1 GB RAM | **Sleep after 5–10 min idle (Free)** | Credits recur on Free but capability sleeps | Beyond-credit behaviour must be verified before any use | Unverified fail-closed | **D/B — EXPERIMENTAL; UNQUALIFIED as node** |
| Koyeb free | Unverified | Unverified | Unverified | Unverified | Unverified | Unverified | **EXPERIMENTAL — not selected** |
| Cloudflare Workers Free (coordination) | No card for Free plan | CPU/request quotas; overage fails on Free (prior check) | Downgrade-safe failure modes | Free tier ongoing | None on Free (no paid plan activated) | **Fails closed at quota** | **B — QUALIFIED (coordination only)** |
| Cloudflare D1 Free (ledger) | No card for Free | 5M reads/day, 100K writes/day, 5 GB total | None known; queries fail at limits | Free tier ongoing | None on Free | **Fails closed** | **B — CONDITIONALLY QUALIFIED** |
| Cloudflare R2 Free (backups) | No card for Free (verify at signup) | 10 GB-month class allowance (verify exact current figure at G2) | Lifecycle deletion only | Free tier ongoing | Drift into billable only if paid plan activated — prohibited by policy + alerts | Lifecycle caps + 80% alerts | **B — CONDITIONALLY QUALIFIED** |
| Backblaze B2 | **Card/invoice payment (prior check)** | First 10 GB free; then $6.95/TB/mo; egress terms after 3× | None known | Free tier ongoing | **Yes beyond 10 GB if billing exists** | Hard 10 GB lifecycle cap required | **B if no payment method required, else E — CONDITIONALLY QUALIFIED only under G2 proof; droppable without redesign** |
| Supabase Free (ledger alt.) | No card for Free | 500 MB DB/project class limits | **Project pause on inactivity (Free)** | Free tier ongoing | None on Free | Pause ≠ clean fail-closed for a ledger | **B — CONDITIONALLY QUALIFIED (alternative)** |
| Neon Free (ledger alt.) | No card for Free | Usage-capped compute; scale-to-zero | Compute suspends (by design) | Free tier ongoing | None on Free | Cold starts; quota pauses | **B — CONDITIONALLY QUALIFIED (alternative)** |
| Turso Free (ledger alt.; now Supabase-governed) | No card required (explicit) | 100 DBs, 5 GB, 500M reads/mo, 10M writes/mo, 3 GB syncs/mo | Terms/roadmap risk post-acquisition | Free tier ongoing | None on Free | Quota errors fail closed | **B — CONDITIONALLY QUALIFIED (alternative)** |
| Deno Deploy | — | Edge quotas | **Sunset April 2027** | No | — | — | **UNQUALIFIED (sunset + wrong runtime class)** |
| GitHub Actions (CI/restore-test) | GitHub account; billing only if quotas exceeded on paid plans — stay within free allowances | Public-repo minutes; private allowances; job timeouts | Ephemeral by design | CI allowances ongoing | Private-repo overage is billed — mitigated by keeping jobs tiny/public-repo docs workflows | Job failure at quota (fail-closed) | **B — QUALIFIED (CI only)** |
| OpenTunnel (ingress) — **corrected** | None for the software; **hosted relay is vendor-run (Fly.io + PlanetScale MySQL, upstream docs)** — hosted free terms UNVERIFIED, check at G2 | Hosted: vendor bridge limits; self-hosted: our host quotas + MySQL DB need | Relay host failure = F4; self-hosted-on-same-node = correlated with node | Software indefinite; hosted service terms pending | None at $0 tiers | Route loss fails closed (no unauth fallback) | **A (software) — CONDITIONALLY QUALIFIED (AN-02-gated; hosted terms unverified OR self-host only on a qualified failure-independent host)** |
| Cloudflare Tunnel | No card for Free | Tunnel/route quotas per Free plan | Zone/account issues | Free tier ongoing | None on Free | Tunnel down = closed (safe) | **B — CONDITIONALLY QUALIFIED (T2-gated alternative)** |
| Tailscale Personal (mesh) | No card ($0 Personal) | 6 users; unlimited user devices; 3 ACL groups; 50 tagged resources, **extra tagged = $1/mo each** | Policy limits | Free tier ongoing | **Only if paid tagged resources enabled — prohibited + audited** | Tagged-resource creation disabled by policy | **B — CONDITIONALLY QUALIFIED** |
| NetBird Free (mesh alt.) | No card (€0) | 5 users, 100 machines | Policy limits | Free tier ongoing | None at tier | Enrolment caps fail closed | **B — CONDITIONALLY QUALIFIED** |
| ZeroTier Personal (mesh alt.) | No card | 10 devices, 1 network, non-commercial | Terms-bound | Free tier ongoing | None | Device cap fails closed | **B — CONDITIONALLY QUALIFIED (personal use only)** |
| Headscale (mesh ctrl) | None (self-hosted) | Our node quotas | Host-node fate | Software | None | Self-controlled | **A (software) — CONDITIONALLY QUALIFIED (needs node)** |
| UptimeRobot Free (monitors) | No card required (explicit) | 50 monitors, 5-min interval | Monitor caps | Free tier ongoing | None on Free | Checks simply stop beyond caps — alerts designed within caps | **B — CONDITIONALLY QUALIFIED** |

## 3. Billing-risk register

| # | Risk | Control |
|---|---|---|
| BR1 | Payment method attached "just in case" enables surprise charges (Northflank/GCP patterns) | **Prohibited.** No component may require a payment method under strict rule; account-creation checklist verifies absence |
| BR2 | Free→Paid plan auto-upgrade on quota breach | Stay on Free plans; quota alerts 80%; fail-closed pauses (`FREE_QUOTA_EXHAUSTED`); monthly bill-export audit ($0 expected) |
| BR3 | Trial credits masking real burn rate, then cliff (AWS/Railway patterns) | Trial-class services excluded from permanent roles; burn tracked against *permanent* quotas only |
| BR4 | Tailscale tagged-resource creep ($1/mo each) | Audited zero tagged resources; ACL change review |
| BR5 | B2 storage creep beyond 10 GB | Hard lifecycle cap + 80% alert; B2 droppable (R2+local remain) |
| BR6 | R2/D1 drift via paid-plan activation clicks | Account-admin runbook: Free plan only; second-person check at G2 |
| BR7 | Sponsored node renewal lapse ⇒ sudden loss | Renewal calendar + 30-day warning alarms + exit drill (T28) rehearsed in staging |
| BR8 | Private-repo Actions minutes overage | Restore-test jobs kept minimal; prefer public-repo workflows for docs/CI; monthly minutes review |

## 4. Fail-closed behaviour specification

When any quota exhausts: (1) new task creation returns `FREE_QUOTA_EXHAUSTED` with the exhausted resource named; (2) scheduler stops new leases/placements; (3) running tasks checkpoint then pause; (4) backup jobs switch to local-only queue (bounded) and alert; (5) monitors keep reporting (they are quota-cheap by design); (6) **no code path exists** that attaches payment methods, activates paid plans, or purchases top-ups. Resume is automatic on quota reset *only* for transient daily quotas; monthly/grant quotas resume by human decision recorded in the ledger.

**Threshold states (provider-finalization pass):** `NORMAL` <70% · `WARNING` 70–85% (alert + redistribute eligible work early) · `CRITICAL` 85–100% (stop new leases/placements on that provider; writer continues) · `EXHAUSTED` hard limit (fail-closed pause above) · `UNAVAILABLE` provider error/suspension (Doc 4 F11/F13). The scheduler consults remaining-quota state *before* placement; nearing exhaustion triggers early redistribution of stateless/task workloads only — writer-role loads never migrate on quota signals alone (fencing rules govern). Normative topology home: `PROVIDER_SELECTION_AND_TOPOLOGY.md` §§5–6.

## 5. Zero-cost compliance tests (gate-blocking)

| ID | Test | Pass criterion |
|---|---|---|
| Z1 | Account inventory audit | Every account listed; zero payment methods attached; every plan = Free/grant |
| Z2 | Billing export review | $0.00 across all providers for the trailing period; evidence filed |
| Z3 | Quota-exhaustion simulation (staging) | Fail-closed pause observed; zero charges; alert fired (links T19) |
| Z4 | Tagged/paid-feature sweep | Zero paid features enabled anywhere (Tailscale tagged = 0, no paid plans, no auto-renewals) |
| Z5 | Trial-credit purge check | No permanent component depends on Class-D credits (config/registry review) |
| Z6 | Renewal calendar drill | Sponsored-node renewal reminder fires in staging; exit runbook locatable in <5 min |

Z1–Z5 run before production approval (G4) and monthly thereafter; Z6 quarterly.

## 6. Four levels of zero-cost (finalization distinction)

| Level | Claim | State |
|---|---|---|
| 1. Zero-cost **design** | Architecture contains no paid dependency in any role | **VERIFIED** (this matrix + ADR-001/016) |
| 2. Zero-cost **account configuration** | Real accounts exist on Free plans with zero payment methods attached | **UNVERIFIED — no accounts created yet** (Z1 at G2 will evidence it; until then no such claim is made) |
| 3. Zero-cost **operational testing** | Staging runs a full cycle (incl. quota-exhaustion simulation) at $0.00 billed | **NOT APPLICABLE yet** (staging not built; Z3/IN-04 specified) |
| 4. Verified zero-cost **production operation** | Production evidence over time | **NOT APPLICABLE** — explicitly *not* claimed anywhere in this set |

Conflating level 1 with level 4 is prohibited; every document here claims only level 1.

## 7. Compliance statement

As designed, the architecture incurs **$0 recurring cost with no payment instruments in existence to charge**. The price of that guarantee is availability honesty: only Class B/C/F resources are used, quotas pause work instead of billing for it, and the permanent compute node itself remains the one external dependency still to be obtained under gate G2. Any future relaxation (e.g. accepting Northflank/OCI with billing guardrails) requires an explicit user rule change, a new ADR superseding ADR-001/002, and re-running Z1–Z6 — it cannot happen by drift.

**Explicit confirmation: implementation and deployment have NOT started.**

*Sources checked 2026-12-15 (official pages): aws.amazon.com/free · azure.microsoft.com pricing · cloud.google.com/free · railway.com/pricing · render.com/docs/free · northflank.com/pricing · deno.com/deploy/pricing · supabase.com/pricing · neon.tech/pricing · turso.tech/pricing · developers.cloudflare.com (D1/R2/Workers pricing) · backblaze.com pricing · tailscale.com/pricing · netbird.io/pricing · uptimerobot.com/pricing · oracle.com/cloud/free + OCI Always Free docs. Cohort-dependent activation behaviours are marked unverified rather than assumed.*
