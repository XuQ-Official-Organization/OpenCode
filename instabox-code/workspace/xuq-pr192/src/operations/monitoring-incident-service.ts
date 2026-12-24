import type { Env } from "../types";
import { getMonitoringOverview } from "./monitoring-service";
import { listCorrelatedSecurityEvents } from "./security-event-correlation-service";

export type MonitoringIncidentStatus = "open" | "acknowledged" | "resolved";
export interface MonitoringIncident {
  id: string;
  issue_code: string;
  severity: "info" | "warning" | "critical";
  status: MonitoringIncidentStatus;
  occurrence_count: number;
  summary: string;
  first_seen_at: string;
  last_seen_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  assigned_to_subject?: string | null;
}
const NEXT: Record<MonitoringIncidentStatus, readonly MonitoringIncidentStatus[]> = {
  open: ["acknowledged", "resolved"],
  acknowledged: ["resolved"],
  resolved: []
};
export const canTransitionIncident = (from: MonitoringIncidentStatus, to: MonitoringIncidentStatus): boolean =>
  from === to || NEXT[from].includes(to);

const eventStatement = (
  env: Env, ownerId: string, actorId: string, incidentId: string,
  eventType: string, details: Record<string, unknown>
) => env.DB.prepare(
  "INSERT INTO monitoring_incident_events (id, owner_id, incident_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1 AND EXISTS (SELECT 1 FROM monitoring_incidents WHERE id = ? AND owner_id = ?)"
).bind(crypto.randomUUID(), ownerId, incidentId, actorId, eventType, JSON.stringify(details), incidentId, ownerId);

export async function listMonitoringIncidents(env: Env, ownerId: string): Promise<MonitoringIncident[]> {
  const result = await env.DB.prepare(
    "SELECT id, issue_code, severity, status, occurrence_count, summary, first_seen_at, last_seen_at, acknowledged_at, resolved_at, created_at, updated_at FROM monitoring_incidents WHERE owner_id = ? ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END, last_seen_at DESC LIMIT 100"
  ).bind(ownerId).all<MonitoringIncident>();
  return result.results;
}

export async function evaluateMonitoringIncidents(
  env: Env, ownerId: string, actorId: string
): Promise<{ monitoring: Awaited<ReturnType<typeof getMonitoringOverview>>; incidents: MonitoringIncident[] }> {
  const monitoring = await getMonitoringOverview(env, ownerId);
  const activeCodes = new Set(monitoring.issues.map((issue) => issue.code));
  for (const issue of monitoring.issues) {
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO monitoring_incidents (id, owner_id, issue_code, severity, status, occurrence_count, summary) VALUES (?, ?, ?, ?, 'open', ?, ?) ON CONFLICT(owner_id, issue_code) WHERE status IN ('open','acknowledged') DO UPDATE SET severity = excluded.severity, occurrence_count = excluded.occurrence_count, summary = excluded.summary, last_seen_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP"
      ).bind(id, ownerId, issue.code, issue.severity, issue.count, issue.summary),
      env.DB.prepare(
        "INSERT INTO monitoring_incident_events (id, owner_id, incident_id, actor_id, event_type, details_json) SELECT ?, ?, id, ?, 'monitoring.incident.observed', ? FROM monitoring_incidents WHERE owner_id = ? AND issue_code = ? AND status IN ('open','acknowledged')"
      ).bind(crypto.randomUUID(), ownerId, actorId, JSON.stringify({ severity: issue.severity, count: issue.count }), ownerId, issue.code)
    ]);
  }
  const active = await env.DB.prepare(
    "SELECT id, issue_code FROM monitoring_incidents WHERE owner_id = ? AND status IN ('open','acknowledged')"
  ).bind(ownerId).all<{ id: string; issue_code: string }>();
  for (const incident of active.results) {
    if (activeCodes.has(incident.issue_code)) continue;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE monitoring_incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status IN ('open','acknowledged')"
      ).bind(incident.id, ownerId),
      eventStatement(env, ownerId, actorId, incident.id, "monitoring.incident.auto_resolved", { reason: "The latest health evaluation no longer reports this signal." })
    ]);
  }
  return { monitoring, incidents: await listMonitoringIncidents(env, ownerId) };
}

export async function updateMonitoringIncident(
  env: Env, ownerId: string, actorId: string, incidentId: string, status: MonitoringIncidentStatus
): Promise<MonitoringIncident | null> {
  if (!["open", "acknowledged", "resolved"].includes(status)) throw new Error("monitoring_incident_status_invalid");
  const current = await env.DB.prepare(
    "SELECT * FROM monitoring_incidents WHERE id = ? AND owner_id = ?"
  ).bind(incidentId, ownerId).first<MonitoringIncident>();
  if (!current) return null;
  if (!canTransitionIncident(current.status, status)) throw new Error("monitoring_incident_transition_invalid");
  if (status !== current.status) {
    const result = await env.DB.batch([
      env.DB.prepare(
        "UPDATE monitoring_incidents SET status = ?, acknowledged_at = CASE WHEN ? = 'acknowledged' THEN CURRENT_TIMESTAMP ELSE acknowledged_at END, resolved_at = CASE WHEN ? = 'resolved' THEN CURRENT_TIMESTAMP ELSE resolved_at END, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
      ).bind(status, status, status, incidentId, ownerId, current.status),
      eventStatement(env, ownerId, actorId, incidentId, "monitoring.incident.status.changed", { from: current.status, to: status })
    ]);
    if ((result[0]?.meta?.changes ?? 0) !== 1) throw new Error("monitoring_incident_status_conflict");
  }
  return await env.DB.prepare(
    "SELECT * FROM monitoring_incidents WHERE id = ? AND owner_id = ?"
  ).bind(incidentId, ownerId).first<MonitoringIncident>();
}

export async function listMonitoringIncidentEvents(
  env: Env, ownerId: string, incidentId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, incident_id, actor_id, event_type, details_json, created_at FROM monitoring_incident_events WHERE owner_id = ? AND incident_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(ownerId, incidentId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { ...row, details };
  });
}


export async function listSecurityIncidents(env: Env, ownerId: string): Promise<MonitoringIncident[]> {
  const result = await env.DB.prepare(
    "SELECT id, issue_code, severity, status, occurrence_count, summary, first_seen_at, last_seen_at, acknowledged_at, resolved_at, created_at, updated_at, assigned_to_subject FROM monitoring_incidents WHERE owner_id = ? AND issue_code LIKE 'security:%' ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END, last_seen_at DESC LIMIT 100"
  ).bind(ownerId).all<MonitoringIncident>();
  return result.results;
}

export async function createSecurityIncidentFromCorrelatedEvent(
  env: Env,
  ownerId: string,
  actorId: string,
  input: {
    action: string;
    target_type: string;
    target_id: string | null;
    provider_key: string | null;
    result: "failed" | "denied";
    window_hours: number;
    minimum_events: number;
  }
): Promise<MonitoringIncident> {
  if (!Number.isSafeInteger(input.window_hours) || input.window_hours < 1 || input.window_hours > 168 ||
      !Number.isSafeInteger(input.minimum_events) || input.minimum_events < 2 || input.minimum_events > 20) {
    throw new Error("security_incident_correlation_bounds_invalid");
  }
  const correlated = await listCorrelatedSecurityEvents(env, ownerId, input.window_hours, input.minimum_events);
  const match = correlated.find((event) =>
    event.action === input.action &&
    event.target_type === input.target_type &&
    event.target_id === input.target_id &&
    event.provider_key === input.provider_key &&
    event.result === input.result
  );
  if (!match) throw new Error("security_incident_source_not_correlated");

  const digestInput = [ownerId, match.action, match.target_type, match.target_id ?? "", match.provider_key ?? "", match.result].join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digestInput));
  const issueCode = "security:" + Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 64);
  const severity = match.event_count >= 10 ? "critical" : "warning";
  const summary = ("Repeated " + match.result + " audit event: " + match.action + " (" + match.event_count + " events)").slice(0, 500);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO monitoring_incidents (id, owner_id, issue_code, severity, status, occurrence_count, summary, first_seen_at, last_seen_at) " +
      "VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?) " +
      "ON CONFLICT(owner_id, issue_code) WHERE status IN ('open','acknowledged') DO UPDATE SET " +
      "severity = excluded.severity, occurrence_count = excluded.occurrence_count, summary = excluded.summary, " +
      "last_seen_at = excluded.last_seen_at, updated_at = CURRENT_TIMESTAMP"
    ).bind(
      crypto.randomUUID(), ownerId, issueCode, severity, match.event_count, summary,
      match.first_seen_at, match.last_seen_at
    ),
    env.DB.prepare(
      "INSERT INTO monitoring_incident_events (id, owner_id, incident_id, actor_id, event_type, details_json) " +
      "SELECT ?, ?, id, ?, 'security.incident.correlated', ? FROM monitoring_incidents WHERE owner_id = ? AND issue_code = ? AND status IN ('open','acknowledged')"
    ).bind(crypto.randomUUID(), ownerId, actorId, JSON.stringify({
      action: match.action, target_type: match.target_type, target_id: match.target_id,
      provider_key: match.provider_key, result: match.result, event_count: match.event_count,
      actor_count: match.actor_count, window_hours: input.window_hours,
      minimum_events: input.minimum_events, first_seen_at: match.first_seen_at,
      last_seen_at: match.last_seen_at
    }), ownerId, issueCode)
  ]);
  const incident = await env.DB.prepare(
    "SELECT id, issue_code, severity, status, occurrence_count, summary, first_seen_at, last_seen_at, acknowledged_at, resolved_at, created_at, updated_at FROM monitoring_incidents WHERE owner_id = ? AND issue_code = ? AND status IN ('open','acknowledged')"
  ).bind(ownerId, issueCode).first<MonitoringIncident>();
  if (!incident) throw new Error("security_incident_create_failed");
  return incident;
}


export async function assignSecurityIncident(
  env: Env,
  ownerId: string,
  actorId: string,
  incidentId: string,
  assigneeSubject: string | null
): Promise<MonitoringIncident | null> {
  const current = await env.DB.prepare(
    "SELECT id, status, assigned_to_subject FROM monitoring_incidents WHERE id = ? AND owner_id = ? AND issue_code LIKE 'security:%'"
  ).bind(incidentId, ownerId).first<{ id: string; status: string; assigned_to_subject: string | null }>();
  if (!current) return null;
  if (current.status === "resolved" && current.assigned_to_subject !== assigneeSubject) {
    throw new Error("security_incident_assignment_closed");
  }
  if (assigneeSubject) {
    const membership = await env.DB.prepare(
      "SELECT m.subject_id FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id AND o.status = 'active' WHERE m.organization_id = ? AND m.subject_id = ? AND m.status = 'active'"
    ).bind(ownerId, assigneeSubject).first<{ subject_id: string }>();
    if (!membership) throw new Error("security_incident_assignee_not_active");
  }
  if (current.assigned_to_subject !== assigneeSubject) {
    const result = await env.DB.batch([
      env.DB.prepare(
        "UPDATE monitoring_incidents SET assigned_to_subject = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND issue_code LIKE 'security:%' AND status IN ('open','acknowledged')"
      ).bind(assigneeSubject, incidentId, ownerId),
      env.DB.prepare(
        "INSERT INTO monitoring_incident_events (id, owner_id, incident_id, actor_id, event_type, details_json) " +
        "SELECT ?, ?, id, ?, 'security.incident.assigned', ? FROM monitoring_incidents WHERE id = ? AND owner_id = ? AND issue_code LIKE 'security:%' AND changes() = 1"
      ).bind(crypto.randomUUID(), ownerId, actorId, JSON.stringify({
        from: current.assigned_to_subject, to: assigneeSubject
      }), incidentId, ownerId)
    ]);
    if (Number(result[0]?.meta?.changes ?? 0) !== 1) throw new Error("security_incident_assignment_conflict");
  }
  return await env.DB.prepare(
    "SELECT id, issue_code, severity, status, occurrence_count, summary, first_seen_at, last_seen_at, acknowledged_at, resolved_at, created_at, updated_at, assigned_to_subject FROM monitoring_incidents WHERE id = ? AND owner_id = ? AND issue_code LIKE 'security:%'"
  ).bind(incidentId, ownerId).first<MonitoringIncident>();
}

export async function addSecurityIncidentNote(
  env: Env,
  ownerId: string,
  actorId: string,
  incidentId: string,
  note: string
): Promise<Record<string, unknown> | null> {
  const cleanNote = note.trim();
  if (!cleanNote || cleanNote.length > 2000) throw new Error("security_incident_note_invalid");
  const result = await env.DB.prepare(
    "INSERT INTO monitoring_incident_events (id, owner_id, incident_id, actor_id, event_type, details_json) " +
    "SELECT ?, ?, id, ?, 'security.incident.note.added', ? FROM monitoring_incidents " +
    "WHERE id = ? AND owner_id = ? AND issue_code LIKE 'security:%'"
  ).bind(crypto.randomUUID(), ownerId, actorId, JSON.stringify({ note: cleanNote }), incidentId, ownerId).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return null;
  const events = await listMonitoringIncidentEvents(env, ownerId, incidentId);
  return events[0] ?? null;
}
