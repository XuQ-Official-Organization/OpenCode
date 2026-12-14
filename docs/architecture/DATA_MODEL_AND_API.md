# Data Model and API Contracts

**Status:** Logical proposal; no database schema or API is implemented by this document.

## 1. Logical entities

| Entity | Purpose | Key fields |
|---|---|---|
| projects | Workspace/project identity | id, name, repository, status, created_at |
| tasks | Durable user objective | id, project_id, objective, status, priority, idempotency_key |
| task_steps | Planned executable units | id, task_id, step_key, status, dependencies, acceptance_criteria |
| task_attempts | Individual execution attempts | id, step_id, attempt_no, session_id, model_ref, outcome |
| checkpoints | Resumable state snapshots | id, task_id, step_id, state_version, snapshot_ref |
| model_registry | Observed model capabilities | id, provider_id, model_id, capabilities, verified_at |
| knowledge_items | Project knowledge with provenance | id, project_id, kind, content_ref, source_ref, confidence, supersedes_id |
| approvals | Context-bound authorization decisions | id, action, resource, environment, requester, approver, expires_at, consumed_at |
| evidence | Verification artifacts | id, task_id, step_id, kind, location, verifier, result |
| execution_events | Append-only lifecycle log | id, correlation_id, task_id, event_type, occurred_at, schema_version, payload_ref |

## 2. Data rules

- Use stable UUID/ULID identifiers; never expose sequential internal IDs unnecessarily.
- Store timestamps in UTC and preserve source timestamps when importing.
- Use foreign keys and explicit deletion/retention behavior.
- Use optimistic concurrency/version fields for mutable task state.
- Store large logs/artifacts outside the relational row and reference them by immutable identifiers.
- Encrypt sensitive data at rest where supported.
- Do not persist API keys, passwords, OAuth tokens, or raw secrets in task context, knowledge, checkpoints, or logs.
- Record provenance for every knowledge item and evidence artifact.
- Keep execution events append-only; corrections are new events.
- Use migrations with forward and rollback plans; never apply production migrations without explicit approval.

## 3. Task state transitions

Allowed conceptual transitions:
- queued -> planning | cancelled
- planning -> ready | blocked | failed
- ready -> running | blocked | cancelled
- running -> verifying | retrying | paused | blocked | failed
- verifying -> completed | retrying | blocked | failed
- retrying -> running | blocked | failed
- paused -> ready | running | cancelled
- blocked -> ready | cancelled
- completed, failed, cancelled are terminal unless an explicit reopen operation creates a new task revision.

Transitions must be enforced by the service layer and tested.

## 4. Initial API proposal

All endpoints require authentication, authorization, input validation, rate limits, audit events, and correlation IDs.

- `POST /api/v1/tasks` — create task; require idempotency key.
- `GET /api/v1/tasks/{taskId}` — retrieve task and current state.
- `GET /api/v1/tasks/{taskId}/steps` — retrieve plan.
- `POST /api/v1/tasks/{taskId}/resume` — request safe resume.
- `POST /api/v1/tasks/{taskId}/pause` — request pause.
- `POST /api/v1/tasks/{taskId}/cancel` — request cancellation.
- `GET /api/v1/tasks/{taskId}/events` — cursor-paginated events.
- `GET /api/v1/tasks/{taskId}/evidence` — verification evidence.
- `GET /api/v1/models` — observed configured model registry.
- `POST /api/v1/approvals/{approvalId}/decision` — submit approval decision under policy.
- `GET /api/v1/health` — service and adapter health without leaking secrets.

## 5. API error envelope

Return a stable machine-readable error code, safe message, correlation ID, retryability classification, and optional field-level validation errors. Never include credentials, raw provider responses containing secrets, or full internal stack traces in client-visible errors.

## 6. Storage decision

SQLite is a candidate for a single-user local deployment because it minimizes infrastructure. PostgreSQL should be considered only when concurrent multi-worker operation, remote hosting, or operational requirements justify it. Final choice requires a workload and recovery assessment.
