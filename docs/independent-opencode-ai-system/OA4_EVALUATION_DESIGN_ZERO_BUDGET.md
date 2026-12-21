# OA-4 Evaluation Design — Zero-Budget Phase (Track C, 2026-12-21)

Status: **DESIGN ONLY, $0 (owner decision 2026-12-21).** This document
prepares the evaluation; it runs no paid benchmarks and invents no scores.
Building on: `BENCHMARK_AND_EVALUATION.md` (protocol), `BENCHMARK_METHODOLOGY.md`
(canonical entry), `src/benchmarks.mjs`, `scripts/tier-a-report.mjs`,
`src/v1-heldout-generator.mjs`, `src/v1-cost-ledger.mjs`.

## 1. Why this exists (honesty boundary)

Tier-A is TESTED but measures deterministic **local engines**, not models
(mean 1.0 on Tier-A says nothing about model quality). Tier-B — the only
honest path to any "kasing-lakas ni Astra" claim — is BLOCKED behind owner
decision **OA-4** (budget). Until OA-4 opens: no superiority claim, by the
plan's own rule. This zero-budget design makes the future paid run
pre-registered, comparable, and hard to Goodhart.

## 2. Protocol (carried over from BENCHMARK_AND_EVALUATION.md, unchanged)

Identical inputs, pinned versions/configs, comparable budgets, randomized
arm order, held-out fixtures (never tuned on), blinded adjudication, ≥5
trials per cell (more if CIs are wide), CIs reported, **failures published**,
artifacts preserved (`ioais_benchmark_runs`). Categories: reasoning, SWE,
research, autonomous execution, long-horizon planning, tool use, multi-agent,
memory, reliability, recovery, security, efficiency, generalization.
Scorecard: accuracy, completion, reliability, verified-%, recovery,
violations, cost/latency/quota, unseen-task generalization. **Losing honestly
is a designed outcome** that feeds the improvement cycle (CIE).

## 3. Zero-budget phase deliverables (this batch = design; build next, gated)

### 3.1 Pilot design (free mesh only, $0) — "Tier-A+"
Isolate the **system's** value from the model's, using the same pinned free
model in every arm so the comparison is about AétherX, not about whose model:
- **Arm A** — full gateway path (`aetherx/aetherx-smart`: routing, circuits,
  retries, compute-allocator budgets).
- **Arm B** — bare pinned model via the same upstream, no gateway logic.
- **Arm C** — model + equivalent tools/budget, no gateway (controls for
  "the gateway just buys more tokens").
- **Arm D** — gateway minus one module (ablation; rotates per run, e.g.
  allocator off, or single-provider forced).
This mirrors Tier-A's A/B/C/D ablation structure (`runAblation`) but against
live free endpoints. Cost stays $0 (free tiers); token spend is recorded by
`v1-cost-ledger` even at $0 list price, because quota is a real budget.

### 3.2 Pre-registration (anti-Goodhart, supplement #2)
Before any pilot run, a signed-in-repo protocol file records: hypotheses,
task set + fixture-set hash, trial count, pass thresholds, adjudication
method, and the exact report format. Results are reported against the
pre-registered thresholds — moving goalposts after seeing scores is
structurally impossible without a visible protocol amendment.

### 3.3 Fixtures & held-out discipline
- Frozen set: hash-pinned like Tier-A (`FIXTURE_SET_HASH` pattern).
- Held-out set: generated/rotated via `v1-heldout-generator`; held-out cases
  are never used for tuning prompts, routing weights, or budgets.
- Suite versioning: every run records suite version + fixture hash + gateway
  identity version (the audit trail already carries identity version).

### 3.4 Adjudication
1. **Deterministic checks first** (exact-match, test-suite pass, contract
   validation) — wherever a task admits one, it wins over any judge.
2. **Judge model second**, disclosed: judge identity/version recorded,
   blinded to arm labels, judge never adjudicates its own arm's outputs.
3. Disagreements between deterministic and judge verdicts are published,
   not resolved silently.

### 3.5 Evidence pack per run
`ioais_benchmark_runs` rows + a generated report (Tier-A report pattern):
per-cell mean ± 95% CI, per-category scorecard, cost/latency/quota per arm,
failure transcripts (redacted), fixture hash, protocol version, seeds.
Report generator is a future build item (`scripts/oa4-pilot-report.mjs`,
sketch only here) reusing `summarizeRuns` from `benchmarks.mjs`.

## 4. Pilot runbook sketch ($0, executes AFTER design gate)

1. Pin protocol + fixtures (hash committed).
2. Smoke: 1 task × 4 arms × 1 trial — plumbing, ledger, redaction check.
3. Full pilot: ≥5 trials/cell, randomized order, budget-capped by token
   quota (free-tier limits respected; circuit breakers intact).
4. Publish report incl. failures; feed losses into CIE backlog.
5. **No model-strength claim is licensed by the pilot** — it measures the
   *system-vs-bare-model* delta on free models only.

## 5. Tier-B gate (OA-4, owner-only, unchanged)

Tier-B vs Astra 6.3 / Fable 5.2 requires, before any spend: authorized budget
(amount + hard cap), verified comparable access, identical conditions
checklist (same tasks, budgets, adjudication as §2), and a pre-registered
protocol amendment. Substitutes and invented scores remain prohibited.
A Tier-B loss is a publishable, acceptable outcome.

## 6. Decisions needed from owner at the gate

1. Approve pilot build ($0, free tiers) — yes/no.
2. Later, separately: OA-4 budget amount for Tier-B — deferred by owner
   decision today ("design only, $0").
3. Judge-model disclosure acceptable? (deterministic-first mitigates)
