# OA-4 Tier-A+ Pilot Report (2026-12-21, $0, free mesh)

Generated: 2026-12-21T04:05:22.271Z by `scripts/oa4-pilot.mjs` (owner-approved 2026-12-21).
Fixture hash: `e7f886fe9a3a932376d85a4735ecc80bab5636ac073fff161f80ef1992d9d6b7` · trials/cell: 5 · tasks: 8 · executions: 160
Protocol: pre-registered in `data/oa4-pilot-protocol.json` before trials (hash-gated).
Pinned model (arm B): `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` — rule: env OA4_PINNED_MODEL; free candidates: null
Scope limits (read before quoting any number): deterministic accept-set scoring only (no judge); temperature 0; A-vs-B mixes model choice with system logic (facade aliases cannot pin an arbitrary upstream model); C/D are within-gateway policy ablations; free-tier rate limits can depress scores and are reported as errors, not hidden. **This is NOT a model-strength claim. Tier-B remains gated behind OA-4 budget (deferred by owner, $0).**
Cost: $0 list price (free tiers). Token/quota consumption is real even at $0.
Amendment 2026-12-21 (run 2, disclosed): run 1 pinned model google/gemma-4-26b-a4b-it:free returned upstream HTTP 429 on 40/40 arm-B calls (shared-pool rate limit) — arm B run-1 result was 0/40 pass, 40 errors, published in run-1 output. Amended selection rule: largest-context free TEXT model answering a registration probe with HTTP 200 + non-empty content (gemma pair 429; lyria family audio-output; nemotron-3.5-lightning empty-at-64-tokens; intellect-4/glm-5.3 429) → nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free. HTTP 429 transport retries (max 2, backoff) added and counted per-trial in JSON; facade 502s are never retried. Fixture hash, tasks, arms, trials, thresholds unchanged.

## Per-arm summary

| Arm | Label | n | Pass rate | 95% CI | Errors | Mean latency ms |
|---|---|---|---|---|---|---|
| A | gateway smart (full system) | 40 | 0.625 | [0.473, 0.777] | 14 | 3588 |
| B | bare pinned free model (direct) | 40 | 1.000 | [1.000, 1.000] | 0 | 917 |
| C | gateway fast (speed policy) | 40 | 0.700 | [0.556, 0.844] | 12 | 2969 |
| D | gateway smart, max_tokens=48 (budget ablation) | 40 | 0.200 | [0.074, 0.326] | 32 | 1795 |

## Per-task pass counts (× trials)

| Task | A | B | C | D |
|---|---|---|---|---|
| color-sky | 2 | 5 | 4 | 1 |
| arith-add | 5 | 5 | 3 | 2 |
| opposite-hot | 2 | 5 | 2 | 3 |
| capital-fr | 3 | 5 | 3 | 0 |
| leap-days | 4 | 5 | 5 | 1 |
| translate-thanks | 4 | 5 | 3 | 1 |
| synonym-rapid | 3 | 5 | 3 | 0 |
| arith-mul | 2 | 5 | 5 | 0 |

## Failures published (59/160)

- arm D · arith-mul · trial 4 · want `56` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · leap-days · trial 0 · want `366` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · leap-days · trial 1 · want `366` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · color-sky · trial 4 · want `blue` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · translate-thanks · trial 3 · want `gracias` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · synonym-rapid · trial 0 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · translate-thanks · trial 1 · want `gracias` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm C · capital-fr · trial 2 · want `paris` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · synonym-rapid · trial 1 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · leap-days · trial 3 · want `366` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · opposite-hot · trial 1 · want `cold` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · translate-thanks · trial 2 · want `gracias` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · synonym-rapid · trial 4 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · arith-mul · trial 0 · want `56` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · capital-fr · trial 0 · want `paris` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · capital-fr · trial 4 · want `paris` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · capital-fr · trial 2 · want `paris` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · translate-thanks · trial 4 · want `gracias` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · capital-fr · trial 1 · want `paris` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · synonym-rapid · trial 2 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · arith-mul · trial 2 · want `56` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm D · color-sky · trial 2 · want `blue` · got `(empty)` · error: HTTP 502 (HTTP 502)
- arm A · arith-mul · trial 2 · want `56` · got `8 × 7 = 56`
- arm D · arith-mul · trial 3 · want `56` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · color-sky · trial 4 · want `blue` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · capital-fr · trial 0 · want `paris` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · opposite-hot · trial 4 · want `cold` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · opposite-hot · trial 2 · want `cold` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · arith-mul · trial 1 · want `56` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · color-sky · trial 1 · want `blue` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · synonym-rapid · trial 2 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · arith-add · trial 4 · want `42` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · translate-thanks · trial 2 · want `gracias` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · arith-add · trial 3 · want `42` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · color-sky · trial 3 · want `blue` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · opposite-hot · trial 4 · want `cold` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · color-sky · trial 0 · want `blue` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · color-sky · trial 0 · want `blue` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · arith-add · trial 2 · want `42` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · opposite-hot · trial 1 · want `cold` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · arith-add · trial 0 · want `42` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · synonym-rapid · trial 2 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · arith-add · trial 4 · want `42` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · synonym-rapid · trial 1 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · capital-fr · trial 3 · want `paris` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · capital-fr · trial 0 · want `paris` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · capital-fr · trial 4 · want `paris` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · opposite-hot · trial 0 · want `cold` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · opposite-hot · trial 4 · want `cold` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · opposite-hot · trial 0 · want `cold` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · arith-mul · trial 4 · want `56` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · arith-mul · trial 1 · want `56` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · translate-thanks · trial 3 · want `gracias` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · leap-days · trial 1 · want `366` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · translate-thanks · trial 0 · want `gracias` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm A · color-sky · trial 2 · want `blue` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · leap-days · trial 4 · want `366` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm C · synonym-rapid · trial 3 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 503 (HTTP 503)
- arm D · synonym-rapid · trial 3 · want `fast|swift|quick|speedy` · got `(empty)` · error: HTTP 503 (HTTP 503)

## Reproduce

```bash
node scripts/oa4-pilot.mjs            # full pilot (protocol hash-gated)
OA4_TRIALS=3 node scripts/oa4-pilot.mjs  # only valid BEFORE first registration
```

---

## Interpretation addendum (written after run 2, same day)

Run 1 (fresh free-tier quotas): arm A 40/40 pass, arm C 40/40 pass, arm D
11/40 (29× HTTP 502 budget rejections), arm B 0/40 (40× upstream HTTP 429,
gemma shared pool). Run 2 (after ~320 pilot calls had consumed free-tier
quota; amended pinned model + 429 backoff): arm A 25/40 (14× HTTP 503),
arm B 40/40 (0 errors, 917 ms mean), arm C 28/40 (11× 503, 1× 502),
arm D 8/40 (21× 502, 11× 503).

Findings, honestly bounded:

1. **Correctness-when-answered is ~perfect everywhere** on these trivial
   deterministic tasks: across arms A/C only ONE wrong-content answer in
   run 2 (and zero in run 1). The differentiator is availability, not
   answer quality at this difficulty.
2. **The gateway's current weakness is sustained-load availability.**
   HTTP 503 = `no_free_provider_available` (circuits tripped after
   repeated failures/rate-limits; by design there is no paid fallback).
   Post-pilot `/health` confirms the mesh in `degraded_single_or_few_legs`
   (openrouter circuit open, kilo half_open) — the pilot measurably
   disturbed the system it measured (observer effect, disclosed).
3. **Bare-direct (arm B) was fastest and error-free in run 2 conditions —
   but run 1 proves the symmetric failure**: a single bare model's shared
   free pool returned 429 on 40/40 calls. Neither path dominates across
   conditions; free-tier pools fail in different ways at different times.
4. **Budget ablation (arm D) behaves as designed**: at max_tokens=48,
   reasoning legs return empty content and the gateway fails closed with
   HTTP 502 (21/40 in run 2, 29/40 in run 1) instead of returning empty
   completions. Tight budgets on reasoning models are a real footgun.
5. **No superiority claim is licensed by this pilot in either direction.**
   Sample is tiny (8 trivial tasks), conditions shifted between runs, and
   the A-vs-B model confound stands. Tier-B (comparable conditions,
   authorized budget) remains the only path to a strength claim and is
   still deferred by owner decision ($0).

Plumbing proven: pre-registration hash gate, seeded randomized order,
deterministic scoring, disclosed 429 retries, failures published,
evidence JSON preserved (`data/oa4-pilot-results.json`).
