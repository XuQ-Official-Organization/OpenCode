-- Session 2 v1.2 round A (forward migration; 0001-0012 immutable).
-- Honey-token canary traps: hash-only token storage (plaintext never persisted),
-- confirmed-hit tripwires feeding emergency stop + owner escalation.
CREATE TABLE IF NOT EXISTS ioais_v1_canary_traps(
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  tier TEXT NOT NULL CHECK(tier IN ('D0_PUBLIC','D1_INTERNAL','D2_PERSONAL','D3_CONFIDENTIAL')),
  placement TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','hit','retired')),
  deployed_at INTEGER NOT NULL,
  hit_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_canary_status ON ioais_v1_canary_traps(status, scope);
CREATE TABLE IF NOT EXISTS ioais_v1_trap_hits(
  id TEXT PRIMARY KEY,
  trap_id TEXT REFERENCES ioais_v1_canary_traps(id),
  scope TEXT NOT NULL,
  detected_in TEXT NOT NULL,
  confirmed INTEGER NOT NULL CHECK(confirmed IN (0,1)),
  action_taken TEXT NOT NULL,
  detected_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_trap_hits ON ioais_v1_trap_hits(confirmed, detected_at);