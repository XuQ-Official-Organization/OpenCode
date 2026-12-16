# Identity and RBAC (Module 13 core, Phase 2)

Centralized, single permission system (no per-module auth). Roles:
Owner · Administrator · Operator · Viewer, plus workload principals
(Worker, Verifier, Scheduler/control-plane) used by the adapter contract.
Least privilege; single-use, scope-exact, expiring approvals; no self-approval
for actions requiring independent approval.

Tables: `ioais_identities` (id, kind human/workload, display name, status,
key reference — never secret values), `ioais_memberships` (identity × role ×
scope, unique). Authorization checks are enforced in the control plane before
adapter dispatch and recorded in the audit hash-chain. Worker principals can
never invoke `authorizeCompletion`; verifier principals hold only verification
leases.

Phase 2 delivers schema + policy evaluation + tests (unauthorized ⇒ rejected).
Production identity wiring (Android/desktop login) is Phase 9.
