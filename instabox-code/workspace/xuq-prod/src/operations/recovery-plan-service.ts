import type { Env } from "../types";

export type RecoveryPlanStatus = "draft" | "active" | "superseded" | "retired";

export const RECOVERY_PLAN_STATUSES: ReadonlySet<RecoveryPlanStatus> = new Set(["draft", "active", "superseded", "retired"]);

export interface RecoveryPlanOverview {
  plans: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<RecoveryPlanStatus, number> };
}

const emptyStatusCounts = (): Record<RecoveryPlanStatus, number> => ({ draft: 0, active: 0, superseded: 0, retired: 0 });

export async function createRecoveryPlan(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { planKey: string; title: string; scope?: string; targetRecoveryTime?: string; targetDataLoss?: string }
): Promise<Record<string, unknown>> {
  const planKey = (input.planKey ?? "").trim();
  if (planKey.length < 1 || planKey.length > 60) throw new Error("recovery_plan_key_invalid");
  const title = (input.title ?? "").trim();
  if (title.length < 1 || title.length > 160) throw new Error("recovery_plan_title_invalid");
  const scope = (input.scope ?? "").trim();
  if (scope.length > 1000) throw new Error("recovery_plan_scope_invalid");
  const targetRecoveryTime = (input.targetRecoveryTime ?? "").trim();
  if (targetRecoveryTime.length > 80) throw new Error("recovery_plan_rto_invalid");
  const targetDataLoss = (input.targetDataLoss ?? "").trim();
  if (targetDataLoss.length > 80) throw new Error("recovery_plan_rpo_invalid");
  const duplicate = await env.DB.prepare("SELECT id FROM recovery_plans WHERE owner_id = ? AND plan_key = ?")
    .bind(ownerId, planKey).first<{ id: string }>();
  if (duplicate) throw new Error("recovery_plan_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO recovery_plans (id, owner_id, plan_key, title, scope, target_recovery_time, target_data_loss, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)"
    ).bind(id, ownerId, planKey, title, scope, targetRecoveryTime, targetDataLoss, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO recovery_plan_events (id, owner_id, plan_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'recovery_plan.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ plan_key: planKey, title }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("recovery_plan_create_failed");
  const plan = await env.DB.prepare("SELECT * FROM recovery_plans WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!plan) throw new Error("recovery_plan_create_failed");
  return plan;
}

export async function listRecoveryPlans(
  env: Env,
  ownerId: string,
  filters: { status?: RecoveryPlanStatus | null; limit?: number } = {}
): Promise<RecoveryPlanOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && RECOVERY_PLAN_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [plans, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, plan_key, title, scope, target_recovery_time, target_data_loss, status, created_by, updated_by, created_at, updated_at FROM recovery_plans WHERE " +
      where.join(" AND ") + " ORDER BY status, plan_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM recovery_plans WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (RECOVERY_PLAN_STATUSES.has(row.status as RecoveryPlanStatus)) byStatus[row.status as RecoveryPlanStatus] += count;
  }
  return { plans: plans.results, counts: { total, by_status: byStatus } };
}

export async function updateRecoveryPlanStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  planId: string,
  input: { status: RecoveryPlanStatus }
): Promise<Record<string, unknown> | null> {
  if (!RECOVERY_PLAN_STATUSES.has(input.status)) throw new Error("recovery_plan_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM recovery_plans WHERE id = ? AND owner_id = ?")
    .bind(planId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM recovery_plans WHERE id = ? AND owner_id = ?")
      .bind(planId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE recovery_plans SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, planId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO recovery_plan_events (id, owner_id, plan_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'recovery_plan.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, planId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("recovery_plan_update_conflict");
  return await env.DB.prepare("SELECT * FROM recovery_plans WHERE id = ? AND owner_id = ?")
    .bind(planId, ownerId).first<Record<string, unknown>>();
}

export async function listRecoveryPlanEvents(
  env: Env,
  ownerId: string,
  planId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, plan_id, actor_id, event_type, details_json, created_at FROM recovery_plan_events WHERE owner_id = ? AND plan_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, planId, bounded).all<Record<string, unknown>>();
  return result.results;
}