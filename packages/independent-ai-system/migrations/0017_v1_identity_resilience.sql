-- Session 2 v1.2 utak batch (forward migration; 0001-0016 immutable).
-- Option 1: governed, versioned identity/persona registry (e.g. "AétherX").
-- Option 2: provider circuit-breaker / health state for resilience-aware routing.
CREATE TABLE IF NOT EXISTS ioais_v1_identities(
  id TEXT PRIMARY KEY,
  identity_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  persona_json TEXT NOT NULL CHECK(json_valid(persona_json)),
  system_prompt_template TEXT NOT NULL,
  data_class TEXT NOT NULL DEFAULT 'D1_INTERNAL',
  allowed_capabilities_json TEXT NOT NULL CHECK(json_valid(allowed_capabilities_json)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired','revoked')),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(identity_key, version)
);
CREATE INDEX IF NOT EXISTS idx_identity_key ON ioais_v1_identities(identity_key, version DESC);

CREATE TABLE IF NOT EXISTS ioais_v1_circuit_state(
  provider_id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'closed' CHECK(state IN ('closed','open','half_open')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_failure_at INTEGER,
  opened_at INTEGER,
  cooldown_ms INTEGER NOT NULL DEFAULT 30000,
  failure_threshold INTEGER NOT NULL DEFAULT 3,
  half_open_successes_needed INTEGER NOT NULL DEFAULT 1,
  half_open_successes INTEGER NOT NULL DEFAULT 0,
  total_trips INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
