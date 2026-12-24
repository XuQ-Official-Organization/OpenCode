import type { Env } from "../types";

export type WebhookEndpointStatus = "active" | "paused" | "disabled";

export const WEBHOOK_ENDPOINT_STATUSES: ReadonlySet<WebhookEndpointStatus> = new Set(["active", "paused", "disabled"]);

export interface WebhookEndpointOverview {
  endpoints: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<WebhookEndpointStatus, number> };
}

const emptyStatusCounts = (): Record<WebhookEndpointStatus, number> => ({ active: 0, paused: 0, disabled: 0 });

export async function createWebhookEndpoint(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { webhookKey: string; webhookName: string; targetUrl: string; eventTypes?: string }
): Promise<Record<string, unknown>> {
  const webhookKey = (input.webhookKey ?? "").trim();
  if (webhookKey.length < 1 || webhookKey.length > 60) throw new Error("webhook_key_invalid");
  const webhookName = (input.webhookName ?? "").trim();
  if (webhookName.length < 1 || webhookName.length > 120) throw new Error("webhook_name_invalid");
  const targetUrl = (input.targetUrl ?? "").trim();
  if (targetUrl.length < 1 || targetUrl.length > 500) throw new Error("webhook_url_invalid");
  if (!targetUrl.startsWith("https://")) throw new Error("webhook_url_not_https");
  const eventTypes = (input.eventTypes ?? "").trim();
  if (eventTypes.length > 1000) throw new Error("webhook_events_invalid");
  const duplicate = await env.DB.prepare("SELECT id FROM webhook_endpoints WHERE owner_id = ? AND webhook_key = ?")
    .bind(ownerId, webhookKey).first<{ id: string }>();
  if (duplicate) throw new Error("webhook_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO webhook_endpoints (id, owner_id, webhook_key, webhook_name, target_url, event_types, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)"
    ).bind(id, ownerId, webhookKey, webhookName, targetUrl, eventTypes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO webhook_endpoint_events (id, owner_id, endpoint_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'webhook.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ webhook_key: webhookKey, webhook_name: webhookName }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("webhook_create_failed");
  const endpoint = await env.DB.prepare("SELECT * FROM webhook_endpoints WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!endpoint) throw new Error("webhook_create_failed");
  return endpoint;
}

export async function listWebhookEndpoints(
  env: Env,
  ownerId: string,
  filters: { status?: WebhookEndpointStatus | null; limit?: number } = {}
): Promise<WebhookEndpointOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && WEBHOOK_ENDPOINT_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  const [endpoints, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, webhook_key, webhook_name, target_url, event_types, status, created_by, updated_by, created_at, updated_at FROM webhook_endpoints WHERE " +
      where.join(" AND ") + " ORDER BY status, webhook_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM webhook_endpoints WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (WEBHOOK_ENDPOINT_STATUSES.has(row.status as WebhookEndpointStatus)) byStatus[row.status as WebhookEndpointStatus] += count;
  }
  return { endpoints: endpoints.results, counts: { total, by_status: byStatus } };
}

export async function updateWebhookEndpointStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  endpointId: string,
  input: { status: WebhookEndpointStatus }
): Promise<Record<string, unknown> | null> {
  if (!WEBHOOK_ENDPOINT_STATUSES.has(input.status)) throw new Error("webhook_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM webhook_endpoints WHERE id = ? AND owner_id = ?")
    .bind(endpointId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM webhook_endpoints WHERE id = ? AND owner_id = ?")
      .bind(endpointId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE webhook_endpoints SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, endpointId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO webhook_endpoint_events (id, owner_id, endpoint_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'webhook.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, endpointId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("webhook_update_conflict");
  return await env.DB.prepare("SELECT * FROM webhook_endpoints WHERE id = ? AND owner_id = ?")
    .bind(endpointId, ownerId).first<Record<string, unknown>>();
}

export async function listWebhookEndpointEvents(
  env: Env,
  ownerId: string,
  endpointId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, endpoint_id, actor_id, event_type, details_json, created_at FROM webhook_endpoint_events WHERE owner_id = ? AND endpoint_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, endpointId, bounded).all<Record<string, unknown>>();
  return result.results;
}