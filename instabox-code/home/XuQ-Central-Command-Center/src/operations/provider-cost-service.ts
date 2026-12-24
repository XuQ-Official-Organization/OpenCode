import type { Env } from "../types";

export interface ProviderCostOverview {
  records: Array<Record<string, unknown>>;
  totals: {
    record_count: number;
    by_currency: Array<{ currency: string; total_amount: number; record_count: number }>;
    by_provider: Array<{ provider_key: string; total_amount: number; record_count: number }>;
    by_category: Array<{ category: string; total_amount: number; record_count: number }>;
  };
}

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export async function recordProviderCost(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { providerKey: string; connectionId?: string | null; costPeriod: string; amount: number; currency?: string; category?: string; notes?: string }
): Promise<Record<string, unknown>> {
  const providerKey = (input.providerKey ?? "").trim();
  if (providerKey.length < 2 || providerKey.length > 64) throw new Error("provider_cost_provider_invalid");
  const costPeriod = (input.costPeriod ?? "").trim();
  if (costPeriod.length < 1 || costPeriod.length > 20) throw new Error("provider_cost_period_invalid");
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("provider_cost_amount_invalid");
  const currency = (input.currency ?? "USD").trim().toUpperCase();
  if (!CURRENCY_PATTERN.test(currency)) throw new Error("provider_cost_currency_invalid");
  const category = (input.category ?? "other").trim() || "other";
  if (category.length > 60) throw new Error("provider_cost_category_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("provider_cost_notes_invalid");
  let connectionId: string | null = null;
  if (input.connectionId) {
    connectionId = input.connectionId;
    if (connectionId.length > 128) throw new Error("provider_cost_connection_invalid");
    const connection = await env.DB.prepare("SELECT id FROM ai_provider_connections WHERE id = ? AND owner_id = ?")
      .bind(connectionId, ownerId).first<{ id: string }>();
    if (!connection) throw new Error("provider_cost_connection_not_found");
  }
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO ai_provider_cost_records (id, owner_id, provider_key, connection_id, cost_period, amount, currency, category, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, providerKey, connectionId, costPeriod, amount, currency, category, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("provider_cost_record_failed");
  return await env.DB.prepare(
    "SELECT id, provider_key, connection_id, cost_period, amount, currency, category, notes, recorded_by, recorded_at FROM ai_provider_cost_records WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listProviderCosts(
  env: Env,
  ownerId: string,
  filters: { providerKey?: string | null; costPeriod?: string | null; currency?: string | null; limit?: number } = {}
): Promise<ProviderCostOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.providerKey) {
    where.push("provider_key = ?");
    bindings.push(filters.providerKey);
  }
  if (filters.costPeriod) {
    where.push("cost_period = ?");
    bindings.push(filters.costPeriod);
  }
  if (filters.currency && CURRENCY_PATTERN.test(filters.currency.toUpperCase())) {
    where.push("currency = ?");
    bindings.push(filters.currency.toUpperCase());
  }
  const whereSql = where.join(" AND ");
  const [records, byCurrency, byProvider, byCategory] = await Promise.all([
    env.DB.prepare(
      "SELECT id, provider_key, connection_id, cost_period, amount, currency, category, notes, recorded_by, recorded_at FROM ai_provider_cost_records WHERE " +
      whereSql + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT currency, SUM(amount) AS total_amount, COUNT(*) AS record_count FROM ai_provider_cost_records WHERE " +
      whereSql + " GROUP BY currency ORDER BY currency"
    ).bind(...bindings).all<{ currency: string; total_amount: number; record_count: number }>(),
    env.DB.prepare(
      "SELECT provider_key, SUM(amount) AS total_amount, COUNT(*) AS record_count FROM ai_provider_cost_records WHERE " +
      whereSql + " GROUP BY provider_key ORDER BY total_amount DESC, provider_key"
    ).bind(...bindings).all<{ provider_key: string; total_amount: number; record_count: number }>(),
    env.DB.prepare(
      "SELECT category, SUM(amount) AS total_amount, COUNT(*) AS record_count FROM ai_provider_cost_records WHERE " +
      whereSql + " GROUP BY category ORDER BY total_amount DESC, category LIMIT 20"
    ).bind(...bindings).all<{ category: string; total_amount: number; record_count: number }>()
  ]);
  return {
    records: records.results,
    totals: {
      record_count: records.results.length,
      by_currency: byCurrency.results.map((row) => ({ currency: row.currency, total_amount: Number(row.total_amount ?? 0), record_count: Number(row.record_count ?? 0) })),
      by_provider: byProvider.results.map((row) => ({ provider_key: row.provider_key, total_amount: Number(row.total_amount ?? 0), record_count: Number(row.record_count ?? 0) })),
      by_category: byCategory.results.map((row) => ({ category: row.category, total_amount: Number(row.total_amount ?? 0), record_count: Number(row.record_count ?? 0) }))
    }
  };
}