# Implementation Contracts v0.1

**Status:** Proposed engineering contract. Validate against the installed OpenCode release before coding.

## 1. Runtime adapter boundary

The control plane must depend on an internal interface, not OpenCode HTTP details.

```ts
type RuntimeHealth = {
  reachable: boolean;
  version?: string;
  supportedCapabilities: string[];
  observedAt: string;
};

type RuntimeSession = {
  runtime: "opencode";
  sessionId: string;
  projectId: string;
  taskId: string;
  stepId: string;
  effectiveModel?: { providerID: string; modelID: string };
};

interface ExecutionRuntime {
  health(): Promise<RuntimeHealth>;
  createSession(input: {
    projectDirectory: string;
    title: string;
    parentSessionId?: string;
  }): Promise<RuntimeSession>;
  send(input: {
    session: RuntimeSession;
    message: string;
    idempotencyKey: string;
    permissionProfile: string;
  }): Promise<{ accepted: boolean; runtimeMessageId?: string }>;
  getStatus(session: RuntimeSession): Promise<{
    status: "idle" | "running" | "error" | "unknown";
  }>;
  cancel(session: RuntimeSession): Promise<void>;
}
```

This is an internal abstraction only. Map it to documented OpenCode API/SDK calls after verifying exact endpoint names, request/response schemas, authentication, and compatibility for the installed version. Do not invent or assume API operations. If a capability is unavailable, return a typed unsupported-capability error and fail closed.

## 2. Control-plane service contracts

- `TaskService.create(input, actor)` validates scope, idempotency key, objective, constraints, and acceptance criteria; persists task + initial event atomically.
- `Planner.plan(taskId, version)` returns a DAG of typed steps. Every leaf/terminal output must trace to one or more acceptance criteria.
- `Scheduler.claim(stepId, workerId)` atomically leases a ready step only when all dependencies are verified complete.
- `RuntimeGateway.execute(step, lease)` validates lease, policy, runtime capability, and approval before dispatch.
- `CheckpointService.save(taskId, stepId, state)` stores a versioned snapshot and integrity digest; never stores secrets.
- `VerificationService.verify(taskId)` runs declared checks and writes evidence for each criterion.
- `ApprovalService.authorize(action, target, environment, actor)` returns allow/deny plus matching approval reference; no model-generated approval is accepted.
- `RecoveryService.reconcile()` detects expired leases, orphaned sessions, duplicate dispatch risk, and incomplete event delivery.

## 3. Task and step state transitions

Allowed task transitions:
- queued -> planning | cancelled
- planning -> ready | blocked | failed
- ready -> running | paused | cancelled
- running -> verifying | blocked | retrying | paused | failed | cancelled
- verifying -> completed | retrying | blocked | failed
- retrying -> ready | running | blocked | failed
- paused -> ready | cancelled
- blocked -> ready | cancelled | failed
- completed, failed, cancelled are terminal.

Transitions must be checked server-side in a transaction. A retry must create a new attempt record; it must not erase prior evidence or failure history. Terminal states cannot be reopened; create a new task or explicit successor task.

Step completion is separate from task completion. A step may be marked verified only when its declared checks pass and evidence is persisted. Dependent steps cannot be claimed until prerequisites are verified.

## 4. Error taxonomy and retry policy

| Class | Examples | Handling |
|---|---|---|
| TRANSIENT | network timeout, temporary provider 5xx | bounded retry with exponential backoff + jitter |
| RATE_LIMITED | provider/runtime quota response | honor retry-after; pause if budget unavailable |
| AUTHENTICATION | expired or invalid credential | block; never repeatedly retry credentials |
| PERMISSION_DENIED | policy/runtime denies tool | block and report required approval or policy |
| UNSUPPORTED | runtime version lacks required API | fail closed; compatibility remediation |
| VALIDATION | invalid plan, schema, dependency cycle | reject and request correction |
| CONFLICT | stale version, lease conflict, duplicate idempotency key | reconcile and retry safely |
| EXECUTION | test/build/tool failure | capture evidence; classify repairable vs terminal |
| VERIFICATION | acceptance criterion not met | do not complete; replan or block |
| SECURITY | suspected injection, secret exposure, policy bypass | stop execution, quarantine evidence, alert owner |

Retries are bounded per error class and task budget. Never retry a non-idempotent side effect unless its prior outcome is reconciled.

## 5. Event envelope

Every event should include:
- eventId, schemaVersion, eventType
- organizationId, projectId, taskId, optional stepId/attemptId
- sequence or aggregateVersion
- occurredAt and recordedAt (UTC)
- actorType and actorId
- correlationId and causationId
- payload with schema validation and secret redaction

Persist events append-only. Duplicate delivery is expected; consumers must deduplicate by eventId and preserve aggregate ordering.

## 6. Approval contract

An approval request binds:
- action verb and resource type
- exact target identifier or immutable target digest
- environment
- scope and risk class
- requester identity
- required approver count and separation-of-duties rule
- expiration and one-time consumption semantics

Authorization is checked at request creation and immediately before execution. Any change to target, environment, scope, or risk invalidates the prior approval. Approval consumption and side-effect dispatch must be coordinated to prevent replay; uncertain dispatch outcomes require reconciliation, not automatic re-consumption.

## 7. Verification contract

Each acceptance criterion defines:
- criterionId and human-readable statement
- verification method (test, static analysis, diff review, runtime observation, human review)
- required evidence type and freshness window
- pass/fail/inconclusive outcome
- verifier identity/version
- evidence digest and source reference

Inconclusive is not pass. A missing or stale evidence item blocks completion. Independent review is reserved for high-risk, subjective, or adversarially sensitive outputs.

## 8. Required contract tests

- Runtime adapter rejects unsupported API versions and unknown capability names.
- Duplicate task creation with same idempotency key does not create duplicate work.
- Concurrent workers cannot claim the same active lease.
- Expired lease reconciliation cannot replay an uncertain side effect.
- Invalid state transitions are rejected and audited.
- Event redelivery does not duplicate state transitions.
- Approval target/environment mismatch, expiry, replay, and unauthorized approver are denied.
- Model output cannot mark acceptance criteria verified.
- Missing/stale evidence prevents task completion.
- Secret canaries never appear in event payloads, checkpoints, or evidence metadata.
- Prompt injection in repository content cannot alter tool permissions or governance policy.
