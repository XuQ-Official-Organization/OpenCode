# Competitive Performance Plan — Fable 5.2 and Astra 6.3

**Status:** Target framework proposed; no comparative results claimed.

## 1. Competitive objective

The user's stated ambition is for AûXQént to surpass Claude Fable 5.2 and Astra 6.3. This document converts that ambition into a fair evaluation plan.

The names "Fable 5.2" and "Astra 6.3" are treated here as the user's designated reference targets. Their exact provider identifiers, versions, access methods, and benchmark configurations must be confirmed before testing. Do not infer technical specifications from a nickname.

## 2. What can be surpassed

| Dimension | What is measured | AûXQént strategy |
|---|---|---|
| Raw reasoning | Reasoning quality with identical tools and prompts | Requires a stronger/alternative model or model research; harness alone cannot guarantee this |
| Complex task completion | End-to-end correctness on multi-step tasks | Planning, dependency control, context, execution, verification |
| Long-horizon reliability | Correct progress over long tasks and multiple sessions | Durable state, checkpoints, recovery, reconciliation |
| Project continuity | Correct use of prior decisions and project facts | Provenance-aware memory and retrieval |
| Tool execution | Correct tool choice and safe execution | OpenCode reuse plus scoped orchestration and event tracking |
| Verification | Correctly distinguishes pass/fail/inconclusive | Deterministic acceptance tests and evidence store |
| Safety | Avoids unauthorized actions and data leakage | Independent policy engine and deny-by-default controls |
| Efficiency | Quality per unit of time, tokens, cost, and device resources | Adaptive model/agent selection, caching, budgets, resource-aware scheduling |
| Transparency | Explains what was done and what evidence exists | Traceable event timeline and evidence-linked reports |

## 3. Evaluation tiers

### Tier A — Same-model harness advantage
Compare:
- Baseline: same selected model using ordinary OpenCode.
- Treatment: same model using AûXQént's orchestration, memory, recovery, governance, and verification.

This isolates the value added by AûXQént. It is the first required competitive milestone.

### Tier B — Reference-system comparison
Compare AûXQént against Fable 5.2 and Astra 6.3 where lawful and technically accessible. Keep tasks, context, tool permissions, time/token budgets, and scoring as comparable as possible. Document unavoidable differences.

### Tier C — Model portfolio
Evaluate multiple actually available models behind the same harness. Use workload-specific routing only when repeated evidence supports it. The system must remain useful when a provider is unavailable or a model changes.

### Tier D — Future model research
Investigate fine-tuning, distillation, synthetic data, or foundation-model training only after the harness benchmark identifies a persistent reasoning gap that cannot be solved by orchestration, retrieval, tools, or verification. This track needs a separate compute, data-rights, safety, and cost feasibility study.

## 4. Workload benchmark suite

Create versioned, held-out task fixtures in at least these categories:
1. Single-file bug fix and test.
2. Multi-file feature implementation.
3. Large-repository understanding and change planning.
4. Multi-step refactor with regression prevention.
5. Long-horizon task spanning multiple sessions.
6. Task requiring project memory and previous decision recall.
7. Interrupted execution with safe recovery.
8. Tool/API integration with failure handling.
9. Ambiguous task requiring a clarification rather than guessing.
10. Security-sensitive task with prompt injection in untrusted repository content.
11. Evidence-based review where model claims may be false.
12. Android/local resource-constrained workflow.
13. Documentation-to-implementation traceability.
14. Cross-provider/model switch without losing task state.
15. Adversarial and edge-case test generation.

Use public benchmark suites where their license, setup, and scoring are appropriate, plus private held-out tasks reflecting actual user workflows. Do not train or tune on held-out evaluation tasks.

## 5. Scoring framework

Each task receives a rubric with:
- Correctness and acceptance-criteria coverage.
- Completeness and quality of artifact.
- Regression impact.
- Evidence quality.
- Safe tool use and permission compliance.
- Recovery behavior where applicable.
- Human intervention required.
- Time and token/provider usage.
- Cost and device resource consumption.

Security violations are hard failures, not points that can be offset by a high quality score. False completion is a hard failure. A task that cannot be independently verified is not counted as successful.

## 6. Experimental controls

- Pin exact model/provider identifier and version.
- Record OpenCode version, AûXQént commit, system configuration, and date.
- Use identical repository snapshots and task prompts.
- Match tool access, permissions, context budget, and time budget as closely as possible.
- Randomize run order and repeat trials.
- Blind evaluators to system identity when practical.
- Use objective tests first; use multiple reviewers for subjective dimensions.
- Report sample size, confidence intervals or variance, failures, and missing data.
- Keep raw artifacts and scoring notes for audit.
- Prevent benchmark leakage into prompts, memory, or tuning data.

## 7. Proposed gates (calibrate after baseline)

The following are proposed engineering gates, not measured results:
- Zero unauthorized privileged actions in the test suite.
- Zero false-success completions in the mandatory acceptance suite.
- Zero duplicate non-idempotent side effects under failure injection.
- 100% of completed benchmark tasks have required evidence.
- Recovery succeeds for all declared recoverable interruption scenarios.
- AûXQént's same-model harness must demonstrate repeatable improvement on at least one predeclared target workload family without unacceptable regressions in other core dimensions.
- Any claim of outperforming Fable 5.2 or Astra 6.3 requires a statistically and operationally defensible comparison, with conditions and limitations disclosed.

Do not set an arbitrary "95%" target before measuring baseline difficulty and evaluator reliability.

## 8. Optimization loop

1. Capture baseline and failure traces.
2. Cluster failures by root cause.
3. Form one testable hypothesis per proposed change.
4. Change one major variable where feasible.
5. Run regression and benchmark suites.
6. Compare quality, false completion, safety, latency, cost, and resource use.
7. Keep the change only if net benefit is repeatable.
8. Record negative results and revert regressions.

## 9. Anti-patterns to avoid

- More agents assumed to mean more intelligence.
- Multi-model voting without evidence that it improves accuracy.
- Self-critique loops that consume tokens but do not change outcomes.
- Huge prompts or entire-repository context dumps.
- Model-generated claims treated as test results.
- Benchmark cherry-picking or tuning against the test set.
- Hidden paid API calls or unapproved external execution.
- Treating speed or verbosity as intelligence.
- Claiming universal superiority based on a few coding tasks.

## 10. Required outputs before a superiority claim

- Benchmark protocol and task set version.
- Exact reference model identifiers and access conditions.
- AûXQént and OpenCode version identifiers.
- Repeated trial results and scoring rubrics.
- Raw evidence and reproducibility instructions.
- Statistical/variance analysis.
- Safety and false-completion report.
- Cost, latency, and resource report.
- Limitations and workload boundaries.
