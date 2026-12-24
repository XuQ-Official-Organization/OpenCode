import type { Env } from "../types";

export type CapacityState = "ok" | "warning" | "critical" | "unknown";

export const CAPACITY_STATES: ReadonlySet<CapacityState> = new Set(["ok", "warning", "critical", "unknown"]);

// Derived flag threshold: observations at or above this utilization (when a
// total is known) are surfaced as threshold-exceeded. Purely derived from the
// recorded values; the recorded state itself is never rewritten.
export const CAPACITY_THRESHOLD_PERCENT = 90;

export interface CapacityOverview {
  observations: Array<Record<string, unknown>>;
  counts: { metrics_observed: number; by_state: Record<CapacityState, number>; threshold_exceeded: number; total_observations: number };
}

const emptyStateCounts = (): Record<CapacityState, number> => ({ ok: 0, warning: 0, critical: 0, unknown: 0 });

const deriveUtilization = (used: unknown, total: unknown): { utilization_percent: number | null; above_threshold: boolean } => {
  const usedNum = Number(used);
  const totalNum = Number(total);
  if (!Number.isFinite(usedNum) || total === null || total === undefined || !Number.isFinite(totalNum) || totalNum <= 0) {
    return { utilization_percent: null, above_threshold: false };
  }
  const percent = Math.round((usedNum / totalNum) * 1000) / 10;
  return { utilization_percent: percent, above_threshold: percent >= CAPACITY_THRESHOLD_PERCENT };
};

export async function recordInfrastructureCapacityObservation(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { resourceId: string; metricKey: string; usedValue: number; totalValue?: number | null; unit?: string; state?: CapacityState }
): Promise<Record<string, unknown>> {
  if (!input.resourceId || input.resourceId.length > 128) throw new Error("capacity_resource_invalid");
  const metricKey = (input.metricKey ?? "").trim();
  if (metricKey.length < 1 || metricKey.length > 80) throw new Error("capacity_metric_invalid");
  const used = Number(input.usedValue);
  if (!Number.isFinite(used) || used < 0) throw new Error("capacity_used_invalid");
  let total: number | null = null;
  if (input.totalValue !== null && input.totalValue !== undefined) {
    total = Number(input.totalValue);
    if (!Number.isFinite(total) || total <= 0) throw new Error("capacity_total_invalid");
  }
  const unit = (input.unit ?? "").trim();
  if (unit.length > 40) throw new Error("capacity_unit_invalid");
  const state = input.state ?? "unknown";
  if (!CAPACITY_STATES.has(state)) throw new Error("capacity_state_invalid");
  const resource = await env.DB.prepare("SELECT id FROM resource_inventory WHERE id = ? AND owner_id = ?")
    .bind(input.resourceId, ownerId).first<{ id: string }>();
  if (!resource) throw new Error("capacity_resource_not_found");
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO infrastructure_capacity_observations (id, owner_id, resource_id, metric_key, used_value, total_value, unit, state, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, input.resourceId, metricKey, used, total, unit, state, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("capacity_record_failed");
  const row = await env.DB.prepare(
    "SELECT id, resource_id, metric_key, used_value, total_value, unit, state, recorded_by, recorded_at FROM infrastructure_capacity_observations WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>();
  if (!row) throw new Error("capacity_record_failed");
  return { ...row, ...deriveUtilization(row.used_value, row.total_value) };
}

export async function getInfrastructureCapacityOverview(env: Env, ownerId: string): Promise<CapacityOverview> {
  const [latest, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT o.resource_id, o.metric_key, o.used_value, o.total_value, o.unit, o.state, o.recorded_at, r.display_name, r.resource_type FROM infrastructure_capacity_observations o JOIN resource_inventory r ON r.id = o.resource_id AND r.owner_id = o.owner_id WHERE o.owner_id = ? AND o.recorded_at = (SELECT MAX(o2.recorded_at) FROM infrastructure_capacity_observations o2 WHERE o2.owner_id = o.owner_id AND o2.resource_id = o.resource_id AND o2.metric_key = o.metric_key) ORDER BY o.recorded_at DESC, o.resource_id, o.metric_key LIMIT 400"
    ).bind(ownerId).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM infrastructure_capacity_observations WHERE owner_id = ?) AS total_observations"
    ).bind(ownerId).first<{ total_observations: number }>()
  ]);
  const byState = emptyStateCounts();
  const seen = new Set<string>();
  let thresholdExceeded = 0;
  const observations: Array<Record<string, unknown>> = [];
  for (const row of latest.results) {
    const key = String(row.resource_id) + "::" + String(row.metric_key);
    if (seen.has(key)) continue; // same-timestamp ties: keep one row per resource+metric
    seen.add(key);
    const derived = deriveUtilization(row.used_value, row.total_value);
    if (derived.above_threshold) thresholdExceeded += 1;
    if (CAPACITY_STATES.has(row.state as CapacityState)) byState[row.state as CapacityState] += 1;
    observations.push({ ...row, ...derived });
  }
  return {
    observations,
    counts: {
      metrics_observed: observations.length,
      by_state: byState,
      threshold_exceeded: thresholdExceeded,
      total_observations: Number(totals?.total_observations ?? 0)
    }
  };
}

export async function listInfrastructureCapacityHistory(
  env: Env,
  ownerId: string,
  resourceId: string,
  metricKey?: string | null,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  if (!resourceId || resourceId.length > 128) return [];
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?", "resource_id = ?"];
  const bindings: unknown[] = [ownerId, resourceId];
  if (metricKey) {
    where.push("metric_key = ?");
    bindings.push(metricKey);
  }
  const result = await env.DB.prepare(
    "SELECT id, resource_id, metric_key, used_value, total_value, unit, state, recorded_by, recorded_at FROM infrastructure_capacity_observations WHERE " +
    where.join(" AND ") + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
  ).bind(...bindings, bounded).all<Record<string, unknown>>();
  return result.results.map((row) => ({ ...row, ...deriveUtilization(row.used_value, row.total_value) }));
}