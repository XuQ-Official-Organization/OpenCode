import type { Env } from "../types";

export interface ResourceUtilizationOverview {
  resources: {
    total: number;
    by_resource_type: Array<{ resource_type: string; count: number }>;
  };
  utilization: Array<Record<string, unknown>>;
  provider_usage: Array<{ provider_key: string; total_value: number; observation_count: number }>;
  generated_at: string;
}

const deriveUtilizationPercent = (used: unknown, total: unknown): number | null => {
  const usedNum = Number(used);
  const totalNum = Number(total);
  if (!Number.isFinite(usedNum) || total === null || total === undefined || !Number.isFinite(totalNum) || totalNum <= 0) {
    return null;
  }
  return Math.round((usedNum / totalNum) * 1000) / 10;
};

// Deterministic, read-only resource utilization analytics aggregated from the
// owner-scoped inventory, capacity and provider-usage registers. Nothing is
// inferred beyond the recorded values; no model inference is performed.
export async function getResourceUtilization(env: Env, ownerId: string): Promise<ResourceUtilizationOverview> {
  const [byType, capacity, providerUsage] = await Promise.all([
    env.DB.prepare(
      "SELECT resource_type, COUNT(*) AS count FROM resource_inventory WHERE owner_id = ? GROUP BY resource_type ORDER BY resource_type"
    ).bind(ownerId).all<{ resource_type: string; count: number }>(),
    env.DB.prepare(
      "SELECT o.resource_id, o.metric_key, o.used_value, o.total_value, o.unit, o.recorded_at, r.display_name, r.resource_type FROM infrastructure_capacity_observations o JOIN resource_inventory r ON r.id = o.resource_id AND r.owner_id = o.owner_id WHERE o.owner_id = ? AND o.recorded_at = (SELECT MAX(o2.recorded_at) FROM infrastructure_capacity_observations o2 WHERE o2.owner_id = o.owner_id AND o2.resource_id = o.resource_id AND o2.metric_key = o.metric_key) ORDER BY o.recorded_at DESC, o.resource_id, o.metric_key LIMIT 400"
    ).bind(ownerId).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT provider_key, SUM(value) AS total_value, COUNT(*) AS observation_count FROM provider_usage_observations WHERE owner_id = ? GROUP BY provider_key ORDER BY provider_key"
    ).bind(ownerId).all<{ provider_key: string; total_value: number; observation_count: number }>()
  ]);
  const seen = new Set<string>();
  const utilization: Array<Record<string, unknown>> = [];
  for (const row of capacity.results) {
    const key = String(row.resource_id) + "::" + String(row.metric_key);
    if (seen.has(key)) continue; // same-timestamp ties: keep one row per resource+metric
    seen.add(key);
    const percent = deriveUtilizationPercent(row.used_value, row.total_value);
    utilization.push({ ...row, utilization_percent: percent, above_threshold: percent !== null && percent >= 90 });
  }
  return {
    resources: {
      total: byType.results.reduce((sum, row) => sum + Number(row.count ?? 0), 0),
      by_resource_type: byType.results.map((row) => ({ resource_type: row.resource_type, count: Number(row.count ?? 0) }))
    },
    utilization,
    provider_usage: providerUsage.results.map((row) => ({ provider_key: row.provider_key, total_value: Number(row.total_value ?? 0), observation_count: Number(row.observation_count ?? 0) })),
    generated_at: new Date().toISOString()
  };
}