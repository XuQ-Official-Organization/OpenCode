# Module Specifications

**Status:** Proposed module map; implementation status is unverified.

## 1. Task Intake
Accept objective, project, constraints, priority, deadline (optional), and acceptance criteria. Reject empty/ambiguous tasks or ask one targeted clarification. Persist original user intent and normalized form.

## 2. Planner and Dependency Graph
Convert objectives into steps with dependencies, expected outputs, risk class, required capabilities, and verification method. Detect cycles and missing prerequisites. Re-plan only with versioned change history.

## 3. Durable Task Engine
Own task and step states: queued, planning, ready, running, verifying, blocked, retrying, paused, completed, failed, cancelled. Enforce valid transitions. A task cannot transition to completed without passing required acceptance checks.

## 4. OpenCode Adapter
Wrap documented server/SDK operations behind a versioned interface. Store session mapping and adapter version. Enforce timeouts, idempotency, authorization, and compatibility checks.

## 5. Project Knowledge
Store project facts, architecture decisions, constraints, known issues, and verified discoveries with provenance, timestamps, confidence, and scope. Retrieve only relevant items. Support correction, supersession, retention, and deletion policy. Never store raw credentials or secrets.

## 6. Checkpoint and Recovery
Checkpoint at safe boundaries. Record external operation IDs and uncertain outcomes. Resume from the last verified boundary. Reconcile before retrying any non-idempotent action.

## 7. Governance and Approval
Classify action by action type, target resource, environment, impact, actor, expiry, and approval policy. Approval must be bound to the exact operation context and must not be reusable for a different target or risk level.

## 8. Verification Engine
Evaluate explicit acceptance criteria using deterministic tests, static analysis, schema checks, artifact inspection, and independent review when justified. Store evidence and verifier version. Distinguish pass, fail, inconclusive, and not-run.

## 9. Event and Observability
Collect append-only execution events with correlation IDs, task/step/session IDs, timestamps, event schema version, and redacted payload. Track duration, retries, failures, provider usage where available, and resource overhead.

## 10. Model Capability Registry
Record configured/observed model identity and verified capabilities. Separate observed facts from estimates. Track availability and last verification time. Never expose credentials.

## 11. Adaptive Collaboration
Choose one-agent or multi-agent workflow based on task structure and measured value. Set concurrency and token budgets. Prevent duplicate writes and conflicting workspace edits.

## 12. Benchmark and Harness Optimization
Maintain baseline comparisons and regression suites. Accept a harness change only when repeated tests show a net improvement without unacceptable security, cost, latency, or reliability regressions.

## 13. User Reporting
Report completed, failed, blocked, and unverified items separately. Link evidence. Never convert uncertainty into a success claim.

## Module acceptance rule
Every module needs: requirements, API contract, data ownership, permission matrix, failure modes, tests, observability, migration/rollback plan (if applicable), and verified evidence before being marked complete.
