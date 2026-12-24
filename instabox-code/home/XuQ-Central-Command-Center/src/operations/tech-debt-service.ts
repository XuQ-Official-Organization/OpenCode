import type { Env } from "../types";

export type TechDebtSeverity = "low" | "medium" | "high" | "critical";
export type TechDebtStatus = "open" | "accepted" | "mitigated" | "resolved";

export const TECH_DEBT_SEVERITIES: ReadonlySet<TechDebtSeverity> = new Set(["low", "medium", "high", "critical"]);
export const TECH_DEBT_STATUSES: ReadonlySet<TechDebtStatus> = new Set(["open", "accepted", "mitigated", "resolved"]);

export interface TechDebtItemInput {
  title: string;
  area?: string;
  severity?: TechDebtSeverity;
  description?: string;
  sourceRef?: string;
}

export interface TechDebtOverview {
  items: Array<Record<string, unknown>>;
  counts: {
    total: number;
    by_status: Record<TechDebtStatus, number>;
    by_severity: Record<TechDebtSeverity, number>;
    open_critical: number;
  };
}

const emptyStatusCounts = (): Record<TechDebtStatus, number> => ({ open: 0, accepted: 0, mitigated: 0, resolved: 0 });
const emptySeverityCounts = (): Record<TechDebtSeverity, number> => ({ low: 0, medium: 0, high: 0, critical: 0 });

export async function createTechDebtItem(
  env: Env,
  ownerId: string,
  actorId: string,
  input: TechDebtItemInput
): Promise<Record<string, unknown>> {
  const title = input.title.trim();
  const area = (input.area ?? "").trim();
  const description = (input.description ?? "").trim();
  const sourceRef = (input.sourceRef ?? "").trim();
  const severity = input.severity ?? "medium";
  if (title.length < 1 || title.length > 160) throw new Error("tech_debt_title_invalid");
  if (area.length > 80) throw new Error("tech_debt_area_invalid");
  if (description.length > 4000) throw new Error("tech_debt_description_invalid");
  if (sourceRef.length > 240) throw new Error("tech_debt_source_invalid");
  if (!TECH_DEBT_SEVERITIES.has(severity)) throw new Error("tech_debt_severity_invalid");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO tech_debt_items (id, owner_id, title, area, severity, status, description, source_ref, created_by, updated_by) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)"
    ).bind(id, ownerId, title, area, severity, description, sourceRef, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO tech_debt_events (id, owner_id, item_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'tech_debt.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ title, area, severity }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("tech_debt_create_failed");
  const item = await env.DB.prepare("SELECT * FROM tech_debt_items WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!item) throw new Error("tech_debt_create_failed");
  return item;
}

export async function listTechDebtOverview(
  env: Env,
  ownerId: string,
  filters: { status?: TechDebtStatus | null; severity?: TechDebtSeverity | null; limit?: number } = {}
): Promise<TechDebtOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && TECH_DEBT_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.severity && TECH_DEBT_SEVERITIES.has(filters.severity)) {
    where.push("severity = ?");
    bindings.push(filters.severity);
  }
  const [items, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, title, area, severity, status, description, source_ref, created_by, updated_by, created_at, updated_at FROM tech_debt_items WHERE " +
      where.join(" AND ") + " ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, created_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT status, severity, COUNT(*) AS count FROM tech_debt_items WHERE owner_id = ? GROUP BY status, severity"
    ).bind(ownerId).all<{ status: string; severity: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  const bySeverity = emptySeverityCounts();
  let total = 0;
  let openCritical = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (TECH_DEBT_STATUSES.has(row.status as TechDebtStatus)) byStatus[row.status as TechDebtStatus] += count;
    if (TECH_DEBT_SEVERITIES.has(row.severity as TechDebtSeverity)) bySeverity[row.severity as TechDebtSeverity] += count;
    if (row.severity === "critical" && row.status === "open") openCritical += count;
  }
  return {
    items: items.results,
    counts: { total, by_status: byStatus, by_severity: bySeverity, open_critical: openCritical }
  };
}

export async function updateTechDebtItemStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  itemId: string,
  input: { status: TechDebtStatus; note?: string }
): Promise<Record<string, unknown> | null> {
  const note = (input.note ?? "").trim();
  if (note.length > 500) throw new Error("tech_debt_note_invalid");
  if (!TECH_DEBT_STATUSES.has(input.status)) throw new Error("tech_debt_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM tech_debt_items WHERE id = ? AND owner_id = ?")
    .bind(itemId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) return await env.DB.prepare("SELECT * FROM tech_debt_items WHERE id = ? AND owner_id = ?")
    .bind(itemId, ownerId).first<Record<string, unknown>>();
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE tech_debt_items SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, itemId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO tech_debt_events (id, owner_id, item_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'tech_debt.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, itemId, actorId, JSON.stringify({ from: current.status, to: input.status, note }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("tech_debt_update_conflict");
  return await env.DB.prepare("SELECT * FROM tech_debt_items WHERE id = ? AND owner_id = ?")
    .bind(itemId, ownerId).first<Record<string, unknown>>();
}

export async function listTechDebtEvents(
  env: Env,
  ownerId: string,
  itemId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, item_id, actor_id, event_type, details_json, created_at FROM tech_debt_events WHERE owner_id = ? AND item_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, itemId, bounded).all<Record<string, unknown>>();
  return result.results;
}