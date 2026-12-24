PRAGMA foreign_keys = ON;

-- Performance Benchmarking (capability #150): owner-scoped point-in-time
-- benchmark records comparing a baseline against an observed value for a
-- named benchmark subject. The improved/regressed/unchanged verdict is
-- derived deterministically on read from the recorded values and the
-- higher-is-better direction flag; records themselves are immutable.

CREATE TABLE IF NOT EXISTS performance_benchmark_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  benchmark_key TEXT NOT NULL CHECK(length(benchmark_key) BETWEEN 1 AND 80),
  subject_label TEXT NOT NULL DEFAULT '' CHECK(length(subject_label) <= 120),
  baseline_value REAL NOT NULL,
  observed_value REAL NOT NULL,
  higher_is_better INTEGER NOT NULL DEFAULT 0 CHECK(higher_is_better IN (0, 1)),
  unit TEXT NOT NULL DEFAULT '' CHECK(length(unit) <= 40),
  benchmark_period TEXT NOT NULL CHECK(length(benchmark_period) BETWEEN 1 AND 20),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_performance_benchmarks_owner_key
  ON performance_benchmark_records(owner_id, benchmark_key, recorded_at);

-- Benchmark records are immutable point-in-time observations.
CREATE TRIGGER IF NOT EXISTS performance_benchmark_record_immutable
BEFORE UPDATE ON performance_benchmark_records
BEGIN
  SELECT RAISE(ABORT, 'benchmark records are immutable');
END;

CREATE TRIGGER IF NOT EXISTS performance_benchmark_record_no_delete
BEFORE DELETE ON performance_benchmark_records
BEGIN
  SELECT RAISE(ABORT, 'benchmark records are retained');
END;