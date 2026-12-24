PRAGMA foreign_keys = ON;

-- Webhook Management (capability #219): owner-scoped register of webhook
-- endpoint configurations (https target only, event types, active/paused/
-- disabled lifecycle). Register only: actual delivery, signing or
-- re-attempt execution remains owner-gated and out of scope — nothing here
-- sends HTTP requests, probes targets or delivers anything, and target URLs
-- are never fetched or validated beyond shape.

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  webhook_key TEXT NOT NULL CHECK(length(webhook_key) BETWEEN 1 AND 60),
  webhook_name TEXT NOT NULL CHECK(length(webhook_name) BETWEEN 1 AND 120),
  target_url TEXT NOT NULL CHECK(length(target_url) BETWEEN 1 AND 500) CHECK(target_url LIKE 'https://%'),
  event_types TEXT NOT NULL DEFAULT '' CHECK(length(event_types) <= 1000),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','disabled')),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_webhook_endpoints_owner_key
  ON webhook_endpoints(owner_id, webhook_key);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_owner_status
  ON webhook_endpoints(owner_id, status);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS webhook_endpoint_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON webhook_endpoints
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'webhook endpoint identity is immutable');
END;

CREATE TABLE IF NOT EXISTS webhook_endpoint_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  endpoint_id TEXT NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_webhook_endpoint_events_owner_endpoint
  ON webhook_endpoint_events(owner_id, endpoint_id, created_at);

-- Event rows must belong to the same owner as their endpoint.
CREATE TRIGGER IF NOT EXISTS webhook_endpoint_events_owner_insert
BEFORE INSERT ON webhook_endpoint_events
WHEN NOT EXISTS (
  SELECT 1 FROM webhook_endpoints e
  WHERE e.id = NEW.endpoint_id AND e.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'webhook endpoint event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS webhook_endpoint_events_no_update
BEFORE UPDATE ON webhook_endpoint_events
BEGIN
  SELECT RAISE(ABORT, 'webhook endpoint events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS webhook_endpoint_events_no_delete
BEFORE DELETE ON webhook_endpoint_events
BEGIN
  SELECT RAISE(ABORT, 'webhook endpoint events are append-only');
END;