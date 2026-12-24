import type { Env } from "../types";

export type ExecutionBudgetStatus = "active" | "paused" | "retired";
export type ExecutionBudgetPeriod = "per_run" | "per_day" | "per_week" | "per_month";

export const EXECUTION_BUDGET_STATUSES: ReadonlySet<ExecutionBudgetStatus> = new Set(["active", "paused", "retired"]);
export const EXECUTION_BUDGET_PERIODS: ReadonlySet<ExecutionBudgetPeriod> =
  new Set(["per_run", "per_day", "per_week", "per_month"]);

export interface ExecutionBudgetOverview {
  budgets: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<ExecutionBudgetStatus, number> };
}

const emptyStatusCounts = (): Record<ExecutionBudgetStatus, number> => ({ active: 0, paused: 0, retired: 0 });

export async function createExecutionBudget(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { budgetKey: string; scopeLabel?: string; budgetLimit: number; period?: ExecutionBudgetPeriod; unit?: string }
): Promise<Record<string, unknown>> {
  const budgetKey = (input.budgetKey ?? "").trim();
  if (budgetKey.length < 1 || budgetKey.length > 60) throw new Error("execution_budget_key_invalid");
  const scopeLabel = (input.scopeLabel ?? "").trim();
  if (scopeLabel.length > 120) throw new Error("execution_budget_scope_invalid");
  const budgetLimit = Number(input.budgetLimit);
  if (!Number.isFinite(budgetLimit) || budgetLimit <= 0) throw new Error("execution_budget_limit_invalid");
  const period = input.period ?? "per_run";
  if (!EXECUTION_BUDGET_PERIODS.has(period)) throw new Error("execution_budget_period_invalid");
  const unit = (input.unit ?? "units").trim() || "units";
  if (unit.length < 1 || unit.length > 40) throw new Error("execution_budget_unit_invalid");
  const duplicate = await env.DB.prepare("SELECT id FROM execution_budgets WHERE owner_id = ? AND budget_key = ?")
    .bind(ownerId, budgetKey).first<{ id: string }>();
  if (duplicate) throw new Error("execution_budget_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO execution_budgets (id, owner_id, budget_key, scope_label, budget_limit, period, unit, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)"
    ).bind(id, ownerId, budgetKey, scopeLabel, budgetLimit, period, unit, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO execution_budget_events (id, owner_id, budget_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'execution_budget.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ budget_key: budgetKey, budget_limit: budgetLimit, period }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("execution_budget_create_failed");
  const budget = await env.DB.prepare("SELECT * FROM execution_budgets WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!budget) throw new Error("execution_budget_create_failed");
  return budget;
}

export async function listExecutionBudgets(
  env: Env,
  ownerId: string,
  filters: { status?: ExecutionBudgetStatus | null; limit?: number } = {}
): Promise<ExecutionBudgetOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && EXECUTION_BUDGET_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [budgets, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, budget_key, scope_label, budget_limit, period, unit, status, created_by, updated_by, created_at, updated_at FROM execution_budgets WHERE " +
      where.join(" AND ") + " ORDER BY status, budget_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM execution_budgets WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (EXECUTION_BUDGET_STATUSES.has(row.status as ExecutionBudgetStatus)) byStatus[row.status as ExecutionBudgetStatus] += count;
  }
  return { budgets: budgets.results, counts: { total, by_status: byStatus } };
}

export async function updateExecutionBudgetStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  budgetId: string,
  input: { status: ExecutionBudgetStatus }
): Promise<Record<string, unknown> | null> {
  if (!EXECUTION_BUDGET_STATUSES.has(input.status)) throw new Error("execution_budget_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM execution_budgets WHERE id = ? AND owner_id = ?")
    .bind(budgetId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM execution_budgets WHERE id = ? AND owner_id = ?")
      .bind(budgetId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE execution_budgets SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, budgetId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO execution_budget_events (id, owner_id, budget_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'execution_budget.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, budgetId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("execution_budget_update_conflict");
  return await env.DB.prepare("SELECT * FROM execution_budgets WHERE id = ? AND owner_id = ?")
    .bind(budgetId, ownerId).first<Record<string, unknown>>();
}

export async function listExecutionBudgetEvents(
  env: Env,
  ownerId: string,
  budgetId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, budget_id, actor_id, event_type, details_json, created_at FROM execution_budget_events WHERE owner_id = ? AND budget_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, budgetId, bounded).all<Record<string, unknown>>();
  return result.results;
}