import type { Env } from "../types";

export type EnvironmentType = "production" | "staging" | "development" | "administration" | "documentation" | "other";
export type EnvironmentStatus = "active" | "inactive" | "archived";

export const ENVIRONMENT_TYPES: ReadonlySet<EnvironmentType> =
  new Set(["production", "staging", "development", "administration", "documentation", "other"]);
export const ENVIRONMENT_STATUSES: ReadonlySet<EnvironmentStatus> =
  new Set(["active", "inactive", "archived"]);

export interface EnvironmentOverview {
  environments: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<EnvironmentStatus, number>; by_type: Record<string, number> };
}

const emptyStatusCounts = (): Record<EnvironmentStatus, number> => ({ active: 0, inactive: 0, archived: 0 });

export async function createInfrastructureEnvironment(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { name: string; environmentType?: EnvironmentType; description?: string }
): Promise<Record<string, unknown>> {
  const name = (input.name ?? "").trim();
  const description = (input.description ?? "").trim();
  const environmentType = input.environmentType ?? "development";
  if (name.length < 1 || name.length > 80) throw new Error("environment_name_invalid");
  if (description.length > 500) throw new Error("environment_description_invalid");
  if (!ENVIRONMENT_TYPES.has(environmentType)) throw new Error("environment_type_invalid");
  const duplicate = await env.DB.prepare(
    "SELECT id FROM infrastructure_environments WHERE owner_id = ? AND name = ?"
  ).bind(ownerId, name).first<{ id: string }>();
  if (duplicate) throw new Error("environment_duplicate");
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO infrastructure_environments (id, owner_id, name, environment_type, status, description, created_by, updated_by) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)"
  ).bind(id, ownerId, name, environmentType, description, actorId, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("environment_create_failed");
  return await env.DB.prepare(
    "SELECT * FROM infrastructure_environments WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listInfrastructureEnvironments(
  env: Env,
  ownerId: string,
  filters: { status?: EnvironmentStatus | null; limit?: number } = {}
): Promise<EnvironmentOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && ENVIRONMENT_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [environments, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, name, environment_type, status, description, created_by, updated_by, created_at, updated_at FROM infrastructure_environments WHERE " +
      where.join(" AND ") + " ORDER BY status, name LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, environment_type, COUNT(*) AS count FROM infrastructure_environments WHERE owner_id = ? GROUP BY status, environment_type")
      .bind(ownerId).all<{ status: string; environment_type: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  const byType: Record<string, number> = {};
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (ENVIRONMENT_STATUSES.has(row.status as EnvironmentStatus)) byStatus[row.status as EnvironmentStatus] += count;
    byType[row.environment_type] = (byType[row.environment_type] ?? 0) + count;
  }
  return { environments: environments.results, counts: { total, by_status: byStatus, by_type: byType } };
}

export async function updateInfrastructureEnvironment(
  env: Env,
  ownerId: string,
  actorId: string,
  environmentId: string,
  input: { status?: EnvironmentStatus | undefined; description?: string | undefined }
): Promise<Record<string, unknown> | null> {
  if (input.status !== undefined && !ENVIRONMENT_STATUSES.has(input.status)) throw new Error("environment_status_invalid");
  const description = input.description === undefined ? undefined : (input.description ?? "").trim();
  if (description !== undefined && description.length > 500) throw new Error("environment_description_invalid");
  const current = await env.DB.prepare("SELECT id, status, description FROM infrastructure_environments WHERE id = ? AND owner_id = ?")
    .bind(environmentId, ownerId).first<{ id: string; status: string; description: string }>();
  if (!current) return null;
  const nextStatus = input.status ?? current.status;
  const nextDescription = description ?? current.description;
  if (nextStatus === current.status && nextDescription === current.description) {
    return await env.DB.prepare("SELECT * FROM infrastructure_environments WHERE id = ? AND owner_id = ?")
      .bind(environmentId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap on status so concurrent lifecycle changes cannot silently overwrite.
  const update = env.DB.prepare(
    "UPDATE infrastructure_environments SET status = ?, description = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(nextStatus, nextDescription, actorId, environmentId, ownerId, current.status);
  const result = await update.run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("environment_update_conflict");
  return await env.DB.prepare("SELECT * FROM infrastructure_environments WHERE id = ? AND owner_id = ?")
    .bind(environmentId, ownerId).first<Record<string, unknown>>();
}