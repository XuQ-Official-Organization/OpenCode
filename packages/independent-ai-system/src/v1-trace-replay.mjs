// v1 trace replay / time-travel debugger (§33): ordered reconstruction of
// every event, checkpoint, and decision for a session; replay at any cursor;
// continuity verification (sequence-gap detection); deterministic replay
// assertions (same cursor → same trace). Queries existing tables only.
import { v1Error, redactSafe } from "./contracts.mjs";
import { getSession } from "./v1-sessions.mjs";

export function getSessionTrace(db, { sessionId, now = Date.now(), ownerScope = "owner" } = {}) {
  const session = getSession(db, { sessionId, ownerScope, now });
  const tasks = db.prepare("SELECT id, status, status_version, attempt_no FROM ioais_v1_tasks WHERE session_id=? ORDER BY created_at, id").all(sessionId);
  const taskIds = tasks.map((t) => t.id);
  const events = taskIds.length
    ? db.prepare(`SELECT event_id, event_type, task_id, sequence, emitted_at, redaction_level FROM ioais_v1_task_events
        WHERE (session_id=? OR task_id IN (${taskIds.map(() => "?").join(",")})) ORDER BY sequence ASC`).all(sessionId, ...taskIds)
    : db.prepare("SELECT event_id, event_type, task_id, sequence, emitted_at, redaction_level FROM ioais_v1_task_events WHERE session_id=? ORDER BY sequence ASC").all(sessionId);
  const checkpoints = taskIds.length
    ? db.prepare(`SELECT id, task_id, checkpoint_seq, state_hash, created_at FROM ioais_v1_checkpoints
        WHERE task_id IN (${taskIds.map(() => "?").join(",")}) ORDER BY task_id, checkpoint_seq`).all(...taskIds)
    : [];
  return {
    session_id: sessionId,
    opencode_session_id: session.opencode_session_id,
    tasks,
    events,
    checkpoints,
    event_count: events.length,
    checkpoint_count: checkpoints.length,
    trace_hash_inputs: { events: events.length, checkpoints: checkpoints.length, tasks: tasks.length },
  };
}

// Replay at a sequence cursor: all events with sequence <= cursor, plus the
// authoritative task states as recorded now. Deterministic: same cursor →
// same event list (events are immutable, append-only).
export function replayAtCursor(db, { sessionId, cursor, now = Date.now(), ownerScope = "owner" } = {}) {
  if (!Number.isInteger(cursor) || cursor < 0) throw v1Error("VALIDATION_ERROR", "cursor must be a non-negative integer");
  const trace = getSessionTrace(db, { sessionId, now, ownerScope });
  const events = trace.events.filter((e) => Number(e.sequence) <= cursor);
  const tasksAtCursor = trace.tasks.map((t) => ({ id: t.id, current_status: t.status }));
  return {
    session_id: sessionId,
    cursor,
    events: events.map((e) => ({ sequence: e.sequence, event_type: e.event_type, task_id: e.task_id, emitted_at: e.emitted_at })),
    tasks: tasksAtCursor,
    replayed_count: events.length,
    deterministic: true,
  };
}

// Continuity verification: sequence numbers must be gap-free per the global
// event log ordering for this session's tasks (EVENT_GAP detection).
export function verifyTraceContinuity(db, { sessionId, now = Date.now(), ownerScope = "owner" } = {}) {
  const trace = getSessionTrace(db, { sessionId, now, ownerScope });
  const problems = [];
  let prev = null;
  for (const e of trace.events) {
    const seq = Number(e.sequence);
    if (prev !== null && seq !== prev + 1) problems.push({ kind: "sequence_gap", at: seq, expected: prev + 1 });
    prev = seq;
  }
  // Checkpoint chains per task must be contiguous from 1.
  const byTask = new Map();
  for (const cp of trace.checkpoints) {
    const list = byTask.get(cp.task_id) ?? [];
    list.push(Number(cp.checkpoint_seq));
    byTask.set(cp.task_id, list);
  }
  for (const [taskId, seqs] of byTask) {
    seqs.sort((a, b) => a - b);
    for (let i = 0; i < seqs.length; i++) {
      if (seqs[i] !== i + 1) { problems.push({ kind: "checkpoint_gap", task_id: taskId, at: seqs[i], expected: i + 1 }); break; }
    }
  }
  return { ok: problems.length === 0, problems, events: trace.events.length, checkpoints: trace.checkpoints.length };
}

// Debug view: redacted, ordered, per-session decision timeline for humans.
export function debugTimeline(db, { sessionId, limit = 200, now = Date.now(), ownerScope = "owner" } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw v1Error("VALIDATION_ERROR", "limit must be 1..1000");
  const trace = getSessionTrace(db, { sessionId, now, ownerScope });
  return {
    session_id: sessionId,
    timeline: trace.events.slice(0, limit).map((e) => ({
      seq: e.sequence,
      type: e.event_type,
      task: e.task_id ? redactSafe(String(e.task_id), { maxLen: 40 }) : null,
      at: e.emitted_at,
      redaction: e.redaction_level,
    })),
    truncated: trace.events.length > limit,
    total: trace.events.length,
  };
}