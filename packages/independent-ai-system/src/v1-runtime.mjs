// Target v1 logical profile catalog (1,000+), bounded worker runtime, queue,
// leases/fencing, retry/dead-letter, emergency stop and hard budgets.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";
import { emitTaskEvent, getTask } from "./v1-sessions.mjs";
import { enqueueOwnerAction } from "./v1-owner-queue.mjs";

const BUILTIN_CAPABILITIES = ["coding", "research", "review", "planning", "verification", "analysis", "writing", "data"];

export function seedProfileCatalog(db, { count = 1000, version = 1, now = Date.now(), startIndex = 0, actor = "principal-owner" } = {}) {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1) throw v1Error("VALIDATION_ERROR", "profile count must be positive integer");
  return tx(db, () => {
    const insert = db.prepare("INSERT INTO ioais_v1_profiles(id,profile_key,version,display_name,role,capabilities_json,tools_json,policies_json,prompt_ref,qualification_ref,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
    const first = Number(db.prepare("SELECT COALESCE(MAX(rowid),0) AS m FROM ioais_v1_profiles").get().m) + 1;
    const roles = ["backend-engineer", "research-analyst", "independent-verification-agent", "planner", "security-reviewer", "data-analyst"];
    for (let i = 0; i < n; i++) {
      const idx = startIndex + i;
      const profileKey = `profile-${String(idx).padStart(5, "0")}`;
      const role = roles[idx % roles.length];
      const caps = [BUILTIN_CAPABILITIES[idx % BUILTIN_CAPABILITIES.length], BUILTIN_CAPABILITIES[(idx + 3) % BUILTIN_CAPABILITIES.length], `tag-${idx % 97}`];
      insert.run(`prof-${version}-${String(idx).padStart(5, "0")}`, profileKey, version, `Synthetic Profile ${idx}`, role, JSON.stringify(caps), JSON.stringify(["read_workspace", "echo"]), JSON.stringify({ maxBudgetClass: "free", dataClassMax: "D2_PERSONAL" }), `prompt://profile-${idx}`, `qual-ref`, "active", now);
    }
    appendAuditV1(db, { actor, role: "owner", action: "profile.catalog.seed", targetRef: "catalog", detail: { count: n, version }, ts: now });
    return { inserted: n, total: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_profiles").get().c) };
  });
}

export function searchProfiles(db, { capability = null, role = null, status = "active", limit = 50, offset = 0 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw v1Error("VALIDATION_ERROR", "limit must be integer 1..500");
  if (!Number.isInteger(offset) || offset < 0) throw v1Error("VALIDATION_ERROR", "offset must be non-negative integer");
  const where = []; const params = [];
  if (status) { where.push("status=?"); params.push(status); }
  if (role) { where.push("role=?"); params.push(role); }
  if (capability) { where.push("capabilities_json LIKE ?"); params.push(`%"${capability.replace(/"/g, "")}"%`); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM ioais_v1_profiles ${w}`).get(...params).c);
  const items = db.prepare(`SELECT * FROM ioais_v1_profiles ${w} ORDER BY profile_key ASC, version ASC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  return { items, total, limit, offset, returned: items.length, has_more: offset + items.length < total, next_offset: offset + items.length < total ? offset + items.length : null, truncated: false };
}

export function createProfile(db, { profileKey, version, displayName, role, capabilities = [], tools = [], policies = {}, promptRef = null, qualificationRef = null, now = Date.now() } = {}) {
  if (!profileKey || !Number.isInteger(version) || version < 1) throw v1Error("VALIDATION_ERROR", "profileKey and positive integer version required");
  return tx(db, () => {
    const id = newId("prof");
    try {
      db.prepare("INSERT INTO ioais_v1_profiles(id,profile_key,version,display_name,role,capabilities_json,tools_json,policies_json,prompt_ref,qualification_ref,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, profileKey, version, displayName ?? profileKey, role ?? "worker", JSON.stringify(capabilities), JSON.stringify(tools), JSON.stringify(policies), promptRef, qualificationRef, "active", now);
    } catch (e) {
      if (/UNIQUE/.test(String(e.message))) throw v1Error("CONFLICT", "duplicate profile version");
      throw e;
    }
    return db.prepare("SELECT * FROM ioais_v1_profiles WHERE id=?").get(id);
  });
}

export function getProfile(db, { profileId } = {}) {
  const p = db.prepare("SELECT * FROM ioais_v1_profiles WHERE id=?").get(profileId);
  if (!p) throw v1Error("NOT_FOUND", "profile not found");
  return p;
}

export function countActiveWorkers(db, { providerId = null, now = Date.now() } = {}) {
  if (providerId) return Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_workers WHERE status IN ('starting','active','running') AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?) AND provider_id=?").get(now, providerId).c);
  return Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_workers WHERE status IN ('starting','active','running') AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)").get(now).c);
}

export function checkCeiling(db, { workerId, providerId = null, globalCap = 100, providerCap = 100, now = Date.now() } = {}) {
  const existing = db.prepare("SELECT * FROM ioais_v1_workers WHERE id=?").get(workerId);
  if (existing && existing.status === "running" && existing.revoked_at === null && (existing.expires_at === null || existing.expires_at > now)) return { ok: true, existing: true };
  const activeGlobal = countActiveWorkers(db, { now });
  if (activeGlobal >= globalCap) return { ok: false, reason: "global_concurrency_ceiling", activeGlobal, globalCap };
  if (providerId) {
    const activeProvider = countActiveWorkers(db, { providerId, now });
    if (activeProvider >= providerCap) return { ok: false, reason: "provider_concurrency_ceiling", activeProvider, providerCap };
  }
  return { ok: true, activeGlobal };
}

export function registerWorker(db, { workerId = newId("wrk"), taskId = "unassigned", profileId = null, principalId, providerId = null, now = Date.now(), ttlMs = 60_000, globalCap = 100, providerCap = 100 } = {}) {
  return tx(db, () => {
    if (!principalId) throw v1Error("VALIDATION_ERROR", "scoped principal required");
    const ceiling = checkCeiling(db, { workerId, providerId, globalCap, providerCap, now });
    if (!ceiling.ok) throw v1Error("CONFLICT", `worker ceiling reached: ${ceiling.reason}`);
    db.prepare("INSERT OR REPLACE INTO ioais_v1_workers(id,task_id,profile_id,principal_id,status,provider_id,started_at,expires_at,revoked_at) VALUES (?,?,?,?,?,?,?,?,NULL)")
      .run(workerId, taskId, profileId, principalId, "starting", providerId, now, now + ttlMs);
    appendAuditV1(db, { actor: principalId, role: "worker", action: "worker.register", targetRef: workerId, detail: { providerId, profileId }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_workers WHERE id=?").get(workerId);
  });
}

export function directSpawnWorker() {
  throw v1Error("POLICY_DENIED", "direct worker spawn is not permitted; use scheduler admission");
}

export function enqueueTask(db, { id = newId("task"), ownerScope = "owner", sessionId = null, projectId = null, title = "task", role = "backend-engineer", capability = "general", criteria = [{ id: "c1", text: "verified", required: true }], dataClass = "D1_INTERNAL", priority = 0, workspaceId = null, maxAttempts = 3, requiresApproval = false, now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    if (workspaceId) {
      const conflict = db.prepare("SELECT id FROM ioais_v1_tasks WHERE workspace_id=? AND status NOT IN ('completed','cancelled','failed','expired')").get(workspaceId);
      if (conflict) throw v1Error("CONFLICT", "workspace already owned");
    }
    db.prepare(`INSERT INTO ioais_v1_tasks(id,owner_scope,project_id,session_id,graph_id,graph_version,title,role,capability,status,status_version,attempt_no,max_attempts,workspace_id,criteria_json,priority,data_class,requires_approval,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, ownerScope, projectId, sessionId, newId("graph"), 1, title, role, capability, "queued", 0, 0, maxAttempts, workspaceId, JSON.stringify(criteria), priority, dataClass, requiresApproval ? 1 : 0, now, now);
    if (sessionId) emitTaskEvent(db, { taskId: id, sessionId, eventType: "task.queued", payload: { task_id: id, status: "queued" }, now, actor, role: "owner" });
    appendAuditV1(db, { actor, role: "owner", action: "task.enqueue", targetRef: id, detail: { role, capability, priority }, ts: now });
    return getTask(db, { taskId: id });
  });
}

export function isEmergencyStopActive(db, { scope = "global" } = {}) {
  return Boolean(db.prepare("SELECT id FROM ioais_v1_emergency_stops WHERE active=1 AND (scope=? OR scope='global') LIMIT 1").get(scope));
}

export function assertNoEmergencyStop(db, { scope = "global" } = {}) {
  if (isEmergencyStopActive(db, { scope })) throw v1Error("EMERGENCY_STOP_ACTIVE", "emergency stop is active");
}

export function claimNextTask(db, { workerId, principalId, profileId = null, capabilities = null, role = null, providerId = null, globalCap = 100, providerCap = 100, leaseTtlMs = 60_000, now = Date.now(), actor = "scheduler" } = {}) {
  return tx(db, () => {
    if (!workerId) throw v1Error("VALIDATION_ERROR", "workerId required");
    if (isEmergencyStopActive(db)) throw v1Error("EMERGENCY_STOP_ACTIVE", "new work blocked by emergency stop");
    const ceiling = checkCeiling(db, { workerId, providerId, globalCap, providerCap, now });
    if (!ceiling.ok) return { claimed: false, reason: ceiling.reason, active: ceiling.activeGlobal ?? null };
    let caps = capabilities;
    if (!caps && profileId) {
      const prof = db.prepare("SELECT * FROM ioais_v1_profiles WHERE id=?").get(profileId);
      if (!prof) throw v1Error("NOT_FOUND", "profile not found");
      caps = JSON.parse(prof.capabilities_json || "[]");
      role = role ?? prof.role;
    }
    if (!Array.isArray(caps) || !caps.length) throw v1Error("VALIDATION_ERROR", "worker capabilities required");
    // Skip tasks with a future scheduled retry.
    const candidates = db.prepare(`SELECT * FROM ioais_v1_tasks t
      WHERE t.status IN ('queued','ready') AND t.lease_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM ioais_v1_retry_schedule r WHERE r.task_id=t.id AND r.state='scheduled' AND r.next_attempt_at > ?)
      ORDER BY t.priority DESC, t.created_at ASC, t.id ASC LIMIT 200`).all(now);
    const task = candidates.find((t) => caps.includes("*") || caps.includes(t.capability) || caps.includes(t.capability.split("-")[0]));
    if (!task) return { claimed: false, reason: "no_eligible_task" };
    const leaseId = newId("lease");
    const epoch = Number(task.fencing_epoch) + 1;
    const expiresAt = now + leaseTtlMs;
    db.prepare(`UPDATE ioais_v1_tasks SET status='running', lease_id=?, lease_owner=?, lease_expires_at=?, fencing_epoch=?, attempt_no=attempt_no+1, status_version=status_version+1, updated_at=? WHERE id=? AND lease_id IS NULL AND status IN ('queued','ready')`)
      .run(leaseId, workerId, expiresAt, epoch, now, task.id);
    const assigned = db.prepare("SELECT * FROM ioais_v1_tasks WHERE id=?").get(task.id);
    const existing = db.prepare("SELECT * FROM ioais_v1_workers WHERE id=?").get(workerId);
    if (existing) {
      db.prepare("UPDATE ioais_v1_workers SET task_id=?, profile_id=COALESCE(?,profile_id), principal_id=COALESCE(?,principal_id), status='running', provider_id=COALESCE(?,provider_id), started_at=?, expires_at=?, revoked_at=NULL WHERE id=?")
        .run(task.id, profileId, principalId ?? existing.principal_id, providerId, now, expiresAt, workerId);
    } else {
      if (!principalId) throw v1Error("VALIDATION_ERROR", "principalId required for new worker");
      db.prepare("INSERT INTO ioais_v1_workers(id,task_id,profile_id,principal_id,status,provider_id,started_at,expires_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(workerId, task.id, profileId, principalId, "running", providerId, now, expiresAt);
    }
    emitTaskEvent(db, { taskId: task.id, sessionId: task.session_id, eventType: "task.running", payload: { task_id: task.id, lease_id: leaseId, fencing_epoch: epoch, worker_id: workerId }, now, actor, role: "worker" });
    appendAuditV1(db, { actor, role: "scheduler", action: "task.claim", targetRef: task.id, detail: { workerId, leaseId, epoch, providerId }, ts: now });
    return { claimed: true, task: assigned, lease: { workerId, taskId: task.id, leaseId, fencingEpoch: epoch, attemptNo: assigned.attempt_no, expiresAt } };
  });
}

export function renewLease(db, { taskId, leaseId, fencingEpoch, now = Date.now(), extendMs = 60_000 } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (!task.lease_id || task.lease_id !== leaseId || Number(task.fencing_epoch) !== Number(fencingEpoch)) throw v1Error("LEASE_LOST", "lease mismatch");
    if (task.lease_expires_at <= now) throw v1Error("LEASE_LOST", "lease already expired");
    const newExpiry = now + extendMs;
    const upd = db.prepare("UPDATE ioais_v1_tasks SET lease_expires_at=?, updated_at=? WHERE id=? AND lease_id=? AND fencing_epoch=?").run(newExpiry, now, taskId, leaseId, fencingEpoch);
    if (Number(upd.changes) !== 1) throw v1Error("LEASE_LOST", "lease renewal lost race");
    db.prepare("UPDATE ioais_v1_workers SET expires_at=? WHERE id=?").run(newExpiry, task.lease_owner);
    return { taskId, leaseId, fencingEpoch: Number(fencingEpoch), expiresAt: newExpiry };
  });
}

export function expireLeases(db, { now = Date.now() } = {}) {
  return tx(db, () => {
    const expired = db.prepare("SELECT * FROM ioais_v1_tasks WHERE lease_id IS NOT NULL AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?").all(now);
    for (const t of expired) {
      db.prepare("UPDATE ioais_v1_tasks SET status=CASE WHEN status='running' THEN 'queued' ELSE status END, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, status_version=status_version+1, updated_at=? WHERE id=?").run(now, t.id);
      if (t.lease_owner) db.prepare("UPDATE ioais_v1_workers SET status='expired', revoked_at=? WHERE id=?").run(now, t.lease_owner);
      if (t.session_id) emitTaskEvent(db, { taskId: t.id, sessionId: t.session_id, eventType: "task.lease_expired", payload: { task_id: t.id, status: "queued" }, now, actor: "scheduler", role: "scheduler" });
      appendAuditV1(db, { actor: "scheduler", role: "scheduler", action: "task.lease.expire", targetRef: t.id, detail: { previousOwner: t.lease_owner, fencingEpoch: t.fencing_epoch }, ts: now });
    }
    return { expired: expired.map((t) => ({ taskId: t.id, previousOwner: t.lease_owner, fencingEpoch: t.fencing_epoch })) };
  });
}

export function assertLeaseForCommit(db, { taskId, leaseId, fencingEpoch, now = Date.now() } = {}) {
  const task = getTask(db, { taskId });
  if (!task.lease_id || task.lease_id !== leaseId || Number(task.fencing_epoch) !== Number(fencingEpoch) || task.lease_expires_at <= now) {
    appendAuditV1(db, { actor: task.lease_owner ?? "stale-worker", role: "worker", action: "task.commit", targetRef: taskId, decision: "denied", detail: { reason: "lease_lost" }, ts: now });
    throw v1Error("LEASE_LOST", "stale worker lease cannot commit");
  }
  return task;
}

export function revokeWorkerMidTask(db, { workerId, now = Date.now(), actor = "principal-owner", role = "owner" } = {}) {
  return tx(db, () => {
    const w = db.prepare("SELECT * FROM ioais_v1_workers WHERE id=?").get(workerId);
    if (!w) throw v1Error("NOT_FOUND", "worker not found");
    db.prepare("UPDATE ioais_v1_workers SET status='revoked', revoked_at=? WHERE id=?").run(now, workerId);
    db.prepare("UPDATE ioais_v1_tasks SET lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, fencing_epoch=fencing_epoch+1, status=CASE WHEN status='running' THEN 'queued' ELSE status END, status_version=status_version+1, updated_at=? WHERE lease_owner=?").run(now, workerId);
    appendAuditV1(db, { actor, role, action: "worker.revoke", targetRef: workerId, decision: "revoked", ts: now });
    return { workerId, revoked: true };
  });
}

export function registerWorkerToolScope(db, { workerId, toolId, allowed = true } = {}) {
  db.prepare("INSERT OR REPLACE INTO ioais_v1_worker_tool_scope(worker_id,tool_id,allowed) VALUES (?,?,?)").run(workerId, toolId, allowed ? 1 : 0);
  return { workerId, toolId, allowed: Boolean(allowed) };
}

export function isWorkerToolAllowed(db, { workerId, toolId } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_worker_tool_scope WHERE worker_id=? AND tool_id=?").get(workerId, toolId);
  return Boolean(row && Number(row.allowed) === 1);
}

export function recordAttemptFailure(db, { taskId, leaseId, fencingEpoch, errorClass = "TRANSIENT_HANDLER_FAILURE", now = Date.now(), baseBackoffMs = 1000, maxBackoffMs = 60_000 } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (task.lease_id !== leaseId || Number(task.fencing_epoch) !== Number(fencingEpoch) || task.lease_expires_at <= now) throw v1Error("LEASE_LOST", "failure must come from current attempt");
    const attempts = Number(task.attempt_no);
    if (attempts >= Number(task.max_attempts)) {
      const dlId = newId("dl");
      db.prepare("INSERT INTO ioais_v1_dead_letters(id,task_id,error_class,attempts,payload_json,created_at) VALUES (?,?,?,?,?,?)")
        .run(dlId, taskId, errorClass, attempts, JSON.stringify({ task_id: taskId, error_class: errorClass, attempts }), now);
      db.prepare("UPDATE ioais_v1_tasks SET status='failed', error_class=?, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, status_version=status_version+1, updated_at=? WHERE id=?").run(errorClass, now, taskId);
      if (task.lease_owner) db.prepare("UPDATE ioais_v1_workers SET status='dead_lettered', revoked_at=? WHERE id=?").run(now, task.lease_owner);
      if (task.session_id) emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.dead_lettered", payload: { task_id: taskId, error_class: errorClass, attempts, dead_letter_id: dlId }, now, actor: "runtime", role: "scheduler" });
      appendAuditV1(db, { actor: "runtime", role: "scheduler", action: "task.dead_letter", targetRef: taskId, detail: { errorClass, attempts, deadLetterId: dlId }, ts: now });
      return { deadLettered: true, deadLetterId: dlId, attempts };
    }
    const delay = Math.min(maxBackoffMs, baseBackoffMs * (2 ** Math.max(0, attempts - 1)));
    const retryId = newId("retry");
    db.prepare("INSERT INTO ioais_v1_retry_schedule(id,task_id,attempt_no,error_class,next_attempt_at,state,created_at) VALUES (?,?,?,?,?,?,?)")
      .run(retryId, taskId, attempts, errorClass, now + delay, "scheduled", now);
    db.prepare("UPDATE ioais_v1_tasks SET status='queued', error_class=?, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, status_version=status_version+1, updated_at=? WHERE id=?").run(errorClass, now, taskId);
    if (task.lease_owner) db.prepare("UPDATE ioais_v1_workers SET status='idle', revoked_at=? WHERE id=?").run(now, task.lease_owner);
    if (task.session_id) emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.retry_scheduled", payload: { task_id: taskId, attempt_no: attempts, next_attempt_at: now + delay }, now, actor: "runtime", role: "scheduler" });
    appendAuditV1(db, { actor: "runtime", role: "scheduler", action: "task.retry.schedule", targetRef: taskId, detail: { errorClass, attempts, delay }, ts: now });
    return { deadLettered: false, retryId, nextAttemptAt: now + delay, attempts };
  });
}

export function runDueRetries(db, { now = Date.now() } = {}) {
  return tx(db, () => {
    const due = db.prepare("SELECT * FROM ioais_v1_retry_schedule WHERE state='scheduled' AND next_attempt_at<=? ORDER BY next_attempt_at, task_id").all(now);
    for (const r of due) db.prepare("UPDATE ioais_v1_retry_schedule SET state='executed' WHERE id=?").run(r.id);
    return { due: due.map((r) => ({ retryId: r.id, taskId: r.task_id, attemptNo: r.attempt_no })) };
  });
}

export function cancelScheduledRetry(db, { taskId, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (["completed", "cancelled", "expired"].includes(task.status)) throw v1Error("INVALID_TRANSITION", `cannot cancel ${task.status}`);
    db.prepare("UPDATE ioais_v1_retry_schedule SET state='cancelled' WHERE task_id=? AND state='scheduled'").run(taskId);
    db.prepare("UPDATE ioais_v1_tasks SET status='cancelled', cancel_state='terminated', status_version=status_version+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?").run(now, taskId);
    if (task.session_id) emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.cancelled", payload: { status: "cancelled", retry_cancelled: true }, now, actor, role });
    appendAuditV1(db, { actor, role, action: "task.retry.cancel", targetRef: taskId, decision: "cancelled", ts: now });
    return { cancelled: true, taskId };
  });
}

export function listDeadLetters(db, { taskId = null } = {}) {
  return taskId ? db.prepare("SELECT * FROM ioais_v1_dead_letters WHERE task_id=? ORDER BY created_at, id").all(taskId) : db.prepare("SELECT * FROM ioais_v1_dead_letters ORDER BY created_at, id").all();
}

export function activateEmergencyStop(db, { stopId = newId("stop"), scope = "global", reason, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  const result = tx(db, () => {
    if (actor !== "principal-owner" || role !== "owner") throw v1Error("AUTHZ_DENIED", "only owner may activate emergency stop");
    if (!reason) throw v1Error("VALIDATION_ERROR", "stop reason required");
    db.prepare("INSERT INTO ioais_v1_emergency_stops(id,scope,reason,activated_by,activated_at,active) VALUES (?,?,?,?,?,1)").run(stopId, scope, redactSafe(reason, { maxLen: 200 }), actor, now);
    const activeTasks = db.prepare("SELECT * FROM ioais_v1_tasks WHERE lease_id IS NOT NULL OR status='running'").all();
    for (const t of activeTasks) {
      db.prepare("UPDATE ioais_v1_tasks SET lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, fencing_epoch=fencing_epoch+1, status=CASE WHEN status='running' THEN 'paused' ELSE status END, status_version=status_version+1, updated_at=? WHERE id=?").run(now, t.id);
      if (t.session_id) emitTaskEvent(db, { taskId: t.id, sessionId: t.session_id, eventType: "task.paused", payload: { status: "paused", reason: "emergency_stop" }, now, actor, role });
    }
    db.prepare("UPDATE ioais_v1_workers SET status='revoked', revoked_at=? WHERE revoked_at IS NULL AND status IN ('starting','running','active','idle')").run(now);
    appendAuditV1(db, { actor, role, action: "emergency_stop.activate", targetRef: stopId, decision: "active", detail: { scope, pausedTasks: activeTasks.length }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_emergency_stops WHERE id=?").get(stopId);
  });
  // Post-tx best-effort escalation: the security-critical stop is already
  // committed; a queue-write failure must NEVER roll it back. Failures are
  // themselves audited so escalation loss is never silent.
  try {
    enqueueOwnerAction(db, {
      kind: "emergency_review",
      title: `[escalation] emergency stop ${stopId} activated (scope=${scope})`,
      detail: { stop_id: stopId, scope, reason: redactSafe(reason, { maxLen: 200 }), activated_by: actor },
      evidenceRefs: [`STOP:${stopId}`],
      urgency: "critical", now, actor, role: "owner",
    });
  } catch (e) {
    try { appendAuditV1(db, { actor, role: "owner", action: "escalation.enqueue_failed", targetRef: stopId, decision: "failed", detail: { code: e.code ?? "INTERNAL" }, ts: now }); } catch { /* audit sink down; stop already committed */ }
  }
  return result;
}

export function resumeEmergencyStop(db, { stopId = null, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  return tx(db, () => {
    if (actor !== "principal-owner" || role !== "owner") throw v1Error("AUTHZ_DENIED", "only owner may resume emergency stop");
    if (stopId) db.prepare("UPDATE ioais_v1_emergency_stops SET active=0, resumed_at=?, resumed_by=? WHERE id=? AND active=1").run(now, actor, stopId);
    else db.prepare("UPDATE ioais_v1_emergency_stops SET active=0, resumed_at=?, resumed_by=? WHERE active=1").run(now, actor);
    appendAuditV1(db, { actor, role, action: "emergency_stop.resume", targetRef: stopId ?? "global", decision: "resumed", ts: now });
    return { resumed: true, active: isEmergencyStopActive(db) };
  });
}

// Hard budgets: all-or-nothing per call; delegation/retries share the same budget id.
export function createBudget(db, { budgetId = newId("budget"), scope = "task", scopeId, limits = {}, now = Date.now() } = {}) {
  const keys = ["cpu_ms", "mem_bytes", "wall_ms", "tokens_in", "tokens_out", "model_calls", "retries", "tool_calls", "egress_bytes", "storage_bytes", "concurrency"];
  const clean = {};
  for (const [k, v] of Object.entries(limits)) {
    if (!keys.includes(k)) throw v1Error("VALIDATION_ERROR", `unknown budget limit ${k}`);
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw v1Error("VALIDATION_ERROR", `invalid budget limit ${k}`);
    clean[k] = v;
  }
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_budgets(id,scope,scope_id,limits_json,used_json,reservation_json,reset_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(budgetId, scope, scopeId ?? "global", JSON.stringify(clean), JSON.stringify({}), JSON.stringify({}), null, now, now);
    return db.prepare("SELECT * FROM ioais_v1_budgets WHERE id=?").get(budgetId);
  });
}

export function getBudget(db, { budgetId } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_budgets WHERE id=?").get(budgetId);
  if (!row) throw v1Error("NOT_FOUND", "budget not found");
  const limits = JSON.parse(row.limits_json); const used = JSON.parse(row.used_json);
  const remaining = {};
  for (const k of Object.keys(limits)) remaining[k] = Math.max(0, limits[k] - (used[k] ?? 0));
  return { ...row, limits, used, remaining };
}

export function consumeBudget(db, { budgetId, delta = {}, now = Date.now(), actor = "system", reason = "usage" } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_budgets WHERE id=?").get(budgetId);
    if (!row) throw v1Error("NOT_FOUND", "budget not found");
    const limits = JSON.parse(row.limits_json); const used = JSON.parse(row.used_json);
    for (const [k, v] of Object.entries(delta)) {
      if (!(k in limits)) throw v1Error("VALIDATION_ERROR", `budget has no limit for ${k}`);
      if (typeof v !== "number" || v < 0) throw v1Error("VALIDATION_ERROR", "negative usage rejected");
      if ((used[k] ?? 0) + v > limits[k]) {
        appendAuditV1(db, { actor, role: "runtime", action: "budget.deny", targetRef: budgetId, decision: "denied", detail: { key: k, requested: v, limit: limits[k], used: used[k] ?? 0, reason }, ts: now });
        throw v1Error("BUDGET_EXCEEDED", `budget ceiling reached for ${k}`);
      }
    }
    for (const [k, v] of Object.entries(delta)) used[k] = (used[k] ?? 0) + v;
    db.prepare("UPDATE ioais_v1_budgets SET used_json=?, updated_at=? WHERE id=?").run(JSON.stringify(used), now, budgetId);
    appendAuditV1(db, { actor, role: "runtime", action: "budget.consume", targetRef: budgetId, decision: "allowed", detail: { keys: Object.keys(delta), reason }, ts: now });
    return { budgetId, used, limits, remaining: Object.fromEntries(Object.keys(limits).map((k) => [k, limits[k] - (used[k] ?? 0)])) };
  });
}
