// D1-backed ledger (WS-06/WS-08): the same durable-ledger semantics as
// ledger.mjs (SQLite) driven over the Cloudflare D1 adapter. Every write is
// a single-statement CAS whose success is decided by meta.changes (D1 does
// not roll back on zero-row UPDATEs — documented platform behavior).
// Evidence: LEVEL 2 locally (tests run the identical SQL/CAS flows against a
// local SQLite-backed D1 transport double). LEVEL 3 requires a real D1
// database + credentials (G3); the atomicity/concurrency model must be
// re-verified there (primary sessions for fencing reads, batch() = one
// transaction, and connection-local changes() semantics — the identical-
// timestamp replay guards below rely on changes() reflecting the preceding
// statement in the same batch, mirroring the SQLite ledger's meta-level
// changes===1 checks in code). The session SQLite DB is NEVER stored in
// D1 — single-writer invariant from the architecture is preserved.

import { SCHEMA_STATEMENTS, SCHEMA_VERSION, SENSITIVE_OPERATIONS } from "../ledger-schema.mjs";

export class D1Ledger {
  constructor(d1) {
    if (!d1 || typeof d1.query !== "function" || typeof d1.batch !== "function") {
      throw new TypeError("D1Ledger requires a D1 adapter with query/batch");
    }
    this.d1 = d1;
  }

  /** Apply schema (idempotent DDL, one batch transaction) and record schema version. */
  async init() {
    await this.d1.batch(SCHEMA_STATEMENTS.map((sql) => ({ sql })));
    await this.#recordSchemaVersion();
    return { ok: true, statements: SCHEMA_STATEMENTS.length, version: SCHEMA_VERSION };
  }

  /** Record the canonical schema version if not already present (idempotent). */
  async #recordSchemaVersion() {
    try {
      const { results } = await this.d1.query("SELECT version FROM schema_versions WHERE version=?", [SCHEMA_VERSION]);
      if (!results || results.length === 0) {
        await this.d1.query(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
          [SCHEMA_VERSION, Date.now(), "", "canonical schema"],
        );
      }
    } catch {
      // schema_versions table may not exist on pre-versioned DBs; SCHEMA above
      // creates it, so this is best-effort after init().
    }
  }

  /** Return the highest recorded schema version, or null if none recorded. */
  async getSchemaVersion() {
    try {
      const { results } = await this.d1.query("SELECT version FROM schema_versions ORDER BY applied_at DESC LIMIT 1");
      return results && results.length > 0 ? results[0].version : null;
    } catch {
      return null;
    }
  }

  /** Build a map of table name -> CREATE statement from SCHEMA_STATEMENTS. */
  #createStmtMap() {
    const map = new Map();
    for (const stmt of SCHEMA_STATEMENTS) {
      const m = stmt.match(/CREATE TABLE IF NOT EXISTS (\w+)/);
      if (m) map.set(m[1], stmt);
    }
    return map;
  }

  /**
   * Detect schema drift: compare actual table/column structure against the
   * canonical SCHEMA_STATEMENTS. Returns { ok, drift: [] }.
   */
  async detectDrift() {
    const drift = [];
    const createStmts = this.#createStmtMap();
    try {
      const { results: tables } = await this.d1.query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      );
      const actualTables = (tables ?? []).map((r) => r.name);
      const canonicalTables = new Set(createStmts.keys());
      for (const t of canonicalTables) {
        if (!actualTables.includes(t)) {
          drift.push({ kind: "missing-table", table: t });
          continue;
        }
        const { results: cols } = await this.d1.query(`PRAGMA table_info(${t})`);
        const actualCols = (cols ?? []).map((c) => c.name);
        const canonicalCols = this.#canonicalColumns(createStmts.get(t));
        for (const c of canonicalCols) {
          if (!actualCols.includes(c.name)) {
            drift.push({ kind: "missing-column", table: t, column: c.name, expectedType: c.type });
          }
        }
      }
    } catch (e) {
      drift.push({ kind: "detection-error", detail: String(e?.message ?? e) });
    }
    return { ok: drift.length === 0, drift };
  }

  /** Extract expected (name, type) column pairs from a CREATE TABLE statement. */
  #canonicalColumns(createStmt) {
    const cols = [];
    const m = createStmt.match(/\(([\s\S]*)\)/);
    if (!m) return cols;
    const body = m[1];
    for (const line of body.split(",")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("CREATE") || trimmed.startsWith("PRIMARY KEY") || trimmed.startsWith("FOREIGN KEY") || trimmed.startsWith("UNIQUE") || trimmed.startsWith("CHECK")) continue;
      const cm = trimmed.match(/^(\w+)\s+(\w+)/);
      if (cm) cols.push({ name: cm[1], type: cm[2] });
    }
    return cols;
  }

  /**
   * Apply an ordered migration (version, ddlText, checksum, description) in a
   * single batch transaction. Idempotent: skips if version already recorded.
   * Returns { ok, applied, skipped, version }.
   */
  async applyMigration({ version, ddlText, checksum, description, appliedAt = Date.now() }) {
    if (!version || typeof version !== "string") throw new TypeError("migration version required");
    if (!ddlText || typeof ddlText !== "string") throw new TypeError("migration DDL text required");
    if (!checksum || typeof checksum !== "string") throw new TypeError("migration checksum required");
    const existing = await this.d1.query("SELECT version FROM schema_versions WHERE version=?", [version]);
    if (existing?.results?.length > 0) return { ok: true, applied: false, skipped: true, version };
    try {
      await this.d1.batch([{ sql: ddlText }, {
        sql: "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
        params: [version, appliedAt, checksum, description],
      }]);
      return { ok: true, applied: true, skipped: false, version };
    } catch (e) {
      // Record the failure so recovery can detect it.
      try {
        await this.d1.query(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
          [version, appliedAt, checksum, `FAILED: ${description} (${String(e?.message ?? e)})`],
        );
      } catch { /* best-effort failure recording */ }
      throw e;
    }
  }

  async #q(sql, params = []) {
    return this.d1.query(sql, params);
  }

  async audit(at, actor, event, { taskId = null, workerId = null, epoch = null, detail = null } = {}) {
    await this.#q(
      "INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json) VALUES (?,?,?,?,?,?,?)",
      [at, actor, event, taskId, workerId, epoch, detail ? JSON.stringify(detail) : null],
    );
  }

  async enrollWorker({ workerId, providerId, kind, arch, now }) {
    await this.d1.batch([
      {
        sql: "INSERT INTO workers (worker_id, provider_id, kind, arch, enrolled_at) VALUES (?,?,?,?,?)",
        params: [workerId, providerId, kind, arch, now],
      },
      {
        sql: "INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json) VALUES (?,?,?,?,?,?,?)",
        params: [now, "coordinator", "worker.enroll", null, workerId, null, null],
      },
    ]);
    return { ok: true };
  }

  async revokeWorker(workerId, now) {
    // Revocation is a security action: audited in the same atomic batch,
    // post-state-derived — the audit row lands only when this CAS actually
    // revoked a live enrollment at this timestamp (parity: enroll, SQLite).
    const results = await this.d1.batch([
      {
        sql: "UPDATE workers SET revoked_at=? WHERE worker_id=? AND revoked_at IS NULL",
        params: [now, workerId],
      },
      {
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, 'coordinator', 'worker.revoke', NULL, worker_id, NULL, NULL
              FROM workers WHERE worker_id=? AND revoked_at=? AND changes()=1`,
        params: [now, workerId, now],
      },
    ]);
    const changes = results?.[0]?.meta?.changes ?? 0;
    return { ok: changes === 1, changes };
  }

  async getEpoch() {
    const { results } = await this.#q("SELECT epoch, writer_worker_id, lease_expires_at FROM writer_epoch WHERE id=1");
    return results[0] ?? null;
  }

  /**
   * Read the independently authoritative active writer for checkpoint
   * operations. A missing, expired, malformed, or revoked writer is not
   * authority. This method is read-only and never initializes or mutates D1.
   */
  async getWriterAuthority(now = Date.now()) {
    if (!Number.isSafeInteger(now) || now < 0) throw new TypeError("now must be a non-negative safe integer");
    const { results } = await this.#q(
      `SELECT e.epoch, e.writer_worker_id, e.lease_expires_at,
              w.worker_id AS enrolled_worker_id, w.revoked_at
         FROM writer_epoch e
         LEFT JOIN workers w ON w.worker_id=e.writer_worker_id
        WHERE e.id=1`,
    );
    const row = results?.[0];
    if (!row ||
        !Number.isSafeInteger(row.epoch) || row.epoch < 0 ||
        typeof row.writer_worker_id !== "string" || row.writer_worker_id.length === 0 ||
        row.enrolled_worker_id !== row.writer_worker_id ||
        row.revoked_at != null ||
        !Number.isSafeInteger(row.lease_expires_at) || row.lease_expires_at <= now) return null;
    return {
      writerWorkerId: row.writer_worker_id,
      fencingEpoch: row.epoch,
      leaseExpiresAt: row.lease_expires_at,
    };
  }

  /** Resolve one active enrolled worker for a provider. Ambiguous mappings fail closed. */
  async getWorkerForProvider(providerId) {
    if (typeof providerId !== "string" || providerId.length === 0) throw new TypeError("providerId required");
    const { results } = await this.#q(
      "SELECT worker_id, provider_id, kind, arch, enrolled_at FROM workers WHERE provider_id=? AND revoked_at IS NULL ORDER BY enrolled_at DESC LIMIT 2",
      [providerId],
    );
    return results?.length === 1 ? results[0] : null;
  }

  async createTask(t, now) {
    if (t.repositoryId != null && !(Number.isInteger(t.repositoryId) && t.repositoryId > 0)) {
      throw new TypeError("repositoryId must be a positive integer when provided");
    }
    const batchResults = await this.d1.batch([
      {
        sql: `INSERT INTO tasks (task_id, idempotency_key, repo_owner, repo_name, repository_id, branch, base_commit,
                           operation, state, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?, 'CREATED', ?, ?)
       ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [t.taskId, t.idempotencyKey, t.repoOwner, t.repoName, t.repositoryId ?? null, t.branch, t.baseCommit, t.operation, now, now],
      },
      {
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, 'coordinator', 'task.create', task_id, NULL, NULL, ?
              FROM tasks WHERE idempotency_key=? AND changes()=1`,
        params: [now, JSON.stringify({ idempotencyKey: t.idempotencyKey }), t.idempotencyKey],
      },
    ]);
    const { results } = await this.#q("SELECT task_id, state FROM tasks WHERE idempotency_key=?", [t.idempotencyKey]);
    return { taskId: results[0].task_id, state: results[0].state, created: (batchResults?.[0]?.meta?.changes ?? 0) === 1 };
  }

  async getTask(taskId) {
    const { results } = await this.#q("SELECT * FROM tasks WHERE task_id=?", [taskId]);
    return results[0] ?? null;
  }

  async validateAndAuthorize(taskId, now) {
    const row = await this.getTask(taskId);
    if (!row) return { ok: false };
    if (row.state === "CREATED") {
      await this.#q("UPDATE tasks SET state='VALIDATED', updated_at=? WHERE task_id=? AND state='CREATED'", [now, taskId]);
    }
    // Atomic VALIDATED -> SCHEDULED/PENDING_APPROVAL in one CASE statement,
    // with its audit row in the same batch (audit only lands when the
    // guarded post-state is present at this call's timestamp).
    const list = [...SENSITIVE_OPERATIONS].map((v) => `'${v}'`).join(",");
    const results = await this.d1.batch([
      {
        sql: `UPDATE tasks SET state=CASE WHEN operation IN (${list}) THEN 'PENDING_APPROVAL' ELSE 'SCHEDULED' END,
          updated_at=? WHERE task_id=? AND state='VALIDATED'`,
        params: [now, taskId],
      },
      {
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, 'coordinator',
                CASE WHEN state='PENDING_APPROVAL' THEN 'task.pending_approval' ELSE 'task.authorized' END,
                task_id, NULL, NULL, NULL
              FROM tasks WHERE task_id=? AND updated_at=? AND state IN ('SCHEDULED','PENDING_APPROVAL') AND changes()=1`,
        params: [now, taskId, now],
      },
    ]);
    const changes = results?.[0]?.meta?.changes ?? 0;
    if (changes !== 1) return { ok: false, state: (await this.getTask(taskId))?.state ?? null };
    const cur = await this.getTask(taskId);
    const sensitive = SENSITIVE_OPERATIONS.has(cur.operation);
    return { ok: true, state: cur.state, sensitive };
  }

  async requestApproval(taskId, approvalId, requestedBy, now, { environment = null, expiresAt = null } = {}) {
    const row = await this.getTask(taskId);
    if (!row) throw new Error("task not found");
    const scope = {
      repoOwner: row.repo_owner, repoName: row.repo_name, repositoryId: row.repository_id ?? null, branch: row.branch,
      baseCommit: row.base_commit, environment,
    };
    await this.d1.batch([
      {
        sql: "INSERT INTO approvals (approval_id, task_id, operation, requested_by, requested_at, scope_json, expires_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(task_id, operation) DO NOTHING",
        params: [approvalId, taskId, row.operation, requestedBy, now, JSON.stringify(scope), expiresAt],
      },
      {
        sql: "INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json) VALUES (?,?,?,?,?,?,?)",
        params: [now, requestedBy, "approval.request", taskId, null, null, null],
      },
    ]);
    return { ok: true };
  }

  async getApproval(approvalId) {
    const { results } = await this.#q("SELECT * FROM approvals WHERE approval_id=?", [approvalId]);
    const row = results[0] ?? null;
    if (!row) return null;
    let scope = null;
    try { scope = row.scope_json ? JSON.parse(row.scope_json) : null; } catch { scope = null; }
    return { ...row, scope };
  }

  async consumeApproval(approvalId, now) {
    const { meta } = await this.#q(
      `UPDATE approvals SET consumed_at=? WHERE approval_id=?
         AND decision='approved' AND consumed_at IS NULL
         AND (expires_at IS NULL OR expires_at >= ?)`,
      [now, approvalId, now],
    );
    return { ok: meta?.changes === 1, changes: meta?.changes ?? 0 };
  }

  async decideApproval(approvalId, decision, decidedBy, now) {
    // Separation of duties (§7 B2) enforced in the CAS itself: a self-APPROVAL
    // matches zero rows (self-rejection/withdrawal remains allowed). The
    // failure reason is classified by a follow-up read; the CAS remains
    // authoritative (D1 has no interactive transaction here).
    const { meta } = await this.#q(
      `UPDATE approvals SET decision=?, decided_by=?, decided_at=? WHERE approval_id=? AND decision IS NULL
         AND (? <> 'approved' OR requested_by IS NULL OR requested_by <> ?)`,
      [decision, decidedBy, now, approvalId, decision, decidedBy],
    );
    if (meta?.changes !== 1) {
      const { results } = await this.#q("SELECT requested_by, decision FROM approvals WHERE approval_id=?", [approvalId]);
      const row = results[0];
      const reason = !row ? "approval-not-found" : row.decision != null ? "already-decided"
        : (decision === "approved" && row.requested_by === decidedBy) ? "self-approval" : "already-decided";
      if (reason === "self-approval") {
        await this.audit(now, decidedBy, "approval.decision_rejected", { detail: { approvalId, reason } });
      }
      return { ok: false, changes: 0, reason };
    }
    const { results } = await this.#q("SELECT task_id FROM approvals WHERE approval_id=?", [approvalId]);
    const taskId = results[0].task_id;
    // Atomic audit+transition (§7 B3): the audit INSERT and the guarded task
    // UPDATE commit in ONE D1 batch (all-or-nothing) — an auditor can never
    // observe a state transition without its audit row or vice versa. The
    // EXISTS guard re-checks the approval server-side in the same statement.
    // A crash in the narrow window between the CAS above and this batch
    // (decision persisted, transition lost) is healed idempotently by
    // reconcileDecidedApprovals().
    await this.d1.batch([
      {
        sql: "INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json) VALUES (?,?,?,?,?,?,?)",
        params: [now, decidedBy, "approval.decision", taskId, null, null, JSON.stringify({ decision })],
      },
      {
        sql: `UPDATE tasks SET state=?, updated_at=? WHERE task_id=? AND state='PENDING_APPROVAL'
                AND EXISTS (SELECT 1 FROM approvals WHERE approval_id=? AND decision=?)`,
        params: [decision === "approved" ? "SCHEDULED" : "CANCELLED", now, taskId, approvalId, decision],
      },
    ]);
    return { ok: true, changes: 1, taskId };
  }

  /**
   * Crash-window reconciliation (§7 B3), parity with ledger.mjs: advance
   * tasks stuck in PENDING_APPROVAL whose approval was decided but whose
   * transition batch never landed (crash between approval CAS and batch).
   * Idempotent; only rows actually transitioned are audited and counted.
   */
  async reconcileDecidedApprovals(now) {
    const { results } = await this.#q(
      `SELECT a.approval_id AS approval_id, a.task_id AS task_id, a.decision AS decision
         FROM approvals a JOIN tasks t ON t.task_id = a.task_id
        WHERE t.state = 'PENDING_APPROVAL' AND a.decision IS NOT NULL`,
    );
    let fixed = 0;
    for (const r of results ?? []) {
      const target = r.decision === "approved" ? "SCHEDULED" : "CANCELLED";
      // Atomic transition+audit in one batch (parity with the SQLite (#tx)
      // ledger): the UPDATE re-checks the decided approval in EXISTS, and
      // the audit INSERT is post-state-derived — it lands only when this
      // batch's guarded transition is present at this call's timestamp.
      const batchResults = await this.d1.batch([
        {
          sql: `UPDATE tasks SET state=?, updated_at=? WHERE task_id=? AND state='PENDING_APPROVAL'
                  AND EXISTS (SELECT 1 FROM approvals WHERE approval_id=? AND decision=?)`,
          params: [target, now, r.task_id, r.approval_id, r.decision],
        },
        {
          sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
                SELECT ?, 'coordinator', 'approval.reconciled', task_id, NULL, NULL, ?
                FROM tasks WHERE task_id=? AND state=? AND updated_at=? AND changes()=1`,
          params: [now, JSON.stringify({ approvalId: r.approval_id, decision: r.decision }), r.task_id, target, now],
        },
      ]);
      if ((batchResults?.[0]?.meta?.changes ?? 0) === 1) fixed += 1;
    }
    return { fixed };
  }

  /** Atomic CAS claim — exactly one claimant observes meta.changes===1. */
  async acquireLease(taskId, workerId, leaseId, ttlMs, now) {
    // Dispatch-time quota backstop (§7 B5/§4), parity with ledger.mjs: when
    // quota is RECORDED for the worker's provider, refuse at CRITICAL+
    // (>=85% on any resource). The planner remains the fail-closed gate for
    // unknown state; this ensures recorded exhaustion is never leased past.
    // Atomic claim+audit: both statements commit in one D1 batch. The audit
    // event is derived inside the second statement from whether this lease
    // actually landed on the task, so a crash cannot leave a lease without
    // its audit row (parity with the SQLite ledger transaction).
    const results = await this.d1.batch([
      {
        sql: `UPDATE tasks SET state='LEASED', worker_id=?, lease_id=?, lease_expires_at=?,
            heartbeat_at=?, fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1),
            attempt_count=attempt_count+1, updated_at=?
         WHERE task_id=? AND state='SCHEDULED'
           AND EXISTS (SELECT 1 FROM workers WHERE worker_id=? AND revoked_at IS NULL)
           AND NOT EXISTS (
             SELECT 1 FROM quota_records q JOIN workers w ON w.worker_id=?
             WHERE q.provider_id=w.provider_id AND q.limit_value > 0
               AND q.used * 100 >= q.limit_value * 85
           )`,
        params: [workerId, leaseId, now + ttlMs, now, now, taskId, workerId, workerId],
      },
      {
        // fencing_epoch is NULL on rejection — exact parity with ledger.mjs,
        // which audits lease.acquire_rejected without an epoch (§3.5).
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, ?,
                CASE WHEN changes()=1 AND EXISTS (SELECT 1 FROM tasks WHERE task_id=? AND lease_id=? AND worker_id=? AND state='LEASED')
                     THEN 'lease.acquire' ELSE 'lease.acquire_rejected' END,
                ?, ?, CASE WHEN changes()=1 AND EXISTS (SELECT 1 FROM tasks WHERE task_id=? AND lease_id=? AND worker_id=? AND state='LEASED')
                            THEN (SELECT epoch FROM writer_epoch WHERE id=1) END, NULL`,
        params: [now, workerId, taskId, leaseId, workerId, taskId, workerId, taskId, leaseId, workerId],
      },
    ]);
    const changes = results?.[0]?.meta?.changes ?? 0;
    return { ok: changes === 1, changes };
  }

  async renewLease(taskId, leaseId, workerId, ttlMs, now) {
    // Lease-expiry enforcement (§7 B3), parity with ledger.mjs: an expired
    // lease may not be resurrected by renewal (inclusive boundary).
    const { meta } = await this.#q(
      `UPDATE tasks SET lease_expires_at=?, heartbeat_at=?, updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=? AND state IN ('LEASED','RUNNING')
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND lease_expires_at >= ?`,
      [now + ttlMs, now, now, taskId, leaseId, workerId, now],
    );
    return { ok: meta?.changes === 1, changes: meta?.changes ?? 0 };
  }

  async #fenced(taskId, leaseId, workerId, now, event, sql, params, successSql, successParams) {
    // Atomic mutation+audit in one D1 batch (parity with the SQLite ledger
    // transaction): the audit event is derived in the second statement from
    // whether the guarded post-state actually landed. The changes()=1 term
    // mirrors SQLite's in-code changes check and closes identical-timestamp
    // replay: a replayed call at the same `now` sees the earlier post-state
    // but its own UPDATE changed 0 rows, so it is fenced, not credited.
    const results = await this.d1.batch([
      { sql, params },
      {
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, ?,
                CASE WHEN changes()=1 AND EXISTS (
                  SELECT 1 FROM tasks WHERE task_id=? AND lease_id=? AND worker_id=?
                    AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
                    AND ${successSql}
                ) THEN ? ELSE 'fencing.reject' END,
                ?, ?, (SELECT epoch FROM writer_epoch WHERE id=1), NULL`,
        params: [now, workerId, taskId, leaseId, workerId, ...successParams, event, taskId, workerId],
      },
    ]);
    const changes = results?.[0]?.meta?.changes ?? 0;
    return { ok: changes === 1, changes };
  }

  checkpoint(taskId, leaseId, workerId, ref, now) {
    return this.#fenced(taskId, leaseId, workerId, now, "task.checkpoint",
      `UPDATE tasks SET state='CHECKPOINTED', checkpoint_ref=?, heartbeat_at=?, updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=?
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND state IN ('LEASED','RUNNING')
         AND lease_expires_at >= ?`,
      [ref, now, now, taskId, leaseId, workerId, now],
      "state='CHECKPOINTED' AND checkpoint_ref=? AND heartbeat_at=? AND updated_at=?",
      [ref, now, now]);
  }

  complete(taskId, leaseId, workerId, resultRef, now) {
    return this.#fenced(taskId, leaseId, workerId, now, "task.complete",
      `UPDATE tasks SET state='SUCCEEDED', result_ref=?, updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=?
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND state IN ('LEASED','RUNNING','CHECKPOINTED')
         AND lease_expires_at >= ?`,
      [resultRef, now, taskId, leaseId, workerId, now],
      "state='SUCCEEDED' AND result_ref=? AND updated_at=?",
      [resultRef, now]);
  }

  startRunning(taskId, leaseId, workerId, now) {
    return this.#fenced(taskId, leaseId, workerId, now, "task.start",
      `UPDATE tasks SET state='RUNNING', updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=? AND state='LEASED'
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND lease_expires_at >= ?`,
      [now, taskId, leaseId, workerId, now],
      "state='RUNNING' AND updated_at=?",
      [now]);
  }

  /**
   * Cancel from the SQLite ledger's exact cancellable-state list (parity,
   * §3.5): a NOT-IN-terminal guard would wrongly cancel FAILED tasks,
   * which ledger.mjs #transition refuses without attempting the UPDATE.
   */
  async cancel(taskId, now) {
    const row = await this.getTask(taskId);
    if (!row) return { ok: false, changes: 0, state: null };
    const results = await this.d1.batch([
      {
        sql: "UPDATE tasks SET state='CANCELLED', updated_at=? WHERE task_id=? AND state IN ('CREATED','VALIDATED','AUTHORIZED','PENDING_APPROVAL','APPROVED','SCHEDULED','LEASED','RUNNING','CHECKPOINTED')",
        params: [now, taskId],
      },
      {
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, 'coordinator', 'task.cancel', task_id, worker_id, fencing_epoch, NULL
              FROM tasks WHERE task_id=? AND state='CANCELLED' AND updated_at=? AND changes()=1`,
        params: [now, taskId, now],
      },
    ]);
    const changes = results?.[0]?.meta?.changes ?? 0;
    return { ok: changes === 1, changes, state: (await this.getTask(taskId))?.state ?? null };
  }

  async incrementEpoch(expectedEpoch, writerWorkerId, leaseExpiresAt, now) {
    // EXISTS guard mirrors the SQLite FK (writer_epoch.writer_worker_id
    // REFERENCES workers; Ledger enables PRAGMA foreign_keys) without
    // relying on D1 FK enforcement, which is unverified until G3 (§3.5).
    // Surface difference vs SQLite: unenrolled writer fails closed as
    // { ok:false } here instead of throwing an FK violation there.
    const results = await this.d1.batch([
      {
        sql: "UPDATE writer_epoch SET epoch=epoch+1, writer_worker_id=?, lease_expires_at=?, updated_at=? WHERE id=1 AND epoch=? AND EXISTS (SELECT 1 FROM workers WHERE worker_id=?)",
        params: [writerWorkerId, leaseExpiresAt, now, expectedEpoch, writerWorkerId],
      },
      {
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, 'coordinator', 'fencing.increment', NULL, ?, epoch, NULL
              FROM writer_epoch
              WHERE id=1 AND epoch=? AND writer_worker_id=? AND lease_expires_at=? AND updated_at=? AND changes()=1`,
        params: [now, writerWorkerId, expectedEpoch + 1, writerWorkerId, leaseExpiresAt, now],
      },
    ]);
    const changes = results?.[0]?.meta?.changes ?? 0;
    const ok = changes === 1;
    return { ok, changes, epoch: ok ? expectedEpoch + 1 : (await this.getEpoch())?.epoch };
  }

  async expireLeases(now) {
    // Atomic sweep+audit in ONE batch (parity with the SQLite ledger (#tx)
    // transaction): candidate ids are read first, then the guarded bulk
    // UPDATE and the single sweep audit row commit together. The audit
    // INSERT is post-state-derived: it lands only if this batch actually
    // transitioned at least one candidate, and its detail count is computed
    // from the transitioned rows in the same statement — a sweep that loses
    // a concurrent race yields changes=0 and no audit row, never a phantom
    // count. The changes()>=1 outer guard also closes the identical-
    // timestamp double-sweep window (both sweeps read the same candidates
    // and pass the same `now`): only the batch whose UPDATE transitioned
    // rows emits the audit; the loser's post-state matches but its UPDATE
    // changed 0 rows, so no duplicate sweep audit lands.
    const { results } = await this.#q(
      "SELECT task_id FROM tasks WHERE state IN ('LEASED','RUNNING') AND lease_expires_at < ?",
      [now],
    );
    const ids = (results ?? []).map((r) => r.task_id);
    if (ids.length === 0) return { changes: 0 };
    const placeholders = ids.map(() => "?").join(",");
    const transitioned = `task_id IN (${placeholders}) AND updated_at=? AND lease_id IS NULL AND state IN ('SCHEDULED','DEAD_LETTER')`;
    const batchResults = await this.d1.batch([
      {
        sql: `UPDATE tasks SET state=CASE WHEN attempt_count>=max_attempts THEN 'DEAD_LETTER' ELSE 'SCHEDULED' END,
            worker_id=NULL, lease_id=NULL, lease_expires_at=NULL, updated_at=?
         WHERE state IN ('LEASED','RUNNING') AND lease_expires_at < ?`,
        params: [now, now],
      },
      {
        sql: `INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json)
              SELECT ?, 'coordinator', 'lease.expire_sweep', NULL, NULL, NULL,
                     '{"count":' || (SELECT COUNT(*) FROM tasks WHERE ${transitioned}) || '}'
              FROM tasks WHERE ${transitioned} AND changes()>=1
              LIMIT 1`,
        params: [now, ...ids, now, ...ids, now],
      },
    ]);
    return { changes: batchResults?.[0]?.meta?.changes ?? 0 };
  }

  async recordQuota(providerId, resource, used, limitValue, now) {
    await this.#q(
      "INSERT INTO quota_records (provider_id, resource, used, limit_value, recorded_at) VALUES (?,?,?,?,?) ON CONFLICT(provider_id, resource) DO UPDATE SET used=excluded.used, limit_value=excluded.limit_value, recorded_at=excluded.recorded_at",
      [providerId, resource, used, limitValue, now],
    );
    return { ok: true };
  }

  async auditEvents(event) {
    const { results } = await this.#q("SELECT * FROM audit_log WHERE event=? ORDER BY seq", [event]);
    return results;
  }
}
