// ExecutionAdapter v1.0.0 — async contract over the SQLite store (Phase 3).
// ADR-C1: initialize() = capabilities()+health()+recover(); heartbeat() = renewLease*.
import { randomUUID } from "node:crypto";
import { canonical, sha256 } from "./db.mjs";
import { appendAudit } from "./audit.mjs";
import { assertTransition, TERMINAL } from "./state-machine.mjs";
import { roleVerifies } from "./workforce.mjs";
import { classifyTask } from "./egress.mjs";

export class AdapterError extends Error {
  constructor(code, message) { super(message || code); this.name = "AdapterError"; this.code = code; }
}
const err = (code, m) => new AdapterError(code, m);
const GENESIS = "0".repeat(64);

function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
}
function appendEvent(db, taskId, kind, actorRole, detail, ts) {
  const last = db.prepare("SELECT hash FROM ioais_task_events ORDER BY seq DESC LIMIT 1").get();
  const prev = last ? last.hash : GENESIS;
  const hash = sha256(canonical({ taskId, ts, kind, actorRole, detail, prev }));
  const info = db.prepare("INSERT INTO ioais_task_events(task_id,ts,kind,actor_role,detail_json,prev_hash,hash) VALUES (?,?,?,?,?,?,?)")
    .run(taskId, ts, kind, actorRole, JSON.stringify(detail), prev, hash);
  return Number(info.lastInsertRowid);
}

export class ExecutionAdapter {
  constructor(store, { profile = "mock", maxParallelTasks = 4 } = {}) {
    this.store = store; this.db = store.db; this.profile = profile;
    this.maxParallelTasks = maxParallelTasks; this.closed = false; this.degraded = false;
  }
  get contractVersion() { return "1.0.0"; }

  async capabilities() {
    return { contractVersion: "1.0.0", fencing: true, verificationLeases: true, serverSideApprovals: true,
      evidenceStore: true, eventReplay: true, checkpointRestart: true, maxParallelTasks: this.maxParallelTasks,
      profiles: [this.profile], memoryFTS: true };
  }
  async health(now = Date.now()) {
    if (this.closed) return { status: "down", contractVersion: "1.0.0" };
    const running = this.db.prepare("SELECT COUNT(*) n FROM ioais_tasks WHERE status='RUNNING'").get().n;
    const degraded = this.degraded || Number(running) >= this.maxParallelTasks;
    return { status: degraded ? "degraded" : "ok", contractVersion: "1.0.0", degraded: Boolean(this.degraded),
      capacity: { maxParallelTasks: this.maxParallelTasks }, checkedAt: now };
  }
  // Degraded mode: safe reads + enqueue continue; dispatch is refused (fail-closed).
  async setDegraded(flag, actor = { actorId: "owner", role: "owner" }, now = Date.now()) {
    if (!["owner", "administrator"].includes(actor.role)) throw err("APPROVAL_REQUIRED", "only owner/administrator may set degraded mode");
    this.degraded = Boolean(flag);
    appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: this.degraded ? "adapter.degraded_on" : "adapter.degraded_off", targetRef: null, detail: {}, ts: now });
    return this.health(now);
  }
  async negotiate(requiredCaps = []) {
    const caps = await this.capabilities();
    const missing = requiredCaps.filter((c) => !caps[c]);
    if (missing.length) throw err("ADAPTER_UNSUPPORTED", `missing capabilities: ${missing.join(", ")}`);
    return caps;
  }
  async initialize() {
    const caps = await this.capabilities(); const health = await this.health(); const rec = await this.recover();
    return { capabilities: caps, health, recovery: rec };
  }
  async close() { this.closed = true; }

  // Idempotency: same key+payload replays stored result; different payload conflicts.
  _idem(method, key, payload, produce, now) {
    if (!key) throw err("PLAN_INVALID", "idempotency key required for mutating call");
    const payloadHash = sha256(canonical({ method, payload }));
    const existing = this.db.prepare("SELECT * FROM ioais_idempotency WHERE idem_key=?").get(key);
    if (existing) {
      if (existing.payload_hash !== payloadHash) throw err("IDEMPOTENCY_CONFLICT", `idempotency key ${key} reused with different payload`);
      return JSON.parse(existing.result_json);
    }
    const result = produce();
    this.db.prepare("INSERT INTO ioais_idempotency VALUES (?,?,?,?,?)").run(key, method, payloadHash, JSON.stringify(result), now);
    return result;
  }

  _taskRow(id) { return this.db.prepare("SELECT * FROM ioais_tasks WHERE id=?").get(id); }
  _requireLease(task, lease, now, verification = false) {
    if (!lease) throw err(verification ? "LEASE_LOST_VERIFICATION" : "LEASE_LOST", "lease required");
    if (task.lease_id !== lease.leaseId || task.fencing_epoch !== lease.fencingEpoch || (task.lease_expires_at && task.lease_expires_at <= now))
      throw err(verification ? "LEASE_LOST_VERIFICATION" : "LEASE_LOST", "stale or expired lease");
  }

  // SEC-002 (OA-3): adapter-boundary RBAC. When a principal context is supplied
  // (ctx.actor — the HTTP server always supplies one), the adapter re-checks
  // dispatch permission at its own boundary instead of trusting the server layer
  // alone (defense in depth). strict=true (network-facing profiles: termux /
  // external) denies by default when no principal is supplied. The in-process
  // base adapter (mock profile, local control-plane code) keeps its documented
  // default scheduler context when no principal is given; the HTTP boundary is
  // the actual untrusted surface and is gated by the server layer.
  _authorizeDispatchActor(actor, { strict = false } = {}) {
    if (actor === undefined) {
      if (strict) throw err("RBAC_DENIED", "no principal context supplied: dispatch denied by default at this adapter boundary");
      return;
    }
    if (!actor || typeof actor !== "object" || !actor.actorId || actor.actorId === "anonymous")
      throw err("RBAC_DENIED", "dispatch requires a valid principal context");
    const roles = Array.isArray(actor.roles) ? actor.roles : [actor.role].filter(Boolean);
    if (!roles.length || roles.every((r) => r === "viewer"))
      throw err("RBAC_DENIED", "viewer principals may not dispatch");
  }

  // AI-004 (OA-3): idempotent replay resolved WITHOUT side effects, so a replay
  // after quota exhaustion replays the stored result instead of being rejected
  // by the policy pre-check (fixes the documented replay-vs-quota ordering gap).
  _idemReplay(method, key, payload) {
    if (!key) return { done: false };
    const payloadHash = sha256(canonical({ method, payload }));
    const existing = this.db.prepare("SELECT * FROM ioais_idempotency WHERE idem_key=?").get(key);
    if (!existing) return { done: false };
    if (existing.payload_hash !== payloadHash) throw err("IDEMPOTENCY_CONFLICT", `idempotency key ${key} reused with different payload`);
    return { done: true, result: JSON.parse(existing.result_json) };
  }

  // AI-004 (OA-3): classify the ACTUAL assembled outbound context — the task row
  // plus anything the caller attaches (retrieved chunks, attachments, prompt
  // fragments) — not just the task row. SECRET-shaped content in the assembled
  // context is denied before any provider call.
  _assertOutboundContextEgress(task, ctx) {
    const parts = [task?.title ?? "", task?.criteria_json ?? "", task?.deps_json ?? ""];
    for (const k of ["text", "content", "prompt", "chunks", "attachments", "retrievedContext"]) {
      const v = ctx[k];
      if (v !== undefined && v !== null) parts.push(typeof v === "string" ? v : JSON.stringify(v));
    }
    const { effectiveClass, secretHits } = classifyTask({ dataClass: task?.data_class ?? "INTERNAL", text: parts.join("\n") });
    if (secretHits.length) throw err("SECRET_REJECTED", "secret-shaped content in the assembled outbound context must never reach a provider");
    return effectiveClass;
  }

  async enqueue(spec, actor = { actorId: "scheduler", role: "scheduler" }, now = Date.now()) {
    const idem = spec.idempotencyKey;
    return tx(this.db, () => this._idem("enqueue", idem, spec, () => {
      if (!spec.title || !spec.role || !spec.capability || !Array.isArray(spec.acceptanceCriteria))
        throw err("PLAN_INVALID", "title/role/capability/acceptanceCriteria[] required");
      const task = this._taskRowByKey(idem);
      if (task) return { task, created: false };
      const id = spec.id || `task-${randomUUID()}`;
      this.db.prepare(`INSERT INTO ioais_tasks(id,idempotency_key,project_id,title,role,capability,status,workspace,repo,branch,files_owned_json,deps_json,criteria_json,data_class,verification_class,requires_approval,max_attempts,created_at,updated_at)
        VALUES (?,?,?,?,?,?,'PROPOSED',?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, idem, spec.projectId ?? null, spec.title, spec.role, spec.capability, spec.workspace ?? null, spec.repo ?? null, spec.branch ?? null,
          JSON.stringify(spec.filesOwned ?? []), JSON.stringify(spec.dependsOn ?? []), JSON.stringify(spec.acceptanceCriteria),
          spec.dataClass ?? "INTERNAL", spec.verificationClass ?? "standard", spec.requiresApproval ? 1 : 0, spec.maxAttempts ?? 3, now, now);
      this.db.prepare("UPDATE ioais_tasks SET status='QUEUED', updated_at=? WHERE id=?").run(now, id);
      appendEvent(this.db, id, "enqueued", actor.role, { title: spec.title }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "task.enqueue", targetRef: id, detail: { title: spec.title }, ts: now });
      return { task: this._taskRow(id), created: true };
    }, now));
  }
  _taskRowByKey(key) { return this.db.prepare("SELECT * FROM ioais_tasks WHERE idempotency_key=?").get(key); }

  // WRK-003 (OA-3): materialize a whole plan inside ONE transaction — create all
  // tasks, wire all dependencies, and validate the graph BEFORE commit; any
  // failure rolls back every task (no dependency-less orphans survive a
  // mid-plan failure). `specs` carry explicit ids + already-resolved dependsOn
  // (task ids), so wiring needs no second pass.
  async enqueueMany(specs, actor = { actorId: "scheduler", role: "scheduler" }, now = Date.now()) {
    if (!Array.isArray(specs) || !specs.length) throw err("PLAN_INVALID", "specs[] required");
    return tx(this.db, () => {
      const rows = [];
      for (const spec of specs) {
        const idem = spec.idempotencyKey;
        if (!idem) throw err("PLAN_INVALID", "idempotency key required");
        const existing = this._taskRowByKey(idem);
        if (existing) { rows.push(existing); continue; } // idempotent replay of a prior step
        if (!spec.title || !spec.role || !spec.capability || !Array.isArray(spec.acceptanceCriteria))
          throw err("PLAN_INVALID", "title/role/capability/acceptanceCriteria[] required");
        const id = spec.id || `task-${randomUUID()}`;
        this.db.prepare(`INSERT INTO ioais_tasks(id,idempotency_key,project_id,title,role,capability,status,workspace,repo,branch,files_owned_json,deps_json,criteria_json,data_class,verification_class,requires_approval,max_attempts,created_at,updated_at)
          VALUES (?,?,?,?,?,?,'PROPOSED',?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(id, idem, spec.projectId ?? null, spec.title, spec.role, spec.capability, spec.workspace ?? null, spec.repo ?? null, spec.branch ?? null,
            JSON.stringify(spec.filesOwned ?? []), JSON.stringify(spec.dependsOn ?? []), JSON.stringify(spec.acceptanceCriteria),
            spec.dataClass ?? "INTERNAL", spec.verificationClass ?? "standard", spec.requiresApproval ? 1 : 0, spec.maxAttempts ?? 3, now, now);
        this.db.prepare("UPDATE ioais_tasks SET status='QUEUED', updated_at=? WHERE id=?").run(now, id);
        appendEvent(this.db, id, "enqueued", actor.role, { title: spec.title }, now);
        appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "task.enqueue", targetRef: id, detail: { title: spec.title }, ts: now });
        rows.push(this._taskRow(id));
      }
      // Graph validation BEFORE commit: every dependency must resolve to a real
      // task row (created in this transaction or pre-existing), and the wired
      // graph must be acyclic. Any failure rolls back every task.
      for (const spec of specs) {
        const row = spec.id ? this._taskRow(spec.id) : this._taskRowByKey(spec.idempotencyKey);
        for (const depId of spec.dependsOn ?? []) {
          if (!this._taskRow(depId)) throw err("PLAN_INVALID", `dependency ${depId} does not exist — plan rolled back`);
          if (row && this._wouldCycle(row.id, depId)) throw err("PLAN_INVALID", `dependency cycle detected at ${row.id} -> ${depId} — plan rolled back`);
        }
      }
      return { tasks: rows, count: rows.length };
    });
  }
  // Cycle guard: walk dep edges from `depId`; if `taskId` is reachable, adding
  // taskId -> depId would create a cycle.
  _wouldCycle(taskId, depId) {
    const seen = new Set();
    const stack = [depId];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === taskId) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const row = this._taskRow(cur);
      for (const d of JSON.parse(row?.deps_json ?? "[]")) stack.push(d);
    }
    return false;
  }

  async getTask(id) { return this._taskRow(id) ?? null; }
  async listTasks({ status, cursor = 0, limit = 50 } = {}) {
    const lim = Math.min(limit, 200);
    const rows = status
      ? this.db.prepare("SELECT * FROM ioais_tasks WHERE status=? AND rowid>? ORDER BY rowid LIMIT ?").all(status, cursor, lim + 1)
      : this.db.prepare("SELECT * FROM ioais_tasks WHERE rowid>? ORDER BY rowid LIMIT ?").all(cursor, lim + 1);
    const items = rows.slice(0, lim);
    return { items, nextCursor: rows.length > lim ? items[items.length - 1].rowid : undefined };
  }

  async claim(taskId, workerId, leaseMs = 120000, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("claim", idem, { taskId, workerId }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      assertTransition(t.status, "ASSIGNED");
      // WRK-002 (OA-3): admission enforces maxParallelTasks at claim time —
      // count in-flight leases (ASSIGNED + RUNNING) and refuse at the cap.
      const inflight = Number(this.db.prepare("SELECT COUNT(*) n FROM ioais_tasks WHERE status IN ('ASSIGNED','RUNNING')").get().n);
      if (inflight >= this.maxParallelTasks)
        throw err("CAPACITY_EXCEEDED", `maxParallelTasks=${this.maxParallelTasks} reached (${inflight} in flight); admission refused`);
      for (const depId of JSON.parse(t.deps_json || "[]")) {
        const dep = this._taskRow(depId);
        if (!dep || dep.status !== "COMPLETED") throw err("PLAN_INVALID", `dependency ${depId} not completed`);
      }
      if (t.data_class === "SECRET") throw err("SECRET_REJECTED", "SECRET tasks are never dispatched");
      const epoch = t.fencing_epoch + 1, leaseId = randomUUID(), expires = now + leaseMs;
      const attemptId = `att-${randomUUID()}`, attemptNo = t.attempts + 1;
      this.db.prepare("UPDATE ioais_tasks SET status='ASSIGNED', fencing_epoch=?, lease_id=?, lease_owner=?, lease_expires_at=?, attempts=?, current_attempt_id=?, updated_at=? WHERE id=?")
        .run(epoch, leaseId, workerId, expires, attemptNo, attemptId, now, taskId);
      this.db.prepare("INSERT INTO ioais_task_attempts(id,task_id,attempt_no,worker_id,lease_id,fencing_epoch,started_at) VALUES (?,?,?,?,?,?,?)")
        .run(attemptId, taskId, attemptNo, workerId, leaseId, epoch, now);
      appendEvent(this.db, taskId, "claimed", "scheduler", { workerId, attemptId, epoch }, now);
      appendAudit(this.db, { actor: "scheduler", role: "scheduler", action: "task.claim", targetRef: taskId, detail: { workerId, epoch }, ts: now });
      return { taskId, leaseId, fencingEpoch: epoch, workerId, expiresAt: expires, attemptId };
    }, now));
  }

  async renewLease(lease, leaseMs = 120000, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("renewLease", idem, { lease }, () => {
      const t = this._taskRow(lease.taskId); if (!t) throw err("LEASE_LOST", "task not found");
      this._requireLease(t, lease, now);
      const expires = now + leaseMs;
      this.db.prepare("UPDATE ioais_tasks SET lease_expires_at=?, updated_at=? WHERE id=?").run(expires, now, lease.taskId);
      return { ...lease, expiresAt: expires };
    }, now));
  }
  async heartbeat(lease, leaseMs, idem, now) { return this.renewLease(lease, leaseMs, idem, now); }

  async dispatch(lease, ctx = {}, idem, now = Date.now()) {
    if (this.degraded) throw err("PROVIDER_UNAVAILABLE", "adapter degraded: dispatch refused (reads/enqueue still allowed)");
    // SEC-002 (OA-3): adapter-boundary RBAC — principal context re-checked here.
    this._authorizeDispatchActor(ctx.actor);
    // AI-004 (OA-3): idempotent replay resolved BEFORE the policy pre-check, so
    // a replay after quota exhaustion replays the stored result (no post-hoc rejection).
    const replay = this._idemReplay("dispatch", idem, { lease, ctx });
    if (replay.done) return replay.result;
    // Phase 4 policy gate (registered providers only): egress + $0 quota, fail-closed.
    let registered = false;
    if (ctx.providerId && ctx.modelId) {
      const model = this.db.prepare("SELECT * FROM ioais_models WHERE provider_id=? AND model_id=?").get(ctx.providerId, ctx.modelId);
      if (model) {
        registered = true;
        const task = this._taskRow(lease.taskId);
        // AI-004 (OA-3): classify the assembled outbound context (task + attached
        // chunks/attachments/prompt), not just the task row.
        if (task) this._assertOutboundContextEgress(task, ctx);
        const reg = await import("./registry.mjs");
        reg.assertRoutable(this.db, task, { providerId: ctx.providerId, modelId: ctx.modelId, estimatedCalls: ctx.estimatedCalls ?? 1, now });
      }
    }
    const result = tx(this.db, () => this._idem("dispatch", idem, { lease, ctx }, () => {
      const t = this._taskRow(lease.taskId); if (!t) throw err("LEASE_LOST", "task not found");
      this._requireLease(t, lease, now); assertTransition(t.status, "RUNNING");
      const session = this._externalDispatch(t, ctx); // may throw PROVIDER_UNAVAILABLE (fail-closed)
      const sessionId = `ses-${randomUUID()}`;
      this.db.prepare("INSERT INTO ioais_sessions VALUES (?,?,?,?,?,?,?,'active')")
        .run(sessionId, t.id, t.current_attempt_id, ctx.providerId ?? null, session.externalSessionRef ?? null, now, null);
      this.db.prepare("UPDATE ioais_tasks SET status='RUNNING', provider_id=?, model_id=?, independence_domain_id=?, updated_at=? WHERE id=?")
        .run(ctx.providerId ?? null, ctx.modelId ?? null, ctx.independenceDomainId ?? null, now, t.id);
      appendEvent(this.db, t.id, "running", "worker", { sessionId, providerId: ctx.providerId ?? null }, now);
      return { sessionId, taskId: t.id, attemptId: t.current_attempt_id, providerId: ctx.providerId ?? null, createdAt: now };
    }, now));
    if (registered) {
      const reg = await import("./registry.mjs");
      // AI-003 (OA-3): no empty catch — consumption failure propagates (dispatch
      // fails closed) AND is recorded as an explicit audit event.
      try {
        reg.consumeQuota(this.db, ctx.providerId, ctx.modelId, ctx.estimatedCalls ?? 1, now);
      } catch (e) {
        appendAudit(this.db, { actor: "worker", role: "worker", action: "quota.consume_failed", targetRef: lease.taskId, detail: { providerId: ctx.providerId ?? null, modelId: ctx.modelId ?? null, code: e.code ?? null, message: e.message }, ts: now });
        throw e;
      }
    }
    return result;
  }
  _externalDispatch() { return { externalSessionRef: null }; } // mock profile
  async interrupt(handle, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("interrupt", idem, { handle }, () => {
      this.db.prepare("UPDATE ioais_sessions SET state='interrupted', ended_at=? WHERE id=?").run(now, handle.sessionId);
      return { ok: true };
    }, now));
  }

  async submitEvidence(ev, idem, now = Date.now()) {
    if (!ev.kind || !ev.uri) throw err("PLAN_INVALID", "evidence kind and uri required");
    return tx(this.db, () => this._idem("submitEvidence", idem, { ev }, () => {
      const attempt = this.db.prepare("SELECT * FROM ioais_task_attempts WHERE id=?").get(ev.attemptId);
      if (!attempt) throw err("EVIDENCE_REQUIRED", "unknown attempt");
      if (attempt.lease_id !== ev.leaseId || attempt.fencing_epoch !== ev.fencingEpoch || attempt.worker_id !== ev.workerId)
        throw err("LEASE_LOST", "evidence lease does not match producing attempt");
      const t = this._taskRow(ev.taskId);
      if (!t || t.current_attempt_id !== ev.attemptId) throw err("STALE_EVIDENCE", "evidence from stale attempt");
      const id = `ev-${randomUUID()}`;
      this.db.prepare(`INSERT INTO ioais_evidence(id,task_id,attempt_id,worker_id,lease_id,fencing_epoch,producer_role,provider_id,model_id,independence_domain_id,kind,uri,content_hash,provenance_json,statement,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, ev.taskId, ev.attemptId, ev.workerId, ev.leaseId, ev.fencingEpoch, ev.producerRole, ev.providerId ?? null, ev.modelId ?? null,
          ev.independenceDomainId ?? null, ev.kind, ev.uri, ev.contentHash || sha256(ev.content !== undefined ? String(ev.content) : ev.uri + (ev.statement ?? "")), JSON.stringify(ev.provenanceJson ?? {}), ev.statement ?? null, now);
      appendEvent(this.db, ev.taskId, "evidence_submitted", ev.producerRole, { evidenceId: id, attemptId: ev.attemptId }, now);
      return this.db.prepare("SELECT * FROM ioais_evidence WHERE id=?").get(id);
    }, now));
  }
  async getEvidence(id) { return this.db.prepare("SELECT * FROM ioais_evidence WHERE id=?").get(id) ?? null; }
  async listEvidence(taskId, attemptId) {
    return attemptId
      ? this.db.prepare("SELECT * FROM ioais_evidence WHERE task_id=? AND attempt_id=? ORDER BY created_at").all(taskId, attemptId)
      : this.db.prepare("SELECT * FROM ioais_evidence WHERE task_id=? ORDER BY created_at").all(taskId);
  }

  async submitResult(lease, result, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("submitResult", idem, { lease, result }, () => {
      const t = this._taskRow(lease.taskId); if (!t) throw err("LEASE_LOST", "task not found");
      this._requireLease(t, lease, now); assertTransition(t.status, "AWAITING_VERIFICATION");
      const evCount = this.db.prepare("SELECT COUNT(*) n FROM ioais_evidence WHERE task_id=? AND attempt_id=? AND quarantined=0").get(t.id, t.current_attempt_id).n;
      if (Number(evCount) < 1) throw err("EVIDENCE_REQUIRED", "at least one evidence bound to current attempt required");
      this.db.prepare("UPDATE ioais_tasks SET status='AWAITING_VERIFICATION', epoch_at_submission=?, result_ref=?, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?")
        .run(t.fencing_epoch, result.summaryRef ?? null, now, t.id);
      appendEvent(this.db, t.id, "submitted", "worker", { attemptId: t.current_attempt_id }, now);
      const verificationId = `ver-${randomUUID()}`;
      this.db.prepare("INSERT INTO ioais_verifications(id,task_id,attempt_id,status,required_independence,created_at) VALUES (?,?,?,'pending',?,?)")
        .run(verificationId, t.id, t.current_attempt_id, t.verification_class === "critical" ? "INDEPENDENT" : t.verification_class === "standard" ? "PARTIALLY_INDEPENDENT_OR_BETTER" : "ANY_KNOWN_OR_UNKNOWN_FLAGGED", now);
      appendEvent(this.db, t.id, "verification_requested", "scheduler", { verificationId }, now);
      appendAudit(this.db, { actor: "scheduler", role: "scheduler", action: "task.submitted", targetRef: t.id, detail: { verificationId }, ts: now });
      return { task: this._taskRow(t.id), verificationId };
    }, now));
  }

  async recordCheckpoint(lease, cp, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("recordCheckpoint", idem, { lease, cp }, () => {
      const t = this._taskRow(lease.taskId); if (!t) throw err("LEASE_LOST", "task not found");
      this._requireLease(t, lease, now);
      const id = `cp-${randomUUID()}`;
      const head = this.db.prepare("SELECT hash FROM ioais_task_events ORDER BY seq DESC LIMIT 1").get()?.hash ?? GENESIS;
      const stateHash = sha256(canonical(cp));
      this.db.prepare("INSERT INTO ioais_checkpoints(id,scope,task_id,seq_head,state_hash,event_count,created_at) VALUES (?,'task',?,?,?,0,?)")
        .run(id, t.id, head, stateHash, now);
      appendEvent(this.db, t.id, "checkpoint", "worker", { checkpointId: id, stepIndex: cp.stepIndex ?? null }, now);
      return this.db.prepare("SELECT * FROM ioais_checkpoints WHERE id=?").get(id);
    }, now));
  }

  async recordAttemptOutcome(lease, outcome, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("recordAttemptOutcome", idem, { lease, outcome }, () => {
      const t = this._taskRow(lease.taskId); if (!t) throw err("LEASE_LOST", "task not found");
      this._requireLease(t, lease, now);
      this.db.prepare("UPDATE ioais_task_attempts SET ended_at=?, outcome=?, error=? WHERE id=?").run(now, outcome.status ?? null, outcome.error ?? null, t.current_attempt_id);
      return this.db.prepare("SELECT * FROM ioais_task_attempts WHERE id=?").get(t.current_attempt_id);
    }, now));
  }

  async failTask(lease, error, retryable, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("failTask", idem, { lease, error, retryable }, () => {
      const t = this._taskRow(lease.taskId); if (!t) throw err("LEASE_LOST", "task not found");
      this._requireLease(t, lease, now);
      const exhausted = t.attempts >= t.max_attempts;
      const dest = (retryable && !exhausted) ? "RETRYING" : "FAILED";
      assertTransition(t.status, dest);
      this.db.prepare("UPDATE ioais_tasks SET status=?, error=?, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?").run(dest, error, now, t.id);
      this.db.prepare("UPDATE ioais_task_attempts SET ended_at=?, outcome=?, error=? WHERE id=?").run(now, dest, error, t.current_attempt_id);
      appendEvent(this.db, t.id, dest === "FAILED" ? "failed" : "retry_scheduled", "worker", { error }, now);
      appendAudit(this.db, { actor: "worker", role: "worker", action: `task.${dest.toLowerCase()}`, targetRef: t.id, detail: { error }, ts: now });
      return this._taskRow(t.id);
    }, now));
  }

  async requestVerification(taskId, actor = { actorId: "scheduler", role: "scheduler" }, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("requestVerification", idem, { taskId }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      const existing = this.db.prepare("SELECT * FROM ioais_verifications WHERE task_id=? AND status IN ('pending','claimed','verdict_submitted')").get(taskId);
      if (existing) return existing;
      const id = `ver-${randomUUID()}`;
      this.db.prepare("INSERT INTO ioais_verifications(id,task_id,attempt_id,status,required_independence,created_at) VALUES (?,?,?,'pending','INDEPENDENT',?)")
        .run(id, taskId, t.current_attempt_id, now);
      return this.db.prepare("SELECT * FROM ioais_verifications WHERE id=?").get(id);
    }, now));
  }

  async claimVerification(verificationId, verifierId, leaseMs = 300000, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("claimVerification", idem, { verificationId, verifierId }, () => {
      const v = this.db.prepare("SELECT * FROM ioais_verifications WHERE id=?").get(verificationId);
      if (!v || v.status !== "pending") throw err("INVALID_TRANSITION", "verification not claimable");
      const attempt = this.db.prepare("SELECT worker_id FROM ioais_task_attempts WHERE id=?").get(v.attempt_id);
      if (attempt && attempt.worker_id === verifierId)
        throw err("SELF_VERIFICATION_BLOCKED", "the producing worker may not verify its own attempt");
      const epoch = v.verification_epoch + 1, leaseId = randomUUID(), expires = now + leaseMs;
      this.db.prepare("UPDATE ioais_verifications SET status='claimed', verification_epoch=?, verifier_id=?, lease_id=?, lease_expires_at=? WHERE id=?")
        .run(epoch, verifierId, leaseId, expires, verificationId);
      appendEvent(this.db, v.task_id, "verification_claimed", "verifier", { verificationId, verifierId, epoch }, now);
      return { taskId: v.task_id, verificationId, leaseId, fencingEpoch: epoch, workerId: verifierId, verifierId, expiresAt: expires };
    }, now));
  }

  async renewVerificationLease(lease, leaseMs = 300000, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("renewVerificationLease", idem, { lease }, () => {
      const v = this.db.prepare("SELECT * FROM ioais_verifications WHERE id=?").get(lease.verificationId);
      if (!v || v.lease_id !== lease.leaseId || v.verification_epoch !== lease.fencingEpoch || (v.lease_expires_at && v.lease_expires_at <= now))
        throw err("LEASE_LOST_VERIFICATION", "stale verification lease");
      const expires = now + leaseMs;
      this.db.prepare("UPDATE ioais_verifications SET lease_expires_at=? WHERE id=?").run(expires, lease.verificationId);
      return { ...lease, expiresAt: expires };
    }, now));
  }

  async submitVerdict(lease, verdict, idem, now = Date.now()) {
    const { effectiveIndependence } = await import("./registry.mjs");
    return tx(this.db, () => this._idem("submitVerdict", idem, { lease, verdict }, () => {
      const v = this.db.prepare("SELECT * FROM ioais_verifications WHERE id=?").get(lease.verificationId);
      if (!v || v.status !== "claimed") throw err("LEASE_LOST_VERIFICATION", "verification not claimed");
      if (v.lease_id !== lease.leaseId || v.verification_epoch !== lease.fencingEpoch || (v.lease_expires_at && v.lease_expires_at <= now))
        throw err("LEASE_LOST_VERIFICATION", "stale verification lease");
      const vRole = verdict.verifierRole ?? lease.verifierRole ?? null;
      let verifies = false;
      try { verifies = Boolean(vRole) && roleVerifies(vRole); } catch { verifies = false; }
      if (!verifies) throw err("VERIFICATION_REQUIRED", "only independent-verification-agent may submit verdicts");
      const attempt = this.db.prepare("SELECT worker_id FROM ioais_task_attempts WHERE id=?").get(v.attempt_id);
      const verifierId = lease.verifierId ?? lease.workerId ?? v.verifier_id;
      if (attempt && verifierId === attempt.worker_id)
        throw err("SELF_VERIFICATION_BLOCKED", "the producing worker may not verify its own attempt");
      if (!["pass", "fail"].includes(verdict.decision)) throw err("PLAN_INVALID", "decision must be pass|fail");
      const task = this._taskRow(v.task_id);
      const producerDomain = task?.independence_domain_id ?? null;
      const verifierDomain = verdict.verifierDomainId ?? null;
      const level = effectiveIndependence(this.db, producerDomain, verifierDomain);
      const domStatus = (did) => did ? (this.db.prepare("SELECT status,basis FROM ioais_independence_domains WHERE id=?").get(did)?.status ?? "unregistered") : null;
      const snapshot = { verifierDomainId: verifierDomain, producerDomainId: producerDomain, level, at: now,
        producerDomainStatus: domStatus(producerDomain), verifierDomainStatus: domStatus(verifierDomain) };
      this.db.prepare(`UPDATE ioais_verifications SET status='verdict_submitted', epoch_at_verdict=?, verifier_role=?, verifier_domain_id=?, decision=?, independence_level=?, domain_snapshot_json=?, criteria_results_json=?, rationale_ref=?, decided_at=? WHERE id=?`)
        .run(v.verification_epoch, vRole, verifierDomain, verdict.decision, level, JSON.stringify(snapshot), JSON.stringify(verdict.criteriaResults ?? []), verdict.rationaleRef ?? null, now, v.id);
      appendEvent(this.db, v.task_id, "verdict_submitted", "verifier", { verificationId: v.id, decision: verdict.decision, level }, now);
      appendAudit(this.db, { actor: lease.verifierId ?? lease.workerId ?? "verifier", role: "verifier", action: "verification.verdict", targetRef: v.task_id, detail: { decision: verdict.decision, level }, ts: now });
      return this.db.prepare("SELECT * FROM ioais_verifications WHERE id=?").get(v.id);
    }, now));
  }

  async getVerification(id) { return this.db.prepare("SELECT * FROM ioais_verifications WHERE id=?").get(id) ?? null; }
  async listVerifications(taskId) { return this.db.prepare("SELECT * FROM ioais_verifications WHERE task_id=? ORDER BY created_at").all(taskId); }

  async authorizeCompletion(taskId, verificationId, actor = { actorId: "scheduler", role: "scheduler" }, idem, now = Date.now()) {
    if (actor.role !== "scheduler" && actor.role !== "owner")
      throw err("APPROVAL_REQUIRED", "only the control plane (scheduler/owner) may authorize completion");
    return tx(this.db, () => this._idem("authorizeCompletion", idem, { taskId, verificationId, actor }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      if (t.status !== "AWAITING_VERIFICATION") throw err("INVALID_TRANSITION", `task is ${t.status}, not AWAITING_VERIFICATION`);
      if (t.epoch_at_submission !== null && t.epoch_at_submission !== t.fencing_epoch) throw err("LEASE_LOST", "task epoch changed since submission");
      const v = this.db.prepare("SELECT * FROM ioais_verifications WHERE id=? AND task_id=?").get(verificationId, taskId);
      if (!v || v.status !== "verdict_submitted" || v.decision !== "pass") throw err("VERIFICATION_REQUIRED", "no passing verdict");
      if (v.epoch_at_verdict !== v.verification_epoch) throw err("LEASE_LOST_VERIFICATION", "verdict epoch stale");
      const level = v.independence_level;
      if (t.verification_class === "critical" && level !== "INDEPENDENT") throw err("INDEPENDENCE_UNKNOWN", `critical task requires INDEPENDENT, got ${level}`);
      if (t.verification_class === "standard" && !(level === "INDEPENDENT" || level === "PARTIALLY_INDEPENDENT")) throw err("INDEPENDENCE_UNKNOWN", `standard task requires >=PARTIALLY_INDEPENDENT, got ${level}`);
      const veto = this.db.prepare("SELECT id FROM ioais_security_vetoes WHERE task_id=? AND lifted_at IS NULL LIMIT 1").get(taskId);
      if (veto) throw err("SECURITY_VETOED", `active security veto ${veto.id} blocks completion`);
      let approval = null;
      if (t.requires_approval) {
        approval = this.db.prepare("SELECT * FROM ioais_approvals WHERE task_id=? AND action='completion' AND decision='approve' AND used_at IS NULL AND expires_at>? ORDER BY requested_at DESC LIMIT 1").get(taskId, now);
        if (!approval) {
          const denied = this.db.prepare("SELECT id FROM ioais_approvals WHERE task_id=? AND action='completion' AND decision='deny' ORDER BY requested_at DESC LIMIT 1").get(taskId);
          if (denied) throw err("APPROVAL_DENIED", `completion approval explicitly denied (${denied.id})`);
          throw err("APPROVAL_REQUIRED", "task requires a valid, unused completion approval");
        }
      }
      const criteria = JSON.parse(t.criteria_json || "[]");
      const results = JSON.parse(v.criteria_results_json || "[]");
      for (const c of criteria.filter((c) => c.required !== false)) {
        const r = results.find((x) => x.criterionId === c.id);
        if (!r || r.result !== "pass") throw err("CRITERIA_UNMET", `criterion ${c.id} not passed`);
        if (!Array.isArray(r.evidenceIds) || r.evidenceIds.length < 1)
          throw err("EVIDENCE_REQUIRED", `criterion ${c.id} pass cites no evidence`);
        for (const eid of r.evidenceIds) {
          const e = this.db.prepare("SELECT task_id,attempt_id,quarantined FROM ioais_evidence WHERE id=?").get(eid);
          if (!e || e.task_id !== taskId || e.attempt_id !== t.current_attempt_id || e.quarantined)
            throw err("EVIDENCE_REQUIRED", `criterion ${c.id} cites invalid/quarantined evidence ${eid}`);
        }
      }
      const ev = this.db.prepare("SELECT COUNT(*) n FROM ioais_evidence WHERE task_id=? AND attempt_id=? AND quarantined=0").get(taskId, t.current_attempt_id).n;
      if (Number(ev) < 1) throw err("EVIDENCE_REQUIRED", "no accepted evidence for current attempt");
      if (approval) this.db.prepare("UPDATE ioais_approvals SET used_at=? WHERE id=?").run(now, approval.id);
      this.db.prepare("UPDATE ioais_tasks SET status='COMPLETED', updated_at=? WHERE id=? AND status='AWAITING_VERIFICATION'").run(now, taskId);
      appendEvent(this.db, taskId, "completed", "scheduler", { verificationId, level }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "task.completed", targetRef: taskId, detail: { verificationId, level }, ts: now });
      return this._taskRow(taskId);
    }, now));
  }

  // ---- Approvals (ioais_approvals): no self-approval; completion-bound, expiring, single-use
  async requestApproval(taskId, req = {}, actor = { actorId: "scheduler", role: "scheduler" }, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("requestApproval", idem, { taskId, req, actor }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      const id = `appr-${randomUUID()}`;
      const expires = now + (req.ttlMs ?? 86400000);
      this.db.prepare("INSERT INTO ioais_approvals(id,idempotency_key,task_id,action,resource,scope_json,requester,requested_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(id, idem ?? `appr-req-${id}`, taskId, req.action ?? "completion", req.resource ?? taskId, JSON.stringify(req.scope ?? {}), req.requester ?? actor.actorId, now, expires);
      appendEvent(this.db, taskId, "approval_requested", actor.role, { approvalId: id, action: req.action ?? "completion" }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "approval.requested", targetRef: taskId, detail: { approvalId: id }, ts: now });
      return this.db.prepare("SELECT * FROM ioais_approvals WHERE id=?").get(id);
    }, now));
  }
  async decideApproval(approvalId, decision, actor = { actorId: "owner", role: "owner" }, idem, now = Date.now()) {
    if (!["owner", "administrator"].includes(actor.role)) throw err("APPROVAL_REQUIRED", "only owner/administrator may decide approvals");
    if (!["approve", "deny"].includes(decision)) throw err("PLAN_INVALID", "decision must be approve|deny");
    return tx(this.db, () => this._idem("decideApproval", idem, { approvalId, decision, actor }, () => {
      const a = this.db.prepare("SELECT * FROM ioais_approvals WHERE id=?").get(approvalId);
      if (!a || a.decision !== null) throw err("INVALID_TRANSITION", "approval not pending");
      if (a.requester === actor.actorId) throw err("SELF_APPROVAL_BLOCKED", "requester may not approve their own request");
      if (decision === "approve") this.db.prepare("UPDATE ioais_approvals SET decision='approve', approver=? WHERE id=?").run(actor.actorId, approvalId);
      else this.db.prepare("UPDATE ioais_approvals SET decision='deny', approver=?, denied_at=? WHERE id=?").run(actor.actorId, now, approvalId);
      appendEvent(this.db, a.task_id, decision === "approve" ? "approval_granted" : "approval_denied", actor.role, { approvalId }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: `approval.${decision}d`, targetRef: a.task_id, detail: { approvalId }, ts: now });
      return this.db.prepare("SELECT * FROM ioais_approvals WHERE id=?").get(approvalId);
    }, now));
  }
  async getApproval(id) { return this.db.prepare("SELECT * FROM ioais_approvals WHERE id=?").get(id) ?? null; }

  // ---- Security veto: security-engineer only to raise; owner only to lift. Blocks completion.
  async recordSecurityVeto(taskId, { reason = "", evidenceRef = null, verificationId = null } = {}, actor = { actorId: "security", role: "security-engineer" }, idem, now = Date.now()) {
    if (actor.role !== "security-engineer") throw err("RBAC_DENIED", "only security-engineer may record a security veto");
    return tx(this.db, () => this._idem("recordSecurityVeto", idem, { taskId, reason, evidenceRef, verificationId, actor }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      if (TERMINAL.has(t.status)) throw err("INVALID_TRANSITION", "cannot veto a terminal task");
      const id = `veto-${randomUUID()}`;
      this.db.prepare("INSERT INTO ioais_security_vetoes(id,task_id,verification_id,actor,reason,evidence_ref,created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id, taskId, verificationId, actor.actorId, reason, evidenceRef, now);
      appendEvent(this.db, taskId, "security_veto", actor.role, { vetoId: id, reason }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "security.veto", targetRef: taskId, detail: { vetoId: id, reason }, ts: now });
      return this.db.prepare("SELECT * FROM ioais_security_vetoes WHERE id=?").get(id);
    }, now));
  }
  async liftSecurityVeto(vetoId, actor = { actorId: "owner", role: "owner" }, idem, now = Date.now()) {
    if (actor.role !== "owner") throw err("RBAC_DENIED", "only owner may lift a security veto");
    return tx(this.db, () => this._idem("liftSecurityVeto", idem, { vetoId, actor }, () => {
      const v = this.db.prepare("SELECT * FROM ioais_security_vetoes WHERE id=?").get(vetoId);
      if (!v || v.lifted_at) throw err("INVALID_TRANSITION", "veto not active");
      this.db.prepare("UPDATE ioais_security_vetoes SET lifted_at=?, lifted_by=? WHERE id=?").run(now, actor.actorId, vetoId);
      appendEvent(this.db, v.task_id, "security_veto_lifted", actor.role, { vetoId }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "security.veto_lifted", targetRef: v.task_id, detail: { vetoId }, ts: now });
      return this.db.prepare("SELECT * FROM ioais_security_vetoes WHERE id=?").get(vetoId);
    }, now));
  }
  async listSecurityVetoes(taskId) { return this.db.prepare("SELECT * FROM ioais_security_vetoes WHERE task_id=? ORDER BY created_at").all(taskId); }

  async quarantineEvidence(evidenceId, actor = { actorId: "owner", role: "owner" }, idem, now = Date.now()) {
    if (!["owner", "administrator", "security-engineer", "verifier"].includes(actor.role))
      throw err("RBAC_DENIED", "role may not quarantine evidence");
    return tx(this.db, () => this._idem("quarantineEvidence", idem, { evidenceId, actor }, () => {
      const e = this.db.prepare("SELECT * FROM ioais_evidence WHERE id=?").get(evidenceId);
      if (!e) throw err("PLAN_INVALID", "evidence not found");
      if (!e.quarantined) {
        this.db.prepare("UPDATE ioais_evidence SET quarantined=1 WHERE id=?").run(evidenceId);
        appendEvent(this.db, e.task_id, "evidence_quarantined", actor.role, { evidenceId }, now);
        appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "evidence.quarantined", targetRef: e.task_id, detail: { evidenceId }, ts: now });
      }
      return this.db.prepare("SELECT * FROM ioais_evidence WHERE id=?").get(evidenceId);
    }, now));
  }

  // Failed verdict -> BLOCKED (legal edge) -> unblock() -> QUEUED for a fresh attempt.
  async handleFailedVerdict(taskId, verificationId, actor = { actorId: "scheduler", role: "scheduler" }, idem, now = Date.now()) {
    if (!["scheduler", "owner"].includes(actor.role)) throw err("APPROVAL_REQUIRED", "only scheduler/owner may handle a failed verdict");
    return tx(this.db, () => this._idem("handleFailedVerdict", idem, { taskId, verificationId, actor }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      const v = this.db.prepare("SELECT * FROM ioais_verifications WHERE id=? AND task_id=?").get(verificationId, taskId);
      if (!v || v.status !== "verdict_submitted" || v.decision !== "fail") throw err("VERIFICATION_REQUIRED", "no fail verdict to handle");
      assertTransition(t.status, "BLOCKED");
      this.db.prepare("UPDATE ioais_tasks SET status='BLOCKED', blocked_reason=?, updated_at=? WHERE id=?").run(`verdict failed: ${verificationId}`, now, taskId);
      appendEvent(this.db, taskId, "verdict_failed", actor.role, { verificationId }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "verification.failed", targetRef: taskId, detail: { verificationId }, ts: now });
      return this._taskRow(taskId);
    }, now));
  }

  async block(taskId, reason, actor = { actorId: "operator", role: "operator" }, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("block", idem, { taskId, reason }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      assertTransition(t.status, "BLOCKED");
      this.db.prepare("UPDATE ioais_tasks SET status='BLOCKED', blocked_reason=?, updated_at=? WHERE id=?").run(reason, now, taskId);
      appendEvent(this.db, taskId, "blocked", actor.role, { reason }, now);
      return this._taskRow(taskId);
    }, now));
  }
  async unblock(taskId, actor = { actorId: "operator", role: "operator" }, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("unblock", idem, { taskId }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      const dest = t.status === "ESCALATED" ? "QUEUED" : "QUEUED";
      assertTransition(t.status, dest);
      this.db.prepare("UPDATE ioais_tasks SET status='QUEUED', blocked_reason=NULL, fencing_epoch=fencing_epoch+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?").run(now, taskId);
      appendEvent(this.db, taskId, "unblocked", actor.role, {}, now);
      return this._taskRow(taskId);
    }, now));
  }
  async cancel(taskId, actor = { actorId: "owner", role: "owner" }, reason = "", lease = null, idem, now = Date.now()) {
    return tx(this.db, () => this._idem("cancel", idem, { taskId, reason, lease }, () => {
      const t = this._taskRow(taskId); if (!t) throw err("PLAN_INVALID", "task not found");
      if (lease) this._requireLease(t, lease, now);
      assertTransition(t.status, "CANCELLED");
      this.db.prepare("UPDATE ioais_tasks SET status='CANCELLED', fencing_epoch=fencing_epoch+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, error=?, updated_at=? WHERE id=?").run(reason, now, taskId);
      this.db.prepare("UPDATE ioais_verifications SET status='cancelled' WHERE task_id=? AND status IN ('pending','claimed','verdict_submitted')").run(taskId);
      appendEvent(this.db, taskId, "cancelled", actor.role, { reason }, now);
      appendAudit(this.db, { actor: actor.actorId, role: actor.role, action: "task.cancelled", targetRef: taskId, detail: { reason }, ts: now });
      return this._taskRow(taskId);
    }, now));
  }

  async recover(now = Date.now()) {
    let recovered = 0, failed = 0;
    tx(this.db, () => {
      const expired = this.db.prepare("SELECT * FROM ioais_tasks WHERE lease_expires_at IS NOT NULL AND lease_expires_at<=? AND status IN ('ASSIGNED','RUNNING')").all(now);
      for (const t of expired) {
        const dest = t.attempts >= t.max_attempts ? "FAILED" : "RETRYING";
        this.db.prepare("UPDATE ioais_tasks SET status=?, fencing_epoch=fencing_epoch+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?").run(dest, now, t.id);
        appendEvent(this.db, t.id, dest === "FAILED" ? "failed" : "retry_scheduled", "scheduler", { reason: "lease_expired_recovery" }, now);
        if (dest === "FAILED") failed++; else recovered++;
      }
      const vExpired = this.db.prepare("SELECT * FROM ioais_verifications WHERE status='claimed' AND lease_expires_at<=?").all(now);
      for (const v of vExpired) {
        this.db.prepare("UPDATE ioais_verifications SET status='pending', verification_epoch=verification_epoch+1, lease_id=NULL, lease_expires_at=NULL, verifier_id=NULL WHERE id=?").run(v.id);
        recovered++;
      }
      if (expired.length || vExpired.length) appendAudit(this.db, { actor: "scheduler", role: "scheduler", action: "recovery.sweep", detail: { recovered, failed }, ts: now });
    });
    return { recovered, failed, resyncRequired: false };
  }

  async getEvents(taskId, fromSeq = 0, limit = 200) {
    const head = taskId
      ? (this.db.prepare("SELECT MAX(seq) m FROM ioais_task_events WHERE task_id=?").get(taskId).m ?? 0)
      : (this.db.prepare("SELECT MAX(seq) m FROM ioais_task_events").get().m ?? 0);
    if (!Number.isInteger(fromSeq) || fromSeq < 0 || fromSeq > head)
      throw err("EVENT_GAP", `requested fromSeq ${fromSeq} beyond event head ${head}`);
    const lim = Math.min(limit, 1000);
    return taskId
      ? this.db.prepare("SELECT * FROM ioais_task_events WHERE task_id=? AND seq>? ORDER BY seq LIMIT ?").all(taskId, fromSeq, lim)
      : this.db.prepare("SELECT * FROM ioais_task_events WHERE seq>? ORDER BY seq LIMIT ?").all(fromSeq, lim);
  }
  async *subscribe({ taskId = null, fromSeq = 0 } = {}) {
    const events = await this.getEvents(taskId, fromSeq, 1000);
    for (const e of events) yield e;
  }
  async probeProviders() {
    return this.db.prepare("SELECT provider_id,status,latency_ms,checked_at FROM ioais_provider_probes ORDER BY checked_at DESC").all();
  }
  async quotaSnapshot(providerId, modelId) {
    const row = modelId
      ? this.db.prepare("SELECT * FROM ioais_quota_snapshots WHERE provider_id=? AND model_id=? ORDER BY captured_at DESC LIMIT 1").get(providerId, modelId)
      : this.db.prepare("SELECT * FROM ioais_quota_snapshots WHERE provider_id=? ORDER BY captured_at DESC LIMIT 1").get(providerId);
    return row ?? null;
  }
}
