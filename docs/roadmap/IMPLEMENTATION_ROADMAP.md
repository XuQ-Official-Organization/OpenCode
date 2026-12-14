# Implementation and Release Roadmap

**Status:** Planned. Phase 0 is the active phase. Application coding is blocked until the master strategy and all pre-coding decision gates are reviewed and accepted. No phase is complete solely because this roadmap exists.

## Phase 0 — Foundation and feasibility
- Confirm product naming and scope.
- Verify installed OpenCode version and supported API surface.
- Capture current OpenCode baseline and device constraints.
- Finalize architecture decisions, threat model, and acceptance criteria.

## Phase 1 — OpenCode adapter
- Implement health/version discovery.
- Implement session lifecycle operations.
- Add timeout, idempotency, and compatibility handling.
- Add adapter contract tests and reconnect tests.

## Phase 2 — Persistence and task lifecycle
- Select database based on measured deployment needs.
- Implement projects, tasks, steps, attempts, and events.
- Implement valid state transitions and idempotent task creation.
- Add migration tests and backup/restore verification.

## Phase 3 — Durable execution and checkpoints
- Dispatch authorized steps to OpenCode.
- Persist session mapping and execution attempts.
- Add checkpoints, pause/resume/cancel, and uncertain-outcome reconciliation.
- Inject failures and verify safe recovery.

## Phase 4 — Project knowledge
- Add provenance-aware knowledge records.
- Add retrieval, ranking, freshness, supersession, and access controls.
- Add secret filtering and prompt-injection defenses.
- Evaluate retrieval relevance and context cost.

## Phase 5 — Verification and evidence
- Implement acceptance criteria evaluator.
- Integrate deterministic tests and artifact evidence.
- Add independent review only where beneficial.
- Prevent model-only completion.

## Phase 6 — Governance and integrations
- Add exact-scope approval ledger.
- Integrate OpenCode permissions and external service boundaries.
- Add audit trail and policy tests.
- Keep paid providers and external MCP disabled by default.

## Phase 7 — Adaptive collaboration and routing
- Add capability registry based on verified availability.
- Add task complexity classification.
- Add measured routing and bounded collaboration.
- Benchmark against single-agent baseline.

## Phase 8 — Observability and optimization
- Add task timeline, usage/resource metrics, failure analytics.
- Run benchmark suite and harness experiments.
- Retain only changes with measurable net benefit.

## Phase 9 — Full integration and release readiness
- End-to-end tests across all modules.
- Android interruption, reconnect, battery, and memory tests.
- Security review, privacy review, backup/restore, and disaster recovery.
- Staging validation only after explicit approval.

## Phase 10 — Production release
- Prepare release candidate and rollback plan.
- Obtain explicit production approval.
- Deploy only after approval.
- Verify post-deployment health, security, task correctness, and monitoring.

## Release gates
No phase may skip required tests. Production readiness requires complete acceptance evidence, no unresolved critical/high security findings, verified rollback, operational documentation, and explicit user approval.
