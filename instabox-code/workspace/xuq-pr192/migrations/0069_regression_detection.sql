PRAGMA foreign_keys = ON;

-- Regression Detection (capability #163): owner-scoped register of
-- regression alerts raised by operators when recorded performance or
-- behavior regressions are identified (manually or from the benchmark
-- register). Alerts carry a lifecycle (detected/confirmed/false_positive/
-- resolved) and optional baseline references. Automated detection pipelines
-- remain owner-gated; nothing here computes or infers regressions
-- automatically.

CREATE TABLE IF NOT EXISTS regression_alerts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  benchmark_key TEXT NOT NULL CHECK(length(benchmark_key) BETWEEN 1 AND 80),
  alert_title TEXT NOT NULL CHECK(length(alert_title) BETWEEN 1 AND 120),
  observed_delta REAL,
  baseline_ref TEXT NOT NULL DEFAULT '' CHECK(length(baseline_ref) <= 120),
  alert_status TEXT NOT NULL DEFAULT 'detected' CHECK(alert_status IN ('detected','confirmed','false_positive','resolved')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_regression_alerts_owner_status
  ON regression_alerts(owner_id, alert_status);
CREATE INDEX IF NOT EXISTS idx_regression_alerts_owner_key
  ON regression_alerts(owner_id, benchmark_key);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS regression_alert_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON regression_alerts
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'regression alert identity is immutable');
END;

CREATE TABLE IF NOT EXISTS regression_alert_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  alert_id TEXT NOT NULL REFERENCES regression_alerts(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_regression_alert_events_owner_alert
  ON regression_alert_events(owner_id, alert_id, created_at);

-- Event rows must belong to the same owner as their alert.
CREATE TRIGGER IF NOT EXISTS regression_alert_events_owner_insert
BEFORE INSERT ON regression_alert_events
WHEN NOT EXISTS (
  SELECT 1 FROM regression_alerts a
  WHERE a.id = NEW.alert_id AND a.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'regression alert event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS regression_alert_events_no_update
BEFORE UPDATE ON regression_alert_events
BEGIN
  SELECT RAISE(ABORT, 'regression alert events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS regression_alert_events_no_delete
BEFORE DELETE ON regression_alert_events
BEGIN
  SELECT RAISE(ABORT, 'regression alert events are append-only');
END;