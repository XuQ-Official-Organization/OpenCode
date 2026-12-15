# Implementation Blueprint — Phase 2B/2C (2026-12-15)

Converts the finalized architecture (PR #5, 16 docs) into buildable components.
Nothing here authorizes staging writes: each mutation still needs its own gate.

## Module map (packages/remote-coordinator)
| File | WS | Responsibility | Status |
|------|----|----------------|--------|
| `src/quota.mjs` | WS-11 | NORMAL/WARNING/CRITICAL/EXHAUSTED derivation; assignability | Implemented + tested |
| `src/registry.mjs` | WS-02 | Provider records, free-class policy (E/G/H/I forbidden), independence | Implemented + tested |
| `src/scheduler.mjs` | WS-05 | Capability placement; migration safety (writer never scheduler-migrated) | Implemented + tested |
| `src/fencing.mjs` | WS-07 | Layered promotion evaluator (L1–L5), `FAIL_CLOSED_NO_PROMOTE` | Implemented + tested |
| `src/ledger.mjs` | WS-06 | SQLite ledger: workers/tasks/approvals/epoch/audit/snapshots/quota; CAS ops | Implemented + tested (local SQLite) |
| `src/adapters.mjs` | WS-03 | Adapter contract; undeclared capability throws `UnsupportedCapability` | Implemented + tested |

## Remaining modules (in dependency order; all BLOCKED on G2/G3 unless noted)
1. `src/runtime/supervisor.mjs` (WS-01) — pinned `opencode serve --service` launcher,
   loopback bind, fencing-guard envelope. Needs qualified node + AN-01.
2. `src/adapters/d1.mjs`, `src/adapters/r2.mjs`, `src/adapters/tunnel.mjs`,
   `src/adapters/compute-<provider>.mjs` (WS-03) — each implements only its
   declared capabilities; qualification label set by humans after tests.
3. `src/broker.mjs` (WS-10) — short-lived, repo/branch/base-SHA-scoped tokens;
   approval records from the ledger gate every sensitive op; metadata-only audit.
4. `src/backup.mjs` (WS-08/13) — consistent snapshot (writer paused or
   `sqlite3_backup` API — never live-copy), encrypt-before-egress, manifest,
   restore-verify before marking `restore_verified=1`.
5. `src/monitor.mjs` (WS-12) — health/quota pollers feeding WS-02/05/11;
   monitoring failure must fail closed (mark UNAVAILABLE, never NORMAL).

## Database migration plan
Local SQLite schema is already additive (`CREATE TABLE IF NOT EXISTS`, schema
version constant to be added). For D1 (G3): apply the same DDL via wrangler in
staging only; pooling/session semantics per DURABLE_TASK_LEDGER_SPECIFICATION
(primary sessions for fencing reads; check `meta.changes` — no-row UPDATE does
not roll back). Rollback = drop staging database + revoke staging credentials;
production databases are never touched by migrations without G4.

## API surface (internal, coordinator-only)
Ledger/scheduler/fencing/quota are library APIs today (no network surface —
deliberate: smallest attack surface until ingress is qualified). Future HTTP
control plane must sit behind WS-10 auth and never expose secrets.

## Staging plan (G3-gated; no resources exist yet)
Isolated staging = separate accounts/projects, synthetic repos, throwaway
credentials, tunnel-hostname endpoint (no domain), in-memory-or-file SQLite
ledger first, D1/R2 only after per-operation approval with rollback stated.

## Testing plan
Unit: done for core (18 pass). Integration (G3): adapter vs. real staging
services, D1 `batch()` atomicity, lease contention under concurrency.
Security (WS-10/16): unauthorized claim, token scope/expiry, approval replay,
secret-redaction greps. DR (WS-13): snapshot→encrypt→restore→verify on a
*second* provider; corruption injection must fail verify, never pass silently.
Zero-cost (WS-11): EXHAUSTED provider receives no assignments; no paid fallback
path exists in code. Android (AN-01…06): physical device only.

## Sponsorship (G2 path A)
Draft prepared: `SPONSORSHIP_APPLICATION_DRAFT.md`. NOT submitted; submission
needs explicit approval in the user's identity.

## Blockers (unchanged)
G2 compute path · stable domain (or interim-endpoint acceptance) · AN-01 device
+ app build · hosted-relay terms · B2 payment-method eligibility · password
rotation approval (secret in local plaintext log; see Gap Matrix §WS-10 note —
value never reproduced in any document).
