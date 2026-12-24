PRAGMA foreign_keys = ON;

-- Model Evaluation (capability #129): owner-scoped point-in-time model
-- evaluation records across capability, quality, latency, cost, safety and
-- other dimensions. Records are immutable observations; corrections are new
-- records. Live model invocation for evaluation remains owner-gated; results
-- are recorded explicitly. Nothing here invokes a model.

CREATE TABLE IF NOT EXISTS model_evaluation_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  provider_key TEXT NOT NULL CHECK(length(provider_key) BETWEEN 2 AND 64),
  model_key TEXT NOT NULL CHECK(length(model_key) BETWEEN 1 AND 120),
  dimension TEXT NOT NULL DEFAULT 'other' CHECK(dimension IN ('capability','quality','latency','cost','safety','other')),
  score REAL CHECK(score IS NULL OR (score >= 0 AND score <= 100)),
  verdict TEXT NOT NULL DEFAULT 'unknown' CHECK(verdict IN ('pass','fail','unknown')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_model_evaluations_owner_model
  ON model_evaluation_records(owner_id, provider_key, model_key, recorded_at);

-- Evaluation records are immutable point-in-time observations.
CREATE TRIGGER IF NOT EXISTS model_evaluation_record_immutable
BEFORE UPDATE ON model_evaluation_records
BEGIN
  SELECT RAISE(ABORT, 'model evaluation records are immutable');
END;

CREATE TRIGGER IF NOT EXISTS model_evaluation_record_no_delete
BEFORE DELETE ON model_evaluation_records
BEGIN
  SELECT RAISE(ABORT, 'model evaluation records are retained');
END;