import type { Env } from "../types";

export type ContextualHelpStatus = "draft" | "published" | "archived";

export const CONTEXTUAL_HELP_STATUSES: ReadonlySet<ContextualHelpStatus> = new Set(["draft", "published", "archived"]);

export interface ContextualHelpOverview {
  entries: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<ContextualHelpStatus, number> };
}

const emptyStatusCounts = (): Record<ContextualHelpStatus, number> => ({ draft: 0, published: 0, archived: 0 });

export async function createContextualHelpEntry(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { entryKey: string; viewScope: string; title: string; body?: string }
): Promise<Record<string, unknown>> {
  const entryKey = (input.entryKey ?? "").trim();
  if (entryKey.length < 1 || entryKey.length > 60) throw new Error("contextual_help_key_invalid");
  const viewScope = (input.viewScope ?? "").trim();
  if (viewScope.length < 1 || viewScope.length > 40) throw new Error("contextual_help_scope_invalid");
  const title = (input.title ?? "").trim();
  if (title.length < 1 || title.length > 160) throw new Error("contextual_help_title_invalid");
  const body = (input.body ?? "").trim();
  if (body.length > 4000) throw new Error("contextual_help_body_invalid");
  const duplicate = await env.DB.prepare("SELECT id FROM contextual_help_entries WHERE owner_id = ? AND entry_key = ?")
    .bind(ownerId, entryKey).first<{ id: string }>();
  if (duplicate) throw new Error("contextual_help_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO contextual_help_entries (id, owner_id, entry_key, view_scope, title, body, status, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)"
    ).bind(id, ownerId, entryKey, viewScope, title, body, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO contextual_help_events (id, owner_id, entry_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'contextual_help.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ entry_key: entryKey, view_scope: viewScope }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("contextual_help_create_failed");
  const entry = await env.DB.prepare("SELECT * FROM contextual_help_entries WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!entry) throw new Error("contextual_help_create_failed");
  return entry;
}

export async function listContextualHelpEntries(
  env: Env,
  ownerId: string,
  filters: { status?: ContextualHelpStatus | null; viewScope?: string | null; limit?: number } = {}
): Promise<ContextualHelpOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && CONTEXTUAL_HELP_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.viewScope) {
    where.push("view_scope = ?");
    bindings.push(filters.viewScope);
  }
  const [entries, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, entry_key, view_scope, title, body, status, created_by, updated_by, created_at, updated_at FROM contextual_help_entries WHERE " +
      where.join(" AND ") + " ORDER BY view_scope, entry_key LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM contextual_help_entries WHERE owner_id = ? GROUP BY status")
      .bind(ownerId).all<{ status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (CONTEXTUAL_HELP_STATUSES.has(row.status as ContextualHelpStatus)) byStatus[row.status as ContextualHelpStatus] += count;
  }
  return { entries: entries.results, counts: { total, by_status: byStatus } };
}

export async function updateContextualHelpStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  entryId: string,
  input: { status: ContextualHelpStatus }
): Promise<Record<string, unknown> | null> {
  if (!CONTEXTUAL_HELP_STATUSES.has(input.status)) throw new Error("contextual_help_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM contextual_help_entries WHERE id = ? AND owner_id = ?")
    .bind(entryId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status) {
    return await env.DB.prepare("SELECT * FROM contextual_help_entries WHERE id = ? AND owner_id = ?")
      .bind(entryId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE contextual_help_entries SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, actorId, entryId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO contextual_help_events (id, owner_id, entry_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'contextual_help.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, entryId, actorId, JSON.stringify({ from: current.status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("contextual_help_update_conflict");
  return await env.DB.prepare("SELECT * FROM contextual_help_entries WHERE id = ? AND owner_id = ?")
    .bind(entryId, ownerId).first<Record<string, unknown>>();
}

export async function listContextualHelpEvents(
  env: Env,
  ownerId: string,
  entryId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, entry_id, actor_id, event_type, details_json, created_at FROM contextual_help_events WHERE owner_id = ? AND entry_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, entryId, bounded).all<Record<string, unknown>>();
  return result.results;
}