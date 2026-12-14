# System Architecture

**Status:** Proposed; not implemented  
**Version:** 0.1

## 1. Architectural overview

```text
User / Client
    |
    v
AûXQént Control Plane
    +-- Task Intake & Acceptance Criteria
    +-- Planner & Dependency Graph
    +-- Durable Task Engine / Checkpoints
    +-- Project Knowledge & Context Retrieval
    +-- Model Capability Registry / Optional Router
    +-- Governance & Approval Gate
    |
    v
OpenCode Integration Adapter
    |
    v
OpenCode Server API / SDK / Supported Plugin Interfaces
    |
    +-- Selected Model Provider
    +-- OpenCode Agents / Subagents
    +-- Tools / MCP / Plugins (policy controlled)
    |
    v
Execution Events & Artifacts
    |
    +-- Verification Engine
    +-- Recovery Engine
    +-- Evidence Store
    +-- Metrics / Benchmarking
    |
    v
Task State + Audit Trail + User Report
```

## 2. Responsibility boundaries

### AûXQént owns
- Durable task records and lifecycle.
- Cross-session and cross-project orchestration.
- Dependency tracking, retries, checkpoints, and resumability.
- Project knowledge indexing and retrieval policy.
- Approval records and high-level governance.
- Evidence aggregation, acceptance evaluation, and audit trail.
- Harness benchmarks and operational metrics.

### OpenCode owns
- Model/provider execution supported by its configuration.
- Native agent and subagent runtime.
- Native tools, MCP connections, plugin system, permissions, and session behavior.
- Code editing and tool execution inside its configured workspace.
- Runtime-level interaction and execution primitives.

### External providers and tools own
Their own availability, authentication, rate limits, data handling, and service-side behavior. AûXQént must not imply control over these systems beyond verified APIs and permissions.

## 3. Execution lifecycle

1. **Intake:** create task with objective, project, constraints, and acceptance criteria.
2. **Plan:** create ordered/dependency-linked steps and identify risks.
3. **Authorize:** classify actions by resource, environment, and impact; request approval where required.
4. **Dispatch:** create or reuse an OpenCode session through a versioned adapter.
5. **Observe:** collect session identifiers, events, tool outcomes, usage metadata, and artifacts where available.
6. **Checkpoint:** persist task/step state at safe boundaries; never assume an in-flight action is exactly-once.
7. **Verify:** run deterministic checks and compare evidence to acceptance criteria.
8. **Recover:** retry only idempotent or safely repeatable operations; otherwise reconcile before retry.
9. **Report:** provide status, evidence, limitations, and next required approval.

## 4. Resilience and consistency

- Use idempotency keys for task creation and dispatch.
- Persist intent before external side effects.
- Persist external operation identifiers after dispatch.
- Model uncertain outcomes explicitly; do not blindly repeat writes after timeouts.
- Use bounded retries with exponential backoff and jitter.
- Separate task state from execution attempt state.
- Make event ingestion idempotent.
- Use versioned checkpoints and schema migrations.
- Support cancellation as a request; report when an external action cannot be safely interrupted.

## 5. Deployment topology

Initial development may run as a single-user local control plane connected to the OpenCode server on the same device or trusted network. The exact hosting topology remains an architecture decision to be validated against Android battery, memory, connectivity, and uptime constraints.

Do not require an always-on Android process for durable task state. If the runtime is unavailable, tasks should remain queued/paused and resume when connectivity returns.

## 6. Integration strategy

Prefer the documented OpenCode Server API for process integration where it covers the required behavior. Use the SDK where typed application integration is materially better. Use plugins/hooks for runtime events or policy integration only where documented and tested. Avoid depending on private/internal OpenCode implementation details.

## 7. Failure domains

Track separately: client disconnect, OpenCode server unavailable, model/provider failure, MCP/tool failure, persistence failure, approval pending, verification failure, and external side-effect uncertainty.

## 8. Architecture constraints

- No hard dependency on one model vendor.
- No duplicate agent runtime.
- No silent escalation of permissions.
- No task completion based solely on model prose.
- No secrets in logs, checkpoints, or retrieved knowledge.
- No unbounded background loops or uncontrolled agent fan-out.
