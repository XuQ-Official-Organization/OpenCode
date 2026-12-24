import type { Env } from "../types";

export interface CostRecordOverview {
  records: Array<Record<string, unknown>>;
  totals: {
    record_count: number;
    by_currency: Array<{ currency: string; total_amount: number; record_count: number }>;
    by_category: Array<{ category: string; total_amount: number; record_count: number }>;
    by_resource: Array<{ resource_id: string | null; resource_name: string | null; total_amount: number; record_count: number }>;
  };
}

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export async function recordInfrastructureCost(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { resourceId?: string | null; costPeriod: string; amount: number; currency?: string; category?: string; notes?: string }
): Promise<Record<string, unknown>> {
  const costPeriod = (input.costPeriod ?? "").trim();
  if (costPeriod.length < 1 || costPeriod.length > 20) throw new Error("cost_period_invalid");
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("cost_amount_invalid");
  const currency = (input.currency ?? "USD").trim().toUpperCase();
  if (!CURRENCY_PATTERN.test(currency)) throw new Error("cost_currency_invalid");
  const category = (input.category ?? "other").trim() || "other";
  if (category.length > 60) throw new Error("cost_category_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("cost_notes_invalid");
  let resourceId: string | null = null;
  if (input.resourceId) {
    resourceId = input.resourceId;
    if (resourceId.length > 128) throw new Error("cost_resource_invalid");
    const resource = await env.DB.prepare("SELECT id FROM resource_inventory WHERE id = ? AND owner_id = ?")
      .bind(resourceId, ownerId).first<{ id: string }>();
    if (!resource) throw new Error("cost_resource_not_found");
  }
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO infrastructure_cost_records (id, owner_id, resource_id, cost_period, amount, currency, category, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, resourceId, costPeriod, amount, currency, category, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("cost_record_failed");
  return await env.DB.prepare(
    "SELECT id, resource_id, cost_period, amount, currency, category, notes, recorded_by, recorded_at FROM infrastructure_cost_records WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listInfrastructureCosts(
  env: Env,
  ownerId: string,
  filters: { resourceId?: string | null; costPeriod?: string | null; currency?: string | null; limit?: number } = {}
): Promise<CostRecordOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["c.owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.resourceId) {
    where.push("c.resource_id = ?");
    bindings.push(filters.resourceId);
  }
  if (filters.costPeriod) {
    where.push("c.cost_period = ?");
    bindings.push(filters.costPeriod);
  }
  if (filters.currency && CURRENCY_PATTERN.test(filters.currency.toUpperCase())) {
    where.push("c.currency = ?");
    bindings.push(filters.currency.toUpperCase());
  }
  const whereSql = where.join(" AND ");
  const [records, byCurrency, byCategory, byResource] = await Promise.all([
    env.DB.prepare(
      "SELECT c.id, c.resource_id, c.cost_period, c.amount, c.currency, c.category, c.notes, c.recorded_by, c.recorded_at, r.display_name AS resource_name FROM infrastructure_cost_records c LEFT JOIN resource_inventory r ON r.id = c.resource_id AND r.owner_id = c.owner_id WHERE " +
      whereSql + " ORDER BY c.recorded_at DESC, c.id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT currency, SUM(amount) AS total_amount, COUNT(*) AS record_count FROM infrastructure_cost_records c WHERE " +
      whereSql + " GROUP BY currency ORDER BY currency"
    ).bind(...bindings).all<{ currency: string; total_amount: number; record_count: number }>(),
    env.DB.prepare(
      "SELECT category, SUM(amount) AS total_amount, COUNT(*) AS record_count FROM infrastructure_cost_records c WHERE " +
      whereSql + " GROUP BY category ORDER BY total_amount DESC, category LIMIT 20"
    ).bind(...bindings).all<{ category: string; total_amount: number; record_count: number }>(),
    env.DB.prepare(
      "SELECT c.resource_id, MAX(r.display_name) AS resource_name, SUM(c.amount) AS total_amount, COUNT(*) AS record_count FROM infrastructure_cost_records c LEFT JOIN resource_inventory r ON r.id = c.resource_id AND r.owner_id = c.owner_id WHERE " +
      whereSql + " GROUP BY c.resource_id ORDER BY total_amount DESC, c.resource_id LIMIT 20"
    ).bind(...bindings).all<{ resource_id: string | null; resource_name: string | null; total_amount: number; record_count: number }>()
  ]);
  return {
    records: records.results,
    totals: {
      record_count: records.results.length,
      by_currency: byCurrency.results.map((row) => ({ currency: row.currency, total_amount: Number(row.total_amount ?? 0), record_count: Number(row.record_count ?? 0) })),
      by_category: byCategory.results.map((row) => ({ category: row.category, total_amount: Number(row.total_amount ?? 0), record_count: Number(row.record_count ?? 0) })),
      by_resource: byResource.results.map((row) => ({ resource_id: row.resource_id, resource_name: row.resource_name, total_amount: Number(row.total_amount ?? 0), record_count: Number(row.record_count ?? 0) }))
    }
  };
}