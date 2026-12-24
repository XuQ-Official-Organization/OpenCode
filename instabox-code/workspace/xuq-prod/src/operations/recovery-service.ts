import type { Env } from "../types";

export type RecoveryFailureClass = "timeout" | "error" | "blocked" | "cancelled" | "other";
export type RecoveryCaseStatus = "open" | "in_progress" | "recovered" | "abandoned";

export const RECOVERY_FAILURE_CLASSES: ReadonlySet<RecoveryFailureClass> =
  new Set(["timeout", "error", "blocked", "cancelled", "other"]);
export const RECOVERY_CASE_STATUSES: ReadonlySet<RecoveryCaseStatus> =
  new Set(["open", "in_progress", "recovered", "abandoned"]);

export interface RecoveryCaseOverview {
  cases: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<RecoveryCaseStatus, number>; by_failure_class: Record<string, number>; open_blocked: number };
}

const emptyStatusCounts = (): Record<RecoveryCaseStatus, number> => ({ open: 0, in_progress: 0, recovered: 0, abandoned: 0 });

export async function createRecoveryCase(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { title: string; automationRunId?: string | null; failureClass?: RecoveryFailureClass; recoveryPlan?: string }
): Promise<Record<string, unknown>> {
  const title = (input.title ?? "").trim();
  const recoveryPlan = (input.recoveryPlan ?? "").trim();
  const failureClass = input.failureClass ?? "other";
  if (title.length < 1 || title.length > 160) throw new Error("recovery_case_title_invalid");
  if (recoveryPlan.length > 2000) throw new Error("recovery_case_plan_invalid");
  if (!RECOVERY_FAILURE_CLASSES.has(failureClass)) throw new Error("recovery_case_class_invalid");
  let runId: string | null = null;
  if (input.automationRunId) {
    runId = input.automationRunId;
    if (runId.length > 128) throw new Error("recovery_case_run_invalid");
    const run = await env.DB.prepare("SELECT id FROM automation_runs WHERE id = ? AND owner_id = ?")
      .bind(runId, ownerId).first<{ id: string }>();
    if (!run) throw new Error("recovery_case_run_not_found");
  }
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO execution_recovery_cases (id, owner_id, title, automation_run_id, failure_class, recovery_plan, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)"
    ).bind(id, ownerId, title, runId, failureClass, recoveryPlan, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO execution_recovery_events (id, owner_id, case_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'recovery_case.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ title, failure_class: failureClass, automation_run_id: runId }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("recovery_case_create_failed");
  const recoveryCase = await env.DB.prepare("SELECT * FROM execution_recovery_cases WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!recoveryCase) throw new Error("recovery_case_create_failed");
  return recoveryCase;
}

export async function listRecoveryCases(
  env: Env,
  ownerId: string,
  filters: { status?: RecoveryCaseStatus | null; failureClass?: RecoveryFailureClass | null; limit?: number } = {}
): Promise<RecoveryCaseOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && RECOVERY_CASE_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.failureClass && RECOVERY_FAILURE_CLASSES.has(filters.failureClass)) {
    where.push("failure_class = ?");
    bindings.push(filters.failureClass);
  }
  const [cases, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, title, automation_run_id, failure_class, recovery_plan, status, created_by, updated_by, created_at, updated_at FROM execution_recovery_cases WHERE " +
      where.join(" AND ") + " ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, created_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, failure_class, COUNT(*) AS count FROM execution_recovery_cases WHERE owner_id = ? GROUP BY status, failure_class")
      .bind(ownerId).all<{ status: string; failure_class: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  const byFailureClass: Record<string, number> = {};
  let total = 0;
  let openBlocked = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (RECOVERY_CASE_STATUSES.has(row.status as RecoveryCaseStatus)) byStatus[row.status as RecoveryCaseStatus] += count;
    byFailureClass[row.failure_class] = (byFailureClass[row.failure_class] ?? 0) + count;
    if (row.status === "open" && row.failure_class === "blocked") openBlocked += count;
  }
  return { cases: cases.results, counts: { total, by_status: byStatus, by_failure_class: byFailureClass, open_blocked: openBlocked } };
}

export async function updateRecoveryCaseStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  caseId: string,
  input: { status: RecoveryCaseStatus; recoveryPlan?: string | undefined }
): Promise<Record<string, unknown> | null> {
  const recoveryPlan = input.recoveryPlan === undefined ? undefined : (input.recoveryPlan ?? "").trim();
  if (recoveryPlan !== undefined && recoveryPlan.length > 2000) throw new Error("recovery_case_plan_invalid");
  if (!RECOVERY_CASE_STATUSES.has(input.status)) throw new Error("recovery_case_status_invalid");
  const current = await env.DB.prepare("SELECT id, status, recovery_plan FROM execution_recovery_cases WHERE id = ? AND owner_id = ?")
    .bind(caseId, ownerId).first<{ id: string; status: string; recovery_plan: string }>();
  if (!current) return null;
  const nextPlan = recoveryPlan ?? current.recovery_plan;
  if (current.status === input.status && nextPlan === current.recovery_plan) {
    return await env.DB.prepare("SELECT * FROM execution_recovery_cases WHERE id = ? AND owner_id = ?")
      .bind(caseId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE execution_recovery_cases SET status = ?, recovery_plan = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, nextPlan, actorId, caseId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO execution_recovery_events (id, owner_id, case_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'recovery_case.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, caseId, actorId, JSON.stringify({ from: current.status, to: input.status, recovery_plan: nextPlan }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("recovery_case_update_conflict");
  return await env.DB.prepare("SELECT * FROM execution_recovery_cases WHERE id = ? AND owner_id = ?")
    .bind(caseId, ownerId).first<Record<string, unknown>>();
}

export async function listRecoveryCaseEvents(
  env: Env,
  ownerId: string,
  caseId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, case_id, actor_id, event_type, details_json, created_at FROM execution_recovery_events WHERE owner_id = ? AND case_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, caseId, bounded).all<Record<string, unknown>>();
  return result.results;
}