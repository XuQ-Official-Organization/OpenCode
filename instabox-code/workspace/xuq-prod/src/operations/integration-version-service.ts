import type { Env } from "../types";

export type IntegrationVersionStatus = "current" | "superseded" | "retired";

export const INTEGRATION_VERSION_STATUSES: ReadonlySet<IntegrationVersionStatus> =
  new Set(["current", "superseded", "retired"]);

export interface IntegrationVersionOverview {
  records: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<IntegrationVersionStatus, number> };
}

const emptyStatusCounts = (): Record<IntegrationVersionStatus, number> => ({ current: 0, superseded: 0, retired: 0 });

export async function createIntegrationVersionRecord(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { mcpServerId?: string | null; versionRef: string; changeSummary?: string }
): Promise<Record<string, unknown>> {
  const versionRef = (input.versionRef ?? "").trim();
  const changeSummary = (input.changeSummary ?? "").trim();
  if (versionRef.length < 1 || versionRef.length > 80) throw new Error("integration_version_ref_invalid");
  if (changeSummary.length > 500) throw new Error("integration_version_summary_invalid");
  let serverId: string | null = null;
  if (input.mcpServerId) {
    serverId = input.mcpServerId;
    if (serverId.length > 128) throw new Error("integration_version_server_invalid");
    const server = await env.DB.prepare("SELECT id FROM mcp_servers WHERE id = ? AND owner_id = ?")
      .bind(serverId, ownerId).first<{ id: string }>();
    if (!server) throw new Error("integration_version_server_not_found");
  }
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO integration_version_records (id, owner_id, mcp_server_id, version_ref, change_summary, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, 'current', ?, ?)"
    ).bind(id, ownerId, serverId, versionRef, changeSummary, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO integration_version_events (id, owner_id, record_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'integration_version.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ version_ref: versionRef, mcp_server_id: serverId }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("integration_version_create_failed");
  const record = await env.DB.prepare("SELECT * FROM integration_version_records WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!record) throw new Error("integration_version_create_failed");
  return record;
}

export async function listIntegrationVersionRecords(
  env: Env,
  ownerId: string,
  filters: { mcpServerId?: string | null; status?: IntegrationVersionStatus | null; limit?: number } = {}
): Promise<IntegrationVersionOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.mcpServerId) {
    where.push("mcp_server_id = ?");
    bindings.push(filters.mcpServerId);
  }
  if (filters.status && INTEGRATION_VERSION_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [records, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, mcp_server_id, version_ref, change_summary, status, created_by, updated_by, created_at, updated_at FROM integration_version_records WHERE " +
      where.join(" AND ") + " ORDER BY CASE status WHEN 'current' THEN 0 WHEN 'superseded' THEN 1 ELSE 2 END, created_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM integration_version_records WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (INTEGRATION_VERSION_STATUSES.has(row.status as IntegrationVersionStatus)) byStatus[row.status as IntegrationVersionStatus] += count;
  }
  return { records: records.results, counts: { total, by_status: byStatus } };
}

export async function updateIntegrationVersionStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  recordId: string,
  input: { status: IntegrationVersionStatus; changeSummary?: string | undefined }
): Promise<Record<string, unknown> | null> {
  const changeSummary = input.changeSummary === undefined ? undefined : (input.changeSummary ?? "").trim();
  if (changeSummary !== undefined && changeSummary.length > 500) throw new Error("integration_version_summary_invalid");
  if (!INTEGRATION_VERSION_STATUSES.has(input.status)) throw new Error("integration_version_status_invalid");
  const current = await env.DB.prepare("SELECT id, status, change_summary FROM integration_version_records WHERE id = ? AND owner_id = ?")
    .bind(recordId, ownerId).first<{ id: string; status: string; change_summary: string }>();
  if (!current) return null;
  const nextSummary = changeSummary ?? current.change_summary;
  if (current.status === input.status && nextSummary === current.change_summary) {
    return await env.DB.prepare("SELECT * FROM integration_version_records WHERE id = ? AND owner_id = ?")
      .bind(recordId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE integration_version_records SET status = ?, change_summary = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, nextSummary, actorId, recordId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO integration_version_events (id, owner_id, record_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'integration_version.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, recordId, actorId, JSON.stringify({ from: current.status, to: input.status, change_summary: nextSummary }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("integration_version_update_conflict");
  return await env.DB.prepare("SELECT * FROM integration_version_records WHERE id = ? AND owner_id = ?")
    .bind(recordId, ownerId).first<Record<string, unknown>>();
}

export async function listIntegrationVersionEvents(
  env: Env,
  ownerId: string,
  recordId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, record_id, actor_id, event_type, details_json, created_at FROM integration_version_events WHERE owner_id = ? AND record_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, recordId, bounded).all<Record<string, unknown>>();
  return result.results;
}