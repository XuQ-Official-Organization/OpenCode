# Benchmark and Evaluation (Module 17)

Tier A (first, $0-executable): same pinned free model — A full system,
B bare model, C model + equivalent tools/budget, D system minus module
(ablation). Tier B (BLOCKED, U5): vs Astra 6.3 + Fable 5.2 with verified
access + authorized budget; no substitutes, no invented scores.

Protocol: identical inputs, pinned versions/configs, comparable budgets,
randomized order, held-out fixtures (never tuned on), blinded adjudication,
≥5 trials (more if CIs wide), CIs reported, failures published, artifacts
preserved (`ioais_benchmark_runs`). Categories: reasoning, SWE, research,
autonomous execution, long-horizon planning, tool use, multi-agent, memory,
reliability, recovery, security, efficiency, generalization. Scorecard:
accuracy, completion, reliability, verified-%, recovery, violations,
cost/latency/quota, unseen-task generalization. Losing honestly is a
designed outcome feeding the CIE.
