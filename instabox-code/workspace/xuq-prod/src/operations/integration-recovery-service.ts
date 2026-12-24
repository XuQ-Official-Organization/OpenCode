import type { Env } from "../types";

export type IntegrationFailureClass = "timeout" | "error" | "auth" | "quota" | "unavailable" | "other";
export type IntegrationRecoveryStatus = "open" | "in_progress" | "recovered" | "abandoned";

export const INTEGRATION_FAILURE_CLASSES: ReadonlySet<IntegrationFailureClass> =
  new Set(["timeout", "error", "auth", "quota", "unavailable", "other"]);
export const INTEGRATION_RECOVERY_STATUSES: ReadonlySet<IntegrationRecoveryStatus> =
  new Set(["open", "in_progress", "recovered", "abandoned"]);

export interface IntegrationRecoveryOverview {
  cases: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<IntegrationRecoveryStatus, number>; by_failure_class: Record<string, number>; open_unavailable: number };
}

const emptyStatusCounts = (): Record<IntegrationRecoveryStatus, number> => ({ open: 0, in_progress: 0, recovered: 0, abandoned: 0 });

export async function createIntegrationRecoveryCase(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { title: string; mcpServerId?: string | null; failureClass?: IntegrationFailureClass; recoveryPlan?: string }
): Promise<Record<string, unknown>> {
  const title = (input.title ?? "").trim();
  const recoveryPlan = (input.recoveryPlan ?? "").trim();
  const failureClass = input.failureClass ?? "other";
  if (title.length < 1 || title.length > 160) throw new Error("integration_recovery_title_invalid");
  if (recoveryPlan.length > 2000) throw new Error("integration_recovery_plan_invalid");
  if (!INTEGRATION_FAILURE_CLASSES.has(failureClass)) throw new Error("integration_recovery_class_invalid");
  let serverId: string | null = null;
  if (input.mcpServerId) {
    serverId = input.mcpServerId;
    if (serverId.length > 128) throw new Error("integration_recovery_server_invalid");
    const server = await env.DB.prepare("SELECT id FROM mcp_servers WHERE id = ? AND owner_id = ?")
      .bind(serverId, ownerId).first<{ id: string }>();
    if (!server) throw new Error("integration_recovery_server_not_found");
  }
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO integration_recovery_cases (id, owner_id, title, mcp_server_id, failure_class, recovery_plan, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)"
    ).bind(id, ownerId, title, serverId, failureClass, recoveryPlan, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO integration_recovery_events (id, owner_id, case_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'integration_recovery.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ title, failure_class: failureClass, mcp_server_id: serverId }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("integration_recovery_create_failed");
  const recoveryCase = await env.DB.prepare("SELECT * FROM integration_recovery_cases WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!recoveryCase) throw new Error("integration_recovery_create_failed");
  return recoveryCase;
}

export async function listIntegrationRecoveryCases(
  env: Env,
  ownerId: string,
  filters: { status?: IntegrationRecoveryStatus | null; failureClass?: IntegrationFailureClass | null; limit?: number } = {}
): Promise<IntegrationRecoveryOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && INTEGRATION_RECOVERY_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.failureClass && INTEGRATION_FAILURE_CLASSES.has(filters.failureClass)) {
    where.push("failure_class = ?");
    bindings.push(filters.failureClass);
  }
  const [cases, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, title, mcp_server_id, failure_class, recovery_plan, status, created_by, updated_by, created_at, updated_at FROM integration_recovery_cases WHERE " +
      where.join(" AND ") + " ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, created_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, failure_class, COUNT(*) AS count FROM integration_recovery_cases WHERE owner_id = ? GROUP BY status, failure_class")
      .bind(ownerId).all<{ status: string; failure_class: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  const byFailureClass: Record<string, number> = {};
  let total = 0;
  let openUnavailable = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (INTEGRATION_RECOVERY_STATUSES.has(row.status as IntegrationRecoveryStatus)) byStatus[row.status as IntegrationRecoveryStatus] += count;
    byFailureClass[row.failure_class] = (byFailureClass[row.failure_class] ?? 0) + count;
    if (row.status === "open" && row.failure_class === "unavailable") openUnavailable += count;
  }
  return { cases: cases.results, counts: { total, by_status: byStatus, by_failure_class: byFailureClass, open_unavailable: openUnavailable } };
}

export async function updateIntegrationRecoveryStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  caseId: string,
  input: { status: IntegrationRecoveryStatus; recoveryPlan?: string | undefined }
): Promise<Record<string, unknown> | null> {
  const recoveryPlan = input.recoveryPlan === undefined ? undefined : (input.recoveryPlan ?? "").trim();
  if (recoveryPlan !== undefined && recoveryPlan.length > 2000) throw new Error("integration_recovery_plan_invalid");
  if (!INTEGRATION_RECOVERY_STATUSES.has(input.status)) throw new Error("integration_recovery_status_invalid");
  const current = await env.DB.prepare("SELECT id, status, recovery_plan FROM integration_recovery_cases WHERE id = ? AND owner_id = ?")
    .bind(caseId, ownerId).first<{ id: string; status: string; recovery_plan: string }>();
  if (!current) return null;
  const nextPlan = recoveryPlan ?? current.recovery_plan;
  if (current.status === input.status && nextPlan === current.recovery_plan) {
    return await env.DB.prepare("SELECT * FROM integration_recovery_cases WHERE id = ? AND owner_id = ?")
      .bind(caseId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE integration_recovery_cases SET status = ?, recovery_plan = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, nextPlan, actorId, caseId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO integration_recovery_events (id, owner_id, case_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'integration_recovery.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, caseId, actorId, JSON.stringify({ from: current.status, to: input.status, recovery_plan: nextPlan }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("integration_recovery_update_conflict");
  return await env.DB.prepare("SELECT * FROM integration_recovery_cases WHERE id = ? AND owner_id = ?")
    .bind(caseId, ownerId).first<Record<string, unknown>>();
}

export async function listIntegrationRecoveryEvents(
  env: Env,
  ownerId: string,
  caseId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, case_id, actor_id, event_type, details_json, created_at FROM integration_recovery_events WHERE owner_id = ? AND case_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, caseId, bounded).all<Record<string, unknown>>();
  return result.results;
}