-- Session 2 v1.2 batch 3 (forward migration; 0001-0015 immutable).
-- Rolling-suite per-case run results enabling saturation retirement (§34).
CREATE TABLE IF NOT EXISTS ioais_v1_rolling_results(
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL, run_id TEXT NOT NULL,
  passed INTEGER NOT NULL CHECK(passed IN (0,1)), recorded_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rolling_results ON ioais_v1_rolling_results(case_id, recorded_at);