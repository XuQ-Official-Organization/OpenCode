# Task State Machine (authoritative)

States: PROPOSED QUEUED BLOCKED ASSIGNED RUNNING RETRYING
AWAITING_VERIFICATION COMPLETED FAILED ESCALATED CANCELLED.
COMPLETED/FAILED/CANCELLED are terminal. ESCALATED resumes only via
Owner/Operator to QUEUED (epoch bump) or CANCELLED. CANCELLED irreversible.

Key transitions: ∅→PROPOSED (enqueue) →QUEUED (validate) →ASSIGNED (claim,
epoch++) →RUNNING (dispatch, lease) →AWAITING_VERIFICATION (submitResult +
bound evidence, lease) →COMPLETED (authorizeCompletion, control plane only,
atomic §F of Phase 1.1). FAIL verdict →RUNNING (bounded repair) or ESCALATED
at bound. Lease expiry →RETRYING (or FAILED at max attempts). BLOCKED legal
from PROPOSED/QUEUED/ASSIGNED/RUNNING(checkpointed)/AWAITING_VERIFICATION
with reason; →QUEUED via unblock (epoch bump). Quota exhaustion blocks
dispatch, never silently fails or pays. Dependency FAILED ⇒ downstream
BLOCKED(dep_failed) pending Owner decision. All other pairs ⇒
INVALID_TRANSITION, audited. Every transition writes its event in the same
transaction.

```mermaid
stateDiagram-v2
    [*] --> PROPOSED
    PROPOSED --> QUEUED: enqueue+validate
    PROPOSED --> BLOCKED: block
    QUEUED --> ASSIGNED: claim (epoch++)
    QUEUED --> BLOCKED: quota/approval/dep_failed
    ASSIGNED --> RUNNING: dispatch [lease]
    ASSIGNED --> RETRYING: lease expired
    RUNNING --> AWAITING_VERIFICATION: submitResult+evidence [lease]
    RUNNING --> RETRYING: failTask retryable / sweep
    RUNNING --> FAILED: attempts exhausted
    RUNNING --> BLOCKED: checkpoint+block [lease]
    RETRYING --> ASSIGNED: claim
    AWAITING_VERIFICATION --> COMPLETED: authorizeCompletion [control plane, atomic]
    AWAITING_VERIFICATION --> RUNNING: verdict FAIL (bounded repair)
    AWAITING_VERIFICATION --> BLOCKED: no verifier
    AWAITING_VERIFICATION --> ESCALATED: UNKNOWN independence / bound
    BLOCKED --> QUEUED: unblock (epoch++)
    ESCALATED --> QUEUED: Owner resume
    QUEUED --> CANCELLED: cancel
    RUNNING --> CANCELLED: cancel (epoch++)
    AWAITING_VERIFICATION --> CANCELLED: cancel (verification voided)
    ESCALATED --> CANCELLED: Owner cancel
    COMPLETED --> [*]
    FAILED --> [*]
    CANCELLED --> [*]
```
