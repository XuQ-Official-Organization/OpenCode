# UTAK — Model Provider Onboarding PLAN (plan mode; execution gated)

> **UPDATE 2026-12-20:** Owner named the provider **AétherX** (one API key, to be
> connected via `/connect`). The integration layer is BUILT + locally verified:
> `src/v1-live-adapter.mjs` (live OpenAI-compatible gateway adapter, fail-closed,
> $0 policy preserved, 13 synthetic tests). AétherX is undocumented (no public
> API found) → base URL/format/free-tier status need owner confirmation, and the
> key is not connected yet, so **live validation is PENDING**. See
> `UTAK_AETHERX_INTEGRATION.md` for status, the $0-policy tension, GitHub/
> Cloudflare access reality, and the runbook. U0a–U0d below still govern.

**Status: PLAN + integration layer built; live validation PENDING (no key, provider undocumented).**
Companion to `SESSION2_CLOSURE_REPORT.md`. Owner's stated goal: connect a real
model provider ("utak") and pursue — with evidence — being competitive against
frontier models (Astra 6.3 et al.) over time.

## 1. Honest framing (what "utak" can and cannot do)

- IOAIS is the **governance layer**, not the brain. It cannot make a model
  smarter. What it CAN do: route work to the best *eligible* model, **measure
  performance with reproducible evidence**, and **refuse superiority claims
  that lack receipts** ($0 policy + Tier-B gate + held-out generator).
- "Surpass Astra 6.3" is a legitimate goal, but the claim must be earned the
  same way everything else here is: executed benchmarks, frozen fixtures,
  independent verification — never vibes. The machinery for that already
  exists (Tier-A local harness, `benchmark-strengthen.mjs`, held-out
  generator, `validateBenchmarkClaim` blocks unearned claims).
- Future-proofing is architectural: models are **registered entries, not code
  paths** — a new/better model onboards as data (provider + model rows +
  qualification evidence), never a rewrite. When a model that beats Astra
  appears, the system can measure and adopt it without re-engineering.

## 2. What already exists (no rebuild needed)

| Piece | Where | State |
|---|---|---|
| Provider/model registry + $0 fail-closed eligibility | `registry.mjs` (`registerProvider`, `free_verified`, `free_eligible`, `assertRoutable`, `routeTask`) | tested (phase4) |
| Quota ledger (atomic, append-only) | `registry.mjs` consumeQuota (OA-3 fixed) | tested |
| Egress classification (D0–D4, secret scan) | `egress.mjs` / `v1-egress.mjs` | tested |
| Live execution sandbox for pipeline gates | `v1-live-runners.mjs` (OA-9) | tested (12) |
| Six-gate pipeline for code-change tasks | `v1-patch-pipeline.mjs` | tested incl. live e2e |
| Benchmark harness + claim gate | `benchmarks.mjs`, `scripts/tier-a-report.mjs`, `benchmark-strengthen.mjs`, `validateBenchmarkClaim` | tested |
| Provider probing (read-only) | `scripts/probe-providers.mjs` | available |
| Independence domains (verifier provenance) | `registry.mjs` domains + evidence | tested |

## 3. Decision points (OWNER — required before any execution)

- **U0a — Purpose (what is the brain FOR?):**
  (a) agent inference for the IOAIS 6-gate pipeline (patch tasks, verification
  support), (b) the OpenCode app's chat brain (server-side provider config —
  note: this lives with Session 1 / the app server, not inside IOAIS code),
  (c) both, in sequence. Recommendation: **(a) first** — it exercises the
  governance machinery end-to-end and stays inside Session 2's surface;
  (b) follows with the katawan phase.
- **U0b — Money stance:** stay $0 (free-tier-only providers; OA-4 remains
  deferred) OR approve a budget (OA-4) for paid/frontier reference models.
  Recommendation: **stay $0 for now** — free-tier routing + Tier-A local
  benchmarks already support honest comparison; budget only when a concrete
  comparison question justifies spend.
- **U0c — Provider candidates:** free-verified pool (e.g., OpenRouter free
  pool, Groq, Cloudflare Workers AI — already modeled in the seed) vs. others
  the owner prefers. Owner names; IOAIS qualifies before use.
- **U0d — Credential custody:** owner creates accounts; credentials enter via
  environment/secret store ONLY (never repo, never logs; canary + secret scans
  verify). No credential activation without explicit per-action approval.

## 4. Sequence (each step gated; $0 throughout unless OA-4 changes it)

1. **U1 Account + credentials (OWNER performs):** create chosen provider
   account(s); provision credentials outside the repo. IOAIS verifies
   cleanliness (secret scan + canary) before anything is stored.
2. **U2 Qualification (IOAIS, read-only):** gather free-tier evidence
   (docs/limits/ToS refs) → `registerProvider(freeVerified)` with evidence
   refs; models registered with `free_eligible` + `data_class_max`.
   Anything unverified stays unroutable (fail-closed).
3. **U3 Routing wiring:** `routeTask`/`assertRoutable` over registered
   candidates; independence domains recorded for verifier provenance; quota
   snapshots seeded from verified limits.
4. **U4 Live inference smoke:** one real task through the six-gate pipeline
   with live runners (OA-9) — e2e proof that governance + real model coexist;
   evidence artifact written; $0 enforced (cost_usd=0 checks stay on).
5. **U5 Baseline benchmark:** Tier-A local runs on the newly connected model
   (deterministic harness, frozen fixtures) → baseline record. Tier-B
   (reference-model comparison incl. Astra 6.3) ONLY if/when OA-4 is approved.
6. **U6 Ongoing competitiveness tracking:** periodic re-benchmark + held-out
   evaluation + drift detection; superiority claims only via
   `validateBenchmarkClaim`-clean evidence; adoption of better models =
   registration + qualification (no rewrites).

## 5. Boundaries (unchanged, restated)

- $0 mandatory spend until an explicit OA-4 budget decision; fail closed.
- No credential activation/rotation without explicit owner approval.
- Session 1 & Session 3 untouched; Session 2 branch remains local-only.
- Phase 11 (independent reviewer) + Phase 12 (staging/prod) remain release
  gates for DEPLOYMENT — utak work is development/local until then.
- No superiority claim without executed, reproducible, independent evidence.

## 6. Success criteria (measurable)

- U2: ≥1 provider registered free-verified with evidence refs; unroutable
  paths still fail closed (negative tests).
- U4: pipeline task COMPLETED with live inference + evidence artifact;
  0 secret hits; cost_usd=0 attested.
- U5: Tier-A baseline recorded; benchmark claim gate blocks any unearned
  comparison (negative test).
- U6: every "better model" adoption ships with qualification evidence +
  re-benchmark delta; no claim ever exceeds its receipts.

## 7. First owner action when ready

Answer U0a–U0d (one message is fine; each is answered individually and
recorded). Until then: PLAN ONLY — nothing is provisioned, nothing is spent.
