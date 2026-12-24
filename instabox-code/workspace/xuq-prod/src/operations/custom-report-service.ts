import type { Env } from "../types";

export type CustomReportStatus = "active" | "paused";

export const CUSTOM_REPORT_STATUSES: ReadonlySet<CustomReportStatus> = new Set(["active", "paused"]);

export interface CustomReportOverview {
  definitions: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<CustomReportStatus, number> };
}

const emptyStatusCounts = (): Record<CustomReportStatus, number> => ({ active: 0, paused: 0 });

export async function createCustomReportDefinition(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { name: string; reportKey: string; description?: string; scheduleHint?: string }
): Promise<Record<string, unknown>> {
  const name = (input.name ?? "").trim();
  const reportKey = (input.reportKey ?? "").trim();
  const description = (input.description ?? "").trim();
  const scheduleHint = (input.scheduleHint ?? "").trim();
  if (name.length < 1 || name.length > 80) throw new Error("custom_report_name_invalid");
  if (reportKey.length < 1 || reportKey.length > 60) throw new Error("custom_report_key_invalid");
  if (description.length > 500) throw new Error("custom_report_description_invalid");
  if (scheduleHint.length > 80) throw new Error("custom_report_schedule_invalid");
  const duplicate = await env.DB.prepare(
    "SELECT id FROM custom_report_definitions WHERE owner_id = ? AND name = ?"
  ).bind(ownerId, name).first<{ id: string }>();
  if (duplicate) throw new Error("custom_report_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO custom_report_definitions (id, owner_id, name, report_key, description, schedule_hint, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)"
    ).bind(id, ownerId, name, reportKey, description, scheduleHint, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO custom_report_events (id, owner_id, definition_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'custom_report.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ name, report_key: reportKey }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("custom_report_create_failed");
  const definition = await env.DB.prepare("SELECT * FROM custom_report_definitions WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!definition) throw new Error("custom_report_create_failed");
  return definition;
}

export async function listCustomReportDefinitions(
  env: Env,
  ownerId: string,
  filters: { status?: CustomReportStatus | null; limit?: number } = {}
): Promise<CustomReportOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && CUSTOM_REPORT_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [definitions, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, name, report_key, description, schedule_hint, status, created_by, updated_by, created_at, updated_at FROM custom_report_definitions WHERE " +
      where.join(" AND ") + " ORDER BY status, name LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM custom_report_definitions WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (CUSTOM_REPORT_STATUSES.has(row.status as CustomReportStatus)) byStatus[row.status as CustomReportStatus] += count;
  }
  return { definitions: definitions.results, counts: { total, by_status: byStatus } };
}

export async function updateCustomReportStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  definitionId: string,
  input: { status: CustomReportStatus }
): Promise<Record<string, unknown> | null> {
  if (!CUSTOM_REPORT_STATUSES.has(input.status)) throw new Error("custom_report_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM custom_report_definitions WHERE id = ? AND owner_id = ?")
    .bind(definitionId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM custom_report_definitions WHERE id = ? AND owner_id = ?")
      .bind(definitionId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE custom_report_definitions SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, definitionId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO custom_report_events (id, owner_id, definition_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'custom_report.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, definitionId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("custom_report_update_conflict");
  return await env.DB.prepare("SELECT * FROM custom_report_definitions WHERE id = ? AND owner_id = ?")
    .bind(definitionId, ownerId).first<Record<string, unknown>>();
}

export async function listCustomReportEvents(
  env: Env,
  ownerId: string,
  definitionId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, definition_id, actor_id, event_type, details_json, created_at FROM custom_report_events WHERE owner_id = ? AND definition_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, definitionId, bounded).all<Record<string, unknown>>();
  return result.results;
}