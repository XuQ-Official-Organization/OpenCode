import type { Env } from "../types";

export type RegressionAlertStatus = "detected" | "confirmed" | "false_positive" | "resolved";

export const REGRESSION_ALERT_STATUSES: ReadonlySet<RegressionAlertStatus> =
  new Set(["detected", "confirmed", "false_positive", "resolved"]);

export interface RegressionAlertOverview {
  alerts: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<RegressionAlertStatus, number> };
}

const emptyStatusCounts = (): Record<RegressionAlertStatus, number> => ({ detected: 0, confirmed: 0, false_positive: 0, resolved: 0 });

export async function createRegressionAlert(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { benchmarkKey: string; alertTitle: string; observedDelta?: number | null; baselineRef?: string; notes?: string }
): Promise<Record<string, unknown>> {
  const benchmarkKey = (input.benchmarkKey ?? "").trim();
  if (benchmarkKey.length < 1 || benchmarkKey.length > 80) throw new Error("regression_alert_key_invalid");
  const alertTitle = (input.alertTitle ?? "").trim();
  if (alertTitle.length < 1 || alertTitle.length > 120) throw new Error("regression_alert_title_invalid");
  const baselineRef = (input.baselineRef ?? "").trim();
  if (baselineRef.length > 120) throw new Error("regression_alert_baseline_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("regression_alert_notes_invalid");
  let observedDelta: number | null = null;
  if (input.observedDelta !== undefined && input.observedDelta !== null) {
    const delta = Number(input.observedDelta);
    if (!Number.isFinite(delta)) throw new Error("regression_alert_delta_invalid");
    observedDelta = delta;
  }
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO regression_alerts (id, owner_id, benchmark_key, alert_title, observed_delta, baseline_ref, alert_status, notes, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'detected', ?, ?, ?)"
    ).bind(id, ownerId, benchmarkKey, alertTitle, observedDelta, baselineRef, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO regression_alert_events (id, owner_id, alert_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'regression_alert.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ benchmark_key: benchmarkKey, alert_title: alertTitle }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("regression_alert_create_failed");
  const alert = await env.DB.prepare("SELECT * FROM regression_alerts WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!alert) throw new Error("regression_alert_create_failed");
  return alert;
}

export async function listRegressionAlerts(
  env: Env,
  ownerId: string,
  filters: { status?: RegressionAlertStatus | null; benchmarkKey?: string | null; limit?: number } = {}
): Promise<RegressionAlertOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && REGRESSION_ALERT_STATUSES.has(filters.status)) {
    where.push("alert_status = ?");
    bindings.push(filters.status);
  }
  if (filters.benchmarkKey) {
    where.push("benchmark_key = ?");
    bindings.push(filters.benchmarkKey);
  }
  const [alerts, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, benchmark_key, alert_title, observed_delta, baseline_ref, alert_status, notes, created_by, updated_by, created_at, updated_at FROM regression_alerts WHERE " +
      where.join(" AND ") + " ORDER BY alert_status, created_at DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT alert_status, COUNT(*) AS count FROM regression_alerts WHERE owner_id = ? GROUP BY alert_status")
      .bind(ownerId).all<{ alert_status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (REGRESSION_ALERT_STATUSES.has(row.alert_status as RegressionAlertStatus)) byStatus[row.alert_status as RegressionAlertStatus] += count;
  }
  return { alerts: alerts.results, counts: { total, by_status: byStatus } };
}

export async function updateRegressionAlertStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  alertId: string,
  input: { status: RegressionAlertStatus }
): Promise<Record<string, unknown> | null> {
  if (!REGRESSION_ALERT_STATUSES.has(input.status)) throw new Error("regression_alert_status_invalid");
  const current = await env.DB.prepare("SELECT id, alert_status FROM regression_alerts WHERE id = ? AND owner_id = ?")
    .bind(alertId, ownerId).first<{ id: string; alert_status: string }>();
  if (!current) return null;
  if (current.alert_status === input.status) {
    return await env.DB.prepare("SELECT * FROM regression_alerts WHERE id = ? AND owner_id = ?")
      .bind(alertId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE regression_alerts SET alert_status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND alert_status = ?"
  ).bind(input.status, actorId, alertId, ownerId, current.alert_status);
  const event = env.DB.prepare(
    "INSERT INTO regression_alert_events (id, owner_id, alert_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'regression_alert.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, alertId, actorId, JSON.stringify({ from: current.alert_status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("regression_alert_update_conflict");
  return await env.DB.prepare("SELECT * FROM regression_alerts WHERE id = ? AND owner_id = ?")
    .bind(alertId, ownerId).first<Record<string, unknown>>();
}

export async function listRegressionAlertEvents(
  env: Env,
  ownerId: string,
  alertId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, alert_id, actor_id, event_type, details_json, created_at FROM regression_alert_events WHERE owner_id = ? AND alert_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, alertId, bounded).all<Record<string, unknown>>();
  return result.results;
}