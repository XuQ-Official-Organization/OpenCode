// v1 owner action queue: the single auditable place where every item needing
// an owner decision lands. When the owner wakes up, ownerWakeSummary() is the
// complete picture: pending approvals, escalations, blocked-case unblocks,
// improvement adoptions awaiting approval. Fail-closed: only an owner principal
// may resolve queue items; every action is audit-chained.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export const OWNER_ACTION_KINDS = [
  "device_capture",        // PIN-001..012 style real-device evidence
  "budget_approval",       // paid benchmarks / Tier-B authorization
  "deploy_approval",       // staging/production writes
  "credential_rotation",   // exposed-credential decisions
  "approval_decision",     // pending A2/A3 gated-action approvals
  "emergency_review",      // emergency stop / security veto review
  "improvement_adoption",  // self-improvement adoption awaiting owner approval
  "policy_decision",       // declassification / retention / hold decisions
  "custom",
];

export const OWNER_ACTION_STATUSES = ["pending", "resolved", "rejected", "superseded"];

export function enqueueOwnerAction(db, { id = newId("owner"), kind, title, detail = {}, evidenceRefs = [], urgency = "normal", now = Date.now(), actor = "system", role = "control-plane" } = {}) {
  if (!OWNER_ACTION_KINDS.includes(kind)) throw v1Error("VALIDATION_ERROR", `unknown owner action kind ${String(kind).slice(0, 40)}`);
  if (!title || typeof title !== "string") throw v1Error("VALIDATION_ERROR", "title required");
  if (!["low", "normal", "high", "critical"].includes(urgency)) throw v1Error("VALIDATION_ERROR", "invalid urgency");
  return tx(db, () => {
    db.prepare(`INSERT INTO ioais_v1_owner_actions(id,kind,title,detail_json,evidence_refs_json,urgency,status,created_at,updated_at,resolved_at,resolution,resolved_by)
      VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)`).run(
      id, kind, redactSafe(title, { maxLen: 300 }), JSON.stringify(detail ?? {}),
      JSON.stringify((evidenceRefs ?? []).map((r) => String(r).slice(0, 200))), urgency, "pending", now, now);
    appendAuditV1(db, { actor, role, action: "owner.enqueue", targetRef: id, decision: "pending", detail: { kind, urgency }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_owner_actions WHERE id=?").get(id);
  });
}

export function listOwnerQueue(db, { status = "pending", kind = null, limit = 200 } = {}) {
  if (status) {
    if (kind) return db.prepare("SELECT * FROM ioais_v1_owner_actions WHERE status=? AND kind=? ORDER BY CASE urgency WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, created_at ASC, id ASC LIMIT ?").all(status, kind, limit);
    return db.prepare("SELECT * FROM ioais_v1_owner_actions WHERE status=? ORDER BY CASE urgency WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, created_at ASC, id ASC LIMIT ?").all(status, limit);
  }
  return db.prepare("SELECT * FROM ioais_v1_owner_actions ORDER BY created_at DESC, id DESC LIMIT ?").all(limit);
}

export function resolveOwnerAction(db, { id, resolution, actor, isOwnerPrincipal, status = "resolved", now = Date.now() }) {
  if (!resolution || typeof resolution !== "string") throw v1Error("VALIDATION_ERROR", "resolution required");
  if (typeof isOwnerPrincipal !== "function") throw v1Error("VALIDATION_ERROR", "owner check required");
  if (!OWNER_ACTION_STATUSES.includes(status) || status === "pending") throw v1Error("VALIDATION_ERROR", "invalid resolution status");
  if (!actor || !isOwnerPrincipal(actor)) throw v1Error("AUTHZ_DENIED", "only an owner principal may resolve queue items");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_owner_actions WHERE id=?").get(id);
    if (!row) throw v1Error("NOT_FOUND", "owner action not found");
    if (row.status !== "pending") throw v1Error("CONFLICT", `queue item already ${row.status}`);
    db.prepare("UPDATE ioais_v1_owner_actions SET status=?, resolved_at=?, resolution=?, resolved_by=?, updated_at=? WHERE id=?")
      .run(status, now, redactSafe(resolution, { maxLen: 500 }), actor, now, id);
    appendAuditV1(db, { actor, role: "owner", action: "owner.resolve", targetRef: id, decision: status, detail: { kind: row.kind, resolution: redactSafe(resolution, { maxLen: 200 }) }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_owner_actions WHERE id=?").get(id);
  });
}

export function supersedeOwnerAction(db, { id, replacesId, actor, isOwnerPrincipal, now = Date.now() }) {
  if (!actor || !isOwnerPrincipal(actor)) throw v1Error("AUTHZ_DENIED", "only an owner principal may supersede");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_owner_actions WHERE id=?").get(id);
    if (!row) throw v1Error("NOT_FOUND", "owner action not found");
    db.prepare("UPDATE ioais_v1_owner_actions SET status='superseded', updated_at=?, resolution=? WHERE id=?")
      .run(now, JSON.stringify({ superseded_by: replacesId ?? null }), id);
    appendAuditV1(db, { actor, role: "owner", action: "owner.supersede", targetRef: id, decision: "superseded", detail: { replacesId: replacesId ?? null }, ts: now });
    return { superseded: true, id };
  });
}

// The wake-up summary: everything awaiting an owner decision, grouped and
// counted. Pure read; audit-chained for tamper evidence.
export function ownerWakeSummary(db, { now = Date.now(), actor = "owner-queue" } = {}) {
  const pending = listOwnerQueue(db, { status: "pending", limit: 500 });
  const byKind = {};
  const byUrgency = { critical: 0, high: 0, normal: 0, low: 0 };
  for (const item of pending) {
    byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
    byUrgency[item.urgency] = (byUrgency[item.urgency] ?? 0) + 1;
  }
  // Pending gated approvals (if the approvals table exists in this store)
  let pendingApprovals = 0;
  try {
    pendingApprovals = Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_approvals WHERE state IN ('requested','pending')").get().c);
  } catch { pendingApprovals = null; }
  // Active emergency stops (if the table exists)
  let activeEmergencyStops = 0;
  try {
    activeEmergencyStops = Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_emergency_stops WHERE active=1").get().c);
  } catch { activeEmergencyStops = null; }
  const summary = {
    generated_at: now,
    pending_total: pending.length,
    pending_by_kind: byKind,
    pending_by_urgency: byUrgency,
    pending_approvals: pendingApprovals,
    active_emergency_stops: activeEmergencyStops,
    items: pending.map((p) => ({ id: p.id, kind: p.kind, title: p.title, urgency: p.urgency, created_at: p.created_at })),
  };
  appendAuditV1(db, { actor, role: "owner", action: "owner.wake_summary", targetRef: "queue", decision: "recorded", detail: { pending: pending.length }, ts: now });
  return summary;
}

export function verifyOwnerQueueIntegrity(db) {
  const problems = [];
  const rows = db.prepare("SELECT * FROM ioais_v1_owner_actions").all();
  for (const r of rows) {
    if (!OWNER_ACTION_KINDS.includes(r.kind)) problems.push({ kind: "invalid_kind", id: r.id });
    if (!OWNER_ACTION_STATUSES.includes(r.status)) problems.push({ kind: "invalid_status", id: r.id });
    if (r.status !== "pending" && !r.resolved_at) problems.push({ kind: "resolved_without_timestamp", id: r.id });
    if (r.status === "pending" && r.resolved_at) problems.push({ kind: "pending_with_resolution", id: r.id });
  }
  return { ok: problems.length === 0, problems, items: rows.length };
}

// --- P1 escalation-packet standard (Batch 1, 2026-12-21) -------------------
// A packet is the standardized unit of "needs the owner": kind + title +
// summary + evidence refs + suggested actions. buildEscalationPacket is pure
// and deterministic (same input → same packet); enqueueEscalationPacket
// persists it through the normal queue path (audit-chained, fail-closed).
export const ESCALATION_PACKET_VERSION = 1;

export function buildEscalationPacket({ kind, title, summary = "", evidenceRefs = [], urgency = "normal", suggestedActions = [], taskRef = null, now = null } = {}) {
  if (!OWNER_ACTION_KINDS.includes(kind)) throw v1Error("VALIDATION_ERROR", `unknown escalation kind ${String(kind).slice(0, 40)}`);
  if (!title || typeof title !== "string") throw v1Error("VALIDATION_ERROR", "escalation title required");
  if (!["low", "normal", "high", "critical"].includes(urgency)) throw v1Error("VALIDATION_ERROR", "invalid urgency");
  const actions = (suggestedActions ?? []).slice(0, 8).map((a) => {
    if (typeof a === "string") return { label: redactSafe(a, { maxLen: 200 }) };
    return { label: redactSafe(String(a?.label ?? ""), { maxLen: 200 }), detail: a?.detail ? redactSafe(String(a.detail), { maxLen: 300 }) : undefined };
  }).filter((a) => a.label);
  return {
    packetVersion: ESCALATION_PACKET_VERSION,
    kind,
    title: redactSafe(title, { maxLen: 300 }),
    summary: summary ? redactSafe(String(summary), { maxLen: 1000 }) : "",
    evidenceRefs: (evidenceRefs ?? []).map((r) => String(r).slice(0, 200)),
    urgency,
    suggestedActions: actions,
    taskRef: taskRef ? String(taskRef).slice(0, 120) : null,
    createdAt: now,
  };
}

export function enqueueEscalationPacket(db, packetInput = {}) {
  const packet = buildEscalationPacket(packetInput);
  const action = enqueueOwnerAction(db, {
    kind: packet.kind,
    title: packet.title,
    detail: {
      packetVersion: packet.packetVersion,
      summary: packet.summary,
      suggestedActions: packet.suggestedActions,
      taskRef: packet.taskRef,
      createdAt: packet.createdAt,
    },
    evidenceRefs: packet.evidenceRefs,
    urgency: packet.urgency,
    now: packetInput.now ?? Date.now(),
    actor: packetInput.actor ?? "system",
    role: packetInput.role ?? "control-plane",
  });
  return { action, packet };
}