-- Session 2 v1.2 batch 2 (forward migration; 0001-0014 immutable).
-- A2A negotiation contracts (§30), deterministic response cache (§31),
-- retrieval tuning samples for citation hit-rate (§27).
CREATE TABLE IF NOT EXISTS ioais_v1_a2a_contracts(
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('delegation','critique','bid','conflict')),
  from_principal TEXT, to_principal TEXT, task_id TEXT,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','accepted','rejected','expired','conflicted')),
  created_at INTEGER NOT NULL, expires_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_a2a ON ioais_v1_a2a_contracts(kind, state, task_id);
CREATE TABLE IF NOT EXISTS ioais_v1_response_cache(
  cache_key TEXT PRIMARY KEY,
  question_hash TEXT NOT NULL, context_hash TEXT NOT NULL,
  answer_json TEXT NOT NULL CHECK(json_valid(answer_json)),
  evidence_refs_json TEXT NOT NULL CHECK(json_valid(evidence_refs_json)),
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER, last_hit_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_retrieval_tuning(
  id TEXT PRIMARY KEY, query_hash TEXT NOT NULL, source_id TEXT,
  retrieved_ids_json TEXT NOT NULL CHECK(json_valid(retrieved_ids_json)),
  cited_ids_json TEXT NOT NULL CHECK(json_valid(retrieved_ids_json)),
  verification_passed INTEGER CHECK(verification_passed IN (0,1)),
  chunk_size INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_tuning ON ioais_v1_retrieval_tuning(source_id, created_at);