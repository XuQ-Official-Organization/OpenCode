-- Session 2 v1.2 rounds C/D/G (forward migration; 0001-0013 immutable).
-- Skill crystallization (playbooks + anti-patterns), rolling unseen-task
-- suite registry, and provider quality samples for drift detection.
CREATE TABLE IF NOT EXISTS ioais_v1_playbooks(
  id TEXT PRIMARY KEY, source_task_id TEXT, domain TEXT NOT NULL, title TEXT NOT NULL,
  steps_json TEXT NOT NULL CHECK(json_valid(steps_json)),
  outcome TEXT NOT NULL CHECK(outcome IN ('success','partial')),
  evidence_refs_json TEXT NOT NULL CHECK(json_valid(evidence_refs_json)),
  usage_count INTEGER NOT NULL DEFAULT 0, last_used_at INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_playbooks_domain ON ioais_v1_playbooks(domain, outcome);
CREATE TABLE IF NOT EXISTS ioais_v1_anti_patterns(
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('failed_tool_call','dead_end_plan','corrected_hallucination','policy_violation')),
  signature TEXT NOT NULL, context_json TEXT CHECK(json_valid(context_json)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_anti_patterns ON ioais_v1_anti_patterns(active, kind);
CREATE TABLE IF NOT EXISTS ioais_v1_rolling_cases(
  id TEXT PRIMARY KEY, category TEXT NOT NULL, kind TEXT NOT NULL,
  input_json TEXT NOT NULL CHECK(json_valid(input_json)),
  expected_json TEXT NOT NULL CHECK(json_valid(expected_json)),
  heldout INTEGER NOT NULL DEFAULT 0 CHECK(heldout IN (0,1)),
  provenance TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active'
    CHECK(status IN ('active','retired')), created_at INTEGER NOT NULL, retired_at INTEGER);
CREATE TABLE IF NOT EXISTS ioais_v1_provider_quality_samples(
  id TEXT PRIMARY KEY, provider_id TEXT NOT NULL,
  format_adherence REAL, error_rate REAL, latency_ms REAL, tool_call_fidelity REAL,
  recorded_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_quality_samples ON ioais_v1_provider_quality_samples(provider_id, recorded_at);