import type { Env } from "../types";

export type InfrastructureWatchStatus = "active" | "paused";
export type InfrastructureWatchSeverity = "normal" | "elevated" | "critical";

export const INFRASTRUCTURE_WATCH_STATUSES: ReadonlySet<InfrastructureWatchStatus> = new Set(["active", "paused"]);
export const INFRASTRUCTURE_WATCH_SEVERITIES: ReadonlySet<InfrastructureWatchSeverity> =
  new Set(["normal", "elevated", "critical"]);

export interface InfrastructureWatchOverview {
  entries: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<InfrastructureWatchStatus, number> };
}

const emptyStatusCounts = (): Record<InfrastructureWatchStatus, number> => ({ active: 0, paused: 0 });

export async function createInfrastructureWatch(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { watchLabel: string; resourceId?: string | null; watchReason?: string; expectedSeverity?: InfrastructureWatchSeverity }
): Promise<Record<string, unknown>> {
  const watchLabel = (input.watchLabel ?? "").trim();
  if (watchLabel.length < 1 || watchLabel.length > 80) throw new Error("infrastructure_watch_label_invalid");
  const watchReason = (input.watchReason ?? "").trim();
  if (watchReason.length > 500) throw new Error("infrastructure_watch_reason_invalid");
  const expectedSeverity = input.expectedSeverity ?? "normal";
  if (!INFRASTRUCTURE_WATCH_SEVERITIES.has(expectedSeverity)) throw new Error("infrastructure_watch_severity_invalid");
  const resourceId = (input.resourceId ?? "").trim() || null;
  if (resourceId !== null) {
    const resource = await env.DB.prepare("SELECT id FROM resource_inventory WHERE id = ? AND owner_id = ?")
      .bind(resourceId, ownerId).first<{ id: string }>();
    if (!resource) throw new Error("infrastructure_watch_resource_not_found");
  }
  const duplicate = await env.DB.prepare("SELECT id FROM infrastructure_watch_entries WHERE owner_id = ? AND watch_label = ?")
    .bind(ownerId, watchLabel).first<{ id: string }>();
  if (duplicate) throw new Error("infrastructure_watch_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO infrastructure_watch_entries (id, owner_id, watch_label, resource_id, watch_reason, expected_severity, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)"
    ).bind(id, ownerId, watchLabel, resourceId, watchReason, expectedSeverity, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO infrastructure_watch_events (id, owner_id, watch_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'infrastructure_watch.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ watch_label: watchLabel, expected_severity: expectedSeverity }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("infrastructure_watch_create_failed");
  const entry = await env.DB.prepare("SELECT * FROM infrastructure_watch_entries WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!entry) throw new Error("infrastructure_watch_create_failed");
  return entry;
}

export async function listInfrastructureWatches(
  env: Env,
  ownerId: string,
  filters: { status?: InfrastructureWatchStatus | null; limit?: number } = {}
): Promise<InfrastructureWatchOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["w.owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && INFRASTRUCTURE_WATCH_STATUSES.has(filters.status)) {
    where.push("w.status = ?");
    bindings.push(filters.status);
  }
  const [entries, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT w.id, w.watch_label, w.resource_id, w.watch_reason, w.expected_severity, w.status, w.created_by, w.updated_by, w.created_at, w.updated_at, r.display_name AS resource_name FROM infrastructure_watch_entries w LEFT JOIN resource_inventory r ON r.id = w.resource_id AND r.owner_id = w.owner_id WHERE " +
      where.join(" AND ") + " ORDER BY w.status, w.watch_label LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM infrastructure_watch_entries WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (INFRASTRUCTURE_WATCH_STATUSES.has(row.status as InfrastructureWatchStatus)) byStatus[row.status as InfrastructureWatchStatus] += count;
  }
  return { entries: entries.results, counts: { total, by_status: byStatus } };
}

export async function updateInfrastructureWatchStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  watchId: string,
  input: { status: InfrastructureWatchStatus }
): Promise<Record<string, unknown> | null> {
  if (!INFRASTRUCTURE_WATCH_STATUSES.has(input.status)) throw new Error("infrastructure_watch_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM infrastructure_watch_entries WHERE id = ? AND owner_id = ?")
    .bind(watchId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM infrastructure_watch_entries WHERE id = ? AND owner_id = ?")
      .bind(watchId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE infrastructure_watch_entries SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, watchId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO infrastructure_watch_events (id, owner_id, watch_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'infrastructure_watch.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, watchId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("infrastructure_watch_update_conflict");
  return await env.DB.prepare("SELECT * FROM infrastructure_watch_entries WHERE id = ? AND owner_id = ?")
    .bind(watchId, ownerId).first<Record<string, unknown>>();
}

export async function listInfrastructureWatchEvents(
  env: Env,
  ownerId: string,
  watchId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, watch_id, actor_id, event_type, details_json, created_at FROM infrastructure_watch_events WHERE owner_id = ? AND watch_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, watchId, bounded).all<Record<string, unknown>>();
  return result.results;
}