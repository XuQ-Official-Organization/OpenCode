PRAGMA foreign_keys = ON;

-- Credential Governance (capability #127): owner-scoped append-only register
-- of provider credential lifecycle events (issued, rotated, revoked, expiring,
-- expired). The encrypted credential vault remains the authoritative store;
-- this register tracks governance state and expiry visibility. Secret values
-- are never recorded here.

CREATE TABLE IF NOT EXISTS provider_credential_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  provider_key TEXT NOT NULL CHECK(length(provider_key) BETWEEN 2 AND 64),
  connection_id TEXT REFERENCES ai_provider_connections(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('issued','rotated','revoked','expiring','expired')),
  expiry_date TEXT NOT NULL DEFAULT '' CHECK(length(expiry_date) <= 40),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  recorded_by TEXT NOT NULL CHECK(length(recorded_by) BETWEEN 1 AND 255),
  recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_provider_credential_events_owner_provider
  ON provider_credential_events(owner_id, provider_key, recorded_at);

-- When a connection is referenced it must belong to the same owner.
CREATE TRIGGER IF NOT EXISTS provider_credential_event_connection_owner_insert
BEFORE INSERT ON provider_credential_events
WHEN NEW.connection_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ai_provider_connections c
  WHERE c.id = NEW.connection_id AND c.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'credential event connection owner mismatch');
END;

-- Governance events are append-only audit records.
CREATE TRIGGER IF NOT EXISTS provider_credential_event_no_update
BEFORE UPDATE ON provider_credential_events
BEGIN
  SELECT RAISE(ABORT, 'credential governance events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS provider_credential_event_no_delete
BEFORE DELETE ON provider_credential_events
BEGIN
  SELECT RAISE(ABORT, 'credential governance events are retained');
END;