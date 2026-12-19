# Consolidated External Services Onboarding (Phase C — user-owned)

Status: GitHub + Cloudflare **code** complete to L1–L3(local) (see gap matrix).
Nothing below exists yet. The user personally creates/owns every account and
supplies scoped credentials. **Never send passwords in chat.** Prefer scoped
API tokens / OAuth connection flows injected via environment/secret stores.

Account identity intended for Cloudflare: `auxqent@gmail.com` (user confirms).

## 1. Cloudflare (account above) — REQUIRED for edge roles
Roles: Worker ingress (B1), D1 ledger DB (B2), R2 backup storage (B3),
Tunnel/DNS (B4). Config prepared: `workers/ingress/{wrangler.toml,src/index.js}`,
`migrations/d1/0001_init.sql`, adapters in `src/adapters/`.
| Item | Detail |
|---|---|
| Free tier | Workers Free, D1 Free (5M reads/day, 100K writes/day, 5 GB prior-checked), R2 10 GB free (egress free), Tunnel free. Re-verify at onboarding. |
| Payment method | Not required on Free plans (re-verify); never add a card under strict-$0 policy without explicit rule change. |
| Permissions needed | Account-scoped: Workers Scripts Edit, D1 Edit, R2 Edit (bucket-scoped token preferred), Tunnel Edit, DNS Edit (only if custom domain). |
| Credentials to supply | Scoped API token(s) + account ID + zone ID (if domain). Inject via env/secret store; never commit. |
| Onboarding steps | 1) Confirm account. 2) Create D1 db `oc-ledger-staging`. 3) Apply `0001_init.sql` (staging). 4) Create R2 bucket `oc-backups-staging` (+ lifecycle rule). 5) Deploy Worker (staging route) + `wrangler secret put INGRESS_TOKEN`. 6) Create tunnel -> origin (node). 7) Run adapter L3 suites. |
| Verification | `npm test` adapter suites pointed at staging (G3), D1Ledger parity vs real D1, R2 roundtrip, Worker auth/proxy probes. |

## 2. Compute node(s) — REQUIRED, BLOCKED (G2)
Roles 1–3 (primary/standby/worker). No qualified $0 daemon-capable node exists
today (ADR-016/018). Options in the sponsorship draft
(`SPONSORSHIP_APPLICATION_DRAFT.md`, NOT submitted):
- A. Sponsored/donated Linux arm64 or x86_64 (SSE4.2/popcnt/AVX/AVX2), ≥20 GB
  persistent disk, daemons allowed, no idle sleep, no card. User approves and
  submits any application in their own identity.
- B. User-owned/donated hardware (specs per `compute.mjs` qualification).
- C. Explicit strict-$0 rule change (superseding ADR + requalification) — not
  recommended; would re-open card-required providers by name only.
Verification: `evaluateNodeQualification()` on measured adapter reports +
pinned Linux daemon launch + AN-01 pairing.

## 3. Stable domain (role 11) — OPTIONAL (interim tunnel hostname works)
Only if the user wants a branded stable endpoint. Registrar may cost money —
skip unless owned already. DNS then lives in Cloudflare (role above).

## 4. Secondary backup (B2) — OPTIONAL
BackBlaze B2 first 10 GB free **only if** no payment method is required to hold
the account (UNVERIFIED — check at onboarding; if a card is required, drop B2
entirely; R2 + node-local snapshots remain). Never a live DB — ciphertext only.

## 5. Independent DB alternative (Turso) — OPTIONAL
Only if D1 correlated-failure risk (single Cloudflare account) is unacceptable.
Turso Free (Supabase-governed) as ledger alternative behind the same interface.

## 6. Monitoring (UptimeRobot Free) — OPTIONAL
50 monitors/5-min, no card. Post-G3 only; local monitor logic already fail-closed.

## Onboarding sequence (single pass, after G3 approval)
1. Cloudflare account confirm + scoped tokens -> D1/R2/Worker/Tunnel staging.
2. Compute node acquisition (G2 path chosen) -> Linux daemon + ingress origin.
3. AN-01 with user's physical Android device + recorded app build.
4. Full staging suites (RT/IN/DT/BK/LT/FZ/SE/NT/SC/Z/AN) -> evidence report.
5. G5 security review -> G6 production approval -> G7 deploy -> G8 verify.
