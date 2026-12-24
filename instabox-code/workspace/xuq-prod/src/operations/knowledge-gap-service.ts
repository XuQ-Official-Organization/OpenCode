import type { Env } from "../types";

export type KnowledgeGapPriority = "low" | "medium" | "high" | "critical";
export type KnowledgeGapStatus = "open" | "investigating" | "resolved";

export const KNOWLEDGE_GAP_PRIORITIES: ReadonlySet<KnowledgeGapPriority> = new Set(["low", "medium", "high", "critical"]);
export const KNOWLEDGE_GAP_STATUSES: ReadonlySet<KnowledgeGapStatus> = new Set(["open", "investigating", "resolved"]);

export interface KnowledgeGapOverview {
  gaps: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<KnowledgeGapStatus, number>; by_priority: Record<KnowledgeGapPriority, number>; open_critical: number };
}

const emptyStatusCounts = (): Record<KnowledgeGapStatus, number> => ({ open: 0, investigating: 0, resolved: 0 });
const emptyPriorityCounts = (): Record<KnowledgeGapPriority, number> => ({ low: 0, medium: 0, high: 0, critical: 0 });

export async function createKnowledgeGap(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { topic: string; description?: string; priority?: KnowledgeGapPriority; sourceHint?: string }
): Promise<Record<string, unknown>> {
  const topic = (input.topic ?? "").trim();
  const description = (input.description ?? "").trim();
  const sourceHint = (input.sourceHint ?? "").trim();
  const priority = input.priority ?? "medium";
  if (topic.length < 1 || topic.length > 160) throw new Error("knowledge_gap_topic_invalid");
  if (description.length > 2000) throw new Error("knowledge_gap_description_invalid");
  if (sourceHint.length > 240) throw new Error("knowledge_gap_source_invalid");
  if (!KNOWLEDGE_GAP_PRIORITIES.has(priority)) throw new Error("knowledge_gap_priority_invalid");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO knowledge_gaps (id, owner_id, topic, description, priority, status, source_hint, created_by, updated_by) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?)"
    ).bind(id, ownerId, topic, description, priority, sourceHint, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO knowledge_gap_events (id, owner_id, gap_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'knowledge_gap.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ topic, priority, source_hint: sourceHint }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("knowledge_gap_create_failed");
  const gap = await env.DB.prepare("SELECT * FROM knowledge_gaps WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!gap) throw new Error("knowledge_gap_create_failed");
  return gap;
}

export async function listKnowledgeGaps(
  env: Env,
  ownerId: string,
  filters: { status?: KnowledgeGapStatus | null; priority?: KnowledgeGapPriority | null; limit?: number } = {}
): Promise<KnowledgeGapOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && KNOWLEDGE_GAP_STATUSES.has(filters.status)) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.priority && KNOWLEDGE_GAP_PRIORITIES.has(filters.priority)) {
    where.push("priority = ?");
    bindings.push(filters.priority);
  }
  const [gaps, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, topic, description, priority, status, source_hint, resolution_notes, created_by, updated_by, created_at, updated_at FROM knowledge_gaps WHERE " +
      where.join(" AND ") + " ORDER BY CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, created_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT status, priority, COUNT(*) AS count FROM knowledge_gaps WHERE owner_id = ? GROUP BY status, priority")
      .bind(ownerId).all<{ status: string; priority: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  const byPriority = emptyPriorityCounts();
  let total = 0;
  let openCritical = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (KNOWLEDGE_GAP_STATUSES.has(row.status as KnowledgeGapStatus)) byStatus[row.status as KnowledgeGapStatus] += count;
    if (KNOWLEDGE_GAP_PRIORITIES.has(row.priority as KnowledgeGapPriority)) byPriority[row.priority as KnowledgeGapPriority] += count;
    if (row.priority === "critical" && row.status === "open") openCritical += count;
  }
  return { gaps: gaps.results, counts: { total, by_status: byStatus, by_priority: byPriority, open_critical: openCritical } };
}

export async function updateKnowledgeGapStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  gapId: string,
  input: { status: KnowledgeGapStatus; resolutionNotes?: string }
): Promise<Record<string, unknown> | null> {
  const resolutionNotes = (input.resolutionNotes ?? "").trim();
  if (resolutionNotes.length > 2000) throw new Error("knowledge_gap_resolution_invalid");
  if (!KNOWLEDGE_GAP_STATUSES.has(input.status)) throw new Error("knowledge_gap_status_invalid");
  const current = await env.DB.prepare("SELECT id, status FROM knowledge_gaps WHERE id = ? AND owner_id = ?")
    .bind(gapId, ownerId).first<{ id: string; status: string }>();
  if (!current) return null;
  if (current.status === input.status && resolutionNotes === "") {
    return await env.DB.prepare("SELECT * FROM knowledge_gaps WHERE id = ? AND owner_id = ?")
      .bind(gapId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE knowledge_gaps SET status = ?, resolution_notes = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
  ).bind(input.status, resolutionNotes, actorId, gapId, ownerId, current.status);
  const event = env.DB.prepare(
    "INSERT INTO knowledge_gap_events (id, owner_id, gap_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'knowledge_gap.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, gapId, actorId, JSON.stringify({ from: current.status, to: input.status, resolution_notes: resolutionNotes }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("knowledge_gap_update_conflict");
  return await env.DB.prepare("SELECT * FROM knowledge_gaps WHERE id = ? AND owner_id = ?")
    .bind(gapId, ownerId).first<Record<string, unknown>>();
}

export async function listKnowledgeGapEvents(
  env: Env,
  ownerId: string,
  gapId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, gap_id, actor_id, event_type, details_json, created_at FROM knowledge_gap_events WHERE owner_id = ? AND gap_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, gapId, bounded).all<Record<string, unknown>>();
  return result.results;
}