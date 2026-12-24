import type { Env } from "../types";

export type CriticalResourcePriorityStatus = "draft" | "active" | "retired";

export const CRITICAL_RESOURCE_PRIORITY_STATUSES: ReadonlySet<CriticalResourcePriorityStatus> =
  new Set(["draft", "active", "retired"]);

export interface CriticalResourcePriorityOverview {
  priorities: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<CriticalResourcePriorityStatus, number> };
}

const emptyStatusCounts = (): Record<CriticalResourcePriorityStatus, number> => ({ draft: 0, active: 0, retired: 0 });

export async function createCriticalResourcePriority(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { resourceLabel: string; resourceId?: string | null; priorityTier: number; criticalityRationale?: string }
): Promise<Record<string, unknown>> {
  const resourceLabel = (input.resourceLabel ?? "").trim();
  if (resourceLabel.length < 1 || resourceLabel.length > 120) throw new Error("critical_resource_label_invalid");
  const priorityTier = Number(input.priorityTier);
  if (!Number.isSafeInteger(priorityTier) || priorityTier < 1 || priorityTier > 5) throw new Error("critical_resource_tier_invalid");
  const criticalityRationale = (input.criticalityRationale ?? "").trim();
  if (criticalityRationale.length > 500) throw new Error("critical_resource_rationale_invalid");
  const resourceId = (input.resourceId ?? "").trim() || null;
  if (resourceId !== null) {
    const resource = await env.DB.prepare("SELECT id FROM resource_inventory WHERE id = ? AND owner_id = ?")
      .bind(resourceId, ownerId).first<{ id: string }>();
    if (!resource) throw new Error("critical_resource_resource_not_found");
  }
  const duplicate = await env.DB.prepare("SELECT id FROM critical_resource_priorities WHERE owner_id = ? AND resource_label = ?")
    .bind(ownerId, resourceLabel).first<{ id: string }>();
  if (duplicate) throw new Error("critical_resource_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO critical_resource_priorities (id, owner_id, resource_label, resource_id, priority_tier, criticality_rationale, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)"
    ).bind(id, ownerId, resourceLabel, resourceId, priorityTier, criticalityRationale, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO critical_resource_priority_events (id, owner_id, priority_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'critical_resource_priority.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ resource_label: resourceLabel, priority_tier: priorityTier }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("critical_resource_create_failed");
  const priority = await env.DB.prepare("SELECT * FROM critical_resource_priorities WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!priority) throw new Error("critical_resource_create_failed");
  return priority;
}

export async function listCriticalResourcePriorities(
  env: Env,
  ownerId: string,
  filters: { status?: CriticalResourcePriorityStatus | null; limit?: number } = {}
): Promise<CriticalResourcePriorityOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["p.owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && CRITICAL_RESOURCE_PRIORITY_STATUSES.has(filters.status)) {
    where.push("p.status = ?");
    bindings.push(filters.status);
  }
  const [priorities, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT p.id, p.resource_label, p.resource_id, p.priority_tier, p.criticality_rationale, p.status, p.created_by, p.updated_by, p.created_at, p.updated_at, r.display_name AS resource_name FROM critical_resource_priorities p LEFT JOIN resource_inventory r ON r.id = p.resource_id AND r.owner_id = p.owner_id WHERE " +
      where.join(" AND ") + " ORDER BY p.priority_tier, p.resource_label LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM critical_resource_priorities WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (CRITICAL_RESOURCE_PRIORITY_STATUSES.has(row.status as CriticalResourcePriorityStatus)) byStatus[row.status as CriticalResourcePriorityStatus] += count;
  }
  return { priorities: priorities.results, counts: { total, by_status: byStatus } };
}

export async function updateCriticalResourcePriorityStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  priorityId: string,
  input: { status: CriticalResourcePriorityStatus }
): Promise<Record<string, unknown> | null> {
  if (!CRITICAL_RESOURCE_PRIORITY_STATUSES.has(input.status)) throw new Error("critical_resource_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM critical_resource_priorities WHERE id = ? AND owner_id = ?")
    .bind(priorityId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM critical_resource_priorities WHERE id = ? AND owner_id = ?")
      .bind(priorityId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE critical_resource_priorities SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, priorityId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO critical_resource_priority_events (id, owner_id, priority_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'critical_resource_priority.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, priorityId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("critical_resource_update_conflict");
  return await env.DB.prepare("SELECT * FROM critical_resource_priorities WHERE id = ? AND owner_id = ?")
    .bind(priorityId, ownerId).first<Record<string, unknown>>();
}

export async function listCriticalResourcePriorityEvents(
  env: Env,
  ownerId: string,
  priorityId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, priority_id, actor_id, event_type, details_json, created_at FROM critical_resource_priority_events WHERE owner_id = ? AND priority_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, priorityId, bounded).all<Record<string, unknown>>();
  return result.results;
}