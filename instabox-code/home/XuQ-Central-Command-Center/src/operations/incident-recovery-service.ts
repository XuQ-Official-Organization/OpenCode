import type { Env } from "../types";

export type IncidentRecoveryPhase = "assessment" | "stabilization" | "recovery" | "validation" | "closed";

export const INCIDENT_RECOVERY_PHASES: ReadonlySet<IncidentRecoveryPhase> =
  new Set(["assessment", "stabilization", "recovery", "validation", "closed"]);

export interface IncidentRecoveryOverview {
  records: Array<Record<string, unknown>>;
  counts: { total: number; by_phase: Record<IncidentRecoveryPhase, number> };
}

const emptyPhaseCounts = (): Record<IncidentRecoveryPhase, number> => ({ assessment: 0, stabilization: 0, recovery: 0, validation: 0, closed: 0 });

export async function createIncidentRecoveryRecord(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { incidentRef: string; coordinationTitle: string; assignedTo?: string; notes?: string }
): Promise<Record<string, unknown>> {
  const incidentRef = (input.incidentRef ?? "").trim();
  if (incidentRef.length < 1 || incidentRef.length > 120) throw new Error("incident_recovery_ref_invalid");
  const coordinationTitle = (input.coordinationTitle ?? "").trim();
  if (coordinationTitle.length < 1 || coordinationTitle.length > 160) throw new Error("incident_recovery_title_invalid");
  const assignedTo = (input.assignedTo ?? "").trim();
  if (assignedTo.length > 120) throw new Error("incident_recovery_assignee_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 1000) throw new Error("incident_recovery_notes_invalid");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO incident_recovery_coordination (id, owner_id, incident_ref, coordination_title, recovery_phase, assigned_to, notes, created_by, updated_by) VALUES (?, ?, ?, ?, 'assessment', ?, ?, ?, ?)"
    ).bind(id, ownerId, incidentRef, coordinationTitle, assignedTo, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO incident_recovery_coordination_events (id, owner_id, coordination_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'incident_recovery.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ incident_ref: incidentRef, coordination_title: coordinationTitle }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("incident_recovery_create_failed");
  const record = await env.DB.prepare("SELECT * FROM incident_recovery_coordination WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!record) throw new Error("incident_recovery_create_failed");
  return record;
}

export async function listIncidentRecoveryRecords(
  env: Env,
  ownerId: string,
  filters: { phase?: IncidentRecoveryPhase | null; incidentRef?: string | null; limit?: number } = {}
): Promise<IncidentRecoveryOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.phase && INCIDENT_RECOVERY_PHASES.has(filters.phase)) {
    where.push("recovery_phase = ?");
    bindings.push(filters.phase);
  }
  if (filters.incidentRef) {
    where.push("incident_ref = ?");
    bindings.push(filters.incidentRef);
  }
  const [records, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, incident_ref, coordination_title, recovery_phase, assigned_to, notes, created_by, updated_by, created_at, updated_at FROM incident_recovery_coordination WHERE " +
      where.join(" AND ") + " ORDER BY recovery_phase, created_at DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT recovery_phase, COUNT(*) AS count FROM incident_recovery_coordination WHERE owner_id = ? GROUP BY recovery_phase")
      .bind(ownerId).all<{ recovery_phase: string; count: number }>()
  ]);
  const byPhase = emptyPhaseCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (INCIDENT_RECOVERY_PHASES.has(row.recovery_phase as IncidentRecoveryPhase)) byPhase[row.recovery_phase as IncidentRecoveryPhase] += count;
  }
  return { records: records.results, counts: { total, by_phase: byPhase } };
}

export async function updateIncidentRecoveryPhase(
  env: Env,
  ownerId: string,
  actorId: string,
  coordinationId: string,
  input: { phase: IncidentRecoveryPhase }
): Promise<Record<string, unknown> | null> {
  if (!INCIDENT_RECOVERY_PHASES.has(input.phase)) throw new Error("incident_recovery_phase_invalid");
  const current = await env.DB.prepare("SELECT id, recovery_phase FROM incident_recovery_coordination WHERE id = ? AND owner_id = ?")
    .bind(coordinationId, ownerId).first<{ id: string; recovery_phase: string }>();
  if (!current) return null;
  if (current.recovery_phase === input.phase) {
    return await env.DB.prepare("SELECT * FROM incident_recovery_coordination WHERE id = ? AND owner_id = ?")
      .bind(coordinationId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the phase write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE incident_recovery_coordination SET recovery_phase = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND recovery_phase = ?"
  ).bind(input.phase, actorId, coordinationId, ownerId, current.recovery_phase);
  const event = env.DB.prepare(
    "INSERT INTO incident_recovery_coordination_events (id, owner_id, coordination_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'incident_recovery.phase_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, coordinationId, actorId, JSON.stringify({ from: current.recovery_phase, to: input.phase }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("incident_recovery_update_conflict");
  return await env.DB.prepare("SELECT * FROM incident_recovery_coordination WHERE id = ? AND owner_id = ?")
    .bind(coordinationId, ownerId).first<Record<string, unknown>>();
}

export async function listIncidentRecoveryEvents(
  env: Env,
  ownerId: string,
  coordinationId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, coordination_id, actor_id, event_type, details_json, created_at FROM incident_recovery_coordination_events WHERE owner_id = ? AND coordination_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, coordinationId, bounded).all<Record<string, unknown>>();
  return result.results;
}