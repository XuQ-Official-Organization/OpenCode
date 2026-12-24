-- Distinguish user-requested snapshots from scheduled snapshots.
-- One scheduled snapshot per workspace per UTC day makes cron retries idempotent.
ALTER TABLE analytics_snapshots
  ADD COLUMN capture_source TEXT NOT NULL DEFAULT 'manual'
  CHECK(capture_source IN ('manual','scheduled'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_snapshots_one_scheduled_per_day
  ON analytics_snapshots(owner_id, date(captured_at))
  WHERE capture_source = 'scheduled';
