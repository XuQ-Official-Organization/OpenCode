-- Session 2 v1.1 strengthening (forward migration; 0001-0010 immutable).
-- Adds: auditable $0 cost ledger, abuse/rate-limit guard, self-improvement loop.
-- All tables namespaced ioais_v1_*; fail-closed semantics enforced in modules.
CREATE TABLE IF NOT EXISTS ioais_v1_cost_entries(
  id TEXT PRIMARY KEY, task_id TEXT, provider_id TEXT, model_id TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('tokens_in','tokens_out','model_calls','tool_calls','egress_bytes','storage_bytes','wall_ms','cpu_ms')),
  amount INTEGER NOT NULL CHECK(amount >= 0),
  cost_usd REAL NOT NULL DEFAULT 0 CHECK(cost_usd = 0),
  detail_json TEXT CHECK(json_valid(detail_json)), recorded_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_cost_task ON ioais_v1_cost_entries(task_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_cost_provider ON ioais_v1_cost_entries(provider_id, recorded_at);
CREATE TABLE IF NOT EXISTS ioais_v1_abuse_events(
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, kind TEXT NOT NULL
    CHECK(kind IN ('rate_limit','replay','injection','oversize','enum_probe','policy_probe','unknown')),
  severity TEXT NOT NULL CHECK(severity IN ('low','medium','high','critical')),
  detail_json TEXT CHECK(json_valid(detail_json)), recorded_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_abuse_scope ON ioais_v1_abuse_events(scope, kind, recorded_at);
CREATE TABLE IF NOT EXISTS ioais_v1_rate_windows(
  scope TEXT NOT NULL, window_start INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 0,
  blocked_until INTEGER, PRIMARY KEY(scope, window_start));
CREATE TABLE IF NOT EXISTS ioais_v1_seen_nonces(
  scope TEXT NOT NULL, nonce TEXT NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY(scope, nonce));
CREATE TABLE IF NOT EXISTS ioais_v1_improvement_gaps(
  id TEXT PRIMARY KEY, title TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'manual',
  evidence_refs_json TEXT NOT NULL CHECK(json_valid(evidence_refs_json)),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK(status IN ('open','investigating','experimenting','resolved','rejected','superseded')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_improvement_experiments(
  id TEXT PRIMARY KEY, gap_id TEXT NOT NULL REFERENCES ioais_v1_improvement_gaps(id),
  hypothesis TEXT NOT NULL, result_json TEXT NOT NULL CHECK(json_valid(result_json)),
  passed INTEGER NOT NULL CHECK(passed IN (0,1)),
  security_cleared INTEGER NOT NULL DEFAULT 0 CHECK(security_cleared IN (0,1)),
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ioais_v1_improvement_adoptions(
  id TEXT PRIMARY KEY, gap_id TEXT NOT NULL REFERENCES ioais_v1_improvement_gaps(id),
  experiment_id TEXT NOT NULL REFERENCES ioais_v1_improvement_experiments(id),
  owner_approved_by TEXT, adopted_at INTEGER NOT NULL, reverted_at INTEGER,
  detail_json TEXT CHECK(json_valid(detail_json)));