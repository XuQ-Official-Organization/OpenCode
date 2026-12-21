// Durable task ledger (WS-06) on SQLite via Node's built-in node:sqlite.
// Schema/ops follow DURABLE_TASK_LEDGER_SPECIFICATION.md. This ledger owns
// coordination facts only — never OpenCode session content (separate DB).
// Local/staging use: pass a file path. Tests use :memory:. No network I/O.

import { DatabaseSync } from "node:sqlite";

import { SCHEMA, SCHEMA_STATEMENTS, SCHEMA_VERSION, SENSITIVE_OPERATIONS } from "./ledger-schema.mjs";

export { SCHEMA_STATEMENTS, SENSITIVE_OPERATIONS, SCHEMA_VERSION } from "./ledger-schema.mjs";

export class Ledger {
  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);
    // Record the current schema version if not already present.
    this.#recordSchemaVersion();
    // Forward-migrate pre-existing DBs missing approval-binding columns.
    const cols = this.db.prepare("PRAGMA table_info(approvals)").all().map((c) => c.name);
    for (const [col, ddl] of [["scope_json", "TEXT"], ["expires_at", "INTEGER"], ["consumed_at", "INTEGER"]]) {
      if (!cols.includes(col)) this.db.exec(`ALTER TABLE approvals ADD COLUMN ${col} ${ddl}`);
    }
    // Forward-migrate tasks missing the exact repository-ID binding column.
    const taskCols = this.db.prepare("PRAGMA table_info(tasks)").all().map((c) => c.name);
    if (!taskCols.includes("repository_id")) this.db.exec("ALTER TABLE tasks ADD COLUMN repository_id INTEGER");
  }

  close() { this.db.close(); }

  // ---- Schema versioning and drift detection ----

  /** Record the canonical schema version if not already present (idempotent). */
  #recordSchemaVersion() {
    try {
      const row = this.db.prepare("SELECT version FROM schema_versions WHERE version=?").get(SCHEMA_VERSION);
      if (!row) {
        this.db.prepare(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
        ).run(SCHEMA_VERSION, Date.now(), "", "canonical schema");
      }
    } catch {
      // schema_versions table may not exist yet on very old DBs; SCHEMA above
      // creates it, so this is a best-effort after SCHEMA execution.
    }
  }

  /** Return the highest recorded schema version, or null if none recorded. */
  getSchemaVersion() {
    try {
      const row = this.db.prepare("SELECT version FROM schema_versions ORDER BY applied_at DESC LIMIT 1").get();
      return row ? row.version : null;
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
   * Detect schema drift: compare actual table/column structure against the
   * canonical SCHEMA_STATEMENTS. Returns { ok, drift: [] } where drift lists
   * missing tables/columns. Fail-closed: any error yields drift, not silence.
   */
  detectDrift() {
    const drift = [];
    const createStmts = this.#createStmtMap();
    try {
      const actualTables = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      ).all().map((r) => r.name);
      const canonicalTables = new Set(createStmts.keys());
      for (const t of canonicalTables) {
        if (!actualTables.includes(t)) {
          drift.push({ kind: "missing-table", table: t });
          continue;
        }
        const actualCols = this.db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
        const canonicalCols = this.#canonicalColumns(createStmts.get(t));
        for (const c of canonicalCols) {
          if (!actualCols.includes(c.name)) {
            drift.push({ kind: "missing-column", table: t, column: c.name, expectedType: c.type });
          }
        }
      }
      // Check for unexpected extra tables (not fail-closed, just reported).
      for (const t of actualTables) {
        if (!canonicalTables.has(t) && t !== "schema_versions") {
          drift.push({ kind: "unexpected-table", table: t });
        }
      }
    } catch (e) {
      drift.push({ kind: "detection-error", detail: String(e?.message ?? e) });
    }
    return { ok: drift.length === 0, drift };
  }

  /**
   * Apply an ordered migration (version, ddlText, checksum, description) in a
   * single transaction. Idempotent: skips if version already recorded.
   * On failure, records the failure in schema_versions outside the rolled-back
   * transaction so recovery can detect interrupted migrations.
   * Returns { ok, applied, skipped, version }.
   */
  applyMigration({ version, ddlText, checksum, description, appliedAt = Date.now() }) {
    if (!version || typeof version !== "string") throw new TypeError("migration version required");
    if (!ddlText || typeof ddlText !== "string") throw new TypeError("migration DDL text required");
    if (!checksum || typeof checksum !== "string") throw new TypeError("migration checksum required");
    const existing = this.db.prepare("SELECT version FROM schema_versions WHERE version=?").get(version);
    if (existing) return { ok: true, applied: false, skipped: true, version };
    try {
      return this.#tx(() => {
        this.db.exec(ddlText);
        this.db.prepare(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
        ).run(version, appliedAt, checksum, description);
        return { ok: true, applied: true, skipped: false, version };
      });
    } catch (e) {
      // Record the failure outside the rolled-back transaction.
      try {
        this.db.prepare(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
        ).run(version, appliedAt, checksum, `FAILED: ${description} (${String(e?.message ?? e)})`);
      } catch { /* best-effort failure recording */ }
      throw e;
    }
  }

  #tx(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); this.db.exec("COMMIT"); return r; }
    catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }

  audit(at, actor, event, { taskId = null, workerId = null, epoch = null, detail = null } = {}) {
    this.db.prepare(
      "INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json) VALUES (?,?,?,?,?,?,?)",
    ).run(at, actor, event, taskId, workerId, epoch, detail ? JSON.stringify(detail) : null);
  }

  enrollWorker({ workerId, providerId, kind, arch, now }) {
    return this.#tx(() => {
      this.db.prepare(
        "INSERT INTO workers (worker_id, provider_id, kind, arch, enrolled_at) VALUES (?,?,?,?,?)",
      ).run(workerId, providerId, kind, arch, now);
      this.audit(now, "coordinator", "worker.enroll", { workerId });
      return { ok: true };
    });
  }

  revokeWorker(workerId, now) {
    // Revocation is a security action: audited atomically with the CAS,
    // exactly when a live enrollment is actually revoked (parity: enroll).
    return this.#tx(() => {
      const r = this.db.prepare("UPDATE workers SET revoked_at=? WHERE worker_id=? AND revoked_at IS NULL")
        .run(now, workerId);
      const ok = Number(r.changes) === 1;
      if (ok) this.audit(now, "coordinator", "worker.revoke", { workerId });
      return { ok, changes: Number(r.changes) };
    });
  }

  getEpoch() {
    return this.db.prepare("SELECT epoch, writer_worker_id, lease_expires_at FROM writer_epoch WHERE id=1").get();
  }

  /** Resolve one active enrolled worker for a provider. Ambiguous mappings fail closed. */
  getWorkerForProvider(providerId) {
    if (typeof providerId !== "string" || providerId.length === 0) throw new TypeError("providerId required");
    const rows = this.db.prepare(
      "SELECT worker_id, provider_id, kind, arch, enrolled_at FROM workers WHERE provider_id=? AND revoked_at IS NULL ORDER BY enrolled_at DESC LIMIT 2",
    ).all(providerId);
    return rows.length === 1 ? rows[0] : null;
  }

  /** Idempotent creation: duplicate idempotency_key returns the existing task. */
  createTask(t, now) {
    if (t.repositoryId != null && !(Number.isInteger(t.repositoryId) && t.repositoryId > 0)) {
      throw new TypeError("repositoryId must be a positive integer when provided");
    }
    return this.#tx(() => {
      const inserted = this.db.prepare(
        `INSERT INTO tasks (task_id, idempotency_key, repo_owner, repo_name, repository_id, branch, base_commit,
                            operation, state, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?, 'CREATED', ?, ?)
         ON CONFLICT(idempotency_key) DO NOTHING`,
      ).run(t.taskId, t.idempotencyKey, t.repoOwner, t.repoName, t.repositoryId ?? null, t.branch, t.baseCommit, t.operation, now, now);
      const row = this.db.prepare("SELECT task_id, state FROM tasks WHERE idempotency_key=?").get(t.idempotencyKey);
      if (Number(inserted.changes) === 1) {
        this.audit(now, "coordinator", "task.create", { taskId: row.task_id, detail: { idempotencyKey: t.idempotencyKey } });
      }
      return { taskId: row.task_id, state: row.state, created: Number(inserted.changes) === 1 };
    });
  }

  getTask(taskId) {
    return this.db.prepare("SELECT * FROM tasks WHERE task_id=?").get(taskId) ?? null;
  }

  #transition(taskId, fromStates, apply, now, event, actor = "coordinator") {
    return this.#tx(() => {
      const row = this.getTask(taskId);
      if (!row || !fromStates.includes(row.state)) return { ok: false, changes: 0, state: row?.state ?? null };
      const r = apply(row);
      if (Number(r.changes) !== 1) return { ok: false, changes: 0, state: this.getTask(taskId)?.state ?? null };
      this.audit(now, actor, event, { taskId, workerId: row.worker_id, epoch: row.fencing_epoch });
      return { ok: true, changes: 1, state: this.getTask(taskId).state };
    });
  }

  validateAndAuthorize(taskId, now) {
    return this.#tx(() => {
      const row = this.getTask(taskId);
      if (!row) return { ok: false };
      if (row.state === "CREATED") {
        this.db.prepare("UPDATE tasks SET state='VALIDATED', updated_at=? WHERE task_id=? AND state='CREATED'").run(now, taskId);
      }
      // Atomic VALIDATED -> SCHEDULED/PENDING_APPROVAL in one CASE statement:
      // no read-modify-write window between validation and routing.
      const list = [...SENSITIVE_OPERATIONS].map((v) => `'${v}'`).join(",");
      const r = this.db.prepare(
        `UPDATE tasks SET state=CASE WHEN operation IN (${list}) THEN 'PENDING_APPROVAL' ELSE 'SCHEDULED' END,
            updated_at=? WHERE task_id=? AND state='VALIDATED'`,
      ).run(now, taskId);
      if (Number(r.changes) !== 1) return { ok: false, state: this.getTask(taskId)?.state ?? null };
      const cur = this.getTask(taskId);
      const sensitive = SENSITIVE_OPERATIONS.has(cur.operation);
      this.audit(now, "coordinator", sensitive ? "task.pending_approval" : "task.authorized", { taskId });
      return { ok: true, state: cur.state, sensitive };
    });
  }

  requestApproval(taskId, approvalId, requestedBy, now, { environment = null, expiresAt = null } = {}) {
    const row = this.getTask(taskId);
    if (!row) throw new Error("task not found");
    // Server-side scope binding captured from the task record at request time.
    const scope = {
      repoOwner: row.repo_owner, repoName: row.repo_name, repositoryId: row.repository_id ?? null, branch: row.branch,
      baseCommit: row.base_commit, environment,
    };
    return this.#tx(() => {
      this.db.prepare(
        "INSERT INTO approvals (approval_id, task_id, operation, requested_by, requested_at, scope_json, expires_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(task_id, operation) DO NOTHING",
      ).run(approvalId, taskId, row.operation, requestedBy, now, JSON.stringify(scope), expiresAt);
      this.audit(now, requestedBy, "approval.request", { taskId });
      return { ok: true };
    });
  }

  /** Server-side approval record (parsed scope included). Source of truth for broker checks. */
  getApproval(approvalId) {
    const row = this.db.prepare("SELECT * FROM approvals WHERE approval_id=?").get(approvalId) ?? null;
    if (!row) return null;
    let scope = null;
    try { scope = row.scope_json ? JSON.parse(row.scope_json) : null; } catch { scope = null; }
    return { ...row, scope };
  }

  /** Atomic one-time consumption. Exactly one caller observes changes===1. */
  consumeApproval(approvalId, now) {
    const r = this.db.prepare(
      `UPDATE approvals SET consumed_at=? WHERE approval_id=?
         AND decision='approved' AND consumed_at IS NULL
         AND (expires_at IS NULL OR expires_at >= ?)`,
    ).run(now, approvalId, now);
    return { ok: Number(r.changes) === 1, changes: Number(r.changes) };
  }

  /**
   * Crash-window reconciliation (§7 B3): advance tasks still PENDING_APPROVAL
   * whose approval was already decided (D1 crash between the approval CAS
   * and the follow-up transition batch). Idempotent; safe to run anytime.
   * SQLite decideApproval is single-transaction, so here it is a parity
   * safety net (fixed is normally 0); each fix is audited.
   */
  reconcileDecidedApprovals(now) {
    return this.#tx(() => {
      const rows = this.db.prepare(
        `SELECT a.approval_id AS approval_id, a.task_id AS task_id, a.decision AS decision
           FROM approvals a JOIN tasks t ON t.task_id = a.task_id
          WHERE t.state = 'PENDING_APPROVAL' AND a.decision IS NOT NULL`,
      ).all();
      let fixed = 0;
      for (const r of rows) {
        const target = r.decision === "approved" ? "SCHEDULED" : "CANCELLED";
        const res = this.db.prepare("UPDATE tasks SET state=?, updated_at=? WHERE task_id=? AND state='PENDING_APPROVAL'").run(target, now, r.task_id);
        if (Number(res.changes) === 1) {
          fixed += 1;
          this.audit(now, "coordinator", "approval.reconciled", { taskId: r.task_id, detail: { approvalId: r.approval_id, decision: r.decision } });
        }
      }
      return { fixed };
    });
  }

  decideApproval(approvalId, decision, decidedBy, now) {
    return this.#tx(() => {
      const existing = this.db.prepare("SELECT requested_by, decision FROM approvals WHERE approval_id=?").get(approvalId);
      if (!existing) return { ok: false, changes: 0, reason: "approval-not-found" };
      if (existing.decision != null) return { ok: false, changes: 0, reason: "already-decided" };
      // Separation of duties (§7 B2): the requester may never APPROVE their
      // own request. Self-rejection (withdrawing own request) is safe and
      // allowed. Rejection is audited; the task stays PENDING_APPROVAL.
      if (decision === "approved" && existing.requested_by != null && existing.requested_by === decidedBy) {
        this.audit(now, decidedBy, "approval.decision_rejected", { detail: { approvalId, reason: "self-approval" } });
        return { ok: false, changes: 0, reason: "self-approval" };
      }
      const r = this.db.prepare(
        "UPDATE approvals SET decision=?, decided_by=?, decided_at=? WHERE approval_id=? AND decision IS NULL",
      ).run(decision, decidedBy, now, approvalId);
      if (Number(r.changes) !== 1) return { ok: false, changes: 0, reason: "already-decided" };
      const appr = this.db.prepare("SELECT task_id FROM approvals WHERE approval_id=?").get(approvalId);
      this.audit(now, decidedBy, "approval.decision", { taskId: appr.task_id, detail: { decision } });
      if (decision === "approved") {
        this.db.prepare(
          "UPDATE tasks SET state='SCHEDULED', updated_at=? WHERE task_id=? AND state='PENDING_APPROVAL'",
        ).run(now, appr.task_id);
      } else {
        this.db.prepare(
          "UPDATE tasks SET state='CANCELLED', updated_at=? WHERE task_id=? AND state='PENDING_APPROVAL'",
        ).run(now, appr.task_id);
      }
      return { ok: true, changes: 1, taskId: appr.task_id };
    });
  }

  /**
   * Atomic CAS claim. Exactly one claimant observes changes===1.
   * Dispatch-time quota backstop (§7 B5/§4): when quota is RECORDED for the
   * worker's provider, acquisition refuses at CRITICAL+ (>=85% on any
   * resource; integer form used*100 >= limit*85) — recorded exhaustion can
   * never be leased past even if planning was stale or bypassed. The
   * scheduler planner remains the fail-closed primary gate for unknown
   * state. Rejections are audited as lease.acquire_rejected.
   */
  acquireLease(taskId, workerId, leaseId, ttlMs, now) {
    return this.#tx(() => {
      const r = this.db.prepare(
        `UPDATE tasks SET state='LEASED', worker_id=?, lease_id=?, lease_expires_at=?,
            heartbeat_at=?, fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1),
            attempt_count=attempt_count+1, updated_at=?
         WHERE task_id=? AND state='SCHEDULED'
           AND EXISTS (SELECT 1 FROM workers WHERE worker_id=? AND revoked_at IS NULL)
           AND NOT EXISTS (
             SELECT 1 FROM quota_records q JOIN workers w ON w.worker_id=?
             WHERE q.provider_id=w.provider_id AND q.limit_value > 0
               AND q.used * 100 >= q.limit_value * 85
           )`,
      ).run(workerId, leaseId, now + ttlMs, now, now, taskId, workerId, workerId);
      const ok = Number(r.changes) === 1;
      if (ok) this.audit(now, workerId, "lease.acquire", { taskId, workerId, epoch: this.getEpoch().epoch });
      else this.audit(now, workerId, "lease.acquire_rejected", { taskId, workerId });
      return { ok, changes: Number(r.changes) };
    });
  }

  renewLease(taskId, leaseId, workerId, ttlMs, now) {
    // Lease-expiry enforcement (§7 B3): an expired lease may not be
    // resurrected by renewal — ownership is lost at expiry (the sweep
    // reschedules it). Boundary is inclusive, matching expireLeases (< now).
    const r = this.db.prepare(
      `UPDATE tasks SET lease_expires_at=?, heartbeat_at=?, updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=? AND state IN ('LEASED','RUNNING')
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND lease_expires_at >= ?`,
    ).run(now + ttlMs, now, now, taskId, leaseId, workerId, now);
    return { ok: Number(r.changes) === 1, changes: Number(r.changes) };
  }

  /** Expired-lease sweep: reschedule or dead-letter. Returns affected count. */
  expireLeases(now) {
    return this.#tx(() => {
      const r = this.db.prepare(
        `UPDATE tasks SET state=CASE WHEN attempt_count>=max_attempts THEN 'DEAD_LETTER' ELSE 'SCHEDULED' END,
            worker_id=NULL, lease_id=NULL, lease_expires_at=NULL, updated_at=?
         WHERE state IN ('LEASED','RUNNING') AND lease_expires_at < ?`,
      ).run(now, now);
      if (Number(r.changes) > 0) this.audit(now, "coordinator", "lease.expire_sweep", { detail: { count: Number(r.changes) } });
      return { changes: Number(r.changes) };
    });
  }

  /** Fencing increment (CAS on expected epoch). Preconditions live in fencing.mjs. */
  incrementEpoch(expectedEpoch, writerWorkerId, leaseExpiresAt, now) {
    return this.#tx(() => {
      const r = this.db.prepare(
        "UPDATE writer_epoch SET epoch=epoch+1, writer_worker_id=?, lease_expires_at=?, updated_at=? WHERE id=1 AND epoch=?",
      ).run(writerWorkerId, leaseExpiresAt, now, expectedEpoch);
      const ok = Number(r.changes) === 1;
      if (ok) this.audit(now, "coordinator", "fencing.increment", { workerId: writerWorkerId, epoch: expectedEpoch + 1 });
      return { ok, changes: Number(r.changes), epoch: ok ? expectedEpoch + 1 : this.getEpoch().epoch };
    });
  }

  #fencedWrite(taskId, leaseId, workerId, sql, params, now, event) {
    return this.#tx(() => {
      const r = this.db.prepare(sql).run(...params);
      const ok = Number(r.changes) === 1;
      this.audit(now, workerId, ok ? event : "fencing.reject", { taskId, workerId, epoch: this.getEpoch().epoch });
      return { ok, changes: Number(r.changes) };
    });
  }

  checkpoint(taskId, leaseId, workerId, ref, now) {
    return this.#fencedWrite(taskId, leaseId, workerId,
      `UPDATE tasks SET state='CHECKPOINTED', checkpoint_ref=?, heartbeat_at=?, updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=?
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND state IN ('LEASED','RUNNING')
         AND lease_expires_at >= ?`,
      [ref, now, now, taskId, leaseId, workerId, now], now, "task.checkpoint");
  }

  complete(taskId, leaseId, workerId, resultRef, now) {
    return this.#fencedWrite(taskId, leaseId, workerId,
      `UPDATE tasks SET state='SUCCEEDED', result_ref=?, updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=?
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND state IN ('LEASED','RUNNING','CHECKPOINTED')
         AND lease_expires_at >= ?`,
      [resultRef, now, taskId, leaseId, workerId, now], now, "task.complete");
  }

  startRunning(taskId, leaseId, workerId, now) {
    return this.#fencedWrite(taskId, leaseId, workerId,
      `UPDATE tasks SET state='RUNNING', updated_at=?
       WHERE task_id=? AND lease_id=? AND worker_id=? AND state='LEASED'
         AND fencing_epoch=(SELECT epoch FROM writer_epoch WHERE id=1)
         AND lease_expires_at >= ?`,
      [now, taskId, leaseId, workerId, now], now, "task.start");
  }

  cancel(taskId, now) {
    return this.#transition(taskId,
      ["CREATED", "VALIDATED", "AUTHORIZED", "PENDING_APPROVAL", "APPROVED", "SCHEDULED", "LEASED", "RUNNING", "CHECKPOINTED"],
      () => this.db.prepare(
        "UPDATE tasks SET state='CANCELLED', updated_at=? WHERE task_id=? AND state NOT IN ('SUCCEEDED','CANCELLED','DEAD_LETTER')",
      ).run(now, taskId),
      now, "task.cancel");
  }

  recordQuota(providerId, resource, used, limitValue, now) {
    this.db.prepare(
      "INSERT INTO quota_records (provider_id, resource, used, limit_value, recorded_at) VALUES (?,?,?,?,?) ON CONFLICT(provider_id, resource) DO UPDATE SET used=excluded.used, limit_value=excluded.limit_value, recorded_at=excluded.recorded_at",
    ).run(providerId, resource, used, limitValue, now);
    return { ok: true };
  }

  auditEvents(event) {
    return this.db.prepare("SELECT * FROM audit_log WHERE event=? ORDER BY seq").all(event);
  }
}
