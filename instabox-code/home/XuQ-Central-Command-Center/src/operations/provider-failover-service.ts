import type { Env } from "../types";

export type FailoverTriggerClass = "error" | "timeout" | "quota" | "unavailable" | "any";
export type FailoverPolicyStatus = "draft" | "active" | "disabled";

export const FAILOVER_TRIGGER_CLASSES: ReadonlySet<FailoverTriggerClass> =
  new Set(["error", "timeout", "quota", "unavailable", "any"]);
export const FAILOVER_POLICY_STATUSES: ReadonlySet<FailoverPolicyStatus> =
  new Set(["draft", "active", "disabled"]);

export interface FailoverPolicyOverview {
  policies: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<FailoverPolicyStatus, number> };
}

const emptyStatusCounts = (): Record<FailoverPolicyStatus, number> => ({ draft: 0, active: 0, disabled: 0 });

const validProviderKey = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length >= 2 && value.trim().length <= 64;

export async function createFailoverPolicy(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { name: string; primaryProviderKey: string; fallbackProviders: string[]; triggerClass?: FailoverTriggerClass; notes?: string }
): Promise<Record<string, unknown>> {
  const name = (input.name ?? "").trim();
  const primary = (input.primaryProviderKey ?? "").trim();
  const notes = (input.notes ?? "").trim();
  const triggerClass = input.triggerClass ?? "any";
  if (name.length < 1 || name.length > 80) throw new Error("failover_policy_name_invalid");
  if (primary.length < 2 || primary.length > 64) throw new Error("failover_policy_primary_invalid");
  if (notes.length > 500) throw new Error("failover_policy_notes_invalid");
  if (!FAILOVER_TRIGGER_CLASSES.has(triggerClass)) throw new Error("failover_policy_trigger_invalid");
  if (!Array.isArray(input.fallbackProviders) || input.fallbackProviders.length === 0 || input.fallbackProviders.length > 10) {
    throw new Error("failover_policy_fallbacks_invalid");
  }
  const fallbacks: string[] = [];
  for (const entry of input.fallbackProviders) {
    if (!validProviderKey(entry)) throw new Error("failover_policy_fallbacks_invalid");
    const key = entry.trim();
    if (key === primary) throw new Error("failover_policy_primary_in_fallbacks");
    if (fallbacks.includes(key)) throw new Error("failover_policy_duplicate_fallback");
    fallbacks.push(key);
  }
  const duplicate = await env.DB.prepare(
    "SELECT id FROM provider_failover_policies WHERE owner_id = ? AND name = ?"
  ).bind(ownerId, name).first<{ id: string }>();
  if (duplicate) throw new Error("failover_policy_duplicate");
  const serialized = JSON.stringify(fallbacks);
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO provider_failover_policies (id, owner_id, name, primary_provider_key, fallback_providers_json, trigger_class, status, notes, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)"
    ).bind(id, ownerId, name, primary, serialized, triggerClass, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO provider_failover_events (id, owner_id, policy_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'failover_policy.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ name, primary_provider_key: primary, fallback_providers: fallbacks, trigger_class: triggerClass }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("failover_policy_create_failed");
  const policy = await env.DB.prepare("SELECT * FROM provider_failover_policies WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!policy) throw new Error("failover_policy_create_failed");
  return policy;
}

export async function listFailoverPolicies(
  env: Env,
  ownerId: string,
  filters: { status?: FailoverPolicyStatus | null; limit?: number } = {}
): Promise<FailoverPolicyOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && FAILOVER_POLICY_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [policies, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, name, primary_provider_key, fallback_providers_json, trigger_class, status, notes, created_by, updated_by, created_at, updated_at FROM provider_failover_policies WHERE " +
      where.join(" AND ") + " ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, name LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM provider_failover_policies WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (FAILOVER_POLICY_STATUSES.has(row.status as FailoverPolicyStatus)) byStatus[row.status as FailoverPolicyStatus] += count;
  }
  return { policies: policies.results, counts: { total, by_status: byStatus } };
}

export async function updateFailoverPolicyStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  policyId: string,
  input: { status: FailoverPolicyStatus }
): Promise<Record<string, unknown> | null> {
  if (!FAILOVER_POLICY_STATUSES.has(input.status)) throw new Error("failover_policy_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM provider_failover_policies WHERE id = ? AND owner_id = ?")
    .bind(policyId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM provider_failover_policies WHERE id = ? AND owner_id = ?")
      .bind(policyId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE provider_failover_policies SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, policyId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO provider_failover_events (id, owner_id, policy_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'failover_policy.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, policyId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("failover_policy_update_conflict");
  return await env.DB.prepare("SELECT * FROM provider_failover_policies WHERE id = ? AND owner_id = ?")
    .bind(policyId, ownerId).first<Record<string, unknown>>();
}

export async function listFailoverPolicyEvents(
  env: Env,
  ownerId: string,
  policyId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, policy_id, actor_id, event_type, details_json, created_at FROM provider_failover_events WHERE owner_id = ? AND policy_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, policyId, bounded).all<Record<string, unknown>>();
  return result.results;
}