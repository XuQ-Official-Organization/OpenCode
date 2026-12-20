// v1 hybrid retrieval (§21): deterministic feature-hashing "local embeddings"
// blended with lexical term scoring over knowledge chunks. NO neural models
// ($0 + no model dependency): the embedding is a signed hashing vector — a
// deterministic locality-sensitive proxy, honestly labeled as such. Neural
// embedding upgrade is a documented owner/model decision (FEATURE_ROADMAP).
// Same classification-ceiling and state filters as searchKnowledge: privacy
// rules are never relaxed by retrieval ranking.
import { v1Error } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";

export function tokenize(text) {
  return String(text ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

// Deterministic signed feature-hashing embedding (dims must be a power of 2 ≤ 4096).
export function hashEmbed(text, dims = 128) {
  if (!Number.isInteger(dims) || dims < 16 || (dims & (dims - 1)) !== 0) throw v1Error("VALIDATION_ERROR", "dims must be a power of 2 >= 16");
  const vec = new Array(dims).fill(0);
  const tokens = tokenize(text);
  for (const tok of tokens) {
    const h1 = fnv1a(tok);
    const h2 = fnv1a(`sign:${tok}`);
    vec[h1 % dims] += h2 & 1 ? 1 : -1;
  }
  const norm = Math.sqrt(vec.reduce((a, v) => a + v * v, 0));
  if (norm > 0) for (let i = 0; i < dims; i++) vec[i] /= norm;
  return vec;
}

export function cosine(a, b) {
  if (a.length !== b.length) throw v1Error("VALIDATION_ERROR", "vector dimension mismatch");
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot; // both sides L2-normalized → cosine == dot
}

// Simplified BM25-style lexical score: term overlap normalized by doc length.
export function termScore(queryTokens, text) {
  const docTokens = tokenize(text);
  if (!queryTokens.length || !docTokens.length) return 0;
  const docSet = new Map();
  for (const t of docTokens) docSet.set(t, (docSet.get(t) ?? 0) + 1);
  let overlap = 0;
  for (const qt of new Set(queryTokens)) if (docSet.has(qt)) overlap += 1;
  return overlap / Math.sqrt(docTokens.length);
}

const RANK = { D0_PUBLIC: 0, D1_INTERNAL: 1, D2_PERSONAL: 2, D3_CONFIDENTIAL: 3, D4_SECRET: 4 };

export function hybridSearch(db, { query, alpha = 0.5, limit = 10, classificationMax = "D1_INTERNAL", ownerScope = "owner", includeStale = false, dims = 128, now = Date.now(), actor = "hybrid-retrieval" } = {}) {
  if (!query || typeof query !== "string") throw v1Error("VALIDATION_ERROR", "query required");
  if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) throw v1Error("VALIDATION_ERROR", "alpha must be 0..1");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw v1Error("VALIDATION_ERROR", "limit must be 1..100");
  const maxRank = RANK[classificationMax] ?? 1;
  const rows = db.prepare("SELECT c.id, c.source_id, c.chunk_no, c.text, c.classification, c.state, s.trust, s.state AS source_state FROM ioais_v1_knowledge_chunks c JOIN ioais_v1_knowledge_sources s ON s.id=c.source_id WHERE s.owner_scope=?").all(ownerScope);
  const queryVec = hashEmbed(query, dims);
  const queryTokens = tokenize(query);
  const scored = [];
  for (const r of rows) {
    if (!includeStale && r.state !== "active") continue;
    if (r.source_state === "revoked" || r.source_state === "deleted" || r.source_state === "quarantined") continue;
    if ((RANK[r.classification] ?? 9) > maxRank) continue;
    const lexical = termScore(queryTokens, r.text);
    const semantic = cosine(queryVec, hashEmbed(r.text, dims));
    const score = alpha * Math.max(0, semantic) + (1 - alpha) * lexical;
    scored.push({ chunk_id: r.id, source_id: r.source_id, chunk_no: r.chunk_no, classification: r.classification, trust: r.trust, score, semantic, lexical });
  }
  scored.sort((a, b) => b.score - a.score || a.chunk_id.localeCompare(b.chunk_id));
  const hits = scored.slice(0, limit);
  appendAuditV1(db, { actor, role: "retrieval", action: "hybrid.search", targetRef: "knowledge", decision: "ranked", detail: { candidates: rows.length, hits: hits.length, alpha }, ts: now });
  return { hits, total: scored.length, alpha, dims, embedding: "deterministic_feature_hash", note: "local hashing proxy; neural embeddings are an owner/model decision" };
}