# Final Architecture v1.1 — Independent OpenCode AI System

## Foundation
Deterministic Control Plane + Pluggable Intelligence Layer + Authorized
Execution Layer + Independent Verification Layer. The control plane owns
identity, authorization, task state, approvals, lease/fencing validation,
evidence validation, verification decisions, atomic completion, audit, and
recovery. Models/agents are untrusted proposal/execution sources.

## Fixed decisions (do not reopen without Owner approval)
- U1 Independent identity (not aûXQént AI Studio). U2 Deterministic control
  plane + interchangeable workers. U3 Termux-first, versioned ExecutionAdapter.
- U4 Cloudflare identity/external integration deferred (optional infra only).
- U5 Paid Tier-B benchmarks deferred. U5b Strict $0; no credit purchase.
- U6 Only PUBLIC/INTERNAL to free/unverified providers. U7 Secrets never
  persisted; memory inspectable/correctable/deletable by the user.

## Session isolation
Session 1 owns `work/OpenCode-impl`, branch `feat/remote-coordinator`,
`packages/remote-coordinator/**`, `workers/ingress/**`, `migrations/d1/**`,
its PRs/processes/DBs/Cloudflare resources. Session 2 consumes Session 1 only
through ExecutionAdapter v1.0.0 mocks until Session 1 gates (G2 Linux node,
G3 account/staging) + U4 revisit. Session 2 incubator
`work/session2-acceleration/` is preserved byte-for-byte, including uncommitted
Hermes-removal changes, until explicitly migrated.

## Data
SQLite-first, `ioais_` namespace, separate deletion-ledger database file.
D1 is a deferred, separately-assessed storage profile (see
DATABASE_ARCHITECTURE.md for the divergence matrix). No Cloudflare dependency
in the local core.

## Completion rule
Worker submits result + evidence → independent verifier (separate lease and
fencing domain, independence-checked) → control plane atomically validates
all guards → only then COMPLETED. UNKNOWN independence never gates as
independent. See EXECUTION_ADAPTER_SPEC.md and TASK_STATE_MACHINE.md.

## Status
Architecture: APPROVED (Phase 1.1 + v1.1 reconciliation, ADRs C1/C2).
Implementation: Phase 2 in progress on branch `feat/independent-ai-system-v11`.
See MASTER_CHECKLIST.md for per-module truth.
