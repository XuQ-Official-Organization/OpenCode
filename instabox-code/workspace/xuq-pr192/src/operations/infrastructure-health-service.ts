import type { Env } from "../types";

export type InfrastructureHealthState = "healthy" | "degraded" | "down" | "unknown" | "attention";

export const INFRASTRUCTURE_HEALTH_STATES: ReadonlySet<InfrastructureHealthState> =
  new Set(["healthy", "degraded", "down", "unknown", "attention"]);

export interface InfrastructureHealthOverview {
  resources: Array<Record<string, unknown>>;
  counts: {
    resources_observed: number;
    by_state: Record<InfrastructureHealthState, number>;
    total_observations: number;
  };
}

const emptyStateCounts = (): Record<InfrastructureHealthState, number> =>
  ({ healthy: 0, degraded: 0, down: 0, unknown: 0, attention: 0 });

export async function recordInfrastructureHealthObservation(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { resourceId: string; state: InfrastructureHealthState; details?: Record<string, unknown> }
): Promise<Record<string, unknown>> {
  if (!input.resourceId || input.resourceId.length > 128) throw new Error("infra_health_resource_invalid");
  if (!INFRASTRUCTURE_HEALTH_STATES.has(input.state)) throw new Error("infra_health_state_invalid");
  const details = input.details && typeof input.details === "object" && !Array.isArray(input.details) ? input.details : {};
  const serialized = JSON.stringify(details);
  if (new TextEncoder().encode(serialized).byteLength > 2048) throw new Error("infra_health_details_too_large");
  const resource = await env.DB.prepare("SELECT id FROM resource_inventory WHERE id = ? AND owner_id = ?")
    .bind(input.resourceId, ownerId).first<{ id: string }>();
  if (!resource) throw new Error("infra_health_resource_not_found");
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO infrastructure_health_observations (id, owner_id, resource_id, state, details_json, recorded_by) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, input.resourceId, input.state, serialized, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("infra_health_record_failed");
  return await env.DB.prepare(
    "SELECT id, resource_id, state, details_json, recorded_by, recorded_at FROM infrastructure_health_observations WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function getInfrastructureHealthOverview(
  env: Env,
  ownerId: string
): Promise<InfrastructureHealthOverview> {
  // Newest observation per resource via a grouped self-join, plus global counts.
  const [latest, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT o.resource_id, o.state AS current_state, o.recorded_at, o.details_json, r.display_name, r.resource_type, r.provider_key FROM infrastructure_health_observations o JOIN resource_inventory r ON r.id = o.resource_id AND r.owner_id = o.owner_id WHERE o.owner_id = ? AND o.recorded_at = (SELECT MAX(o2.recorded_at) FROM infrastructure_health_observations o2 WHERE o2.owner_id = o.owner_id AND o2.resource_id = o.resource_id) ORDER BY o.recorded_at DESC, o.resource_id LIMIT 200"
    ).bind(ownerId).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM infrastructure_health_observations WHERE owner_id = ?) AS total_observations"
    ).bind(ownerId).first<{ total_observations: number }>()
  ]);
  const byState = emptyStateCounts();
  const seen = new Set<string>();
  const resources: Array<Record<string, unknown>> = [];
  for (const row of latest.results) {
    const key = String(row.resource_id);
    if (seen.has(key)) continue; // same-timestamp ties: keep one row per resource
    seen.add(key);
    if (INFRASTRUCTURE_HEALTH_STATES.has(row.current_state as InfrastructureHealthState)) {
      byState[row.current_state as InfrastructureHealthState] += 1;
    }
    resources.push(row);
  }
  return {
    resources,
    counts: {
      resources_observed: resources.length,
      by_state: byState,
      total_observations: Number(totals?.total_observations ?? 0)
    }
  };
}

export async function listInfrastructureHealthHistory(
  env: Env,
  ownerId: string,
  resourceId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  if (!resourceId || resourceId.length > 128) return [];
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, resource_id, state, details_json, recorded_by, recorded_at FROM infrastructure_health_observations WHERE owner_id = ? AND resource_id = ? ORDER BY recorded_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, resourceId, bounded).all<Record<string, unknown>>();
  return result.results;
}