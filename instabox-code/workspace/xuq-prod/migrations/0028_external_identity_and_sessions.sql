PRAGMA foreign_keys = ON;

-- One-time OAuth state, external identity, and short-lived GitHub session storage.
-- OAuth access tokens are encrypted by the Worker before they are stored.
CREATE TABLE IF NOT EXISTS organization_external_identities (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK(provider IN ('cloudflare_access','github')),
  provider_subject_id TEXT NOT NULL CHECK(length(provider_subject_id) BETWEEN 1 AND 255),
  subject_id TEXT NOT NULL CHECK(length(subject_id) BETWEEN 1 AND 255),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','revoked')),
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(provider, provider_subject_id),
  UNIQUE(organization_id, subject_id),
  FOREIGN KEY(organization_id, subject_id)
    REFERENCES organization_memberships(organization_id, subject_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_organization_external_identities_tenant_status
  ON organization_external_identities(organization_id, status, provider);

CREATE TABLE IF NOT EXISTS github_oauth_states (
  state_hash TEXT PRIMARY KEY CHECK(length(state_hash) = 64),
  code_verifier TEXT NOT NULL CHECK(length(code_verifier) BETWEEN 43 AND 128),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_github_oauth_states_expiry
  ON github_oauth_states(expires_at, consumed_at);

CREATE TABLE IF NOT EXISTS organization_sessions (
  session_hash TEXT PRIMARY KEY CHECK(length(session_hash) = 64),
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'github' CHECK(provider = 'github'),
  provider_subject_id TEXT NOT NULL CHECK(length(provider_subject_id) BETWEEN 1 AND 255),
  actor_subject TEXT NOT NULL CHECK(length(actor_subject) BETWEEN 1 AND 255),
  access_token_ciphertext TEXT NOT NULL CHECK(length(access_token_ciphertext) BETWEEN 24 AND 8192),
  access_token_iv TEXT NOT NULL CHECK(length(access_token_iv) BETWEEN 16 AND 64),
  expires_at TEXT NOT NULL,
  last_verified_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(provider, provider_subject_id)
    REFERENCES organization_external_identities(provider, provider_subject_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_organization_sessions_expiry
  ON organization_sessions(expires_at, revoked_at);
CREATE INDEX IF NOT EXISTS idx_organization_sessions_identity
  ON organization_sessions(provider, provider_subject_id, revoked_at);

CREATE TRIGGER IF NOT EXISTS organization_external_identity_immutable
BEFORE UPDATE OF organization_id, provider, provider_subject_id, subject_id, created_at
ON organization_external_identities
WHEN NEW.organization_id <> OLD.organization_id
  OR NEW.provider <> OLD.provider
  OR NEW.provider_subject_id <> OLD.provider_subject_id
  OR NEW.subject_id <> OLD.subject_id
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'external identity binding is immutable');
END;

CREATE TRIGGER IF NOT EXISTS organization_session_identity_immutable
BEFORE UPDATE OF session_hash, organization_id, provider, provider_subject_id, actor_subject, created_at
ON organization_sessions
WHEN NEW.session_hash <> OLD.session_hash
  OR NEW.organization_id <> OLD.organization_id
  OR NEW.provider <> OLD.provider
  OR NEW.provider_subject_id <> OLD.provider_subject_id
  OR NEW.actor_subject <> OLD.actor_subject
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'organization session identity is immutable');
END;


-- Cloudflare Access is used only as an identity proof on the dedicated
-- /cloudflare-auth/session path. The Worker then issues a short-lived session
-- so the shared API can accept either GitHub or Cloudflare identities.
CREATE TABLE IF NOT EXISTS cloudflare_access_sessions (
  session_hash TEXT PRIMARY KEY CHECK(length(session_hash) = 64),
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  actor_subject TEXT NOT NULL CHECK(length(actor_subject) BETWEEN 1 AND 255),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(organization_id, actor_subject)
    REFERENCES organization_memberships(organization_id, subject_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cloudflare_access_sessions_expiry
  ON cloudflare_access_sessions(expires_at, revoked_at);
CREATE INDEX IF NOT EXISTS idx_cloudflare_access_sessions_actor
  ON cloudflare_access_sessions(organization_id, actor_subject, revoked_at);
