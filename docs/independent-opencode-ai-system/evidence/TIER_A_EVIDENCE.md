# Tier-A Evidence Report (local, $0, deterministic)

Generated: 2026-12-16T07:20:58.910Z by `scripts/tier-a-report.mjs` (reproducible: `npm run report:tier-a -- <out.md>`).
Fixture set hash: `52516a01d65cf587543681c32f0da1fab49177cb9d84c19a3267ab8a347591d2` (18 cases, 7 held-out).
Scope: deterministic local engines only (egress, intent, planner DAG, workforce contracts).
This is NOT a model benchmark. Tier-B (Astra 6.3 / Fable 5.2) remains BLOCKED (U5: no authorized budget). No scores invented.
Cost: $0 (no provider calls). CI method: mean ± 1.96·sd/√n over ≥5 seeded trials; identical trials ⇒ degenerate CI width 0 (reported honestly).

## Core suite (arm A, full system)
- Overall pass rate: 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000)
- Held-out generalization: 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000)
- Persistent failures: none

| Category | Pass rate CI |
|---|---|
| planning | 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000) |
| orchestration | 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000) |
| security | 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000) |
| reasoning | 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000) |

## Ablations (egress arms over full corpus)
| Arm | Meaning | Pass rate (first trial) | Mean CI |
|---|---|---|---|
| A | full | 1.0000 | 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000) |
| B | bare declared-class only | 0.7778 | 0.7778 [0.7778, 0.7778] (n=5, sd=0.0000) |
| C | full+scan | 1.0000 | 1.0000 [1.0000, 1.0000] (n=5, sd=0.0000) |
| D | minus egress | 0.7222 | 0.7222 [0.7222, 0.7222] (n=5, sd=0.0000) |

## Notes
- Failures, when present, are published per-case in `ioais_benchmark_runs.result_json` and listed above; nothing is hidden.
- Held-out fixtures are never tuned on; generalization is reported separately from dev fixtures.
- Randomized (seeded) case order per trial; order is recorded in each run artifact.
