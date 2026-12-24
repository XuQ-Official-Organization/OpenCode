import type { Env } from "../types";

export interface UsageObservationOverview {
  observations: Array<Record<string, unknown>>;
  totals: {
    observation_count: number;
    by_provider: Array<{ provider_key: string; total_value: number; observation_count: number }>;
    by_metric: Array<{ metric_key: string; unit: string; total_value: number; observation_count: number }>;
  };
}

export async function recordProviderUsageObservation(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { providerKey: string; connectionId?: string | null; metricKey: string; value: number; unit?: string; usagePeriod: string; notes?: string }
): Promise<Record<string, unknown>> {
  const providerKey = (input.providerKey ?? "").trim();
  if (providerKey.length < 2 || providerKey.length > 64) throw new Error("usage_provider_invalid");
  const metricKey = (input.metricKey ?? "").trim();
  if (metricKey.length < 1 || metricKey.length > 80) throw new Error("usage_metric_invalid");
  const value = Number(input.value);
  if (!Number.isFinite(value) || value < 0) throw new Error("usage_value_invalid");
  const unit = (input.unit ?? "").trim();
  if (unit.length > 40) throw new Error("usage_unit_invalid");
  const usagePeriod = (input.usagePeriod ?? "").trim();
  if (usagePeriod.length < 1 || usagePeriod.length > 20) throw new Error("usage_period_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("usage_notes_invalid");
  let connectionId: string | null = null;
  if (input.connectionId) {
    connectionId = input.connectionId;
    if (connectionId.length > 128) throw new Error("usage_connection_invalid");
    const connection = await env.DB.prepare("SELECT id FROM ai_provider_connections WHERE id = ? AND owner_id = ?")
      .bind(connectionId, ownerId).first<{ id: string }>();
    if (!connection) throw new Error("usage_connection_not_found");
  }
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO provider_usage_observations (id, owner_id, provider_key, connection_id, metric_key, value, unit, usage_period, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, providerKey, connectionId, metricKey, value, unit, usagePeriod, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("usage_record_failed");
  return await env.DB.prepare(
    "SELECT id, provider_key, connection_id, metric_key, value, unit, usage_period, notes, recorded_by, recorded_at FROM provider_usage_observations WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listProviderUsage(
  env: Env,
  ownerId: string,
  filters: { providerKey?: string | null; metricKey?: string | null; usagePeriod?: string | null; limit?: number } = {}
): Promise<UsageObservationOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.providerKey) {
    where.push("provider_key = ?");
    bindings.push(filters.providerKey);
  }
  if (filters.metricKey) {
    where.push("metric_key = ?");
    bindings.push(filters.metricKey);
  }
  if (filters.usagePeriod) {
    where.push("usage_period = ?");
    bindings.push(filters.usagePeriod);
  }
  const whereSql = where.join(" AND ");
  const [observations, byProvider, byMetric] = await Promise.all([
    env.DB.prepare(
      "SELECT id, provider_key, connection_id, metric_key, value, unit, usage_period, notes, recorded_by, recorded_at FROM provider_usage_observations WHERE " +
      whereSql + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT provider_key, SUM(value) AS total_value, COUNT(*) AS observation_count FROM provider_usage_observations WHERE " +
      whereSql + " GROUP BY provider_key ORDER BY provider_key"
    ).bind(...bindings).all<{ provider_key: string; total_value: number; observation_count: number }>(),
    env.DB.prepare(
      "SELECT metric_key, unit, SUM(value) AS total_value, COUNT(*) AS observation_count FROM provider_usage_observations WHERE " +
      whereSql + " GROUP BY metric_key, unit ORDER BY total_value DESC, metric_key LIMIT 20"
    ).bind(...bindings).all<{ metric_key: string; unit: string; total_value: number; observation_count: number }>()
  ]);
  return {
    observations: observations.results,
    totals: {
      observation_count: observations.results.length,
      by_provider: byProvider.results.map((row) => ({ provider_key: row.provider_key, total_value: Number(row.total_value ?? 0), observation_count: Number(row.observation_count ?? 0) })),
      by_metric: byMetric.results.map((row) => ({ metric_key: row.metric_key, unit: row.unit, total_value: Number(row.total_value ?? 0), observation_count: Number(row.observation_count ?? 0) }))
    }
  };
}