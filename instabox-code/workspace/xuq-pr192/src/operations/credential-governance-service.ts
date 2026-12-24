import type { Env } from "../types";

export type CredentialEventType = "issued" | "rotated" | "revoked" | "expiring" | "expired";

export const CREDENTIAL_EVENT_TYPES: ReadonlySet<CredentialEventType> =
  new Set(["issued", "rotated", "revoked", "expiring", "expired"]);

export interface CredentialGovernanceOverview {
  events: Array<Record<string, unknown>>;
  totals: {
    event_count: number;
    by_provider: Array<{ provider_key: string; event_count: number }>;
    by_event_type: Array<{ event_type: string; event_count: number }>;
    latest_by_provider: Array<{ provider_key: string; event_type: string; expiry_date: string; recorded_at: string }>;
  };
}

export async function recordProviderCredentialEvent(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { providerKey: string; connectionId?: string | null; eventType: CredentialEventType; expiryDate?: string; notes?: string }
): Promise<Record<string, unknown>> {
  const providerKey = (input.providerKey ?? "").trim();
  if (providerKey.length < 2 || providerKey.length > 64) throw new Error("credential_event_provider_invalid");
  if (!CREDENTIAL_EVENT_TYPES.has(input.eventType)) throw new Error("credential_event_type_invalid");
  const expiryDate = (input.expiryDate ?? "").trim();
  if (expiryDate.length > 40) throw new Error("credential_event_expiry_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("credential_event_notes_invalid");
  let connectionId: string | null = null;
  if (input.connectionId) {
    connectionId = input.connectionId;
    if (connectionId.length > 128) throw new Error("credential_event_connection_invalid");
    const connection = await env.DB.prepare("SELECT id FROM ai_provider_connections WHERE id = ? AND owner_id = ?")
      .bind(connectionId, ownerId).first<{ id: string }>();
    if (!connection) throw new Error("credential_event_connection_not_found");
  }
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO provider_credential_events (id, owner_id, provider_key, connection_id, event_type, expiry_date, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, providerKey, connectionId, input.eventType, expiryDate, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("credential_event_record_failed");
  return await env.DB.prepare(
    "SELECT id, provider_key, connection_id, event_type, expiry_date, notes, recorded_by, recorded_at FROM provider_credential_events WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listProviderCredentialEvents(
  env: Env,
  ownerId: string,
  filters: { providerKey?: string | null; eventType?: CredentialEventType | null; limit?: number } = {}
): Promise<CredentialGovernanceOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.providerKey) {
    where.push("provider_key = ?");
    bindings.push(filters.providerKey);
  }
  if (filters.eventType && CREDENTIAL_EVENT_TYPES.has(filters.eventType)) {
    where.push("event_type = ?");
    bindings.push(filters.eventType);
  }
  const whereSql = where.join(" AND ");
  const [events, byProvider, byType, latest] = await Promise.all([
    env.DB.prepare(
      "SELECT id, provider_key, connection_id, event_type, expiry_date, notes, recorded_by, recorded_at FROM provider_credential_events WHERE " +
      whereSql + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT provider_key, COUNT(*) AS event_count FROM provider_credential_events WHERE " +
      whereSql + " GROUP BY provider_key ORDER BY provider_key"
    ).bind(...bindings).all<{ provider_key: string; event_count: number }>(),
    env.DB.prepare(
      "SELECT event_type, COUNT(*) AS event_count FROM provider_credential_events WHERE " +
      whereSql + " GROUP BY event_type ORDER BY event_count DESC, event_type"
    ).bind(...bindings).all<{ event_type: string; event_count: number }>(),
    env.DB.prepare(
      "SELECT provider_key, event_type, expiry_date, recorded_at FROM provider_credential_events WHERE " +
      whereSql.replace(/owner_id = \?/, "owner_id = ?") + " AND recorded_at = (SELECT MAX(e2.recorded_at) FROM provider_credential_events e2 WHERE e2.owner_id = provider_credential_events.owner_id AND e2.provider_key = provider_credential_events.provider_key) ORDER BY provider_key"
    ).bind(...bindings).all<{ provider_key: string; event_type: string; expiry_date: string; recorded_at: string }>()
  ]);
  return {
    events: events.results,
    totals: {
      event_count: events.results.length,
      by_provider: byProvider.results.map((row) => ({ provider_key: row.provider_key, event_count: Number(row.event_count ?? 0) })),
      by_event_type: byType.results.map((row) => ({ event_type: row.event_type, event_count: Number(row.event_count ?? 0) })),
      latest_by_provider: latest.results
    }
  };
}