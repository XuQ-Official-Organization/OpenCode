// v1 causal trace analysis (§29): isolate the recorded causal chain around a
// failure — preceding events, audit denials, correlated anti-patterns — plus
// a counterfactual replay check. Honest scope: this is a deterministic
// heuristic over RECORDED traces (events/audit/checkpoints), not a proof of
// causation; confidence is always reported as "heuristic".
import { v1Error, redactSafe } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";

const FAILURE_RX = /(fail|dead|block|error|denied|reject|invalid|veto|corrupt|lost)/i;

export function analyzeCausalChain(db, { taskId, windowSize = 10, now = Date.now(), actor = "causal-analysis" } = {}) {
  if (!taskId) throw v1Error("VALIDATION_ERROR", "taskId required");
  if (!Number.isInteger(windowSize) || windowSize < 1 || windowSize > 100) throw v1Error("VALIDATION_ERROR", "windowSize must be 1..100");
  const task = db.prepare("SELECT id, status, error_class, lease_owner FROM ioais_v1_tasks WHERE id=?").get(taskId);
  if (!task) throw v1Error("NOT_FOUND", "task not found");
  const events = db.prepare("SELECT event_id, event_type, sequence, emitted_at, payload_json FROM ioais_v1_task_events WHERE task_id=? ORDER BY sequence").all(taskId);
  // Failure markers: event types matching failure semantics, or the terminal task status.
  const terminal = ["failed", "blocked", "cancelled", "expired"].includes(task.status);
  const failureEvent = [...events].reverse().find((e) => FAILURE_RX.test(String(e.event_type)));
  const failureIdx = failureEvent ? events.findIndex((e) => e.event_id === failureEvent.event_id) : events.length - 1;
  const windowStart = Math.max(0, failureIdx - windowSize);
  const candidateCauses = events.slice(windowStart, Math.max(failureIdx, 0)).map((e) => ({
    event_id: e.event_id, event_type: redactSafe(String(e.event_type), { maxLen: 80 }), sequence: Number(e.sequence), at: e.emitted_at,
    failure_marked: FAILURE_RX.test(String(e.event_type)),
  }));
  // Audit denials referencing this task (policy/security context).
  let correlatedDenials = [];
  try {
    correlatedDenials = db.prepare("SELECT seq, action, decision, target_ref FROM ioais_v1_audit WHERE decision IN ('denied','blocked') AND target_ref=? ORDER BY seq LIMIT 50").all(taskId);
  } catch { correlatedDenials = []; }
  // Correlated anti-patterns (active registry entries; kind-level correlation).
  let antiPatterns = [];
  try {
    antiPatterns = db.prepare("SELECT id, kind FROM ioais_v1_anti_patterns WHERE active=1 LIMIT 50").all();
  } catch { antiPatterns = []; }
  appendAuditV1(db, { actor, role: "analysis", action: "causal.chain.analyzed", targetRef: taskId, decision: terminal ? "failure_analyzed" : "no_terminal_failure", detail: { events: events.length, candidates: candidateCauses.length, denials: correlatedDenials.length }, ts: now });
  return {
    task_id: taskId, task_status: task.status, error_class: task.error_class ?? null,
    terminal_failure: terminal,
    failure_event: failureEvent ? { event_id: failureEvent.event_id, event_type: failureEvent.event_type, sequence: Number(failureEvent.sequence), at: failureEvent.emitted_at } : null,
    candidate_causes: candidateCauses,
    correlated_denials: correlatedDenials,
    correlated_anti_patterns: antiPatterns,
    confidence: "heuristic",
    note: "deterministic analysis of recorded traces; correlation is not proof of causation",
  };
}

// Counterfactual: replay the recorded event sequence minus excluded events.
// Deterministic over the record; honest about its heuristic nature.
export function counterfactualCheck(db, { taskId, excludeEventIds = [], now = Date.now(), actor = "causal-analysis" } = {}) {
  if (!taskId) throw v1Error("VALIDATION_ERROR", "taskId required");
  if (!Array.isArray(excludeEventIds) || !excludeEventIds.length) throw v1Error("VALIDATION_ERROR", "at least one event to exclude");
  const events = db.prepare("SELECT event_id, event_type, sequence FROM ioais_v1_task_events WHERE task_id=? ORDER BY sequence").all(taskId);
  const known = new Set(events.map((e) => e.event_id));
  const unknown = excludeEventIds.filter((id) => !known.has(id));
  if (unknown.length) throw v1Error("NOT_FOUND", `unknown event ids for task: ${unknown.slice(0, 3).join(",")}`);
  const baseline = events.map((e) => ({ seq: Number(e.sequence), type: e.event_type }));
  const excluded = new Set(excludeEventIds);
  const counterfactual = events.filter((e) => !excluded.has(e.event_id)).map((e) => ({ seq: Number(e.sequence), type: e.event_type }));
  const failureMarkersRemoved = baseline.filter((b) => FAILURE_RX.test(String(b.type))).filter((b) => !counterfactual.some((c) => c.seq === b.seq));
  return {
    task_id: taskId,
    excluded_events: excludeEventIds.map((id) => redactSafe(String(id), { maxLen: 60 })),
    baseline_length: baseline.length,
    counterfactual_length: counterfactual.length,
    failure_markers_removed: failureMarkersRemoved.map((f) => f.type),
    would_have_differed: baseline.length !== counterfactual.length,
    failure_would_no_longer_appear: failureMarkersRemoved.length > 0,
    confidence: "heuristic",
    note: "replays the recorded sequence minus exclusions; absence of a marker is not proof the underlying cause is eliminated",
    generated_at: now,
  };
}