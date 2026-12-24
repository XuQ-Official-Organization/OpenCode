PRAGMA foreign_keys = ON;

-- Provider Failover (capability #128): owner-scoped failover policy register.
-- Policies describe ordered fallback providers and trigger classes for review
-- and routing readiness. No traffic is routed or executed by this register;
-- live failover execution remains owner-gated and policy-disabled.

CREATE TABLE IF NOT EXISTS provider_failover_policies (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  primary_provider_key TEXT NOT NULL CHECK(length(primary_provider_key) BETWEEN 2 AND 64),
  fallback_providers_json TEXT NOT NULL CHECK(length(fallback_providers_json) <= 2000 AND json_valid(fallback_providers_json)),
  trigger_class TEXT NOT NULL DEFAULT 'any' CHECK(trigger_class IN ('error','timeout','quota','unavailable','any')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','disabled')),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_provider_failover_owner_name
  ON provider_failover_policies(owner_id, name);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS provider_failover_policy_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON provider_failover_policies
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'failover policy identity is immutable');
END;

CREATE TABLE IF NOT EXISTS provider_failover_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  policy_id TEXT NOT NULL REFERENCES provider_failover_policies(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_provider_failover_events_owner_policy
  ON provider_failover_events(owner_id, policy_id, created_at);

-- Event rows must belong to the same owner as their policy record.
CREATE TRIGGER IF NOT EXISTS provider_failover_events_owner_insert
BEFORE INSERT ON provider_failover_events
WHEN NOT EXISTS (
  SELECT 1 FROM provider_failover_policies p
  WHERE p.id = NEW.policy_id AND p.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'failover policy event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS provider_failover_events_no_update
BEFORE UPDATE ON provider_failover_events
BEGIN
  SELECT RAISE(ABORT, 'failover policy events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS provider_failover_events_no_delete
BEFORE DELETE ON provider_failover_events
BEGIN
  SELECT RAISE(ABORT, 'failover policy events are append-only');
END;