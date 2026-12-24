import type { Env } from "../types";

export type ErrorTrackingStatus = "open" | "acknowledged" | "resolved";
export type ErrorTrackingSeverity = "low" | "medium" | "high" | "critical";

export const ERROR_TRACKING_STATUSES: ReadonlySet<ErrorTrackingStatus> = new Set(["open", "acknowledged", "resolved"]);
export const ERROR_TRACKING_SEVERITIES: ReadonlySet<ErrorTrackingSeverity> = new Set(["low", "medium", "high", "critical"]);

export interface ErrorTrackingOverview {
  records: Array<Record<string, unknown>>;
  counts: { total: number; total_occurrences: number; by_status: Record<ErrorTrackingStatus, number> };
}

const emptyStatusCounts = (): Record<ErrorTrackingStatus, number> => ({ open: 0, acknowledged: 0, resolved: 0 });

export async function createErrorRecord(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { source: string; errorType: string; message?: string; severity?: ErrorTrackingSeverity; occurrenceCount?: number | undefined }
): Promise<Record<string, unknown>> {
  const source = (input.source ?? "").trim();
  if (source.length < 1 || source.length > 80) throw new Error("error_tracking_source_invalid");
  const errorType = (input.errorType ?? "").trim();
  if (errorType.length < 1 || errorType.length > 60) throw new Error("error_tracking_type_invalid");
  const message = (input.message ?? "").trim();
  if (message.length > 500) throw new Error("error_tracking_message_invalid");
  const severity = input.severity ?? "medium";
  if (!ERROR_TRACKING_SEVERITIES.has(severity)) throw new Error("error_tracking_severity_invalid");
  const occurrenceCount = input.occurrenceCount === undefined ? 1 : Number(input.occurrenceCount);
  if (!Number.isSafeInteger(occurrenceCount) || occurrenceCount < 1) throw new Error("error_tracking_occurrences_invalid");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO error_tracking_records (id, owner_id, source, error_type, message, occurrence_count, severity, status, recorded_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)"
    ).bind(id, ownerId, source, errorType, message, occurrenceCount, severity, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO error_tracking_events (id, owner_id, error_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'error_tracking.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ source, error_type: errorType, severity }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("error_tracking_create_failed");
  const record = await env.DB.prepare("SELECT * FROM error_tracking_records WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!record) throw new Error("error_tracking_create_failed");
  return record;
}

export async function listErrorRecords(
  env: Env,
  ownerId: string,
  filters: { status?: ErrorTrackingStatus | null; source?: string | null; limit?: number } = {}
): Promise<ErrorTrackingOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && ERROR_TRACKING_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.source) {
    where.push("source = ?");
    bindings.push(filters.source);
  }
  const [records, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, source, error_type, message, occurrence_count, severity, status, recorded_by, updated_by, recorded_at, updated_at FROM error_tracking_records WHERE " +
      where.join(" AND ") + " ORDER BY status, severity, recorded_at DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT status, COUNT(*) AS count, SUM(occurrence_count) AS occurrences FROM error_tracking_records WHERE owner_id = ? GROUP BY status"
    ).bind(ownerId).all<{ status: string; count: number; occurrences: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  let totalOccurrences = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    const occurrences = Number(row.occurrences ?? 0);
    total += count;
    totalOccurrences += occurrences;
    if (ERROR_TRACKING_STATUSES.has(row.status as ErrorTrackingStatus)) byStatus[row.status as ErrorTrackingStatus] += count;
  }
  return { records: records.results, counts: { total, total_occurrences: totalOccurrences, by_status: byStatus } };
}

export async function updateErrorRecordStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  errorId: string,
  input: { status: ErrorTrackingStatus }
): Promise<Record<string, unknown> | null> {
  if (!ERROR_TRACKING_STATUSES.has(input.status)) throw new Error("error_tracking_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM error_tracking_records WHERE id = ? AND owner_id = ?")
    .bind(errorId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM error_tracking_records WHERE id = ? AND owner_id = ?")
      .bind(errorId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE error_tracking_records SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, errorId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO error_tracking_events (id, owner_id, error_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'error_tracking.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, errorId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("error_tracking_update_conflict");
  return await env.DB.prepare("SELECT * FROM error_tracking_records WHERE id = ? AND owner_id = ?")
    .bind(errorId, ownerId).first<Record<string, unknown>>();
}

export async function bumpErrorRecurrence(
  env: Env,
  ownerId: string,
  actorId: string,
  errorId: string
): Promise<Record<string, unknown> | null> {
  const current = await env.DB.prepare("SELECT id, occurrence_count FROM error_tracking_records WHERE id = ? AND owner_id = ?")
    .bind(errorId, ownerId).first<{ id: string; occurrence_count: number }>();
  if (!current) return null;
  const next = Number(current.occurrence_count) + 1;
  // Monotonic increment: the count write and its audit event commit together.
  const update = env.DB.prepare(
    "UPDATE error_tracking_records SET occurrence_count = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?"
  ).bind(next, actorId, errorId, ownerId);
  const event = env.DB.prepare(
    "INSERT INTO error_tracking_events (id, owner_id, error_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'error_tracking.recurrence', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, errorId, actorId, JSON.stringify({ occurrences: next }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("error_tracking_update_conflict");
  return await env.DB.prepare("SELECT * FROM error_tracking_records WHERE id = ? AND owner_id = ?")
    .bind(errorId, ownerId).first<Record<string, unknown>>();
}

export async function listErrorRecordEvents(
  env: Env,
  ownerId: string,
  errorId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, error_id, actor_id, event_type, details_json, created_at FROM error_tracking_events WHERE owner_id = ? AND error_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, errorId, bounded).all<Record<string, unknown>>();
  return result.results;
}