import type { Env } from "../types";

export type PlatformVersionStatus = "current" | "previous" | "deprecated";

export const PLATFORM_VERSION_STATUSES: ReadonlySet<PlatformVersionStatus> = new Set(["current", "previous", "deprecated"]);

export interface PlatformVersionOverview {
  records: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<PlatformVersionStatus, number> };
}

const emptyStatusCounts = (): Record<PlatformVersionStatus, number> => ({ current: 0, previous: 0, deprecated: 0 });

export async function createPlatformVersionRecord(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { componentKey: string; versionRef: string; status?: PlatformVersionStatus; notes?: string }
): Promise<Record<string, unknown>> {
  const componentKey = (input.componentKey ?? "").trim();
  if (componentKey.length < 1 || componentKey.length > 60) throw new Error("platform_version_component_invalid");
  const versionRef = (input.versionRef ?? "").trim();
  if (versionRef.length < 1 || versionRef.length > 80) throw new Error("platform_version_ref_invalid");
  const status = input.status ?? "current";
  if (!PLATFORM_VERSION_STATUSES.has(status)) throw new Error("platform_version_status_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("platform_version_notes_invalid");
  const id = crypto.randomUUID();
  // Recording a new current version demotes the component's prior current in
  // the same transactional batch (register bookkeeping, not deployment).
  const statements = [
    env.DB.prepare(
      "UPDATE platform_version_records SET status = 'previous', updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE owner_id = ? AND component_key = ? AND status = 'current' AND id != ?"
    ).bind(actorId, ownerId, componentKey, id),
    env.DB.prepare(
      "INSERT INTO platform_version_records (id, owner_id, component_key, version_ref, status, notes, recorded_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, ownerId, componentKey, versionRef, status, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO platform_version_events (id, owner_id, version_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'platform_version.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ component_key: componentKey, version_ref: versionRef, status }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[1]?.meta?.changes ?? 0) !== 1) throw new Error("platform_version_create_failed");
  const record = await env.DB.prepare("SELECT * FROM platform_version_records WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!record) throw new Error("platform_version_create_failed");
  return record;
}

export async function listPlatformVersions(
  env: Env,
  ownerId: string,
  filters: { status?: PlatformVersionStatus | null; componentKey?: string | null; limit?: number } = {}
): Promise<PlatformVersionOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && PLATFORM_VERSION_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.componentKey) {
    where.push("component_key = ?");
    bindings.push(filters.componentKey);
  }
  const [records, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, component_key, version_ref, status, notes, recorded_by, updated_by, recorded_at, updated_at FROM platform_version_records WHERE " +
      where.join(" AND ") + " ORDER BY component_key, recorded_at DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM platform_version_records WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (PLATFORM_VERSION_STATUSES.has(row.status as PlatformVersionStatus)) byStatus[row.status as PlatformVersionStatus] += count;
  }
  return { records: records.results, counts: { total, by_status: byStatus } };
}

export async function updatePlatformVersionStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  recordId: string,
  input: { status: PlatformVersionStatus }
): Promise<Record<string, unknown> | null> {
  if (!PLATFORM_VERSION_STATUSES.has(input.status)) throw new Error("platform_version_status_invalid");
  const current = await env.DB.prepare("SELECT id, status, component_key FROM platform_version_records WHERE id = ? AND owner_id = ?")
    .bind(recordId, ownerId).first<{ id: string; status: string; component_key: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM platform_version_records WHERE id = ? AND owner_id = ?")
      .bind(recordId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap; promoting to current demotes the component's other
  // current in the same batch. Fixed three-statement shape.
  const statements = [
    env.DB.prepare(
      "UPDATE platform_version_records SET status = 'previous', updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE owner_id = ? AND component_key = ? AND status = 'current' AND id != ?"
    ).bind(actorId, ownerId, current.component_key, recordId),
    env.DB.prepare(
      "UPDATE platform_version_records SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
    ).bind(input.status, actorId, recordId, ownerId, current.status),
    env.DB.prepare(
      "INSERT INTO platform_version_events (id, owner_id, version_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'platform_version.status_changed', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, recordId, actorId, JSON.stringify({ from: current.status, to: input.status }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[1]?.meta?.changes ?? 0) !== 1) throw new Error("platform_version_update_conflict");
  return await env.DB.prepare("SELECT * FROM platform_version_records WHERE id = ? AND owner_id = ?")
    .bind(recordId, ownerId).first<Record<string, unknown>>();
}

export async function listPlatformVersionEvents(
  env: Env,
  ownerId: string,
  recordId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, version_id, actor_id, event_type, details_json, created_at FROM platform_version_events WHERE owner_id = ? AND version_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, recordId, bounded).all<Record<string, unknown>>();
  return result.results;
}