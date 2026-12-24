import type { Env } from "../types";

export type ReliabilityObjectiveStatus = "active" | "paused" | "retired";
export type ReliabilityObjectiveMetric = "availability_percent" | "latency_ms" | "error_rate_percent" | "throughput_rps" | "other";
export type ReliabilityObjectiveComparison = "at_least" | "at_most" | "exact";

export const RELIABILITY_OBJECTIVE_STATUSES: ReadonlySet<ReliabilityObjectiveStatus> = new Set(["active", "paused", "retired"]);
export const RELIABILITY_OBJECTIVE_METRICS: ReadonlySet<ReliabilityObjectiveMetric> =
  new Set(["availability_percent", "latency_ms", "error_rate_percent", "throughput_rps", "other"]);
export const RELIABILITY_OBJECTIVE_COMPARISONS: ReadonlySet<ReliabilityObjectiveComparison> = new Set(["at_least", "at_most", "exact"]);

export interface ReliabilityObjectiveOverview {
  objectives: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<ReliabilityObjectiveStatus, number> };
}

const emptyStatusCounts = (): Record<ReliabilityObjectiveStatus, number> => ({ active: 0, paused: 0, retired: 0 });

export async function createReliabilityObjective(
  env: Env,
  ownerId: string,
  actorId: string,
  input: {
    objectiveKey: string;
    title: string;
    targetMetric: ReliabilityObjectiveMetric;
    targetValue: number;
    comparison?: ReliabilityObjectiveComparison;
    unit?: string;
  }
): Promise<Record<string, unknown>> {
  const objectiveKey = (input.objectiveKey ?? "").trim();
  if (objectiveKey.length < 1 || objectiveKey.length > 60) throw new Error("reliability_objective_key_invalid");
  const title = (input.title ?? "").trim();
  if (title.length < 1 || title.length > 120) throw new Error("reliability_objective_title_invalid");
  if (!RELIABILITY_OBJECTIVE_METRICS.has(input.targetMetric)) throw new Error("reliability_objective_metric_invalid");
  const targetValue = Number(input.targetValue);
  if (!Number.isFinite(targetValue)) throw new Error("reliability_objective_value_invalid");
  const comparison = input.comparison ?? "at_least";
  if (!RELIABILITY_OBJECTIVE_COMPARISONS.has(comparison)) throw new Error("reliability_objective_comparison_invalid");
  const unit = (input.unit ?? "").trim();
  if (unit.length > 40) throw new Error("reliability_objective_unit_invalid");
  const duplicate = await env.DB.prepare("SELECT id FROM reliability_objectives WHERE owner_id = ? AND objective_key = ?")
    .bind(ownerId, objectiveKey).first<{ id: string }>();
  if (duplicate) throw new Error("reliability_objective_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO reliability_objectives (id, owner_id, objective_key, title, target_metric, target_value, comparison, unit, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)"
    ).bind(id, ownerId, objectiveKey, title, input.targetMetric, targetValue, comparison, unit, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO reliability_objective_events (id, owner_id, objective_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'reliability_objective.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ objective_key: objectiveKey, target_metric: input.targetMetric, target_value: targetValue }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("reliability_objective_create_failed");
  const objective = await env.DB.prepare("SELECT * FROM reliability_objectives WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!objective) throw new Error("reliability_objective_create_failed");
  return objective;
}

export async function listReliabilityObjectives(
  env: Env,
  ownerId: string,
  filters: { status?: ReliabilityObjectiveStatus | null; limit?: number } = {}
): Promise<ReliabilityObjectiveOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && RELIABILITY_OBJECTIVE_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [objectives, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, objective_key, title, target_metric, target_value, comparison, unit, status, created_by, updated_by, created_at, updated_at FROM reliability_objectives WHERE " +
      where.join(" AND ") + " ORDER BY status, objective_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM reliability_objectives WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (RELIABILITY_OBJECTIVE_STATUSES.has(row.status as ReliabilityObjectiveStatus)) byStatus[row.status as ReliabilityObjectiveStatus] += count;
  }
  return { objectives: objectives.results, counts: { total, by_status: byStatus } };
}

export async function updateReliabilityObjectiveStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  objectiveId: string,
  input: { status: ReliabilityObjectiveStatus }
): Promise<Record<string, unknown> | null> {
  if (!RELIABILITY_OBJECTIVE_STATUSES.has(input.status)) throw new Error("reliability_objective_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM reliability_objectives WHERE id = ? AND owner_id = ?")
    .bind(objectiveId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM reliability_objectives WHERE id = ? AND owner_id = ?")
      .bind(objectiveId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE reliability_objectives SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, objectiveId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO reliability_objective_events (id, owner_id, objective_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'reliability_objective.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, objectiveId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("reliability_objective_update_conflict");
  return await env.DB.prepare("SELECT * FROM reliability_objectives WHERE id = ? AND owner_id = ?")
    .bind(objectiveId, ownerId).first<Record<string, unknown>>();
}

export async function listReliabilityObjectiveEvents(
  env: Env,
  ownerId: string,
  objectiveId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, objective_id, actor_id, event_type, details_json, created_at FROM reliability_objective_events WHERE owner_id = ? AND objective_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, objectiveId, bounded).all<Record<string, unknown>>();
  return result.results;
}