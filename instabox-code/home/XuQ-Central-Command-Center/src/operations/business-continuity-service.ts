import type { Env } from "../types";

export type BusinessContinuityStatus = "draft" | "approved" | "retired";

export const BUSINESS_CONTINUITY_STATUSES: ReadonlySet<BusinessContinuityStatus> = new Set(["draft", "approved", "retired"]);

export interface BusinessContinuityOverview {
  plans: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<BusinessContinuityStatus, number> };
}

const emptyStatusCounts = (): Record<BusinessContinuityStatus, number> => ({ draft: 0, approved: 0, retired: 0 });

export async function createBusinessContinuityPlan(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { planKey: string; title: string; coveragePeriod?: string; objectives?: string; strategyNotes?: string }
): Promise<Record<string, unknown>> {
  const planKey = (input.planKey ?? "").trim();
  if (planKey.length < 1 || planKey.length > 60) throw new Error("business_continuity_key_invalid");
  const title = (input.title ?? "").trim();
  if (title.length < 1 || title.length > 160) throw new Error("business_continuity_title_invalid");
  const coveragePeriod = (input.coveragePeriod ?? "").trim();
  if (coveragePeriod.length > 80) throw new Error("business_continuity_coverage_invalid");
  const objectives = (input.objectives ?? "").trim();
  if (objectives.length > 1000) throw new Error("business_continuity_objectives_invalid");
  const strategyNotes = (input.strategyNotes ?? "").trim();
  if (strategyNotes.length > 2000) throw new Error("business_continuity_strategy_invalid");
  const duplicate = await env.DB.prepare("SELECT id FROM business_continuity_plans WHERE owner_id = ? AND plan_key = ?")
    .bind(ownerId, planKey).first<{ id: string }>();
  if (duplicate) throw new Error("business_continuity_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO business_continuity_plans (id, owner_id, plan_key, title, coverage_period, objectives, strategy_notes, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)"
    ).bind(id, ownerId, planKey, title, coveragePeriod, objectives, strategyNotes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO business_continuity_plan_events (id, owner_id, plan_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'business_continuity.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ plan_key: planKey, title }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("business_continuity_create_failed");
  const plan = await env.DB.prepare("SELECT * FROM business_continuity_plans WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!plan) throw new Error("business_continuity_create_failed");
  return plan;
}

export async function listBusinessContinuityPlans(
  env: Env,
  ownerId: string,
  filters: { status?: BusinessContinuityStatus | null; limit?: number } = {}
): Promise<BusinessContinuityOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && BUSINESS_CONTINUITY_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [plans, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, plan_key, title, coverage_period, objectives, strategy_notes, status, created_by, updated_by, created_at, updated_at FROM business_continuity_plans WHERE " +
      where.join(" AND ") + " ORDER BY status, plan_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM business_continuity_plans WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (BUSINESS_CONTINUITY_STATUSES.has(row.status as BusinessContinuityStatus)) byStatus[row.status as BusinessContinuityStatus] += count;
  }
  return { plans: plans.results, counts: { total, by_status: byStatus } };
}

export async function updateBusinessContinuityStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  planId: string,
  input: { status: BusinessContinuityStatus }
): Promise<Record<string, unknown> | null> {
  if (!BUSINESS_CONTINUITY_STATUSES.has(input.status)) throw new Error("business_continuity_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM business_continuity_plans WHERE id = ? AND owner_id = ?")
    .bind(planId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM business_continuity_plans WHERE id = ? AND owner_id = ?")
      .bind(planId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE business_continuity_plans SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, planId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO business_continuity_plan_events (id, owner_id, plan_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'business_continuity.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, planId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("business_continuity_update_conflict");
  return await env.DB.prepare("SELECT * FROM business_continuity_plans WHERE id = ? AND owner_id = ?")
    .bind(planId, ownerId).first<Record<string, unknown>>();
}

export async function listBusinessContinuityEvents(
  env: Env,
  ownerId: string,
  planId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, plan_id, actor_id, event_type, details_json, created_at FROM business_continuity_plan_events WHERE owner_id = ? AND plan_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, planId, bounded).all<Record<string, unknown>>();
  return result.results;
}