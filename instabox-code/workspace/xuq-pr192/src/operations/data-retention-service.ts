import type { Env } from "../types";

export type DataRetentionStatus = "active" | "paused" | "retired";
export type DataRetentionAction = "retain" | "archive" | "review_then_delete";

export const DATA_RETENTION_STATUSES: ReadonlySet<DataRetentionStatus> = new Set(["active", "paused", "retired"]);
export const DATA_RETENTION_ACTIONS: ReadonlySet<DataRetentionAction> = new Set(["retain", "archive", "review_then_delete"]);

export interface DataRetentionOverview {
  policies: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<DataRetentionStatus, number> };
}

const emptyStatusCounts = (): Record<DataRetentionStatus, number> => ({ active: 0, paused: 0, retired: 0 });

export async function createRetentionPolicy(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { policyKey: string; dataDomain: string; retentionDays: number; retentionAction?: DataRetentionAction; notes?: string }
): Promise<Record<string, unknown>> {
  const policyKey = (input.policyKey ?? "").trim();
  if (policyKey.length < 1 || policyKey.length > 60) throw new Error("retention_policy_key_invalid");
  const dataDomain = (input.dataDomain ?? "").trim();
  if (dataDomain.length < 1 || dataDomain.length > 80) throw new Error("retention_policy_domain_invalid");
  const retentionDays = Number(input.retentionDays);
  if (!Number.isSafeInteger(retentionDays) || retentionDays < 1) throw new Error("retention_policy_days_invalid");
  const retentionAction = input.retentionAction ?? "retain";
  if (!DATA_RETENTION_ACTIONS.has(retentionAction)) throw new Error("retention_policy_action_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("retention_policy_notes_invalid");
  const duplicate = await env.DB.prepare("SELECT id FROM data_retention_policies WHERE owner_id = ? AND policy_key = ?")
    .bind(ownerId, policyKey).first<{ id: string }>();
  if (duplicate) throw new Error("retention_policy_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO data_retention_policies (id, owner_id, policy_key, data_domain, retention_days, retention_action, status, notes, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)"
    ).bind(id, ownerId, policyKey, dataDomain, retentionDays, retentionAction, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO data_retention_policy_events (id, owner_id, policy_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'retention_policy.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ policy_key: policyKey, data_domain: dataDomain, retention_days: retentionDays }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("retention_policy_create_failed");
  const policy = await env.DB.prepare("SELECT * FROM data_retention_policies WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!policy) throw new Error("retention_policy_create_failed");
  return policy;
}

export async function listRetentionPolicies(
  env: Env,
  ownerId: string,
  filters: { status?: DataRetentionStatus | null; dataDomain?: string | null; limit?: number } = {}
): Promise<DataRetentionOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && DATA_RETENTION_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.dataDomain) {
    where.push("data_domain = ?");
    bindings.push(filters.dataDomain);
  }
  const [policies, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, policy_key, data_domain, retention_days, retention_action, status, notes, created_by, updated_by, created_at, updated_at FROM data_retention_policies WHERE " +
      where.join(" AND ") + " ORDER BY status, policy_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM data_retention_policies WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (DATA_RETENTION_STATUSES.has(row.status as DataRetentionStatus)) byStatus[row.status as DataRetentionStatus] += count;
  }
  return { policies: policies.results, counts: { total, by_status: byStatus } };
}

export async function updateRetentionPolicyStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  policyId: string,
  input: { status: DataRetentionStatus }
): Promise<Record<string, unknown> | null> {
  if (!DATA_RETENTION_STATUSES.has(input.status)) throw new Error("retention_policy_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM data_retention_policies WHERE id = ? AND owner_id = ?")
    .bind(policyId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM data_retention_policies WHERE id = ? AND owner_id = ?")
      .bind(policyId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE data_retention_policies SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, policyId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO data_retention_policy_events (id, owner_id, policy_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'retention_policy.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, policyId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("retention_policy_update_conflict");
  return await env.DB.prepare("SELECT * FROM data_retention_policies WHERE id = ? AND owner_id = ?")
    .bind(policyId, ownerId).first<Record<string, unknown>>();
}

export async function listRetentionPolicyEvents(
  env: Env,
  ownerId: string,
  policyId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, policy_id, actor_id, event_type, details_json, created_at FROM data_retention_policy_events WHERE owner_id = ? AND policy_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, policyId, bounded).all<Record<string, unknown>>();
  return result.results;
}