import type { Env } from "../types";

export interface RateLimitOverview {
  observations: Array<Record<string, unknown>>;
  totals: { observation_count: number; by_provider: Array<{ provider_key: string; observation_count: number }> };
}

export async function recordProviderRateLimitObservation(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { providerKey: string; connectionId?: string | null | undefined; limitKey: string; limitValue: number; observedPeak?: number | undefined; unit?: string | undefined; rateLimitPeriod: string; notes?: string | undefined }
): Promise<Record<string, unknown>> {
  const providerKey = (input.providerKey ?? "").trim();
  if (providerKey.length < 2 || providerKey.length > 64) throw new Error("rate_limit_provider_invalid");
  const limitKey = (input.limitKey ?? "").trim();
  if (limitKey.length < 1 || limitKey.length > 80) throw new Error("rate_limit_key_invalid");
  const limitValue = Number(input.limitValue);
  if (!Number.isFinite(limitValue) || limitValue <= 0) throw new Error("rate_limit_value_invalid");
  const observedPeak = input.observedPeak === undefined || input.observedPeak === null ? 0 : Number(input.observedPeak);
  if (!Number.isFinite(observedPeak) || observedPeak < 0) throw new Error("rate_limit_peak_invalid");
  const unit = (input.unit ?? "").trim();
  if (unit.length > 40) throw new Error("rate_limit_unit_invalid");
  const rateLimitPeriod = (input.rateLimitPeriod ?? "").trim();
  if (rateLimitPeriod.length < 1 || rateLimitPeriod.length > 20) throw new Error("rate_limit_period_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("rate_limit_notes_invalid");
  let connectionId: string | null = null;
  if (input.connectionId) {
    connectionId = input.connectionId;
    if (connectionId.length > 128) throw new Error("rate_limit_connection_invalid");
    const connection = await env.DB.prepare("SELECT id FROM ai_provider_connections WHERE id = ? AND owner_id = ?")
      .bind(connectionId, ownerId).first<{ id: string }>();
    if (!connection) throw new Error("rate_limit_connection_not_found");
  }
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO provider_rate_limit_observations (id, owner_id, provider_key, connection_id, limit_key, limit_value, observed_peak, unit, rate_limit_period, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, providerKey, connectionId, limitKey, limitValue, observedPeak, unit, rateLimitPeriod, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("rate_limit_record_failed");
  return await env.DB.prepare(
    "SELECT id, provider_key, connection_id, limit_key, limit_value, observed_peak, unit, rate_limit_period, notes, recorded_by, recorded_at FROM provider_rate_limit_observations WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listProviderRateLimits(
  env: Env,
  ownerId: string,
  filters: { providerKey?: string | null; rateLimitPeriod?: string | null; limit?: number } = {}
): Promise<RateLimitOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.providerKey) {
    where.push("provider_key = ?");
    bindings.push(filters.providerKey);
  }
  if (filters.rateLimitPeriod) {
    where.push("rate_limit_period = ?");
    bindings.push(filters.rateLimitPeriod);
  }
  const whereSql = where.join(" AND ");
  const [observations, byProvider] = await Promise.all([
    env.DB.prepare(
      "SELECT id, provider_key, connection_id, limit_key, limit_value, observed_peak, unit, rate_limit_period, notes, recorded_by, recorded_at FROM provider_rate_limit_observations WHERE " +
      whereSql + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT provider_key, COUNT(*) AS observation_count FROM provider_rate_limit_observations WHERE " +
      whereSql + " GROUP BY provider_key ORDER BY provider_key"
    ).bind(...bindings).all<{ provider_key: string; observation_count: number }>()
  ]);
  return {
    observations: observations.results,
    totals: {
      observation_count: observations.results.length,
      by_provider: byProvider.results.map((row) => ({ provider_key: row.provider_key, observation_count: Number(row.observation_count ?? 0) }))
    }
  };
}