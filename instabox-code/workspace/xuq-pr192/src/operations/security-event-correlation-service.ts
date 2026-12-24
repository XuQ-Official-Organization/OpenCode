import type { Env } from "../types";

export interface CorrelatedSecurityEvent {
  action: string;
  target_type: string;
  target_id: string | null;
  provider_key: string | null;
  result: "failed" | "denied";
  event_count: number;
  actor_count: number;
  first_seen_at: string;
  last_seen_at: string;
}

export async function listCorrelatedSecurityEvents(
  env: Env,
  ownerId: string,
  windowHours = 24,
  minimumEvents = 3
): Promise<CorrelatedSecurityEvent[]> {
  const hours = Math.min(Math.max(Math.trunc(windowHours), 1), 168);
  const threshold = Math.min(Math.max(Math.trunc(minimumEvents), 2), 20);
  const result = await env.DB.prepare(
    "SELECT action, target_type, target_id, provider_key, result, COUNT(*) AS event_count, " +
    "COUNT(DISTINCT actor_id) AS actor_count, MIN(created_at) AS first_seen_at, MAX(created_at) AS last_seen_at " +
    "FROM audit_events WHERE owner_id = ? AND result IN ('failed','denied') " +
    "AND created_at >= datetime('now', ?) " +
    "GROUP BY action, target_type, target_id, provider_key, result " +
    "HAVING COUNT(*) >= ? ORDER BY event_count DESC, last_seen_at DESC LIMIT 50"
  ).bind(ownerId, "-" + hours + " hours", threshold).all<CorrelatedSecurityEvent>();
  return result.results;
}
