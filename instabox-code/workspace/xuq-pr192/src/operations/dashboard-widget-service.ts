import type { Env } from "../types";

export type DashboardWidgetStatus = "active" | "hidden";

export const DASHBOARD_WIDGET_STATUSES: ReadonlySet<DashboardWidgetStatus> = new Set(["active", "hidden"]);

export interface DashboardWidgetOverview {
  widgets: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<DashboardWidgetStatus, number> };
}

const emptyStatusCounts = (): Record<DashboardWidgetStatus, number> => ({ active: 0, hidden: 0 });

export async function createDashboardWidget(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { widgetKey: string; widgetTitle: string; sourceModule: string; position?: number | undefined; configJson?: string | undefined }
): Promise<Record<string, unknown>> {
  const widgetKey = (input.widgetKey ?? "").trim();
  if (widgetKey.length < 1 || widgetKey.length > 60) throw new Error("dashboard_widget_key_invalid");
  const widgetTitle = (input.widgetTitle ?? "").trim();
  if (widgetTitle.length < 1 || widgetTitle.length > 120) throw new Error("dashboard_widget_title_invalid");
  const sourceModule = (input.sourceModule ?? "").trim();
  if (sourceModule.length < 1 || sourceModule.length > 80) throw new Error("dashboard_widget_source_invalid");
  const position = input.position === undefined ? 0 : Number(input.position);
  if (!Number.isSafeInteger(position) || position < 0) throw new Error("dashboard_widget_position_invalid");
  let configJson = "{}";
  const rawConfig = (input.configJson ?? "").trim();
  if (rawConfig.length > 0) {
    if (rawConfig.length > 2000) throw new Error("dashboard_widget_config_invalid");
    try {
      JSON.parse(rawConfig);
    } catch {
      throw new Error("dashboard_widget_config_invalid");
    }
    configJson = rawConfig;
  }
  const duplicate = await env.DB.prepare("SELECT id FROM dashboard_widgets WHERE owner_id = ? AND widget_key = ?")
    .bind(ownerId, widgetKey).first<{ id: string }>();
  if (duplicate) throw new Error("dashboard_widget_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO dashboard_widgets (id, owner_id, widget_key, widget_title, source_module, position, status, config_json, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)"
    ).bind(id, ownerId, widgetKey, widgetTitle, sourceModule, position, configJson, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO dashboard_widget_events (id, owner_id, widget_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'dashboard_widget.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ widget_key: widgetKey, source_module: sourceModule, position }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("dashboard_widget_create_failed");
  const widget = await env.DB.prepare("SELECT * FROM dashboard_widgets WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!widget) throw new Error("dashboard_widget_create_failed");
  return widget;
}

export async function listDashboardWidgets(
  env: Env,
  ownerId: string,
  filters: { status?: DashboardWidgetStatus | null; limit?: number } = {}
): Promise<DashboardWidgetOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && DASHBOARD_WIDGET_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [widgets, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, widget_key, widget_title, source_module, position, status, config_json, created_by, updated_by, created_at, updated_at FROM dashboard_widgets WHERE " +
      where.join(" AND ") + " ORDER BY position, widget_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM dashboard_widgets WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (DASHBOARD_WIDGET_STATUSES.has(row.status as DashboardWidgetStatus)) byStatus[row.status as DashboardWidgetStatus] += count;
  }
  return { widgets: widgets.results, counts: { total, by_status: byStatus } };
}

export async function updateDashboardWidgetStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  widgetId: string,
  input: { status: DashboardWidgetStatus }
): Promise<Record<string, unknown> | null> {
  if (!DASHBOARD_WIDGET_STATUSES.has(input.status)) throw new Error("dashboard_widget_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM dashboard_widgets WHERE id = ? AND owner_id = ?")
    .bind(widgetId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM dashboard_widgets WHERE id = ? AND owner_id = ?")
      .bind(widgetId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE dashboard_widgets SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, widgetId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO dashboard_widget_events (id, owner_id, widget_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'dashboard_widget.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, widgetId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("dashboard_widget_update_conflict");
  return await env.DB.prepare("SELECT * FROM dashboard_widgets WHERE id = ? AND owner_id = ?")
    .bind(widgetId, ownerId).first<Record<string, unknown>>();
}

export async function listDashboardWidgetEvents(
  env: Env,
  ownerId: string,
  widgetId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, widget_id, actor_id, event_type, details_json, created_at FROM dashboard_widget_events WHERE owner_id = ? AND widget_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, widgetId, bounded).all<Record<string, unknown>>();
  return result.results;
}