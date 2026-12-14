# Module Acceptance Matrix

**Status:** Required acceptance baseline; thresholds are initial proposals and must be approved before benchmark/release use.

| ID | Module | Required behavior | Minimum acceptance evidence |
|---|---|---|---|
| M01 | Identity and project registry | Authenticated identity, active membership, role hierarchy, project-scoped access, dynamic project inventory | Unit + API authorization tests; cross-project denial tests; membership revocation test |
| M02 | Task intake | Validate objective, constraints, project, risk, environment, idempotency key, and acceptance criteria | Schema tests; duplicate request test; ambiguous-input test; injection test |
| M03 | Planner and DAG | Produce typed steps, prerequisites, expected outputs, risk, and verification mapping | DAG cycle rejection; missing dependency rejection; plan versioning; criterion traceability |
| M04 | Durable task engine | Transactional state transitions, leases, retries, pause/resume/cancel, reconciliation | State-machine tests; concurrent claim test; restart/failure-injection tests; no duplicate side effects |
| M05 | OpenCode adapter | Discover version/capabilities, manage sessions, submit bounded work, normalize events/errors | Contract tests against pinned supported OpenCode version; reconnect/timeout tests; unsupported API fail-closed test |
| M06 | Model registry/router | Record actual provider/model availability and verified capability metadata; route only when policy permits | Staleness tests; provider unavailable test; deterministic routing tests; no paid provider activation without approval |
| M07 | Knowledge/context | Store project-scoped knowledge with provenance, confidence, version, freshness, and secret exclusion | Retrieval relevance test set; tenant/project isolation tests; stale fact test; secret canary scan |
| M08 | Checkpoint/recovery | Save integrity-checked snapshots and resume from last safe verified point | Process restart test; corrupt checkpoint rejection; interrupted tool call reconciliation; replay protection |
| M09 | Events/observability | Append-only correlated events, redaction, metrics, audit timeline | Ordering/deduplication tests; redaction tests; event-loss recovery; timeline completeness |
| M10 | Verification/evidence | Map every acceptance criterion to deterministic or human verification and evidence | False-completion suite; missing/stale evidence denial; evidence digest verification; reproducible test report |
| M11 | Adaptive collaboration | Default single agent; parallelize only independent tasks with bounded budgets and reconciliation | Benchmark comparing serial/parallel; conflict test; duplicate-write prevention; resource budget enforcement |
| M12 | Governance/approvals | Enforce exact action/target/environment/scope/requester/expiry/approver and one-time consumption | Approval mismatch/replay/expiry tests; separation-of-duties tests; immediate pre-dispatch recheck |
| M13 | Benchmark/evaluation | Controlled baseline-vs-harness evaluation with repeatable tasks and published methodology | Same-model/same-task comparison; repeated trials; variance and failure reporting; no cherry-picked claims |
| M14 | Administration/operations | Health, config, retention, backup/restore, incident controls, audit export | Restore drill; retention tests; health/alert tests; kill-switch and credential revocation drill |
| M15 | UX/reporting | Android and desktop workflows for tasks, timeline, approvals, evidence, project setup, and admin | End-to-end mobile + desktop tests; accessibility checks; no dead controls; blocked/failed/unverified states distinct |

## Cross-cutting release thresholds

- Unauthorized privileged actions: **0** in the release test suite.
- Duplicate non-idempotent side effects: **0** in failure-injection tests.
- False completion: **0** in the mandatory acceptance suite.
- Critical security findings: **0 unresolved** at release approval.
- Required test suites: all pass; flaky tests are investigated, not silently ignored.
- Evidence coverage: 100% of mandatory acceptance criteria have current evidence.
- Backup/restore: a successful restore is demonstrated in the target deployment profile.
- Runtime compatibility: exact OpenCode version and supported capabilities are recorded.
- Cost policy: no paid inference/provider usage without explicit approval.
- MCP policy: external MCP execution remains disabled unless explicitly approved.

## Evidence record template

For every criterion, record:
- Module and criterion ID.
- Code commit and changed files.
- Test name, version, environment, and result.
- Evidence URL or immutable artifact digest.
- Known limitations and linked defects.
- Reviewer and verification timestamp.
- Status: NOT STARTED / IN PROGRESS / BLOCKED / VERIFIED.

A module is VERIFIED only when all mandatory rows pass and its security, operational, and integration evidence is attached.
