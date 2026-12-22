# Testing and Acceptance

Layers: unit · integration · e2e (intent→verified completion) · security
(RBAC, injection, secrets, egress, approvals) · reliability (retries, lease
expiry, stale workers, duplicates, recovery, corrupt checkpoints) ·
performance (latency/cost/resource) · regression (new integrations must not
break VERIFIED behavior). Never weaken/disable tests to go green; failure ⇒
root-cause → reproduce → fix → regression test → rerun → record evidence.

Mandatory suites (planned, executed results recorded per phase): adapter
conformance (idempotency, fencing races, replay/gap), verification
(no self-certification, UNKNOWN independence, atomic-completion races),
database (full DDL, FK, concurrent claim, checksum halt, corruption,
forward-repair, backup/restore), memory lifecycle incl. old-backup deletion
replay + ledger-unavailable fail-closed, state-machine legal/illegal +
property-based random walks, independence (same-model-two-gateways etc.),
integrity (chain verify, signing, rotation, key loss, purge continuity),
on-device UI journeys + redaction. No test results are claimed before execution.
