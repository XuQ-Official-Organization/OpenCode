import type { Env } from "../types";
import { getAnalyticsOverview, type AnalyticsOverview } from "./analytics-service";

export interface AnalyticsSnapshot {
  id: string;
  captured_at: string;
  metrics: AnalyticsOverview;
}

function isAnalyticsOverview(value: unknown): value is AnalyticsOverview {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const metrics = value as Record<string, unknown>;
  if (typeof metrics.generatedAt !== "string" || !metrics.generatedAt) return false;
  const totals = metrics.totals;
  if (!totals || typeof totals !== "object" || Array.isArray(totals)) return false;
  const totalKeys = [
    "tasks", "openTasks", "overdueTasks", "agents", "knowledgeDocuments",
    "orchestrationPlans", "taskRuns", "providerConnections", "discoveredResources",
    "activityEvents7d"
  ];
  const totalRecord = totals as Record<string, unknown>;
  if (!totalKeys.every((key) => typeof totalRecord[key] === "number" &&
    Number.isSafeInteger(totalRecord[key]) && (totalRecord[key] as number) >= 0)) return false;

  const rowArrays = [
    "tasksByStatus", "tasksByPriority", "agentsByStatus", "knowledgeByStatus",
    "plansByStatus", "runsByStatus", "connectionsByProvider", "resourcesByProvider"
  ];
  return rowArrays.every((key) => {
    const rows = metrics[key];
    return Array.isArray(rows) && rows.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const row = item as Record<string, unknown>;
      return typeof row.count === "number" && Number.isSafeInteger(row.count) && row.count >= 0 &&
        ["status", "priority", "provider_key", "resource_type"].every((field) =>
          row[field] === undefined || typeof row[field] === "string");
    });
  });
}

export async function captureAnalyticsSnapshot(
  env: Env,
  ownerId: string,
  source: "manual" | "scheduled" = "manual",
  scheduledAt?: number
): Promise<AnalyticsSnapshot> {
  const metrics = await getAnalyticsOverview(env, ownerId);
  const serialized = JSON.stringify(metrics);
  if (new TextEncoder().encode(serialized).byteLength > 65_536) {
    throw new Error("analytics_snapshot_too_large");
  }
  const id = crypto.randomUUID();
  const capturedAt = source === "scheduled"
    ? new Date(scheduledAt ?? Date.now()).toISOString()
    : null;
  if (source === "scheduled" && !Number.isFinite(Date.parse(capturedAt ?? ""))) {
    throw new Error("analytics_snapshot_schedule_time_invalid");
  }
  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO analytics_snapshots (id, owner_id, captured_at, metrics_json, capture_source) VALUES (?, ?, COALESCE(?, CURRENT_TIMESTAMP), ?, ?)"
  ).bind(id, ownerId, capturedAt, serialized, source).run();
  if ((result.meta?.changes ?? 0) !== 1) {
    if (source !== "scheduled" || !capturedAt) throw new Error("analytics_snapshot_failed");
    const existing = await env.DB.prepare(
      "SELECT id, captured_at, metrics_json FROM analytics_snapshots WHERE owner_id = ? AND capture_source = 'scheduled' AND date(captured_at) = date(?) ORDER BY captured_at DESC LIMIT 1"
    ).bind(ownerId, capturedAt).first<{ id: string; captured_at: string; metrics_json: string }>();
    if (!existing) throw new Error("analytics_snapshot_failed");
    let existingMetrics: unknown;
    try { existingMetrics = JSON.parse(existing.metrics_json); } catch { throw new Error("analytics_snapshot_invalid"); }
    if (!isAnalyticsOverview(existingMetrics)) throw new Error("analytics_snapshot_invalid");
    return { id: existing.id, captured_at: existing.captured_at, metrics: existingMetrics };
  }
  const row = await env.DB.prepare(
    "SELECT captured_at FROM analytics_snapshots WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<{ captured_at: string }>();
  if (!row) throw new Error("analytics_snapshot_failed");
  return { id, captured_at: row.captured_at, metrics };
}

export async function listAnalyticsSnapshots(env: Env, ownerId: string): Promise<AnalyticsSnapshot[]> {
  const rows = await env.DB.prepare(
    "SELECT id, captured_at, metrics_json FROM analytics_snapshots WHERE owner_id = ? ORDER BY captured_at DESC LIMIT 90"
  ).bind(ownerId).all<{ id: string; captured_at: string; metrics_json: string }>();
  return rows.results.flatMap((row) => {
    try {
      const metrics = JSON.parse(row.metrics_json) as AnalyticsOverview;
      if (!isAnalyticsOverview(metrics)) return [];
      return [{ id: row.id, captured_at: row.captured_at, metrics }];
    } catch {
      return [];
    }
  });
}


/**
 * Capture one immutable daily snapshot for each active workspace. The database
 * unique index makes retries and overlapping scheduled invocations idempotent.
 * This path only reads canonical analytics records and writes analytics snapshots;
 * it never invokes agents, providers, automations, or MCP tools.
 */
export async function captureScheduledAnalyticsSnapshots(
  env: Env,
  scheduledTime: number
): Promise<{ organizations: number; captured: number; failed: number }> {
  const scheduledAt = new Date(scheduledTime);
  if (!Number.isFinite(scheduledAt.getTime())) throw new Error("analytics_snapshot_schedule_time_invalid");
  // Keyset pagination avoids silently skipping workspaces beyond the first
  // page and remains stable when organization IDs are inserted between pages.
  const pageSize = 100;
  let afterId = "";
  let organizationCount = 0;
  let captured = 0;
  let failed = 0;
  while (true) {
    const page = await env.DB.prepare(
      "SELECT id FROM organizations WHERE status = 'active' AND id > ? ORDER BY id LIMIT ?"
    ).bind(afterId, pageSize).all<{ id: string }>();
    if (page.results.length === 0) break;

    const nextAfterId = page.results[page.results.length - 1]?.id;
    if (!nextAfterId || nextAfterId <= afterId) {
      throw new Error("analytics_snapshot_pagination_cursor_invalid");
    }
    organizationCount += page.results.length;

    for (const organization of page.results) {
      try {
        await captureAnalyticsSnapshot(env, organization.id, "scheduled", scheduledAt.getTime());
        captured += 1;
      } catch {
        failed += 1;
      }
    }

    afterId = nextAfterId;
    if (page.results.length < pageSize) break;
  }
  return { organizations: organizationCount, captured, failed };
}
