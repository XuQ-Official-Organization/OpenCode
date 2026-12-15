# Durable Task Ledger Specification

**Document:** `docs/architecture/DURABLE_TASK_LEDGER_SPECIFICATION.md` (Supporting Document 9)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5 draft)
**Status:** Design completed · Implemented nowhere · Tests specified, NOT RUN (suite LT-*, in the Acceptance Test Matrix)
**Ownership boundary:** The ledger owns *coordination facts* (tasks, leases, fencing epochs, approvals, audit). It never owns OpenCode session content — the node's SQLite (`~/.local/share/opencode/opencode.db`) remains the sole session store (Doc 12).

---

## 1. Platform semantics relied upon (Cloudflare D1, official docs checked 2026-12-15)

- `batch([...prepared statements])` runs statements **in order in one SQLite transaction**: if a statement fails or D1 cannot commit, *none* of the batch takes effect. Transaction-control statements (`BEGIN/COMMIT/…`) must not be included — D1 manages the transaction. Source: https://developers.cloudflare.com/d1/worker-api/d1-database/ (`batch()`).
- **An `UPDATE` whose `WHERE` matches no rows still succeeds and does NOT roll back the batch.** Therefore every conditional transition must either (a) be a single conditional `UPDATE` whose affected-row count (`meta.changes`) is checked by the caller, or (b) include a `CHECK`/constraint that fails the batch on the invalid path. Caller-checking `changes` is mandatory in this spec.
- `prepare()` rejects transaction statements at *execute* time, not prepare time. Timeouts/aborts: the binding accepts no per-query timeout/`AbortSignal`; retries must be **idempotent writes** (official guidance: https://developers.cloudflare.com/d1/best-practices/retry-queries/#timeouts-aborts-and-idempotent-writes). Hence every mutating operation below carries an idempotency key and is safe to retry verbatim.
- Sessions (`withSession("first-primary"|"first-unconstrained"|bookmark)`) give sequential consistency within a session and optional read-replica routing. **Ledger writes and fencing-critical reads must use `first-primary` (or default primary) sessions; replicas, if ever enabled, are never consulted for lease/fencing decisions** (stale reads could resurrect a stale writer).
- Free-tier guardrails (re-verify at G2): prior-pass figures 5M rows read/day, 100K rows written/day, 5 GB total. Schema below is sized for tiny row counts (no blobs, no session content); heartbeat intervals are chosen accordingly (≥30 s) so write budget is never the reason a lease dies. Quota breach ⇒ queries fail ⇒ coordinator fails closed (Doc 5 §4).

## 2. Schema (SQLite dialect, D1-compatible)

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE workers (
  worker_id        TEXT PRIMARY KEY,               -- stable node identity, e.g. 'node-primary-01'
  provider_id      TEXT NOT NULL,                   -- registry reference (Doc 8 §6)
  kind             TEXT NOT NULL CHECK (kind IN ('primary','standby','worker')),
  arch             TEXT NOT NULL,                   -- 'x86_64' | 'aarch64'
  fencing_epoch    INTEGER NOT NULL DEFAULT 0,      -- last epoch this worker legitimately held (writer roles)
  enrolled_at      INTEGER NOT NULL,                -- epoch ms
  revoked_at       INTEGER                          -- NULL = enrolled
);

CREATE TABLE tasks (
  task_id          TEXT PRIMARY KEY,                -- ULID/UUID, client-generated
  idempotency_key  TEXT NOT NULL UNIQUE,            -- one logical operation, ever
  repo_owner       TEXT NOT NULL,
  repo_name        TEXT NOT NULL,
  branch           TEXT NOT NULL,
  base_commit      TEXT NOT NULL,
  operation        TEXT NOT NULL,                   -- e.g. 'implement','push','pr_create' (sensitive set in §4)
  data_class       TEXT NOT NULL DEFAULT 'code',
  state            TEXT NOT NULL CHECK (state IN
                     ('CREATED','VALIDATED','AUTHORIZED','PENDING_APPROVAL','APPROVED',
                      'SCHEDULED','LEASED','RUNNING','CHECKPOINTED','SUCCEEDED','FAILED',
                      'CANCELLED','DEAD_LETTER','FREE_QUOTA_EXHAUSTED')),
  worker_id        TEXT REFERENCES workers(worker_id),
  lease_id         TEXT,                            -- per-claim lease token (random, unguessable)
  lease_expires_at INTEGER,                         -- epoch ms; NULL unless LEASED/RUNNING
  heartbeat_at     INTEGER,
  fencing_epoch    INTEGER NOT NULL DEFAULT 0,      -- epoch under which current lease was granted
  attempt_count    INTEGER NOT NULL DEFAULT 0,
  max_attempts     INTEGER NOT NULL DEFAULT 3,
  checkpoint_ref   TEXT,                            -- object-storage key of last checkpoint artifact
  result_ref       TEXT,                            -- object-storage key of result manifest
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  INDEX ix_tasks_state_expiry (state, lease_expires_at),
  INDEX ix_tasks_worker (worker_id, state)
);

CREATE TABLE approvals (
  approval_id      TEXT PRIMARY KEY,
  task_id          TEXT NOT NULL REFERENCES tasks(task_id),
  operation        TEXT NOT NULL,
  requested_by     TEXT NOT NULL,                   -- worker/principal id (metadata only)
  requested_at     INTEGER NOT NULL,
  decision         TEXT CHECK (decision IN ('approved','rejected')),  -- NULL = pending
  decided_by       TEXT,                            -- human principal id
  decided_at       INTEGER,
  UNIQUE (task_id, operation)
);

CREATE TABLE writer_epoch (                          -- singleton: session-DB ownership
  id               INTEGER PRIMARY KEY CHECK (id = 1),
  epoch            INTEGER NOT NULL DEFAULT 0,      -- fencing epoch, monotonically increasing
  writer_worker_id TEXT REFERENCES workers(worker_id),
  lease_expires_at INTEGER,
  updated_at       INTEGER NOT NULL
);
INSERT INTO writer_epoch (id, epoch, writer_worker_id, lease_expires_at, updated_at)
VALUES (1, 0, NULL, NULL, 0);

CREATE TABLE audit_log (                             -- append-only; metadata ONLY, never secret values
  seq              INTEGER PRIMARY KEY AUTOINCREMENT,
  at               INTEGER NOT NULL,
  actor            TEXT NOT NULL,                   -- worker/principal/system
  event            TEXT NOT NULL,                   -- 'task.create','lease.acquire','fencing.reject',…
  task_id          TEXT,
  worker_id        TEXT,
  fencing_epoch    INTEGER,
  detail_json      TEXT                             -- ids/scopes/expiry/counts only; no tokens/keys/content
);
CREATE INDEX ix_audit_task (audit_log.task_id, seq);

CREATE TABLE snapshots (                             -- backup generations of the session DB (metadata only)
  snapshot_id      TEXT PRIMARY KEY,
  task_id          TEXT,                            -- NULL for scheduled snapshots
  writer_worker_id TEXT NOT NULL,
  fencing_epoch    INTEGER NOT NULL,                -- epoch that produced it
  object_key       TEXT NOT NULL UNIQUE,            -- R2/B2 key
  sha256           TEXT NOT NULL,
  taken_at         INTEGER NOT NULL,
  restore_verified INTEGER NOT NULL DEFAULT 0,      -- 1 only after a successful restore-test (Doc 12)
  superseded_at    INTEGER
);
```

Notes: `UNIQUE(idempotency_key)` is the duplicate-execution wall (see §4 op-1). `approvals.UNIQUE(task_id, operation)` prevents double-approval races. No table stores session messages, tokens, or file content; `detail_json` is allowlisted metadata.

## 3. State machine (only these transitions are legal; enforced in coordinator code + CAS guards)

`CREATED → VALIDATED → AUTHORIZED → (PENDING_APPROVAL → APPROVED | reject→CANCELLED) → SCHEDULED → LEASED → RUNNING → CHECKPOINTED → SUCCEEDED`; side exits: `→ FAILED → SCHEDULED` (retry, attempt<max) or `→ DEAD_LETTER`; any non-terminal `→ CANCELLED` (fenced); `SCHEDULED/LEASED → FREE_QUOTA_EXHAUSTED → SCHEDULED` on quota reset (human-recorded resume for monthly quotas). Terminal: `SUCCEEDED, CANCELLED, DEAD_LETTER`.

## 4. Atomic operations (SQL examples; all run in a `first-primary` session)

**Sensitive operations** requiring an `APPROVED` row before LEASED: `push, pr_create, pr_update, merge, release, deploy, prod_data_change, secret_change, paid_ai_enable, external_mcp_enable`.

**Op-1 Create task (idempotent):**
```sql
INSERT INTO tasks (task_id, idempotency_key, repo_owner, repo_name, branch, base_commit,
                   operation, state, created_at, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, 'CREATED', ?, ?)
ON CONFLICT(idempotency_key) DO NOTHING;          -- retry/duplicate returns existing row; never a second task
-- then: SELECT task_id FROM tasks WHERE idempotency_key = ?;
```

**Op-2 Atomic lease acquisition (CAS — exactly one claimant wins):**
```sql
UPDATE tasks
SET state='LEASED', worker_id=?, lease_id=?, lease_expires_at=?, heartbeat_at=?,
    fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1),
    attempt_count=attempt_count+1, updated_at=?
WHERE task_id=? AND state='SCHEDULED'
  AND (SELECT revoked_at FROM workers WHERE worker_id=?) IS NULL;
-- caller MUST check meta.changes == 1; 0 = lost race / ineligible → do not execute.
```

**Op-3 Lease renewal (holder + epoch only):**
```sql
UPDATE tasks SET lease_expires_at=?, heartbeat_at=?, updated_at=?
WHERE task_id=? AND lease_id=? AND worker_id=? AND state IN ('LEASED','RUNNING')
  AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1);
-- changes==0 ⇒ lease lost/superseded: worker must stop at next checkpoint and discard claim.
```

**Op-4 Lease expiry sweep (after `lease_expires_at < now`, coordinator only):**
```sql
UPDATE tasks SET state=CASE WHEN attempt_count>=max_attempts THEN 'DEAD_LETTER' ELSE 'SCHEDULED' END,
       worker_id=NULL, lease_id=NULL, lease_expires_at=NULL, updated_at=?
WHERE task_id=? AND state IN ('LEASED','RUNNING') AND lease_expires_at < ?;
```

**Op-5 Fencing increment (promotion — see Fencing Spec for preconditions; never unconditional):**
```sql
UPDATE writer_epoch SET epoch=epoch+1, writer_worker_id=?, lease_expires_at=?, updated_at=?
WHERE id=1 AND epoch=?;                            -- expected current epoch (CAS)
-- changes==1 required; then audit_log row 'fencing.increment' in the SAME batch().
```

**Op-6 Checkpoint / completion (fenced; stale writer cannot land results):**
```sql
UPDATE tasks SET state='CHECKPOINTED', checkpoint_ref=?, heartbeat_at=?, updated_at=?
WHERE task_id=? AND lease_id=? AND worker_id=?
  AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1);
-- SUCCEEDED variant sets state='SUCCEEDED', result_ref=? with the same guard; changes==0 ⇒ fencing.reject audit + quarantine artifact.
```

**Op-7 Approval gate:**
```sql
INSERT INTO approvals (approval_id, task_id, operation, requested_by, requested_at)
VALUES (?,?,?,?,?) ON CONFLICT(task_id, operation) DO NOTHING;
UPDATE tasks SET state='PENDING_APPROVAL', updated_at=? WHERE task_id=? AND state='AUTHORIZED';
-- human decision: UPDATE approvals SET decision='approved', decided_by=?, decided_at=? WHERE approval_id=? AND decision IS NULL;
-- then CAS task PENDING_APPROVAL → SCHEDULED only when an approved row exists.
```

**Op-8 Cancellation (fenced, honoured at checkpoint boundaries):**
```sql
UPDATE tasks SET state='CANCELLED', updated_at=?
WHERE task_id=? AND state NOT IN ('SUCCEEDED','CANCELLED','DEAD_LETTER');
-- worker checks state at every checkpoint; work after cancel point is quarantined, never merged.
```

**Op-9 Duplicate-execution rejection (defence in depth):** even if a worker retries execution, its completion write is a no-row UPDATE (lease_id/epoch guard) and the unique `idempotency_key` means a replayed *creation* cannot mint a second task; a replayed *completion* after `SUCCEEDED` matches no transition guard. Duplicate effects are therefore rejected at the ledger, and any side effects already applied externally (e.g. a pushed commit) are detected by the reconciliation checklist (Doc 4 §5) before approval-gated operations proceed.

## 5. Race-condition tests (specified, NOT RUN — suite LT-*)

LT-01 two workers CAS the same SCHEDULED task → exactly one `changes==1`. LT-02 renewal racing expiry sweep → exactly one consistent outcome, no lost task. LT-03 fencing increment racing old-writer completion → old completion rejected + audited. LT-04 duplicate create (same idempotency_key, concurrent) → one row. LT-05 approval double-decide race → one decision sticks. LT-06 `batch()` partial-failure rollback (inject failing CHECK) → no partial writes. LT-07 retry-after-timeout of every op → idempotent result. LT-08 replica-read fencing attempt → refused by design (primary-only session assertion). Evidence per test: SQL transcript + `meta.changes` values + audit rows.

*The ledger is a coordination store, not a session store, not a queue of record for content, and not a fencing *enforcer* by itself — enforcement lives in the Fencing Specification. Implementation has NOT started.*
