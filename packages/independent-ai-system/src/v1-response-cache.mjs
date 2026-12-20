// v1 response cache (§31): deterministic exact + prefix reuse cache.
// "Semantic" here means normalized-question matching + longest-prefix context
// reuse — NO neural embeddings (that needs a model decision; documented in
// FEATURE_ROADMAP). Caching slashes latency and quota burn for repeated
// questions. Answers are only cached with real evidence refs; $0 (no cost
// fields stored). TTL expiry and hit accounting are auditable.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export function normalizeQuestion(question) {
  if (typeof question !== "string" || !question.trim()) throw v1Error("VALIDATION_ERROR", "question required");
  return question.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 500);
}

export function cacheKey({ question, contextRefs = [] }) {
  const qHash = hashJson({ normalized: normalizeQuestion(question) });
  const cHash = hashJson([...(contextRefs ?? [])].map(String).sort());
  return `${qHash.slice(0, 32)}:${cHash.slice(0, 32)}`;
}

export function cacheStore(db, { question, answer, evidenceRefs = [], contextRefs = [], ttlMs = 3600_000, now = Date.now(), actor = "cache" } = {}) {
  if (typeof answer !== "string" || !answer.trim()) throw v1Error("VALIDATION_ERROR", "answer required");
  if (!Array.isArray(evidenceRefs) || !evidenceRefs.length) throw v1Error("VALIDATION_ERROR", "cached answers require real evidence refs (never cache unverified)");
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw v1Error("VALIDATION_ERROR", "ttlMs must be positive");
  const key = cacheKey({ question, contextRefs });
  return tx(db, () => {
    db.prepare(`INSERT OR REPLACE INTO ioais_v1_response_cache(cache_key,question_hash,context_hash,answer_json,evidence_refs_json,hit_count,created_at,expires_at,last_hit_at)
      VALUES (?,?,?,?,?,0,?,?,NULL)`)
      .run(key, hashJson({ normalized: normalizeQuestion(question) }), hashJson([...(contextRefs ?? [])].map(String).sort()), JSON.stringify({ answer: redactSafe(answer, { maxLen: 10_000 }) }), JSON.stringify(evidenceRefs.map((r) => String(r).slice(0, 200))), now, ttlMs ? now + ttlMs : null);
    appendAuditV1(db, { actor, role: "cache", action: "cache.store", targetRef: key, decision: "stored", detail: { ttlMs }, ts: now });
    return { cache_key: key, stored: true };
  });
}

export function cacheLookup(db, { question, contextRefs = [], now = Date.now(), actor = "cache" } = {}) {
  const key = cacheKey({ question, contextRefs });
  const row = db.prepare("SELECT * FROM ioais_v1_response_cache WHERE cache_key=?").get(key);
  if (!row) return { hit: false, cache_key: key };
  if (row.expires_at !== null && row.expires_at <= now) {
    db.prepare("DELETE FROM ioais_v1_response_cache WHERE cache_key=?").run(key);
    appendAuditV1(db, { actor, role: "cache", action: "cache.expire", targetRef: key, decision: "expired", ts: now });
    return { hit: false, cache_key: key, expired: true };
  }
  return tx(db, () => {
    db.prepare("UPDATE ioais_v1_response_cache SET hit_count=hit_count+1, last_hit_at=? WHERE cache_key=?").run(now, key);
    appendAuditV1(db, { actor, role: "cache", action: "cache.hit", targetRef: key, decision: "hit", ts: now });
    return { hit: true, cache_key: key, answer: JSON.parse(row.answer_json).answer, evidence_refs: JSON.parse(row.evidence_refs_json) };
  });
}

// Longest-prefix context reuse: find cached entries whose context prefix
// matches the request's context sequence (deterministic, ordered).
export function prefixReuseMatch(db, { contextRefs = [], now = Date.now(), limit = 10 } = {}) {
  const refs = [...(contextRefs ?? [])].map(String);
  if (!refs.length) return { matched: [], longest_prefix: 0 };
  const rows = db.prepare("SELECT cache_key, context_hash, question_hash FROM ioais_v1_response_cache WHERE expires_at IS NULL OR expires_at>? ORDER BY created_at DESC LIMIT 200").all(now);
  const matched = [];
  for (const row of rows) {
    // A prefix match means the entry's context_hash was computed over a prefix
    // of the request's refs; store-side we compare by re-deriving prefixes.
    for (let len = refs.length; len >= 1; len--) {
      const prefixHash = hashJson(refs.slice(0, len).sort());
      if (prefixHash === row.context_hash) { matched.push({ cache_key: row.cache_key, prefix_len: len }); break; }
    }
  }
  matched.sort((a, b) => b.prefix_len - a.prefix_len || a.cache_key.localeCompare(b.cache_key));
  return { matched: matched.slice(0, limit), longest_prefix: matched[0]?.prefix_len ?? 0 };
}

export function cacheStats(db, { now = Date.now() } = {}) {
  const total = Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_response_cache").get().c);
  const hits = Number(db.prepare("SELECT COALESCE(SUM(hit_count),0) AS h FROM ioais_v1_response_cache").get().h);
  const expired = Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_response_cache WHERE expires_at IS NOT NULL AND expires_at<=?").get(now).c);
  return { entries: total, total_hits: hits, hit_ratio: total ? hits / (hits + total) : 0, expired_pending_cleanup: expired };
}

export function cacheInvalidate(db, { cacheKey: key, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!key) throw v1Error("VALIDATION_ERROR", "cacheKey required");
  return tx(db, () => {
    const r = db.prepare("DELETE FROM ioais_v1_response_cache WHERE cache_key=?").run(key);
    appendAuditV1(db, { actor, role: "cache", action: "cache.invalidate", targetRef: key, decision: r.changes > 0 ? "invalidated" : "not_found", ts: now });
    return { invalidated: r.changes > 0 };
  });
}