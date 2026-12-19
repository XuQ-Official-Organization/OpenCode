// Target v1 OpenCode session/message mapping, task lifecycle, event projections,
// snapshot reconciliation and task DAGs.
import { randomUUID } from "node:crypto";
import { v1Error, EXECUTION_STATUSES, scanSecretsV1, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, hashText, appendAuditV1 } from "./v1-store.mjs";

const SUPPORTED_PART_TYPES = new Set(["text", "tool_call", "tool_result", "attachment_ref", "reasoning_summary", "file_ref"]);
const ALLOWED_COMMANDS = new Map([["plan", "plan"], ["status", "status"], ["cancel", "cancel"]]);
const TRANSITIONS = {
  queued: ["planning", "ready", "running", "cancelled", "blocked", "expired", "failed"],
  planning: ["ready", "queued", "awaiting_approval", "failed", "cancelled", "blocked"],
  awaiting_approval: ["ready", "blocked", "cancelled", "expired", "failed"],
  ready: ["running", "queued", "cancelled", "blocked", "paused", "expired", "failed"],
  running: ["paused", "verifying", "completed", "failed", "partial", "blocked", "unknown_outcome", "cancelled", "ready"],
  paused: ["running", "ready", "cancelled", "failed", "blocked"],
  verifying: ["completed", "partial", "failed", "blocked", "unknown_outcome", "cancelled"],
  partial: ["verifying", "ready", "queued", "failed", "blocked", "cancelled"],
  failed: ["queued", "ready", "cancelled", "blocked"],
  blocked: ["queued", "ready", "planning", "cancelled"],
  cancelled: [],
  expired: [],
  completed: [],
  unknown_outcome: ["verifying", "failed", "blocked", "ready", "queued"],
};

export function assertNoClientClaims(payload = {}) {
  for (const k of ["role", "roles", "isOwner", "owner_id", "ownerId", "principal_kind", "capabilities"]) {
    if (payload && Object.prototype.hasOwnProperty.call(payload, k)) throw v1Error("VALIDATION_ERROR", `client-supplied privileged field ${k} rejected`);
  }
  return true;
}

export function createSession(db, { ownerScope = "owner", opencodeSessionId, projectId = null, parentSessionId = null, nativeState = "active", nativeVersion = "synthetic-1", now = Date.now(), actor = "principal-owner" } = {}) {
  if (!opencodeSessionId) throw v1Error("VALIDATION_ERROR", "opencodeSessionId required");
  if (scanSecretsV1(String(opencodeSessionId)).length) throw v1Error("SECRET_REJECTED", "invalid session identifier");
  return tx(db, () => {
    const id = newId("ses");
    db.prepare("INSERT INTO ioais_v1_sessions(id,owner_scope,project_id,parent_session_id,opencode_session_id,native_state,archive_state,status,created_at,updated_at,native_version,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, ownerScope, projectId, parentSessionId, opencodeSessionId, nativeState, "active", "active", now, now, nativeVersion, 1);
    appendAuditV1(db, { actor, role: "owner", action: "session.create", targetRef: id, detail: { ownerScope, projectId }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").get(id);
  });
}

export function getSession(db, { sessionId, ownerScope = "owner", now = Date.now() } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").get(sessionId);
  if (!row) throw v1Error("NOT_FOUND", "session not found");
  if (row.owner_scope !== ownerScope) throw v1Error("AUTHZ_DENIED", "session owner mismatch");
  return row;
}

export function listSessions(db, { ownerScope = "owner", projectId = null, limit = 50, offset = 0, now = Date.now() } = {}) {
  const lim = Math.max(1, Math.min(200, Number(limit) || 50));
  const off = Math.max(0, Number(offset) || 0);
  const rows = projectId
    ? db.prepare("SELECT * FROM ioais_v1_sessions WHERE owner_scope=? AND project_id=? ORDER BY created_at, id LIMIT ? OFFSET ?").all(ownerScope, projectId, lim, off)
    : db.prepare("SELECT * FROM ioais_v1_sessions WHERE owner_scope=? ORDER BY created_at, id LIMIT ? OFFSET ?").all(ownerScope, lim, off);
  return { items: rows, limit: lim, offset: off, next_offset: rows.length === lim ? off + lim : null };
}

export function updateSession(db, { sessionId, ownerScope = "owner", patch = {}, expectedVersion, clientClaims = false, now = Date.now(), actor = "principal-owner" } = {}) {
  if (clientClaims) assertNoClientClaims(patch);
  return tx(db, () => {
    const row = getSession(db, { sessionId, ownerScope, now });
    if (row.archive_state === "deleted") throw v1Error("CONFLICT", "deleted session cannot be modified");
    if (expectedVersion !== undefined && row.version !== expectedVersion) throw v1Error("CONFLICT", "session version conflict");
    const allowed = ["native_state", "archive_state", "project_id", "native_version"];
    const sets = []; const vals = [];
    for (const k of allowed) if (k in patch) {
      if (k === "project_id" && row.owner_scope !== ownerScope) throw v1Error("AUTHZ_DENIED", "owner mismatch");
      sets.push(`${k}=?`); vals.push(patch[k]);
    }
    if (!sets.length) return row;
    sets.push("updated_at=?", "last_reconciled_at=?", "version=version+1");
    vals.push(now, now, sessionId);
    const upd = db.prepare(`UPDATE ioais_v1_sessions SET ${sets.join(",")} WHERE id=?`).run(...vals);
    if (Number(upd.changes) !== 1) throw v1Error("CONFLICT", "session update failed");
    appendAuditV1(db, { actor, role: "owner", action: "session.update", targetRef: sessionId, detail: { fields: Object.keys(patch) }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").get(sessionId);
  });
}

export function archiveSession(db, { sessionId, ownerScope = "owner", now = Date.now(), actor = "principal-owner" } = {}) {
  return updateSession(db, { sessionId, ownerScope, patch: { archive_state: "archived" }, now, actor });
}
export function unarchiveSession(db, { sessionId, ownerScope = "owner", now = Date.now(), actor = "principal-owner" } = {}) {
  return updateSession(db, { sessionId, ownerScope, patch: { archive_state: "active" }, now, actor });
}
export function deleteSession(db, { sessionId, ownerScope = "owner", now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const row = getSession(db, { sessionId, ownerScope, now });
    db.prepare("UPDATE ioais_v1_sessions SET archive_state='deleted', status='deleted', updated_at=?, version=version+1 WHERE id=?").run(now, sessionId);
    appendAuditV1(db, { actor, role: "owner", action: "session.delete", targetRef: sessionId, detail: { softDelete: true, auditPreserved: true }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").get(sessionId);
  });
}

export function forkSession(db, { sessionId, newOpencodeSessionId, ownerScope = "owner", copyMessages = true, now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const parent = getSession(db, { sessionId, ownerScope, now });
    if (!newOpencodeSessionId || newOpencodeSessionId === parent.opencode_session_id) throw v1Error("VALIDATION_ERROR", "fork requires a new distinct OpenCode session ID");
    const newSesId = newId("ses");
    db.prepare("INSERT INTO ioais_v1_sessions(id,owner_scope,project_id,parent_session_id,opencode_session_id,native_state,archive_state,status,created_at,updated_at,native_version,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(newSesId, parent.owner_scope, parent.project_id, parent.id, newOpencodeSessionId, parent.native_state, "active", "active", now, now, parent.native_version, 1);
    if (copyMessages) {
      const msgs = db.prepare("SELECT * FROM ioais_v1_messages WHERE session_id=? ORDER BY order_key").all(sessionId);
      for (const m of msgs) {
        const newMsgId = newId("msg");
        const newOcMsg = `${m.opencode_message_id}#fork-${randomUUID().slice(0, 8)}`;
        db.prepare("INSERT INTO ioais_v1_messages(id,session_id,opencode_message_id,role,order_key,timestamp,parts_json,quarantined_parts_json,parent_message_id,native_version,content_ref,content,data_class) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(newMsgId, newSesId, newOcMsg, m.role, m.order_key, now, m.parts_json, m.quarantined_parts_json, null, m.native_version, m.content_ref, m.content, m.data_class);
      }
    }
    appendAuditV1(db, { actor, role: "owner", action: "session.fork", targetRef: newSesId, detail: { parentSessionId: sessionId }, ts: now });
    return { session: db.prepare("SELECT * FROM ioais_v1_sessions WHERE id=?").get(newSesId), parentSessionId: sessionId, copiedMessages: copyMessages };
  });
}

function validateParts(parts = []) {
  if (!Array.isArray(parts)) throw v1Error("VALIDATION_ERROR", "parts must be array");
  const accepted = []; const quarantined = [];
  for (const p of parts) {
    if (!p || typeof p !== "object") { quarantined.push({ reason: "malformed_part" }); continue; }
    if (!SUPPORTED_PART_TYPES.has(p.type)) { quarantined.push({ type: String(p.type).slice(0, 40), reason: "unknown_part_type", data: redactSafe(JSON.stringify(p).slice(0, 200)) }); continue; }
    if (scanSecretsV1(JSON.stringify(p)).length) throw v1Error("SECRET_REJECTED", "message part contains secret-shaped content");
    accepted.push(p);
  }
  return { accepted, quarantined };
}

function eventPayloadSafe(payload) {
  let str;
  try { str = JSON.stringify(payload ?? {}); } catch { throw v1Error("VALIDATION_ERROR", "event payload not serializable"); }
  if (scanSecretsV1(str).length) throw v1Error("SECRET_REJECTED", "event payload contains secret-shaped content");
  return str;
}

export function emitTaskEvent(db, { taskId = null, sessionId = null, eventType, payload = {}, now = Date.now(), schemaVersion = 1, redactionLevel = "metadata", actor = "system", role = "control-plane", sequence = null } = {}) {
  if (!eventType) throw v1Error("VALIDATION_ERROR", "eventType required");
  const payloadJson = eventPayloadSafe(payload);
  const seq = sequence ?? (Number(db.prepare("SELECT COALESCE(MAX(sequence),0)+1 AS s FROM ioais_v1_task_events").get().s));
  const eventId = newId("evt");
  const cursor = `seq:${seq}`;
  db.prepare("INSERT INTO ioais_v1_task_events(event_id,event_type,schema_version,task_id,session_id,sequence,cursor,emitted_at,payload_json,redaction_level) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(eventId, eventType, schemaVersion, taskId, sessionId, seq, cursor, now, payloadJson, redactionLevel);
  return db.prepare("SELECT * FROM ioais_v1_task_events WHERE event_id=?").get(eventId);
}

export function admitMessage(db, { ownerScope = "owner", sessionId, opencodeMessageId, idempotencyKey, text = "", parts = [], role = "user", modelRef = null, agentRef = null, command = null, dataClass = "D1_INTERNAL", taskOptions = {}, afterCommitCrash = false, now = Date.now(), actor = "principal-owner", clientClaims = false } = {}) {
  if (clientClaims) assertNoClientClaims({ role });
  if (!sessionId || !opencodeMessageId) throw v1Error("VALIDATION_ERROR", "sessionId and opencodeMessageId required");
  if (!idempotencyKey) throw v1Error("VALIDATION_ERROR", "idempotencyKey required");
  if (command && !ALLOWED_COMMANDS.has(command)) throw v1Error("VALIDATION_ERROR", `unknown command ${String(command).slice(0, 20)}`);
  if (!EXECUTION_STATUSES.includes("queued")) throw v1Error("INTERNAL", "state taxonomy missing");
  if (scanSecretsV1(String(text)).length || scanSecretsV1(JSON.stringify(parts)).length) throw v1Error("SECRET_REJECTED", "message contains secret-shaped content");
  const vparts = Array.isArray(parts) && parts.length ? parts : [{ type: "text", text }];
  const { accepted, quarantined } = validateParts(vparts);
  const safeText = accepted.filter((p) => p.type === "text").map((p) => p.text ?? "").join("\n").slice(0, 50_000) || String(text).slice(0, 50_000);
  const payloadHash = hashJson({ sessionId, opencodeMessageId, text: safeText, parts: accepted, role, modelRef, agentRef, command, dataClass });
  let result;
  try {
    result = tx(db, () => {
      const existing = db.prepare("SELECT * FROM ioais_v1_idempotency WHERE scope_principal=? AND endpoint=? AND idem_key=?").get(ownerScope, "admitMessage", idempotencyKey);
      if (existing) {
        if (existing.payload_hash !== payloadHash) throw v1Error("IDEMPOTENCY_CONFLICT", "idempotency key reused with different payload");
        const stored = JSON.parse(existing.result_json);
        const task = db.prepare("SELECT * FROM ioais_v1_tasks WHERE id=?").get(stored.taskId);
        return { ...stored, task, replayed: true };
      }
      const session = getSession(db, { sessionId, ownerScope, now });
      if (session.archive_state !== "active") throw v1Error("CONFLICT", "session not active");
      const msgId = newId("msg");
      const orderKey = Number(db.prepare("SELECT COALESCE(MAX(order_key),0)+1 AS n FROM ioais_v1_messages WHERE session_id=?").get(sessionId).n);
      db.prepare("INSERT INTO ioais_v1_messages(id,session_id,opencode_message_id,role,order_key,timestamp,parts_json,quarantined_parts_json,parent_message_id,native_version,content_ref,content,data_class) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(msgId, sessionId, opencodeMessageId, role, orderKey, now, JSON.stringify(accepted), JSON.stringify(quarantined), taskOptions.parentMessageId ?? null, session.native_version, taskOptions.contentRef ?? null, safeText, dataClass);
      const taskId = taskOptions.taskId ?? newId("task");
      const knownOc = new Set([session.opencode_session_id, opencodeMessageId]);
      const mappingId = newId("map");
      if (knownOc.has(taskId)) throw v1Error("VALIDATION_ERROR", "OpenCode ID cannot be used as IOAIS task ID");
      db.prepare("INSERT INTO ioais_v1_mappings(mapping_id,opencode_session_id,opencode_message_id,task_id,mapping_version,state,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(mappingId, session.opencode_session_id, opencodeMessageId, taskId, 1, "active", idempotencyKey, now);
      const criteria = Array.isArray(taskOptions.acceptanceCriteria) && taskOptions.acceptanceCriteria.length
        ? taskOptions.acceptanceCriteria : [{ id: "c1", text: "task completed with verified evidence", required: true }];
      const title = String(taskOptions.title ?? (safeText.slice(0, 80) || "admitted task"));
      const capability = taskOptions.capability ?? "general";
      const taskRole = taskOptions.role ?? "backend-engineer";
      db.prepare(`INSERT INTO ioais_v1_tasks(id,owner_scope,project_id,session_id,mapping_id,graph_id,graph_version,title,role,capability,status,status_version,attempt_no,max_attempts,data_class,verification_class,workspace_id,criteria_json,priority,requires_approval,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        taskId, ownerScope, session.project_id, sessionId, mappingId, taskOptions.graphId ?? newId("graph"), 1, title, taskRole, capability, "queued", 0, 0,
        taskOptions.maxAttempts ?? 3, taskOptions.dataClass ?? dataClass, taskOptions.verificationClass ?? "standard",
        taskOptions.workspaceId ?? null, JSON.stringify(criteria), taskOptions.priority ?? 0,
        taskOptions.requiresApproval ? 1 : 0, now, now);
      const task = db.prepare("SELECT * FROM ioais_v1_tasks WHERE id=?").get(taskId);
      emitTaskEvent(db, { taskId, sessionId, eventType: "task.queued", payload: { task_id: taskId, status: "queued", mapping_id: mappingId }, now, actor, role });
      if (quarantined.length) emitTaskEvent(db, { taskId, sessionId, eventType: "message.parts_quarantined", payload: { message_id: msgId, count: quarantined.length }, now, actor, role });
      const receipt = { submission_id: msgId, session_id: sessionId, opencode_message_id: opencodeMessageId, task_id: taskId, mapping_id: mappingId, state: "accepted", task_state: task.status };
      const stored = { receipt, taskId, mappingId, messageId: msgId, payloadHash };
      db.prepare("INSERT INTO ioais_v1_idempotency(scope_principal,endpoint,idem_key,payload_hash,result_json,created_at) VALUES (?,?,?,?,?,?)")
        .run(ownerScope, "admitMessage", idempotencyKey, payloadHash, JSON.stringify(stored), now);
      appendAuditV1(db, { actor, role: "owner", action: "message.admit", targetRef: taskId, decision: "accepted", detail: { sessionId, mappingId, idempotencyKey }, ts: now });
      return { ...stored, task, replayed: false };
    });
  } catch (e) {
    if (e && e.code) throw e;
    throw e;
  }
  if (afterCommitCrash) {
    const err = new Error("SIMULATED_CRASH_AFTER_COMMIT");
    err.simulatedCrash = true;
    throw err;
  }
  return result;
}

export function getMapping(db, { mappingId, taskId, opencodeSessionId, now = Date.now() } = {}) {
  let row;
  if (mappingId) row = db.prepare("SELECT * FROM ioais_v1_mappings WHERE mapping_id=?").get(mappingId);
  else if (taskId) row = db.prepare("SELECT * FROM ioais_v1_mappings WHERE task_id=?").get(taskId);
  else if (opencodeSessionId) row = db.prepare("SELECT * FROM ioais_v1_mappings WHERE opencode_session_id=? ORDER BY created_at DESC LIMIT 1").get(opencodeSessionId);
  if (!row) throw v1Error("NOT_FOUND", "mapping not found");
  return row;
}

export function listMessages(db, { sessionId, ownerScope = "owner", limit = 100, beforeOrder = null, now = Date.now() } = {}) {
  getSession(db, { sessionId, ownerScope, now });
  const lim = Math.max(1, Math.min(500, Number(limit) || 100));
  const rows = beforeOrder === null
    ? db.prepare("SELECT * FROM ioais_v1_messages WHERE session_id=? ORDER BY order_key ASC LIMIT ?").all(sessionId, lim)
    : db.prepare("SELECT * FROM ioais_v1_messages WHERE session_id=? AND order_key<? ORDER BY order_key DESC LIMIT ?").all(sessionId, beforeOrder, lim);
  return { items: rows.slice().sort((a, b) => a.order_key - b.order_key), limit: lim, next_before: rows.length === lim ? Math.min(...rows.map((r) => r.order_key)) : null };
}

export function getTask(db, { taskId, ownerScope = null } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_tasks WHERE id=?").get(taskId);
  if (!row) throw v1Error("NOT_FOUND", "task not found");
  if (ownerScope !== null && row.owner_scope !== ownerScope) throw v1Error("AUTHZ_DENIED", "task owner mismatch");
  return row;
}

export function privateRow(db, table, idCol, id) { return db.prepare(`SELECT * FROM ${table} WHERE ${idCol}=?`).get(id); }

export function getEvents(db, { sessionId = null, taskId = null, afterSequence = 0, limit = 200, ownerScope = "owner", now = Date.now() } = {}) {
  if (sessionId) getSession(db, { sessionId, ownerScope, now });
  const max = Number(db.prepare("SELECT COALESCE(MAX(sequence),0) AS m FROM ioais_v1_task_events").get().m);
  if (Number(afterSequence) > max) throw v1Error("EVENT_GAP", "cursor beyond event head");
  let rows;
  if (taskId) rows = db.prepare("SELECT * FROM ioais_v1_task_events WHERE task_id=? AND sequence>? ORDER BY sequence ASC LIMIT ?").all(taskId, afterSequence, Math.min(500, limit));
  else if (sessionId) rows = db.prepare("SELECT * FROM ioais_v1_task_events WHERE session_id=? AND sequence>? ORDER BY sequence ASC LIMIT ?").all(sessionId, afterSequence, Math.min(500, limit));
  else rows = db.prepare("SELECT * FROM ioais_v1_task_events WHERE sequence>? ORDER BY sequence ASC LIMIT ?").all(afterSequence, Math.min(500, limit));
  const decoded = rows.map((r) => ({ ...r, payload: JSON.parse(r.payload_json) }));
  return { events: decoded, next_sequence: decoded.length ? decoded[decoded.length - 1].sequence : Number(afterSequence), head_sequence: max };
}

export function getSnapshot(db, { ownerScope = "owner", sessionId, now = Date.now() } = {}) {
  const session = getSession(db, { sessionId, ownerScope, now });
  const messages = listMessages(db, { sessionId, ownerScope, limit: 500, now }).items;
  const mappings = db.prepare("SELECT * FROM ioais_v1_mappings WHERE opencode_session_id=? ORDER BY created_at, mapping_id").all(session.opencode_session_id);
  const tasks = db.prepare("SELECT * FROM ioais_v1_tasks WHERE session_id=? ORDER BY created_at, id").all(sessionId);
  const maxSeq = Number(db.prepare("SELECT COALESCE(MAX(sequence),0) AS m FROM ioais_v1_task_events").get().m);
  return {
    snapshot_id: newId("snap"),
    resource_type: "session",
    resource_id: sessionId,
    version: session.version,
    cursor: `seq:${maxSeq}`,
    events_cursor: maxSeq,
    captured_at: now,
    complete: true,
    next_page: null,
    items: { session, messages, mappings, tasks, events: db.prepare("SELECT * FROM ioais_v1_task_events WHERE session_id=? ORDER BY sequence ASC LIMIT 500").all(sessionId) },
  };
}

// Reconcile a client's projected state against an authoritative snapshot and stale/forged events.
export function reconcileClientState(db, { ownerScope = "owner", sessionId, clientState = {}, events = [], now = Date.now() } = {}) {
  const snapshot = getSnapshot(db, { ownerScope, sessionId, now });
  const taskById = new Map(snapshot.items.tasks.map((t) => [t.id, t]));
  const rejected = []; let applied = 0;
  let cursor = snapshot.events_cursor;
  for (const ev of events ?? []) {
    if (!ev || ev.session_id !== sessionId || (ev.owner_scope && ev.owner_scope !== ownerScope)) { rejected.push({ event_id: ev?.event_id ?? null, reason: "unauthorized_or_forged_session" }); continue; }
    if (Number(ev.sequence) <= snapshot.events_cursor) { rejected.push({ event_id: ev.event_id ?? null, reason: "stale_after_snapshot" }); continue; }
    if (ev.event_type === "task.completed") {
      const authoritative = taskById.get(ev.task_id);
      if (!authoritative || authoritative.status !== "completed") { rejected.push({ event_id: ev.event_id ?? null, reason: "false_completion_rejected" }); continue; }
    }
    applied += 1;
    cursor = Math.max(cursor, Number(ev.sequence ?? cursor));
  }
  const authoritativeTasks = snapshot.items.tasks.map((t) => ({ id: t.id, status: t.status, status_version: t.status_version, owner_scope: t.owner_scope }));
  const clientTasks = Array.isArray(clientState?.tasks) ? clientState.tasks : [];
  const diverged = clientTasks.some((ct) => {
    const auth = authoritativeTasks.find((at) => at.id === ct.id);
    return !auth || auth.status !== ct.status;
  });
  return {
    snapshot_id: snapshot.snapshot_id,
    authoritative: { session: snapshot.items.session, messages: snapshot.items.messages, tasks: authoritativeTasks, cursor },
    rejected_events: rejected,
    applied_events: applied,
    client_diverged: diverged,
    converged: true,
    no_duplicate_tasks: new Set(snapshot.items.tasks.map((t) => t.id)).size === snapshot.items.tasks.length,
  };
}

export function createPartStream(db, { sessionId, messageId, parts = [], ownerScope = "owner", now = Date.now(), actor = "system", role = "control-plane" } = {}) {
  return tx(db, () => {
    const session = getSession(db, { sessionId, ownerScope, now });
    const msg = db.prepare("SELECT * FROM ioais_v1_messages WHERE id=? AND session_id=?").get(messageId, sessionId);
    if (!msg) throw v1Error("NOT_FOUND", "message not found");
    const { accepted, quarantined } = validateParts(parts);
    const events = [];
    accepted.forEach((p, i) => {
      const ev = emitTaskEvent(db, { sessionId, eventType: "message.part", payload: { message_id: messageId, part_id: `part-${messageId}-${i}`, part_index: i, part_type: p.type, is_final: i === accepted.length - 1, text: p.text ?? null }, now, actor, role });
      events.push({ ...ev, payload: JSON.parse(ev.payload_json) });
    });
    const finalEv = emitTaskEvent(db, { sessionId, eventType: "message.completed", payload: { message_id: messageId, part_count: accepted.length, opencode_session_id: session.opencode_session_id }, now, actor, role });
    events.push({ ...finalEv, payload: JSON.parse(finalEv.payload_json) });
    return { events, quarantined };
  });
}

export function consumePartStream(events = [], { capacity = 10 } = {}) {
  const applied = []; const seenParts = new Set(); let outOfOrder = 0; let duplicates = 0; let overflow = false; let completed = false; let finalPartSeen = false;
  const buffer = [];
  let expected = 0;
  for (const ev of events) {
    if (!ev || !ev.event_type) continue;
    if (ev.event_type === "message.part") {
      const p = ev.payload ?? {};
      const id = p.part_id ?? `${p.message_id}:${p.part_index}`;
      if (seenParts.has(id)) { duplicates += 1; continue; }
      seenParts.add(id);
      buffer.push(ev);
      if (buffer.length > capacity) { overflow = true; continue; }
      if (Number(p.part_index) < expected) { outOfOrder += 1; continue; }
      if (Number(p.part_index) !== expected) { outOfOrder += 1; continue; }
      applied.push(ev); expected += 1;
      if (p.is_final === true) finalPartSeen = true;
    } else if (ev.event_type === "message.completed") {
      if (finalPartSeen) { applied.push(ev); completed = true; }
    }
  }
  return { applied, duplicates, out_of_order: outOfOrder, overflow, resync_required: overflow, completed, partial_tail: applied.filter((e) => e.event_type === "message.part").length };
}

export function validateTaskGraph(db, { taskId, graphId = null, nodes = [], now = Date.now(), actor = "principal-owner", preserveExisting = true } = {}) {
  if (!Array.isArray(nodes) || !nodes.length) throw v1Error("VALIDATION_ERROR", "graph nodes required");
  const ids = new Set();
  for (const n of nodes) {
    if (!n.node_id || ids.has(n.node_id)) throw v1Error("VALIDATION_ERROR", "duplicate or missing node_id");
    ids.add(n.node_id);
    if (!Array.isArray(n.dependencies)) throw v1Error("VALIDATION_ERROR", "dependencies must be array");
  }
  for (const n of nodes) {
    if (n.dependencies.includes(n.node_id)) throw v1Error("VALIDATION_ERROR", `self dependency in ${n.node_id}`);
    for (const d of n.dependencies) if (!ids.has(d)) throw v1Error("VALIDATION_ERROR", `unknown dependency ${d}`);
  }
  // Kahn topological sort + cycle detection.
  const indeg = new Map(nodes.map((n) => [n.node_id, n.dependencies.length]));
  const adj = new Map(nodes.map((n) => [n.node_id, []]));
  for (const n of nodes) for (const d of n.dependencies) adj.get(d).push(n.node_id);
  const q = nodes.filter((n) => indeg.get(n.node_id) === 0).map((n) => n.node_id).sort();
  const order = [];
  while (q.length) { const cur = q.shift(); order.push(cur); for (const nxt of (adj.get(cur) ?? []).sort()) { indeg.set(nxt, indeg.get(nxt) - 1); if (indeg.get(nxt) === 0) q.push(nxt); } }
  if (order.length !== nodes.length) throw v1Error("VALIDATION_ERROR", "task graph cycle detected");
  const task = db.prepare("SELECT * FROM ioais_v1_tasks WHERE id=?").get(taskId);
  if (!task) throw v1Error("NOT_FOUND", "task not found");
  // Workspace ownership conflict check.
  const workspaces = [...new Set(nodes.map((n) => n.workspace_id ?? task.workspace_id).filter(Boolean))];
  for (const ws of workspaces) {
    const conflict = db.prepare("SELECT id FROM ioais_v1_tasks WHERE workspace_id=? AND id<>? AND status NOT IN ('completed','cancelled','failed','expired')").all(ws, taskId);
    if (conflict.length) throw v1Error("CONFLICT", "workspace already owned by another active task");
  }
  return tx(db, () => {
    const version = graphId && graphId === task.graph_id ? task.graph_version + 1 : task.graph_version + (task.graph_id ? 1 : 0) || 1;
    const newGraphId = graphId ?? task.graph_id ?? newId("graph");
    const finalVersion = task.graph_id === newGraphId ? task.graph_version + 1 : 1;
    db.prepare("INSERT OR REPLACE INTO ioais_v1_task_graphs(id,task_id,graph_id,version,nodes_json,immutable,created_at) VALUES (?,?,?,?,?,1,?)")
      .run(newGraphId, taskId, newGraphId, finalVersion, JSON.stringify(nodes), now);
    let prevStored = [];
    if (preserveExisting) {
      prevStored = db.prepare("SELECT * FROM ioais_v1_task_graph_nodes WHERE task_id=? AND graph_version=?").all(taskId, task.graph_version);
    }
    for (const n of nodes) {
      const prev = prevStored.find((p) => p.node_id === n.node_id);
      const status = prev && ["completed", "verifying", "running"].includes(prev.status) ? prev.status : (n.status ?? "queued");
      const attempt = prev ? prev.attempt_no : 0;
      db.prepare("INSERT OR REPLACE INTO ioais_v1_task_graph_nodes(task_id,graph_version,node_id,title,capability,role,dependencies_json,acceptance_json,status,attempt_no,max_attempts,workspace_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(taskId, finalVersion, n.node_id, n.title ?? n.node_id, n.capability ?? task.capability, n.role ?? task.role, JSON.stringify(n.dependencies ?? []), JSON.stringify(n.acceptance ?? []), status, attempt, n.max_attempts ?? 3, n.workspace_id ?? task.workspace_id ?? null);
    }
    db.prepare("UPDATE ioais_v1_tasks SET graph_id=?, graph_version=?, updated_at=?, status_version=status_version+1 WHERE id=?").run(newGraphId, finalVersion, now, taskId);
    appendAuditV1(db, { actor, role: "owner", action: "task.graph", targetRef: taskId, decision: "accepted", detail: { graphId: newGraphId, version: finalVersion, nodes: nodes.length }, ts: now });
    return { graph_id: newGraphId, graph_version: finalVersion, order, topo_batches: topoBatches(nodes), nodes: db.prepare("SELECT * FROM ioais_v1_task_graph_nodes WHERE task_id=? AND graph_version=? ORDER BY node_id").all(taskId, finalVersion) };
  });
}

export function topoBatches(nodes) {
  const done = new Set(); const batches = [];
  while (done.size < nodes.length) {
    const batch = nodes.filter((n) => !done.has(n.node_id) && (n.dependencies ?? []).every((d) => done.has(d))).map((n) => n.node_id).sort();
    if (!batch.length) throw v1Error("VALIDATION_ERROR", "task graph cycle detected");
    batches.push(batch); batch.forEach((id) => done.add(id));
  }
  return batches;
}

export function isLeaseCurrent(db, task, { leaseId, fencingEpoch, now }) {
  if (!task.lease_id || task.lease_id !== leaseId) return false;
  if (Number(task.fencing_epoch) !== Number(fencingEpoch)) return false;
  if (task.lease_expires_at === null || task.lease_expires_at <= now) return false;
  return true;
}

export function saveCheckpoint(db, { taskId, leaseId, fencingEpoch, state = {}, now = Date.now(), actor = "worker" } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (!isLeaseCurrent(db, task, { leaseId, fencingEpoch, now })) throw v1Error("LEASE_LOST", "checkpoint requires current lease");
    const seq = Number(db.prepare("SELECT COALESCE(MAX(checkpoint_seq),0)+1 AS n FROM ioais_v1_checkpoints WHERE task_id=?").get(taskId).n);
    const id = newId("cp");
    const stateJson = JSON.stringify(state);
    if (scanSecretsV1(stateJson).length) throw v1Error("SECRET_REJECTED", "checkpoint state contains secret");
    db.prepare("INSERT INTO ioais_v1_checkpoints(id,task_id,checkpoint_seq,state_json,state_hash,created_at) VALUES (?,?,?,?,?,?)").run(id, taskId, seq, stateJson, hashText(stateJson), now);
    db.prepare("UPDATE ioais_v1_tasks SET checkpoint_ref=?, updated_at=? WHERE id=?").run(id, now, taskId);
    appendAuditV1(db, { actor, role: "worker", action: "task.checkpoint", targetRef: taskId, detail: { checkpointId: id, seq }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_checkpoints WHERE id=?").get(id);
  });
}

export function restoreCheckpoint(db, { taskId, now = Date.now() } = {}) {
  const task = getTask(db, { taskId });
  if (!task.checkpoint_ref) throw v1Error("CHECKPOINT_CORRUPT", "no checkpoint available");
  const cp = db.prepare("SELECT * FROM ioais_v1_checkpoints WHERE id=? AND task_id=?").get(task.checkpoint_ref, taskId);
  if (!cp || cp.state_hash !== hashText(cp.state_json)) throw v1Error("CHECKPOINT_CORRUPT", "checkpoint integrity failure");
  return { checkpoint: cp, state: JSON.parse(cp.state_json), task };
}

export function submitTaskEvidence(db, { taskId, attemptId = null, leaseId, fencingEpoch, producerRole, kind, uri, content = "", now = Date.now(), workerId = "worker" } = {}) {
  if (!kind || !uri) throw v1Error("VALIDATION_ERROR", "evidence kind and uri required");
  if (scanSecretsV1(String(content)).length || scanSecretsV1(String(uri)).length) throw v1Error("SECRET_REJECTED", "evidence contains secret-shaped content");
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (!isLeaseCurrent(db, task, { leaseId, fencingEpoch, now })) throw v1Error("LEASE_LOST", "evidence lease does not match current attempt");
    const id = newId("evd");
    const digest = hashText(String(content));
    db.prepare("INSERT INTO ioais_v1_task_evidence(id,task_id,attempt_id,lease_id,fencing_epoch,producer_role,kind,uri,sha256,content,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, taskId, attemptId, leaseId, fencingEpoch, producerRole ?? task.role, kind, uri, digest, String(content), now);
    emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.evidence", payload: { evidence_id: id, kind, sha256: digest }, now, actor: workerId, role: "worker" });
    return db.prepare("SELECT * FROM ioais_v1_task_evidence WHERE id=?").get(id);
  });
}

export function verifyTask(db, { taskId, verifierPrincipal, verifierRole = "independent-verification-agent", criteriaResults = [], independent = true, now = Date.now(), actor = "verifier" } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (task.status === "completed" || task.status === "cancelled") throw v1Error("INVALID_TRANSITION", "task already terminal");
    if (!independent || verifierRole === "worker" || verifierPrincipal === task.lease_owner) {
      appendAuditV1(db, { actor: verifierPrincipal ?? actor, role: verifierRole, action: "task.verify", targetRef: taskId, decision: "denied", detail: { reason: "self_verification" }, ts: now });
      throw v1Error("SELF_VERIFICATION_BLOCKED", "verification must be independent");
    }
    const criteria = JSON.parse(task.criteria_json || "[]");
    const evidenceRows = db.prepare("SELECT id FROM ioais_v1_task_evidence WHERE task_id=?").all(taskId).map((r) => r.id);
    const results = [];
    let allMandatoryPass = true; let anyPass = false;
    for (const c of criteria) {
      const r = criteriaResults.find((x) => x.criterionId === c.id || x.criterion_id === c.id);
      if (!r) { if (c.required) allMandatoryPass = false; results.push({ criterion_id: c.id, required: Boolean(c.required), result: "missing", evidence_ids: [] }); continue; }
      const evIds = Array.isArray(r.evidenceIds) ? r.evidenceIds : [];
      const validEv = evIds.filter((eid) => evidenceRows.includes(eid));
      const verdict = r.result === "pass" && validEv.length > 0 ? "pass" : (r.result === "fail" ? "fail" : "missing_evidence");
      if (c.required && verdict !== "pass") allMandatoryPass = false;
      if (verdict === "pass") anyPass = true;
      results.push({ criterion_id: c.id, required: Boolean(c.required), result: verdict, evidence_ids: validEv });
    }
    const decision = allMandatoryPass ? "pass" : (anyPass ? "partial" : "fail");
    const id = newId("ver");
    db.prepare("INSERT INTO ioais_v1_verifications(id,task_id,verifier_principal,verifier_role,criteria_results_json,decision,independent,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, taskId, verifierPrincipal ?? "principal-verifier", verifierRole, JSON.stringify(results), decision, independent ? 1 : 0, now);
    if (decision === "pass") {
      const upd = db.prepare("UPDATE ioais_v1_tasks SET status='verifying', status_version=status_version+1, updated_at=? WHERE id=?").run(now, taskId);
    } else {
      const partial = anyPass;
      db.prepare("UPDATE ioais_v1_tasks SET status=?, status_version=status_version+1, error_class=?, updated_at=? WHERE id=?").run(partial ? "partial" : "failed", allMandatoryPass ? null : (anyPass ? "MANDATORY_CRITERION_MISSING" : "VERIFICATION_FAILED"), now, taskId);
      emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: decision === "partial" ? "task.partial" : "task.failed", payload: { verification_id: id, decision, reason: "verification_incomplete" }, now, actor, role: verifierRole });
    }
    appendAuditV1(db, { actor: verifierPrincipal ?? actor, role: verifierRole, action: "task.verify", targetRef: taskId, decision, detail: { verificationId: id }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_verifications WHERE id=?").get(id);
  });
}

export function transitionTask(db, { taskId, to, actor = "system", role = "control-plane", leaseId, fencingEpoch, now = Date.now(), reason = "", resultRef = null } = {}) {
  if (!EXECUTION_STATUSES.includes(to)) throw v1Error("VALIDATION_ERROR", "unknown task status");
  return tx(db, () => {
    const task = getTask(db, { taskId });
    const allowed = TRANSITIONS[task.status] ?? [];
    if (!allowed.includes(to)) throw v1Error("INVALID_TRANSITION", `cannot transition ${task.status} -> ${to}`);
    const workerCommit = ["worker", "model", "agent", "tool"].includes(role);
    if (task.lease_id || ["paused", "verifying", "completed", "unknown_outcome", "partial", "failed", "cancelled"].includes(to)) {
      if (leaseId !== undefined || workerCommit) {
        if (!isLeaseCurrent(db, task, { leaseId, fencingEpoch, now })) throw v1Error("LEASE_LOST", "stale lease or fencing epoch");
      }
    }
    if (to === "completed") {
      if (workerCommit) {
        appendAuditV1(db, { actor, role, action: "task.complete", targetRef: taskId, decision: "denied", detail: { reason: "model_or_worker_self_completion" }, ts: now });
        throw v1Error("VERIFICATION_REQUIRED", "model/worker cannot self-complete");
      }
      const ver = db.prepare("SELECT * FROM ioais_v1_verifications WHERE task_id=? ORDER BY created_at DESC, id DESC LIMIT 1").get(taskId);
      if (!ver || ver.decision !== "pass" || Number(ver.independent) !== 1) {
        db.prepare("UPDATE ioais_v1_tasks SET status='blocked', status_version=status_version+1, error_class='VERIFICATION_REQUIRED', updated_at=? WHERE id=?").run(now, taskId);
        emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.blocked", payload: { status: "blocked", reason: "verification_required" }, now, actor, role });
        appendAuditV1(db, { actor, role, action: "task.complete", targetRef: taskId, decision: "denied", detail: { reason: "verification_required" }, ts: now });
        throw v1Error("VERIFICATION_REQUIRED", "completion requires independent passing verification");
      }
    }
    const upd = db.prepare("UPDATE ioais_v1_tasks SET status=?, status_version=status_version+1, updated_at=?, result_ref=COALESCE(?, result_ref), lease_id=CASE WHEN ? IN ('completed','failed','cancelled','blocked','partial','paused','verifying') THEN NULL ELSE lease_id END, lease_owner=CASE WHEN ? IN ('completed','failed','cancelled','blocked','partial','paused','verifying') THEN NULL ELSE lease_owner END, lease_expires_at=CASE WHEN ? IN ('completed','failed','cancelled','blocked','partial','paused','verifying') THEN NULL ELSE lease_expires_at END WHERE id=?").run(to, now, resultRef, to, to, to, taskId);
    if (Number(upd.changes) !== 1) throw v1Error("CONFLICT", "task transition failed");
    emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: `task.${to}`, payload: { task_id: taskId, status: to, reason: reason ? redactSafe(reason, { maxLen: 100 }) : null, status_version: task.status_version + 1 }, now, actor, role });
    appendAuditV1(db, { actor, role, action: "task.transition", targetRef: taskId, decision: to, detail: { from: task.status, to, reason: reason ? redactSafe(reason, { maxLen: 100 }) : null }, ts: now });
    return getTask(db, { taskId });
  });
}

export function pauseTask(db, { taskId, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (!["running", "ready", "queued", "paused", "blocked"].includes(task.status)) throw v1Error("INVALID_TRANSITION", `cannot pause ${task.status}`);
    if (actor !== "principal-owner" && role !== "owner") throw v1Error("AUTHZ_DENIED", "not authorized to pause");
    db.prepare("UPDATE ioais_v1_tasks SET status='paused', status_version=status_version+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, fencing_epoch=fencing_epoch+1, updated_at=? WHERE id=?").run(now, taskId);
    emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.paused", payload: { status: "paused" }, now, actor, role });
    appendAuditV1(db, { actor, role, action: "task.pause", targetRef: taskId, decision: "allowed", ts: now });
    return getTask(db, { taskId });
  });
}

export function resumeTask(db, { taskId, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (task.status !== "paused") throw v1Error("INVALID_TRANSITION", `cannot resume ${task.status}`);
    if (actor !== "principal-owner" && role !== "owner") throw v1Error("AUTHZ_DENIED", "not authorized to resume");
    const to = task.checkpoint_ref ? "ready" : "queued";
    db.prepare("UPDATE ioais_v1_tasks SET status=?, status_version=status_version+1, updated_at=? WHERE id=?").run(to, now, taskId);
    emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.resumed", payload: { status: to, checkpoint_ref: task.checkpoint_ref }, now, actor, role });
    appendAuditV1(db, { actor, role, action: "task.resume", targetRef: taskId, decision: to, ts: now });
    return getTask(db, { taskId });
  });
}

export function cancelTask(db, { taskId, actor = "principal-owner", role = "owner", now = Date.now(), reason = "owner_cancel" } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (role !== "owner" && actor !== "principal-owner") throw v1Error("AUTHZ_DENIED", "cancel requires owner or authorized capability");
    if (["completed", "cancelled", "failed", "expired"].includes(task.status)) throw v1Error("INVALID_TRANSITION", `cannot cancel ${task.status}`);
    if (task.status === "running" && task.lease_id && task.lease_expires_at > now) {
      db.prepare("UPDATE ioais_v1_tasks SET cancel_state='requested', updated_at=? WHERE id=?").run(now, taskId);
      emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.cancel_requested", payload: { status: "running", cancel_state: "requested", terminated: false }, now, actor, role });
      appendAuditV1(db, { actor, role, action: "task.cancel.request", targetRef: taskId, decision: "cancel_requested", ts: now });
      return { ...getTask(db, { taskId }), ack: "cancel_requested", terminated: false };
    }
    db.prepare("UPDATE ioais_v1_tasks SET status='cancelled', cancel_state='terminated', status_version=status_version+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?").run(now, taskId);
    emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.cancelled", payload: { status: "cancelled", cancel_state: "terminated" }, now, actor, role });
    appendAuditV1(db, { actor, role, action: "task.cancel", targetRef: taskId, decision: "cancelled", ts: now });
    return { ...getTask(db, { taskId }), ack: "terminated", terminated: true };
  });
}

export function acknowledgeCancelTerminated(db, { taskId, leaseId, fencingEpoch, workerId = "worker", now = Date.now() } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (task.cancel_state !== "requested") throw v1Error("INVALID_TRANSITION", "no cancel requested");
    if (!isLeaseCurrent(db, task, { leaseId, fencingEpoch, now })) throw v1Error("LEASE_LOST", "worker lease lost before cancel acknowledgement");
    db.prepare("UPDATE ioais_v1_tasks SET status='cancelled', cancel_state='terminated', status_version=status_version+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?").run(now, taskId);
    emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.cancelled", payload: { status: "cancelled", cancel_state: "terminated", worker_id: workerId }, now, actor: workerId, role: "worker" });
    appendAuditV1(db, { actor: workerId, role: "worker", action: "task.cancel.ack", targetRef: taskId, decision: "terminated", ts: now });
    return getTask(db, { taskId });
  });
}

export function replanTask(db, { taskId, actor = "principal-owner", role = "owner", nodes = null, now = Date.now() } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (["completed", "cancelled", "expired"].includes(task.status)) throw v1Error("INVALID_TRANSITION", `cannot replan ${task.status}`);
    if (role !== "owner" && actor !== "principal-owner") throw v1Error("AUTHZ_DENIED", "replan requires authority");
    db.prepare("UPDATE ioais_v1_tasks SET status='planning', status_version=status_version+1, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, fencing_epoch=fencing_epoch+1, updated_at=? WHERE id=?").run(now, taskId);
    emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.replanned", payload: { status: "planning" }, now, actor, role });
    appendAuditV1(db, { actor, role, action: "task.replan", targetRef: taskId, decision: "accepted", ts: now });
    return { task: getTask(db, { taskId }), previousVersion: task.graph_version };
  });
}

export function requestCompletion(db, { taskId, actor = "model-mock", role = "model", leaseId, fencingEpoch, now = Date.now() } = {}) {
  // Model/worker completion claims always route through independent verification.
  const task = getTask(db, { taskId });
  try {
    return transitionTask(db, { taskId, to: "completed", actor, role, leaseId, fencingEpoch, now });
  } catch (e) {
    const current = getTask(db, { taskId });
    return { ...current, refused: true, code: e.code, status_after: current.status };
  }
}
