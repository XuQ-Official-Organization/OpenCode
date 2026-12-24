import type { Env } from "../types";


export type KnowledgeStatus = "draft" | "published" | "archived";
export type KnowledgeSourceType = "note" | "link";

export interface KnowledgeDocument {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  content: string;
  source_type: KnowledgeSourceType;
  source_url: string | null;
  status: KnowledgeStatus;
  tags_json: string;
  current_version: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeInput {
  title?: string;
  description?: string;
  content?: string;
  sourceType?: KnowledgeSourceType;
  sourceUrl?: string | null;
  status?: KnowledgeStatus;
  tags?: string[];
}

export const KNOWLEDGE_STATUSES = new Set<KnowledgeStatus>(["draft", "published", "archived"]);
export const KNOWLEDGE_SOURCE_TYPES = new Set<KnowledgeSourceType>(["note", "link"]);

export interface KnowledgeSearchTokenRow {
  token: string;
  title_hits: number;
  description_hits: number;
  content_hits: number;
  tag_hits: number;
}

const MAX_TOKEN_CODE_POINTS = 64;
export const MAX_KNOWLEDGE_SEARCH_TOKENS_PER_DOCUMENT = 512;

const countKnowledgeTokens = (value: string): Map<string, number> => {
  const counts = new Map<string, number>();
  const normalized = value.normalize("NFKC").toLocaleLowerCase("und");
  for (const match of normalized.matchAll(/[\p{L}\p{N}]+/gu)) {
    const token = match[0];
    if ([...token].length > MAX_TOKEN_CODE_POINTS) continue;
    counts.set(token, Math.min(1000, (counts.get(token) ?? 0) + 1));
  }
  return counts;
};

const parseKnowledgeTags = (tagsJson: string): string[] => {
  try {
    const parsed: unknown = JSON.parse(tagsJson);
    return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === "string") : [];
  } catch {
    return [];
  }
};

/** Deterministic, bounded, portable tokenization. No database or network access. */
export function buildKnowledgeSearchTokenRows(input: {
  title: string;
  description: string;
  content: string;
  tagsJson: string;
}): KnowledgeSearchTokenRow[] {
  const title = countKnowledgeTokens(input.title);
  const description = countKnowledgeTokens(input.description);
  const content = countKnowledgeTokens(input.content);
  const tags = countKnowledgeTokens(parseKnowledgeTags(input.tagsJson).join(" "));
  const tokens = new Set([...title.keys(), ...description.keys(), ...content.keys(), ...tags.keys()]);
  return [...tokens].sort().slice(0, MAX_KNOWLEDGE_SEARCH_TOKENS_PER_DOCUMENT).map((token) => ({
    token,
    title_hits: title.get(token) ?? 0,
    description_hits: description.get(token) ?? 0,
    content_hits: content.get(token) ?? 0,
    tag_hits: tags.get(token) ?? 0
  }));
}

export const validateKnowledgeSourceUrl = (value: string | null): string | null => {
  if (!value) return null;
  if (value.length > 2048) throw new Error("knowledge_source_url_invalid");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("knowledge_source_url_invalid"); }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
    throw new Error("knowledge_source_url_invalid");
  }
  return url.toString();
};

const normalizeTags = (tags: unknown): string[] => {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().slice(0, 40))
    .filter(Boolean))].slice(0, 20);
};

export const KNOWLEDGE_STATUS_TRANSITIONS: Record<KnowledgeStatus, readonly KnowledgeStatus[]> = {
  draft: ["published", "archived"],
  published: ["draft", "archived"],
  archived: ["draft"]
};
export const canTransitionKnowledgeStatus = (from: KnowledgeStatus, to: KnowledgeStatus): boolean => from === to || KNOWLEDGE_STATUS_TRANSITIONS[from].includes(to);

const hasKnowledgeSearchIndex = async (env: Env): Promise<boolean> => {
  const result = await env.DB.prepare(
    "SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type = 'table' AND name IN ('knowledge_search_tokens', 'knowledge_search_index_documents')"
  ).first<{ table_count: number }>();
  return Number(result?.table_count ?? 0) === 2;
};

const knowledgeSearchIndexStatements = (
  env: Env, ownerId: string, documentId: string, rows: KnowledgeSearchTokenRow[],
  expected?: { version: number; title: string; description: string; content: string; tagsJson: string }
) => {
  const statements = expected ? [
    env.DB.prepare(
      "DELETE FROM knowledge_search_tokens WHERE owner_id = ? AND document_id = ? AND EXISTS (SELECT 1 FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = ? AND title = ? AND description = ? AND content = ? AND tags_json = ?)"
    ).bind(ownerId, documentId, documentId, ownerId, expected.version, expected.title, expected.description, expected.content, expected.tagsJson),
    env.DB.prepare(
      "DELETE FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ? AND EXISTS (SELECT 1 FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = ? AND title = ? AND description = ? AND content = ? AND tags_json = ?)"
    ).bind(ownerId, documentId, documentId, ownerId, expected.version, expected.title, expected.description, expected.content, expected.tagsJson)
  ] : [];
  for (let offset = 0; offset < rows.length; offset += 70) {
    const chunk = rows.slice(offset, offset + 70);
    const values = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?)").join(", ");
    const bindings = chunk.flatMap((row) => [
      ownerId, documentId, row.token, row.title_hits, row.description_hits, row.content_hits, row.tag_hits
    ]);
    if (expected) {
      const selects = chunk.map(() =>
        "SELECT ?, id, ?, ?, ?, ?, ? FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = ? AND title = ? AND description = ? AND content = ? AND tags_json = ?"
      ).join(" UNION ALL ");
      const guardedBindings = chunk.flatMap((row) => [
        ownerId, row.token, row.title_hits, row.description_hits, row.content_hits, row.tag_hits,
        documentId, ownerId, expected.version, expected.title, expected.description, expected.content, expected.tagsJson
      ]);
      statements.push(env.DB.prepare(
        "INSERT INTO knowledge_search_tokens (owner_id, document_id, token, title_hits, description_hits, content_hits, tag_hits) " + selects
      ).bind(...guardedBindings));
    } else {
      statements.push(env.DB.prepare(
        "INSERT INTO knowledge_search_tokens (owner_id, document_id, token, title_hits, description_hits, content_hits, tag_hits) VALUES " + values
      ).bind(...bindings));
    }
  }
  const version = expected?.version ?? 1;
  const markerGuard = expected
    ? " AND title = ? AND description = ? AND content = ? AND tags_json = ?"
    : "";
  const markerBindings = expected
    ? [expected.title, expected.description, expected.content, expected.tagsJson]
    : [];
  statements.push(env.DB.prepare(
    "INSERT INTO knowledge_search_index_documents (owner_id, document_id, indexed_version, token_count, verified_at, updated_at) " +
    "SELECT ?, id, current_version, ?, NULL, CURRENT_TIMESTAMP FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = ?" +
    markerGuard +
    " ON CONFLICT(owner_id, document_id) DO UPDATE SET indexed_version = excluded.indexed_version, token_count = excluded.token_count, verified_at = NULL, updated_at = CURRENT_TIMESTAMP"
  ).bind(ownerId, rows.length, documentId, ownerId, version, ...markerBindings));
  return statements;
};

export interface KnowledgeSearchIndexBackfillResult {
  processed: number;
  next_cursor: string | null;
  complete: boolean;
}

export interface KnowledgeSearchIndexStatus {
  total_documents: number;
  verified_documents: number;
  pending_documents: number;
  ready: boolean;
}

export async function backfillKnowledgeSearchIndex(
  env: Env, ownerId: string, cursor = "", limit = 10
): Promise<KnowledgeSearchIndexBackfillResult> {
  const safeLimit = Math.max(1, Math.min(10, Number.isFinite(limit) ? Math.trunc(limit) : 10));
  const page = await env.DB.prepare(
    "SELECT id, current_version, title, description, content, tags_json FROM knowledge_documents WHERE owner_id = ? AND id > ? ORDER BY id LIMIT ?"
  ).bind(ownerId, cursor, safeLimit).all<Pick<KnowledgeDocument, "id" | "current_version" | "title" | "description" | "content" | "tags_json">>();
  const documents = page.results;
  for (const document of documents) {
    const rows = buildKnowledgeSearchTokenRows({
      title: document.title,
      description: document.description,
      content: document.content,
      tagsJson: document.tags_json
    });
    await env.DB.batch(knowledgeSearchIndexStatements(env, ownerId, document.id, rows, {
      version: document.current_version,
      title: document.title,
      description: document.description,
      content: document.content,
      tagsJson: document.tags_json
    }));
  }
  return {
    processed: documents.length,
    next_cursor: documents.length ? documents[documents.length - 1]!.id : null,
    complete: documents.length < safeLimit
  };
}

export async function getKnowledgeSearchIndexStatus(
  env: Env, ownerId: string
): Promise<KnowledgeSearchIndexStatus> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total_documents, " +
    "SUM(CASE WHEN i.document_id IS NOT NULL AND i.indexed_version = d.current_version AND i.verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verified_documents " +
    "FROM knowledge_documents d LEFT JOIN knowledge_search_index_documents i ON i.owner_id = d.owner_id AND i.document_id = d.id " +
    "WHERE d.owner_id = ?"
  ).bind(ownerId).first<{ total_documents: number; verified_documents: number }>();
  const total = Number(row?.total_documents ?? 0);
  const verified = Number(row?.verified_documents ?? 0);
  return {
    total_documents: total,
    verified_documents: verified,
    pending_documents: Math.max(0, total - verified),
    ready: total === verified
  };
}

export interface KnowledgeSearchIndexVerificationResult {
  checked: number;
  verified: number;
  mismatched: number;
  next_cursor: string | null;
  complete: boolean;
}

export async function verifyKnowledgeSearchIndex(
  env: Env, ownerId: string, cursor = "", limit = 10
): Promise<KnowledgeSearchIndexVerificationResult> {
  const safeLimit = Math.max(1, Math.min(10, Number.isFinite(limit) ? Math.trunc(limit) : 10));
  const page = await env.DB.prepare(
    "SELECT d.id, d.current_version, d.title, d.description, d.content, d.tags_json " +
    "FROM knowledge_documents d WHERE d.owner_id = ? AND d.id > ? ORDER BY d.id LIMIT ?"
  ).bind(ownerId, cursor, safeLimit).all<Pick<KnowledgeDocument, "id" | "current_version" | "title" | "description" | "content" | "tags_json">>();
  let verified = 0;
  let mismatched = 0;
  for (const document of page.results) {
    const [tokenResult, marker] = await Promise.all([
      env.DB.prepare(
        "SELECT token, title_hits, description_hits, content_hits, tag_hits FROM knowledge_search_tokens WHERE owner_id = ? AND document_id = ? ORDER BY token"
      ).bind(ownerId, document.id).all<KnowledgeSearchTokenRow>(),
      env.DB.prepare(
        "SELECT indexed_version, token_count FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ?"
      ).bind(ownerId, document.id).first<{ indexed_version: number; token_count: number }>()
    ]);
    const expectedRows = buildKnowledgeSearchTokenRows({
      title: document.title,
      description: document.description,
      content: document.content,
      tagsJson: document.tags_json
    });
    const actualRows = tokenResult.results.map((row) => ({
      token: row.token,
      title_hits: Number(row.title_hits),
      description_hits: Number(row.description_hits),
      content_hits: Number(row.content_hits),
      tag_hits: Number(row.tag_hits)
    })).sort((left, right) => left.token < right.token ? -1 : left.token > right.token ? 1 : 0);
    const exact = marker !== null &&
      Number(marker.indexed_version) === document.current_version &&
      Number(marker.token_count) === expectedRows.length &&
      JSON.stringify(actualRows) === JSON.stringify(expectedRows);
    if (exact) {
      const result = await env.DB.prepare(
        "UPDATE knowledge_search_index_documents SET verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP " +
        "WHERE owner_id = ? AND document_id = ? AND indexed_version = ? AND EXISTS (" +
        "SELECT 1 FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = ? AND title = ? AND description = ? AND content = ? AND tags_json = ?)"
      ).bind(ownerId, document.id, document.current_version, document.id, ownerId,
        document.current_version, document.title, document.description, document.content, document.tags_json).run();
      if ((result.meta?.changes ?? 0) === 1) verified++;
      else mismatched++;
    } else {
      await env.DB.prepare(
        "UPDATE knowledge_search_index_documents SET verified_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE owner_id = ? AND document_id = ?"
      ).bind(ownerId, document.id).run();
      mismatched++;
    }
  }
  return {
    checked: page.results.length,
    verified,
    mismatched,
    next_cursor: page.results.length ? page.results[page.results.length - 1]!.id : null,
    complete: page.results.length < safeLimit
  };
}


export type KnowledgeFreshnessState = "fresh" | "aging" | "stale";
export interface KnowledgeFreshnessItem {
  id: string;
  title: string;
  status: KnowledgeStatus;
  source_type: KnowledgeSourceType;
  current_version: number;
  updated_at: string;
  days_since_update: number;
  freshness: KnowledgeFreshnessState;
}
export interface KnowledgeFreshnessReport {
  generated_at: string;
  thresholds: { aging_after_days: number; stale_after_days: number };
  summary: { total_documents: number; fresh_documents: number; aging_documents: number; stale_documents: number };
  review_queue: KnowledgeFreshnessItem[];
  review_queue_truncated: boolean;
}
export function classifyKnowledgeFreshness(updatedAt: string, nowMs = Date.now()): {
  days_since_update: number; freshness: KnowledgeFreshnessState
} {
  const timestamp = Date.parse(updatedAt);
  if (!Number.isFinite(timestamp)) return { days_since_update: 0, freshness: "fresh" };
  const days = Math.max(0, Math.floor((nowMs - timestamp) / 86_400_000));
  return {
    days_since_update: days,
    freshness: days >= 90 ? "stale" : days >= 60 ? "aging" : "fresh"
  };
}
export async function getKnowledgeFreshnessReport(
  env: Env, ownerId: string, nowMs = Date.now()
): Promise<KnowledgeFreshnessReport> {
  const nowIso = new Date(nowMs).toISOString();
  const [counts, queue] = await Promise.all([
    env.DB.prepare(
      "SELECT COUNT(*) AS total_documents, SUM(CASE WHEN julianday(?) - julianday(updated_at) < 60 THEN 1 ELSE 0 END) AS fresh_documents, SUM(CASE WHEN julianday(?) - julianday(updated_at) >= 60 AND julianday(?) - julianday(updated_at) < 90 THEN 1 ELSE 0 END) AS aging_documents, SUM(CASE WHEN julianday(?) - julianday(updated_at) >= 90 THEN 1 ELSE 0 END) AS stale_documents FROM knowledge_documents WHERE owner_id = ? AND status = 'published'"
    ).bind(nowIso, nowIso, nowIso, nowIso, ownerId).first<{
      total_documents: number; fresh_documents: number; aging_documents: number; stale_documents: number;
    }>(),
    env.DB.prepare(
      "SELECT id, title, status, source_type, current_version, updated_at, CAST(julianday(?) - julianday(updated_at) AS INTEGER) AS days_since_update FROM knowledge_documents WHERE owner_id = ? AND status = 'published' AND julianday(?) - julianday(updated_at) >= 60 ORDER BY updated_at ASC LIMIT 25"
    ).bind(nowIso, ownerId, nowIso).all<{
      id: string; title: string; status: KnowledgeStatus; source_type: KnowledgeSourceType;
      current_version: number; updated_at: string; days_since_update: number;
    }>()
  ]);
  const reviewQueue = queue.results.map((item) => ({
    ...item,
    ...classifyKnowledgeFreshness(item.updated_at, nowMs)
  }));
  const total = Number(counts?.total_documents ?? 0);
  const fresh = Number(counts?.fresh_documents ?? 0);
  const aging = Number(counts?.aging_documents ?? 0);
  const stale = Number(counts?.stale_documents ?? 0);
  return {
    generated_at: nowIso,
    thresholds: { aging_after_days: 60, stale_after_days: 90 },
    summary: {
      total_documents: total,
      fresh_documents: fresh,
      aging_documents: aging,
      stale_documents: stale
    },
    review_queue: reviewQueue,
    review_queue_truncated: aging + stale > reviewQueue.length
  };
}

export type KnowledgeRelationshipType = "related" | "depends_on" | "supersedes" | "supports" | "contradicts";
export const KNOWLEDGE_RELATIONSHIP_TYPES = new Set<KnowledgeRelationshipType>([
  "related", "depends_on", "supersedes", "supports", "contradicts"
]);

export interface KnowledgeRelationshipInput {
  sourceDocumentId: string;
  targetDocumentId: string;
  relationshipType: KnowledgeRelationshipType;
  description?: string;
}

export interface KnowledgeRelationshipGraph {
  nodes: Array<Pick<KnowledgeDocument, "id" | "title" | "status" | "source_type" | "updated_at">>;
  edges: Array<{
    id: string;
    source_document_id: string;
    source_title: string;
    target_document_id: string;
    target_title: string;
    relationship_type: KnowledgeRelationshipType;
    description: string;
    created_at: string;
  }>;
  nodes_truncated: boolean;
  edges_truncated: boolean;
}

export async function getKnowledgeRelationshipGraph(
  env: Env, ownerId: string, nodeLimit = 200, edgeLimit = 500
): Promise<KnowledgeRelationshipGraph> {
  const safeNodeLimit = Math.max(1, Math.min(200, Number.isFinite(nodeLimit) ? Math.trunc(nodeLimit) : 200));
  const safeEdgeLimit = Math.max(1, Math.min(500, Number.isFinite(edgeLimit) ? Math.trunc(edgeLimit) : 500));
  const [nodePage, edgePage] = await Promise.all([
    env.DB.prepare(
      "SELECT id, title, status, source_type, updated_at FROM knowledge_documents WHERE owner_id = ? ORDER BY updated_at DESC, id LIMIT ?"
    ).bind(ownerId, safeNodeLimit + 1).all<Pick<KnowledgeDocument, "id" | "title" | "status" | "source_type" | "updated_at">>(),
    env.DB.prepare(
      "SELECT r.id, r.source_document_id, source.title AS source_title, r.target_document_id, target.title AS target_title, r.relationship_type, r.description, r.created_at " +
      "FROM knowledge_relationships r " +
      "JOIN knowledge_documents source ON source.id = r.source_document_id AND source.owner_id = r.owner_id " +
      "JOIN knowledge_documents target ON target.id = r.target_document_id AND target.owner_id = r.owner_id " +
      "WHERE r.owner_id = ? ORDER BY r.created_at DESC, r.id LIMIT ?"
    ).bind(ownerId, safeEdgeLimit + 1).all<KnowledgeRelationshipGraph["edges"][number]>()
  ]);
  const nodesTruncated = nodePage.results.length > safeNodeLimit;
  const nodes = nodePage.results.slice(0, safeNodeLimit);
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edgePageTruncated = edgePage.results.length > safeEdgeLimit;
  const edges = edgePage.results
    .filter((edge) => nodeIds.has(edge.source_document_id) && nodeIds.has(edge.target_document_id))
    .slice(0, safeEdgeLimit);
  return {
    nodes,
    edges,
    nodes_truncated: nodesTruncated,
    edges_truncated: edgePageTruncated || edgePage.results.length > edges.length
  };
}

export async function createKnowledgeRelationship(
  env: Env, ownerId: string, actorId: string, input: KnowledgeRelationshipInput
): Promise<{ id: string; source_document_id: string; target_document_id: string; relationship_type: KnowledgeRelationshipType; description: string }> {
  if (!KNOWLEDGE_RELATIONSHIP_TYPES.has(input.relationshipType)) throw new Error("knowledge_relationship_type_invalid");
  if (!input.sourceDocumentId || !input.targetDocumentId || input.sourceDocumentId === input.targetDocumentId) {
    throw new Error("knowledge_relationship_documents_invalid");
  }
  const description = (input.description ?? "").trim();
  if (description.length > 500) throw new Error("knowledge_relationship_description_invalid");
  const [source, target] = await Promise.all([
    env.DB.prepare("SELECT id FROM knowledge_documents WHERE id = ? AND owner_id = ?")
      .bind(input.sourceDocumentId, ownerId).first<{ id: string }>(),
    env.DB.prepare("SELECT id FROM knowledge_documents WHERE id = ? AND owner_id = ?")
      .bind(input.targetDocumentId, ownerId).first<{ id: string }>()
  ]);
  if (!source || !target) throw new Error("knowledge_document_not_found");
  const id = crypto.randomUUID();
  const details = JSON.stringify({
    relationship_id: id,
    source_document_id: input.sourceDocumentId,
    target_document_id: input.targetDocumentId,
    relationship_type: input.relationshipType,
    description
  });
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO knowledge_relationships (id, owner_id, source_document_id, target_document_id, relationship_type, description, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, ownerId, input.sourceDocumentId, input.targetDocumentId, input.relationshipType, description, actorId),
    env.DB.prepare(
      "INSERT INTO knowledge_events (id, owner_id, document_id, actor_id, event_type, details_json) VALUES (?, ?, ?, ?, 'knowledge.relationship.created', ?)"
    ).bind(crypto.randomUUID(), ownerId, input.sourceDocumentId, actorId, details),
    env.DB.prepare(
      "INSERT INTO knowledge_events (id, owner_id, document_id, actor_id, event_type, details_json) VALUES (?, ?, ?, ?, 'knowledge.relationship.created', ?)"
    ).bind(crypto.randomUUID(), ownerId, input.targetDocumentId, actorId, details)
  ]);
  return {
    id,
    source_document_id: input.sourceDocumentId,
    target_document_id: input.targetDocumentId,
    relationship_type: input.relationshipType,
    description
  };
}

export async function deleteKnowledgeRelationship(
  env: Env, ownerId: string, actorId: string, relationshipId: string
): Promise<boolean> {
  const relationship = await env.DB.prepare(
    "SELECT id, source_document_id, target_document_id, relationship_type, description FROM knowledge_relationships WHERE id = ? AND owner_id = ?"
  ).bind(relationshipId, ownerId).first<{
    id: string; source_document_id: string; target_document_id: string;
    relationship_type: KnowledgeRelationshipType; description: string;
  }>();
  if (!relationship) return false;
  const details = JSON.stringify({
    relationship_id: relationship.id,
    source_document_id: relationship.source_document_id,
    target_document_id: relationship.target_document_id,
    relationship_type: relationship.relationship_type,
    description: relationship.description
  });
  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO knowledge_events (id, owner_id, document_id, actor_id, event_type, details_json) " +
      "SELECT ?, ?, ?, ?, 'knowledge.relationship.deleted', ? WHERE EXISTS " +
      "(SELECT 1 FROM knowledge_relationships WHERE id = ? AND owner_id = ?)"
    ).bind(crypto.randomUUID(), ownerId, relationship.source_document_id, actorId, details, relationshipId, ownerId),
    env.DB.prepare(
      "INSERT INTO knowledge_events (id, owner_id, document_id, actor_id, event_type, details_json) " +
      "SELECT ?, ?, ?, ?, 'knowledge.relationship.deleted', ? WHERE EXISTS " +
      "(SELECT 1 FROM knowledge_relationships WHERE id = ? AND owner_id = ?)"
    ).bind(crypto.randomUUID(), ownerId, relationship.target_document_id, actorId, details, relationshipId, ownerId),
    env.DB.prepare("DELETE FROM knowledge_relationships WHERE id = ? AND owner_id = ?").bind(relationshipId, ownerId)
  ]);
  return (results[2]?.meta?.changes ?? 0) > 0;
}

export interface KnowledgeHistoryAnalysis {
  window_days: number;
  summary: { total_versions: number; edited_documents: number; total_events: number; active_documents: number; stale_documents: number };
  daily: Array<{ day: string; versions: number; documents_edited: number }>;
  event_types: Array<{ event_type: string; count: number }>;
  most_changed: Array<{ document_id: string; title: string; versions: number; last_changed: string }>;
  stale: Array<{ id: string; title: string; status: string; updated_at: string }>;
  generated_at: string;
}

/**
 * Descriptive, read-only history analysis. It reports observed versions/events
 * and stale-document indicators; it does not predict future changes or infer
 * semantic gaps from document content.
 */
export async function getKnowledgeHistoryAnalysis(
  env: Env, ownerId: string, requestedWindowDays = 30
): Promise<KnowledgeHistoryAnalysis> {
  const windowDays = Number.isInteger(requestedWindowDays)
    ? Math.min(90, Math.max(7, requestedWindowDays))
    : 30;
  const since = "-" + windowDays + " days";
  const [versionSummary, eventSummary, documentSummary, dailyRows, eventRows, changedRows, staleRows] = await Promise.all([
    env.DB.prepare(
      "SELECT COUNT(*) AS total_versions, COUNT(DISTINCT document_id) AS edited_documents FROM knowledge_versions WHERE owner_id = ? AND created_at >= datetime('now', ?)"
    ).bind(ownerId, since).first<{ total_versions: number; edited_documents: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS total_events FROM knowledge_events WHERE owner_id = ? AND created_at >= datetime('now', ?)"
    ).bind(ownerId, since).first<{ total_events: number }>(),
    env.DB.prepare(
      "SELECT SUM(CASE WHEN status <> 'archived' THEN 1 ELSE 0 END) AS active_documents, SUM(CASE WHEN status <> 'archived' AND updated_at < datetime('now', '-90 days') THEN 1 ELSE 0 END) AS stale_documents FROM knowledge_documents WHERE owner_id = ?"
    ).bind(ownerId).first<{ active_documents: number; stale_documents: number }>(),
    env.DB.prepare(
      "SELECT date(created_at) AS day, COUNT(*) AS versions, COUNT(DISTINCT document_id) AS documents_edited FROM knowledge_versions WHERE owner_id = ? AND created_at >= datetime('now', ?) GROUP BY date(created_at) ORDER BY day DESC LIMIT 90"
    ).bind(ownerId, since).all<{ day: string; versions: number; documents_edited: number }>(),
    env.DB.prepare(
      "SELECT event_type, COUNT(*) AS count FROM knowledge_events WHERE owner_id = ? AND created_at >= datetime('now', ?) GROUP BY event_type ORDER BY count DESC, event_type LIMIT 20"
    ).bind(ownerId, since).all<{ event_type: string; count: number }>(),
    env.DB.prepare(
      "SELECT v.document_id, d.title, COUNT(*) AS versions, MAX(v.created_at) AS last_changed FROM knowledge_versions v JOIN knowledge_documents d ON d.id = v.document_id AND d.owner_id = v.owner_id WHERE v.owner_id = ? AND v.created_at >= datetime('now', ?) GROUP BY v.document_id, d.title ORDER BY versions DESC, last_changed DESC LIMIT 10"
    ).bind(ownerId, since).all<{ document_id: string; title: string; versions: number; last_changed: string }>(),
    env.DB.prepare(
      "SELECT id, title, status, updated_at FROM knowledge_documents WHERE owner_id = ? AND status <> 'archived' AND updated_at < datetime('now', '-90 days') ORDER BY updated_at ASC, id LIMIT 20"
    ).bind(ownerId).all<{ id: string; title: string; status: string; updated_at: string }>()
  ]);
  return {
    window_days: windowDays,
    summary: {
      total_versions: Number(versionSummary?.total_versions) || 0,
      edited_documents: Number(versionSummary?.edited_documents) || 0,
      total_events: Number(eventSummary?.total_events) || 0,
      active_documents: Number(documentSummary?.active_documents) || 0,
      stale_documents: Number(documentSummary?.stale_documents) || 0
    },
    daily: dailyRows.results.map((row) => ({
      day: String(row.day ?? ""),
      versions: Number(row.versions) || 0,
      documents_edited: Number(row.documents_edited) || 0
    })).reverse(),
    event_types: eventRows.results.map((row) => ({
      event_type: String(row.event_type ?? ""),
      count: Number(row.count) || 0
    })),
    most_changed: changedRows.results.map((row) => ({
      document_id: String(row.document_id ?? ""),
      title: String(row.title ?? ""),
      versions: Number(row.versions) || 0,
      last_changed: String(row.last_changed ?? "")
    })),
    stale: staleRows.results.map((row) => ({
      id: String(row.id ?? ""),
      title: String(row.title ?? ""),
      status: String(row.status ?? ""),
      updated_at: String(row.updated_at ?? "")
    })),
    generated_at: new Date().toISOString()
  };
}

export async function listKnowledgeDocuments(
  env: Env, ownerId: string, query = "", status?: KnowledgeStatus | null, limit = 100
): Promise<Array<Omit<KnowledgeDocument, "content">>> {
  if (status && !KNOWLEDGE_STATUSES.has(status)) throw new Error("knowledge_status_invalid");
  const safeQuery = query.trim().slice(0, 120);
  const safeLimit = Math.max(1, Math.min(100, Number.isFinite(limit) ? Math.trunc(limit) : 100));
  const pattern = "%" + safeQuery.replace(/[\\%_]/g, "\\$&") + "%";
  if (safeQuery) {
    try {
      const indexStatus = await getKnowledgeSearchIndexStatus(env, ownerId);
      const queryTokens = [...countKnowledgeTokens(safeQuery).keys()].sort();
      if (indexStatus.ready && queryTokens.length > 0 && queryTokens.length <= 8) {
        const placeholders = queryTokens.map(() => "?").join(", ");
        const indexedSql =
          "SELECT d.id, d.owner_id, d.title, d.description, d.source_type, d.source_url, d.status, d.tags_json, d.current_version, d.created_at, d.updated_at " +
          "FROM knowledge_documents d JOIN (" +
          "SELECT owner_id, document_id, SUM(title_hits * 8 + tag_hits * 6 + description_hits * 3 + content_hits) AS relevance " +
          "FROM knowledge_search_tokens WHERE owner_id = ? AND token IN (" + placeholders + ") " +
          "GROUP BY owner_id, document_id HAVING COUNT(DISTINCT token) = ?" +
          ") ranked ON ranked.owner_id = d.owner_id AND ranked.document_id = d.id " +
          "WHERE d.owner_id = ?" + (status ? " AND d.status = ?" : "") +
          " ORDER BY ranked.relevance DESC, d.updated_at DESC, d.id ASC LIMIT ?";
        const bindings: Array<string | number> = [
          ownerId, ...queryTokens, queryTokens.length, ownerId,
          ...(status ? [status] : []), safeLimit
        ];
        const indexed = await env.DB.prepare(indexedSql).bind(...bindings)
          .all<Omit<KnowledgeDocument, "content">>();
        if (indexed.results.length) return indexed.results;
      }
    } catch {
      // A missing, rebuilding, or unavailable index must never break the existing search.
    }
  }
  const sql = status
    ? "SELECT id, owner_id, title, description, source_type, source_url, status, tags_json, current_version, created_at, updated_at FROM knowledge_documents WHERE owner_id = ? AND status = ? AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR tags_json LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT ?"
    : "SELECT id, owner_id, title, description, source_type, source_url, status, tags_json, current_version, created_at, updated_at FROM knowledge_documents WHERE owner_id = ? AND (? = '' OR title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR tags_json LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT ?";
  const result = status
    ? await env.DB.prepare(sql).bind(ownerId, status, pattern, pattern, pattern, pattern, safeLimit).all<Omit<KnowledgeDocument, "content">>()
    : await env.DB.prepare(sql).bind(ownerId, safeQuery, pattern, pattern, pattern, pattern, safeLimit).all<Omit<KnowledgeDocument, "content">>();
  return result.results;
}

export async function getKnowledgeDocument(
  env: Env, ownerId: string, documentId: string
): Promise<KnowledgeDocument | null> {
  return await env.DB.prepare("SELECT * FROM knowledge_documents WHERE id = ? AND owner_id = ?")
    .bind(documentId, ownerId).first<KnowledgeDocument>();
}

export async function createKnowledgeDocument(
  env: Env, ownerId: string, actorId: string, input: KnowledgeInput
): Promise<KnowledgeDocument> {
  const title = (input.title ?? "").trim();
  const description = (input.description ?? "").trim();
  const content = input.content ?? "";
  const sourceType = input.sourceType ?? "note";
  const sourceUrl = validateKnowledgeSourceUrl(input.sourceUrl ?? null);
  const tagsJson = JSON.stringify(normalizeTags(input.tags));
  if (title.length < 1 || title.length > 160) throw new Error("knowledge_title_invalid");
  if (description.length > 2000) throw new Error("knowledge_description_invalid");
  if (content.length > 50000) throw new Error("knowledge_content_invalid");
  if (!KNOWLEDGE_SOURCE_TYPES.has(sourceType)) throw new Error("knowledge_source_type_invalid");
  if (sourceType === "link" && !sourceUrl) throw new Error("knowledge_source_url_invalid");
  const id = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO knowledge_documents (id, owner_id, title, description, content, source_type, source_url, status, tags_json, current_version) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, 1)"
    ).bind(id, ownerId, title, description, content, sourceType, sourceUrl, tagsJson),
    env.DB.prepare(
      "INSERT INTO knowledge_versions (id, owner_id, document_id, version_number, title, description, content, source_type, source_url, tags_json, created_by) SELECT ?, owner_id, id, current_version, title, description, content, source_type, source_url, tags_json, ? FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = 1"
    ).bind(versionId, actorId, id, ownerId),
    env.DB.prepare(
      "INSERT INTO knowledge_events (id, owner_id, document_id, actor_id, event_type, details_json) SELECT ?, owner_id, id, ?, 'knowledge.created', ? FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = 1 AND changes() > 0"
    ).bind(eventId, actorId, JSON.stringify({ version: 1, source_type: sourceType }), id, ownerId),
    ...(await hasKnowledgeSearchIndex(env)
      ? knowledgeSearchIndexStatements(env, ownerId, id, buildKnowledgeSearchTokenRows({ title, description, content, tagsJson }))
      : [])
  ]);
  const document = await getKnowledgeDocument(env, ownerId, id);
  if (!document) throw new Error("knowledge_create_failed");
  return document;
}

export async function updateKnowledgeDocument(
  env: Env, ownerId: string, actorId: string, documentId: string, input: KnowledgeInput,
  eventDetails: Record<string, unknown> = {},
  eventType: "knowledge.updated" | "knowledge.restored" = "knowledge.updated"
): Promise<KnowledgeDocument | null> {
  const current = await getKnowledgeDocument(env, ownerId, documentId);
  if (!current) return null;
  const title = input.title === undefined ? current.title : input.title.trim();
  const description = input.description === undefined ? current.description : input.description.trim();
  const content = input.content === undefined ? current.content : input.content;
  const sourceType = input.sourceType ?? current.source_type;
  const sourceUrl = input.sourceUrl === undefined ? current.source_url : validateKnowledgeSourceUrl(input.sourceUrl);
  const status = input.status ?? current.status;
  const tagsJson = input.tags === undefined ? current.tags_json : JSON.stringify(normalizeTags(input.tags));
  if (title.length < 1 || title.length > 160) throw new Error("knowledge_title_invalid");
  if (description.length > 2000) throw new Error("knowledge_description_invalid");
  if (content.length > 50000) throw new Error("knowledge_content_invalid");
  if (!KNOWLEDGE_SOURCE_TYPES.has(sourceType)) throw new Error("knowledge_source_type_invalid");
  if (!KNOWLEDGE_STATUSES.has(status)) throw new Error("knowledge_status_invalid");
  if (!canTransitionKnowledgeStatus(current.status, status)) throw new Error("knowledge_status_transition_invalid");
  if (sourceType === "link" && !sourceUrl) throw new Error("knowledge_source_url_invalid");
  const versionChanged = title !== current.title || description !== current.description ||
    content !== current.content || sourceType !== current.source_type ||
    sourceUrl !== current.source_url || tagsJson !== current.tags_json;
  const statusChanged = status !== current.status;
  const nextVersion = current.current_version + (versionChanged ? 1 : 0);
  const statements = [
    env.DB.prepare(
      "UPDATE knowledge_documents SET title = ?, description = ?, content = ?, source_type = ?, source_url = ?, status = ?, tags_json = ?, current_version = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND current_version = ? AND status = ?"
    ).bind(title, description, content, sourceType, sourceUrl, status, tagsJson, nextVersion,
      documentId, ownerId, current.current_version, current.status)
  ];
  if (versionChanged) {
    statements.push(env.DB.prepare(
      "INSERT INTO knowledge_versions (id, owner_id, document_id, version_number, title, description, content, source_type, source_url, tags_json, created_by) SELECT ?, owner_id, id, ?, ?, ?, ?, ?, ?, ?, ? FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = ? AND changes() > 0"
    ).bind(crypto.randomUUID(), nextVersion, title, description, content, sourceType, sourceUrl, tagsJson,
      actorId, documentId, ownerId, nextVersion));
  }
  if (versionChanged || statusChanged) {
    statements.push(env.DB.prepare(
      "INSERT INTO knowledge_events (id, owner_id, document_id, actor_id, event_type, details_json) SELECT ?, owner_id, id, ?, ?, ? FROM knowledge_documents WHERE id = ? AND owner_id = ? AND current_version = ? AND status = ? AND changes() > 0"
    ).bind(crypto.randomUUID(), actorId, eventType,
      JSON.stringify({ version: nextVersion, status: { from: current.status, to: status }, ...eventDetails }),
      documentId, ownerId, nextVersion, status));
  }
  if (versionChanged && await hasKnowledgeSearchIndex(env)) {
    statements.push(...knowledgeSearchIndexStatements(
      env, ownerId, documentId,
      buildKnowledgeSearchTokenRows({ title, description, content, tagsJson }),
      { version: nextVersion, title, description, content, tagsJson }
    ));
  }
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("knowledge_update_conflict");
  const updated = await getKnowledgeDocument(env, ownerId, documentId);
  if (!updated) throw new Error("knowledge_update_conflict");
  if (updated.current_version !== nextVersion || updated.status !== status) {
    throw new Error("knowledge_update_conflict");
  }
  return updated;
}

export async function restoreKnowledgeVersion(
  env: Env,
  ownerId: string,
  actorId: string,
  documentId: string,
  versionId: string,
  changeNote: string
): Promise<KnowledgeDocument> {
  const current = await getKnowledgeDocument(env, ownerId, documentId);
  if (!current) throw new Error("knowledge_document_not_found");
  const source = await env.DB.prepare(
    "SELECT version_number, title, description, content, source_type, source_url, tags_json FROM knowledge_versions WHERE id = ? AND owner_id = ? AND document_id = ? LIMIT 1"
  ).bind(versionId, ownerId, documentId).first<{
    version_number: number; title: string; description: string; content: string;
    source_type: KnowledgeSourceType; source_url: string | null; tags_json: string;
  }>();
  if (!source) throw new Error("knowledge_version_not_found");

  let tags: string[];
  try {
    const parsed = JSON.parse(source.tags_json || "[]");
    if (!Array.isArray(parsed) || parsed.some((tag) => typeof tag !== "string")) throw new Error("invalid");
    tags = parsed;
  } catch {
    throw new Error("knowledge_version_snapshot_invalid");
  }

  const note = changeNote.trim();
  if (!note || note.length > 500) throw new Error("knowledge_restore_note_invalid");
  const unchanged = source.title === current.title &&
    source.description === current.description &&
    source.content === current.content &&
    source.source_type === current.source_type &&
    source.source_url === current.source_url &&
    JSON.stringify(normalizeTags(tags)) === JSON.stringify(normalizeTags(parseKnowledgeTags(current.tags_json)));
  if (unchanged) throw new Error("knowledge_version_already_current");

  const restored = await updateKnowledgeDocument(env, ownerId, actorId, documentId, {
    title: source.title,
    description: source.description,
    content: source.content,
    sourceType: source.source_type,
    sourceUrl: source.source_url,
    status: current.status,
    tags
  }, {
    restored_from_version: source.version_number,
    restore_note: note
  }, "knowledge.restored");
  if (!restored) throw new Error("knowledge_document_not_found");
  return restored;
}

export async function listKnowledgeVersions(
  env: Env, ownerId: string, documentId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, document_id, version_number, title, description, content, source_type, source_url, tags_json, created_by, created_at FROM knowledge_versions WHERE owner_id = ? AND document_id = ? ORDER BY version_number DESC LIMIT 50"
  ).bind(ownerId, documentId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let tags: unknown = [];
    try { tags = JSON.parse(String(row.tags_json ?? "[]")); } catch { tags = []; }
    return { ...row, tags };
  });
}

export async function listKnowledgeEvents(
  env: Env, ownerId: string, documentId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, actor_id, event_type, details_json, created_at FROM knowledge_events WHERE owner_id = ? AND document_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(ownerId, documentId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { ...row, details };
  });
}
