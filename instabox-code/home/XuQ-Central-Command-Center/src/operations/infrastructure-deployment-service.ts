import type { Env } from "../types";

export type InfrastructureDeploymentStatus = "planned" | "in_progress" | "succeeded" | "failed" | "rolled_back";

export const INFRASTRUCTURE_DEPLOYMENT_STATUSES: ReadonlySet<InfrastructureDeploymentStatus> =
  new Set(["planned", "in_progress", "succeeded", "failed", "rolled_back"]);

export interface InfrastructureDeploymentOverview {
  deployments: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<InfrastructureDeploymentStatus, number> };
}

const emptyStatusCounts = (): Record<InfrastructureDeploymentStatus, number> =>
  ({ planned: 0, in_progress: 0, succeeded: 0, failed: 0, rolled_back: 0 });

export async function createInfrastructureDeployment(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { resourceId: string; versionRef: string; notes?: string }
): Promise<Record<string, unknown>> {
  const versionRef = (input.versionRef ?? "").trim();
  const notes = (input.notes ?? "").trim();
  if (!input.resourceId || input.resourceId.length > 128) throw new Error("infra_deployment_resource_invalid");
  if (versionRef.length < 1 || versionRef.length > 160) throw new Error("infra_deployment_version_invalid");
  if (notes.length > 500) throw new Error("infra_deployment_notes_invalid");
  const resource = await env.DB.prepare("SELECT id FROM resource_inventory WHERE id = ? AND owner_id = ?")
    .bind(input.resourceId, ownerId).first<{ id: string }>();
  if (!resource) throw new Error("infra_deployment_resource_not_found");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO infrastructure_deployments (id, owner_id, resource_id, version_ref, status, notes, created_by, updated_by) VALUES (?, ?, ?, ?, 'planned', ?, ?, ?)"
    ).bind(id, ownerId, input.resourceId, versionRef, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO infrastructure_deployment_events (id, owner_id, deployment_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'infrastructure_deployment.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ resource_id: input.resourceId, version_ref: versionRef, notes }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("infra_deployment_create_failed");
  const deployment = await env.DB.prepare("SELECT * FROM infrastructure_deployments WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!deployment) throw new Error("infra_deployment_create_failed");
  return deployment;
}

export async function listInfrastructureDeployments(
  env: Env,
  ownerId: string,
  filters: { resourceId?: string | null; status?: InfrastructureDeploymentStatus | null; limit?: number } = {}
): Promise<InfrastructureDeploymentOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["d.owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.resourceId) {
    where.push("d.resource_id = ?");
    bindings.push(filters.resourceId);
  }
  if (filters.status && INFRASTRUCTURE_DEPLOYMENT_STATUSES.has(filters.status)) {
    where.push("d.status = ?");
    bindings.push(filters.status);
  }
  const [deployments, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT d.id, d.resource_id, d.version_ref, d.status, d.notes, d.created_by, d.updated_by, d.created_at, d.updated_at, r.display_name AS resource_name, r.resource_type AS resource_type FROM infrastructure_deployments d JOIN resource_inventory r ON r.id = d.resource_id AND r.owner_id = d.owner_id WHERE " +
      where.join(" AND ") + " ORDER BY d.created_at DESC, d.id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM infrastructure_deployments WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (INFRASTRUCTURE_DEPLOYMENT_STATUSES.has(row.status as InfrastructureDeploymentStatus)) {
      byStatus[row.status as InfrastructureDeploymentStatus] += count;
    }
  }
  return { deployments: deployments.results, counts: { total, by_status: byStatus } };
}

export async function updateInfrastructureDeploymentStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  deploymentId: string,
  input: { status: InfrastructureDeploymentStatus; notes?: string }
): Promise<Record<string, unknown> | null> {
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("infra_deployment_notes_invalid");
  if (!INFRASTRUCTURE_DEPLOYMENT_STATUSES.has(input.status)) throw new Error("infra_deployment_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM infrastructure_deployments WHERE id = ? AND owner_id = ?")
    .bind(deploymentId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status && notes === "") {
    return await env.DB.prepare("SELECT * FROM infrastructure_deployments WHERE id = ? AND owner_id = ?")
      .bind(deploymentId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE infrastructure_deployments SET status = ?, notes = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, notes, actorId, deploymentId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO infrastructure_deployment_events (id, owner_id, deployment_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'infrastructure_deployment.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, deploymentId, actorId, JSON.stringify({ from: current.status, to: input.status, notes }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("infra_deployment_update_conflict");
  return await env.DB.prepare("SELECT * FROM infrastructure_deployments WHERE id = ? AND owner_id = ?")
    .bind(deploymentId, ownerId).first<Record<string, unknown>>();
}

export async function listInfrastructureDeploymentEvents(
  env: Env,
  ownerId: string,
  deploymentId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, deployment_id, actor_id, event_type, details_json, created_at FROM infrastructure_deployment_events WHERE owner_id = ? AND deployment_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, deploymentId, bounded).all<Record<string, unknown>>();
  return result.results;
}