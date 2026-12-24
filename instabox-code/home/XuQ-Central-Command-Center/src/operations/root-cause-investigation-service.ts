import type { Env } from "../types";

export type RootCauseStatus = "investigating" | "identified" | "mitigated" | "closed";

export const ROOT_CAUSE_STATUSES: ReadonlySet<RootCauseStatus> =
  new Set(["investigating", "identified", "mitigated", "closed"]);

export interface RootCauseOverview {
  cases: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<RootCauseStatus, number> };
}

const emptyStatusCounts = (): Record<RootCauseStatus, number> => ({ investigating: 0, identified: 0, mitigated: 0, closed: 0 });

export async function createRootCauseCase(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { title: string; summary?: string; errorId?: string | null; correctiveAction?: string }
): Promise<Record<string, unknown>> {
  const title = (input.title ?? "").trim();
  if (title.length < 1 || title.length > 120) throw new Error("root_cause_title_invalid");
  const summary = (input.summary ?? "").trim();
  if (summary.length > 1000) throw new Error("root_cause_summary_invalid");
  const correctiveAction = (input.correctiveAction ?? "").trim();
  if (correctiveAction.length > 1000) throw new Error("root_cause_corrective_invalid");
  const errorId = (input.errorId ?? "").trim() || null;
  if (errorId !== null) {
    const error = await env.DB.prepare("SELECT id FROM error_tracking_records WHERE id = ? AND owner_id = ?")
      .bind(errorId, ownerId).first<{ id: string }>();
    if (!error) throw new Error("root_cause_error_not_found");
  }
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO root_cause_investigation_cases (id, owner_id, title, summary, error_id, investigation_status, corrective_action, created_by, updated_by) VALUES (?, ?, ?, ?, ?, 'investigating', ?, ?, ?)"
    ).bind(id, ownerId, title, summary, errorId, correctiveAction, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO root_cause_investigation_events (id, owner_id, case_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'root_cause.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ title }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("root_cause_create_failed");
  const investigation = await env.DB.prepare("SELECT * FROM root_cause_investigation_cases WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!investigation) throw new Error("root_cause_create_failed");
  return investigation;
}

export async function listRootCauseCases(
  env: Env,
  ownerId: string,
  filters: { status?: RootCauseStatus | null; limit?: number } = {}
): Promise<RootCauseOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["c.owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && ROOT_CAUSE_STATUSES.has(filters.status)) {
    where.push("c.investigation_status = ?");
    bindings.push(filters.status);
  }
  const [cases, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT c.id, c.title, c.summary, c.error_id, c.investigation_status, c.corrective_action, c.created_by, c.updated_by, c.created_at, c.updated_at, e.error_type AS linked_error_type FROM root_cause_investigation_cases c LEFT JOIN error_tracking_records e ON e.id = c.error_id AND e.owner_id = c.owner_id WHERE " +
      where.join(" AND ") + " ORDER BY c.investigation_status, c.created_at DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT investigation_status, COUNT(*) AS count FROM root_cause_investigation_cases WHERE owner_id = ? GROUP BY investigation_status")
      .bind(ownerId).all<{ investigation_status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (ROOT_CAUSE_STATUSES.has(row.investigation_status as RootCauseStatus)) byStatus[row.investigation_status as RootCauseStatus] += count;
  }
  return { cases: cases.results, counts: { total, by_status: byStatus } };
}

export async function updateRootCauseStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  caseId: string,
  input: { status: RootCauseStatus; correctiveAction?: string }
): Promise<Record<string, unknown> | null> {
  if (!ROOT_CAUSE_STATUSES.has(input.status)) throw new Error("root_cause_status_invalid");
  const correctiveAction = (input.correctiveAction ?? "").trim();
  if (correctiveAction.length > 1000) throw new Error("root_cause_corrective_invalid");
  const current = await env.DB.prepare("SELECT id, investigation_status FROM root_cause_investigation_cases WHERE id = ? AND owner_id = ?")
    .bind(caseId, ownerId).first<{ id: string; investigation_status: string }>();
  if (!current) return null;
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE root_cause_investigation_cases SET investigation_status = ?, corrective_action = CASE WHEN ? = '' THEN corrective_action ELSE ? END, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND investigation_status = ?"
  ).bind(input.status, correctiveAction, correctiveAction, actorId, caseId, ownerId, current.investigation_status);
  const event = env.DB.prepare(
    "INSERT INTO root_cause_investigation_events (id, owner_id, case_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'root_cause.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, caseId, actorId, JSON.stringify({ from: current.investigation_status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("root_cause_update_conflict");
  return await env.DB.prepare("SELECT * FROM root_cause_investigation_cases WHERE id = ? AND owner_id = ?")
    .bind(caseId, ownerId).first<Record<string, unknown>>();
}

export async function listRootCauseEvents(
  env: Env,
  ownerId: string,
  caseId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, case_id, actor_id, event_type, details_json, created_at FROM root_cause_investigation_events WHERE owner_id = ? AND case_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, caseId, bounded).all<Record<string, unknown>>();
  return result.results;
}