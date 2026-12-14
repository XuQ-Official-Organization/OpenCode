# Verification and Benchmark Strategy

**Status:** Proposed evaluation plan; no benchmark results claimed.

## 1. Core principle

Compare the same base model in two conditions:
- **Baseline:** selected model + normal OpenCode workflow.
- **Treatment:** same model + AûXQént harness around OpenCode.

Keep task, repository snapshot, environment, tools, permissions, time/token budget, and acceptance criteria identical. Randomize order where practical and repeat trials to account for variance.

## 2. Metrics

- Task success rate against objective acceptance criteria.
- Correctness and regression rate.
- False-completion rate.
- Evidence completeness and reproducibility.
- Recovery success after injected interruption.
- Unauthorized action count (target: zero).
- Duplicate side effects (target: zero).
- Median and tail latency.
- Token/provider usage and cost where observable.
- Human intervention frequency.
- Resource overhead on Android/local runtime.

## 3. Test families

1. Short coding and debugging tasks.
2. Multi-file feature implementation.
3. Long-horizon tasks with dependencies.
4. Context retrieval across sessions.
5. Interrupted execution and recovery.
6. Provider/server/network failure.
7. MCP and permission boundary tests.
8. Ambiguous requirements and clarification.
9. Adversarial repository/web content.
10. Verification tasks designed to expose false claims of completion.

## 4. Acceptance thresholds

Set numerical thresholds only after collecting a baseline. Security invariants are immediate: zero unauthorized production/staging writes, zero unapproved external MCP execution, zero secret disclosure, and zero false success state in the acceptance suite.

AûXQént is considered beneficial only if improvements are repeatable and do not come with unacceptable cost, latency, or safety regressions.

## 5. Benchmark governance

- Pin model/provider version where possible.
- Record model identity and date.
- Preserve task fixtures and scoring rubric.
- Separate deterministic tests from subjective ratings.
- Report sample size and confidence/variance.
- Publish negative results and regressions.
- Do not compare against Claude Fable 5.2 unless equivalent access, conditions, and evaluation tasks are available.
- Do not claim universal model superiority from a narrow benchmark.

## 6. Completion evidence

Each module must link to automated test results, manual verification notes where required, build artifacts, security findings, and known limitations. A test not run is not a pass.
