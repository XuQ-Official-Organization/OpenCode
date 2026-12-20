-- Session 2 v1.2 utak gateway (forward migration; 0001-0018 immutable).
-- AétherX gateway API keys: owner-issued, HASHED storage (plaintext shown once
-- at issuance, never stored), revocable, per-key rate limit.
CREATE TABLE IF NOT EXISTS ioais_v1_api_keys(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  owner_scope TEXT NOT NULL DEFAULT 'owner',
  rate_limit_per_min INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON ioais_v1_api_keys(key_prefix);
