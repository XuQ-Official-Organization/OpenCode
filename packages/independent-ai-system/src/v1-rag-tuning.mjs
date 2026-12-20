// v1 RAG self-tuning (§27): citation hit-rate tracking over retrieval samples.
// Every retrieval records what was retrieved, what was actually cited, and
// whether downstream verification passed. Deterministic tuning suggestions
// (chunk-size signals, source downgrades) — learned rerankers need a model
// decision (documented in FEATURE_ROADMAP). Local; $0.
import { v1Error } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export function recordRetrieval(db, { id = newId("rt"), query, sourceId = null, retrievedIds = [], citedIds = [], verificationPassed = null, chunkSize = null, now = Date.now(), actor = "rag-monitor" } = {}) {
  if (!query || typeof query !== "string") throw v1Error("VALIDATION_ERROR", "query required");
  if (!Array.isArray(retrievedIds) || !Array.isArray(citedIds)) throw v1Error("VALIDATION_ERROR", "retrievedIds/citedIds must be arrays");
  // Cited ids must be a subset of retrieved ids (honesty: you can't cite what you didn't retrieve)
  const notRetrieved = citedIds.filter((c) => !retrievedIds.includes(c));
  if (notRetrieved.length) throw v1Error("VALIDATION_ERROR", "cited ids must be a subset of retrieved ids");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_retrieval_tuning(id,query_hash,source_id,retrieved_ids_json,cited_ids_json,verification_passed,chunk_size,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, hashJson({ query: query.toLowerCase().trim() }), sourceId, JSON.stringify(retrievedIds.map(String)), JSON.stringify(citedIds.map(String)), verificationPassed === null ? null : verificationPassed ? 1 : 0, chunkSize, now);
    appendAuditV1(db, { actor, role: "rag", action: "rag.retrieval.record", targetRef: id, decision: "recorded", detail: { retrieved: retrievedIds.length, cited: citedIds.length }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_retrieval_tuning WHERE id=?").get(id);
  });
}

// Citation hit rate per source: of everything retrieved, what fraction was
// cited? Low hit rates mean the retriever surfaces dead weight.
export function citationHitRate(db, { sourceId = null, since = 0, now = Date.now() } = {}) {
  const where = sourceId ? "WHERE source_id=? AND created_at>=?" : "WHERE created_at>=?";
  const params = sourceId ? [sourceId, since] : [since];
  const rows = db.prepare(`SELECT * FROM ioais_v1_retrieval_tuning ${where} ORDER BY created_at`).all(...params);
  if (!rows.length) return { samples: 0, hit_rate: null, verified_hit_rate: null, per_source: {} };
  let retrievedTotal = 0, citedTotal = 0, verifiedSamples = 0, verifiedHits = 0;
  const bySource = new Map();
  for (const r of rows) {
    const retrieved = JSON.parse(r.retrieved_ids_json).length;
    const cited = JSON.parse(r.cited_ids_json).length;
    retrievedTotal += retrieved; citedTotal += cited;
    const key = r.source_id ?? "(unattributed)";
    const agg = bySource.get(key) ?? { retrieved: 0, cited: 0, samples: 0 };
    agg.retrieved += retrieved; agg.cited += cited; agg.samples += 1;
    bySource.set(key, agg);
    if (r.verification_passed !== null) { verifiedSamples += 1; if (r.verification_passed === 1 && cited > 0) verifiedHits += 1; }
  }
  const perSource = Object.fromEntries([...bySource.entries()].map(([k, v]) => [k, { ...v, hit_rate: v.retrieved ? v.cited / v.retrieved : null }]));
  return {
    samples: rows.length,
    hit_rate: retrievedTotal ? citedTotal / retrievedTotal : null,
    verified_hit_rate: verifiedSamples ? verifiedHits / verifiedSamples : null,
    per_source: perSource,
  };
}

// Deterministic tuning suggestions from accumulated samples. Heuristics are
// transparent and auditable — no learned weights, no model dependency.
export function tuningSuggestions(db, { now = Date.now(), actor = "rag-monitor" } = {}) {
  const suggestions = [];
  const rate = citationHitRate(db, {});
  if (rate.samples >= 5 && rate.hit_rate !== null && rate.hit_rate < 0.2) {
    suggestions.push({ kind: "reduce_top_k", rationale: `overall citation hit rate ${(rate.hit_rate * 100).toFixed(1)}% < 20% over ${rate.samples} samples — retrieval surfaces mostly dead weight; reduce k or raise the relevance floor`, confidence: "deterministic_heuristic" });
  }
  for (const [source, agg] of Object.entries(rate.per_source)) {
    if (agg.samples >= 3 && agg.hit_rate !== null && agg.hit_rate < 0.1) {
      suggestions.push({ kind: "downgrade_source", source, rationale: `source ${source} cited ${(agg.hit_rate * 100).toFixed(1)}% of retrieved items over ${agg.samples} samples`, confidence: "deterministic_heuristic" });
    }
  }
  // Chunk-size signal: compare hit rates across recorded chunk sizes
  const byChunk = db.prepare("SELECT chunk_size, COUNT(*) AS n FROM ioais_v1_retrieval_tuning WHERE chunk_size IS NOT NULL GROUP BY chunk_size").all();
  if (byChunk.length >= 2) {
    const sizes = byChunk.map((b) => b.chunk_size);
    suggestions.push({ kind: "review_chunk_sizes", sizes, rationale: "multiple chunk sizes in use; compare per-size hit rates before standardizing", confidence: "deterministic_heuristic" });
  }
  appendAuditV1(db, { actor, role: "rag", action: "rag.tuning.suggest", targetRef: "rag", decision: suggestions.length ? "suggestions" : "none", detail: { count: suggestions.length }, ts: now });
  return { generated_at: now, suggestions, sample_count: rate.samples };
}