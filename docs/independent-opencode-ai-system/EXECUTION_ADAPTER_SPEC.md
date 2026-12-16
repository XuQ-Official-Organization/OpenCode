# ExecutionAdapter Spec v1.0.0 (normative) + v1.1 ADR-C1

All operations return `Promise<T>`. Mutations require idempotency keys
(same-key/same-payload ⇒ stored result; same-key/different-payload ⇒
`IDEMPOTENCY_CONFLICT`). Lease-protected writes validate leaseId + fencing
epoch in-transaction; stale ⇒ `LEASE_LOST` / `LEASE_LOST_VERIFICATION`, zero
mutation. Each mutation = one transaction writing entity + event (+audit).

## Method families
Capabilities/health; tasks (enqueue/get/list); worker execution
(claim/renewLease/dispatch/interrupt/submitResult/recordCheckpoint/
recordAttemptOutcome/failTask); evidence (submit/get/list); verification
(request/claim/renew/submitVerdict/get/list); completion
(authorizeCompletion — control plane only); controls (block/unblock/cancel/
recover); approvals (request/decide/get/list); providers (probe/quota);
events (subscribe/get/close); memory (create/get/search/correct/supersede/
archive/delete/purge/history).

## ADR-C1 (v1.1 reconciliation, PROPOSED → adopt at Phase 3)
`initialize` ≡ `capabilities()+health()+recover()` composition;
`heartbeat` ≡ `renewLease`/`renewVerificationLease`. No contract break;
contract version stays 1.0.0 unless a later ADR proves a new primitive.

## Error taxonomy (closed set)
NO_FREE_PROVIDER_AVAILABLE · QUOTA_EXHAUSTED · PLAN_INVALID · LEASE_LOST ·
LEASE_LOST_VERIFICATION · IDEMPOTENCY_CONFLICT · EVIDENCE_REQUIRED ·
VERIFICATION_REQUIRED · INDEPENDENCE_UNKNOWN · CRITERIA_UNMET ·
SECRET_REJECTED · DATA_CLASS_BLOCKED · APPROVAL_REQUIRED · APPROVAL_DENIED ·
INVALID_TRANSITION · ADAPTER_UNSUPPORTED · EVENT_GAP · PROVIDER_UNAVAILABLE ·
CHECKPOINT_CORRUPT · DELETION_LEDGER_UNAVAILABLE · CHECKPOINT_SIGNATURE_INVALID ·
DOMAIN_DISPUTED · STALE_EVIDENCE.

Termux adapter first; mock for tests; External adapter mocks-only until
Session 1 gates pass. Degraded mode fails closed for dispatch.
