import type { Env } from "../types";

export type ApplicationPerformanceMetric = "latency" | "error_rate" | "throughput" | "other";

export const APPLICATION_PERFORMANCE_METRICS: ReadonlySet<ApplicationPerformanceMetric> =
  new Set(["latency", "error_rate", "throughput", "other"]);

export interface ApplicationPerformanceOverview {
  observations: Array<Record<string, unknown>>;
  totals: {
    observation_count: number;
    by_service: Array<{ service_name: string; observation_count: number; average_value: number | null }>;
  };
}

export async function recordApplicationPerformanceObservation(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { serviceName: string; endpoint?: string; metric?: ApplicationPerformanceMetric; value: number; unit?: string; observationPeriod: string; notes?: string }
): Promise<Record<string, unknown>> {
  const serviceName = (input.serviceName ?? "").trim();
  if (serviceName.length < 1 || serviceName.length > 80) throw new Error("app_performance_service_invalid");
  const endpoint = (input.endpoint ?? "").trim();
  if (endpoint.length > 200) throw new Error("app_performance_endpoint_invalid");
  const metric = input.metric ?? "latency";
  if (!APPLICATION_PERFORMANCE_METRICS.has(metric)) throw new Error("app_performance_metric_invalid");
  const value = Number(input.value);
  if (!Number.isFinite(value) || value < 0) throw new Error("app_performance_value_invalid");
  const unit = (input.unit ?? "").trim();
  if (unit.length > 40) throw new Error("app_performance_unit_invalid");
  const observationPeriod = (input.observationPeriod ?? "").trim();
  if (observationPeriod.length < 1 || observationPeriod.length > 20) throw new Error("app_performance_period_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("app_performance_notes_invalid");
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO application_performance_observations (id, owner_id, service_name, endpoint, metric, value, unit, observation_period, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, serviceName, endpoint, metric, value, unit, observationPeriod, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("app_performance_record_failed");
  return await env.DB.prepare(
    "SELECT id, service_name, endpoint, metric, value, unit, observation_period, notes, recorded_by, recorded_at FROM application_performance_observations WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listApplicationPerformance(
  env: Env,
  ownerId: string,
  filters: { serviceName?: string | null; observationPeriod?: string | null; limit?: number } = {}
): Promise<ApplicationPerformanceOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.serviceName) {
    where.push("service_name = ?");
    bindings.push(filters.serviceName);
  }
  if (filters.observationPeriod) {
    where.push("observation_period = ?");
    bindings.push(filters.observationPeriod);
  }
  const whereSql = where.join(" AND ");
  const [observations, byService] = await Promise.all([
    env.DB.prepare(
      "SELECT id, service_name, endpoint, metric, value, unit, observation_period, notes, recorded_by, recorded_at FROM application_performance_observations WHERE " +
      whereSql + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT service_name, COUNT(*) AS observation_count, AVG(value) AS average_value FROM application_performance_observations WHERE " +
      whereSql + " GROUP BY service_name ORDER BY service_name"
    ).bind(...bindings).all<{ service_name: string; observation_count: number; average_value: number | null }>()
  ]);
  return {
    observations: observations.results,
    totals: {
      observation_count: observations.results.length,
      by_service: byService.results.map((row) => ({ service_name: row.service_name, observation_count: Number(row.observation_count ?? 0), average_value: row.average_value === null || row.average_value === undefined ? null : Math.round(Number(row.average_value) * 10) / 10 }))
    }
  };
}