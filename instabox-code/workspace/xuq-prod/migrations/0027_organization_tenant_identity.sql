PRAGMA foreign_keys = ON;

-- Additive organization-level identity foundation.
-- Deliberately does not backfill or move any existing owner-scoped data.
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 16 AND 80),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 120),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','archived')),
  created_by_subject TEXT NOT NULL CHECK(length(created_by_subject) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS organization_memberships (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  subject_id TEXT NOT NULL CHECK(length(subject_id) BETWEEN 1 AND 255),
  role TEXT NOT NULL CHECK(role IN ('owner','administrator','operator','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('invited','active','suspended','revoked')),
  invited_by_subject TEXT CHECK(invited_by_subject IS NULL OR length(invited_by_subject) BETWEEN 1 AND 255),
  joined_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(organization_id, subject_id)
);
CREATE INDEX IF NOT EXISTS idx_organization_memberships_subject_status
  ON organization_memberships(subject_id, status, organization_id);
CREATE INDEX IF NOT EXISTS idx_organization_memberships_tenant_role
  ON organization_memberships(organization_id, role, status);

CREATE TABLE IF NOT EXISTS organization_invitations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  invitee_email_sha256 TEXT NOT NULL CHECK(length(invitee_email_sha256) = 64),
  token_sha256 TEXT NOT NULL UNIQUE CHECK(length(token_sha256) = 64),
  role TEXT NOT NULL CHECK(role IN ('administrator','operator','viewer')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','expired','revoked')),
  invited_by_subject TEXT NOT NULL CHECK(length(invited_by_subject) BETWEEN 1 AND 255),
  expires_at TEXT NOT NULL,
  accepted_by_subject TEXT CHECK(accepted_by_subject IS NULL OR length(accepted_by_subject) BETWEEN 1 AND 255),
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_organization_invitations_tenant_status
  ON organization_invitations(organization_id, status, expires_at);

CREATE TABLE IF NOT EXISTS organization_audit_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  actor_subject TEXT NOT NULL CHECK(length(actor_subject) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 100),
  target_subject TEXT,
  details_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_organization_audit_tenant_time
  ON organization_audit_events(organization_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS organization_membership_identity_immutable
BEFORE UPDATE OF organization_id, subject_id, invited_by_subject ON organization_memberships
WHEN NEW.organization_id <> OLD.organization_id
  OR NEW.subject_id <> OLD.subject_id
  OR COALESCE(NEW.invited_by_subject, '') <> COALESCE(OLD.invited_by_subject, '')
BEGIN
  SELECT RAISE(ABORT, 'organization membership identity is immutable');
END;

CREATE TRIGGER IF NOT EXISTS organization_last_owner_update_guard
BEFORE UPDATE OF role, status ON organization_memberships
WHEN OLD.role = 'owner' AND OLD.status = 'active'
  AND (NEW.role <> 'owner' OR NEW.status <> 'active')
  AND NOT EXISTS (
    SELECT 1 FROM organization_memberships other
    WHERE other.organization_id = OLD.organization_id
      AND other.subject_id <> OLD.subject_id
      AND other.role = 'owner' AND other.status = 'active'
  )
BEGIN
  SELECT RAISE(ABORT, 'organization must retain at least one active owner');
END;

CREATE TRIGGER IF NOT EXISTS organization_last_owner_delete_guard
BEFORE DELETE ON organization_memberships
WHEN OLD.role = 'owner' AND OLD.status = 'active'
  AND NOT EXISTS (
    SELECT 1 FROM organization_memberships other
    WHERE other.organization_id = OLD.organization_id
      AND other.subject_id <> OLD.subject_id
      AND other.role = 'owner' AND other.status = 'active'
  )
BEGIN
  SELECT RAISE(ABORT, 'organization must retain at least one active owner');
END;

CREATE TRIGGER IF NOT EXISTS organization_membership_audit_actor_guard
BEFORE INSERT ON organization_audit_events
WHEN NOT EXISTS (
  SELECT 1 FROM organization_memberships m
  WHERE m.organization_id = NEW.organization_id
    AND m.subject_id = NEW.actor_subject
    AND m.status = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'organization audit actor must be an active member');
END;

CREATE TRIGGER IF NOT EXISTS organization_audit_events_no_update
BEFORE UPDATE ON organization_audit_events
BEGIN
  SELECT RAISE(ABORT, 'organization audit events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS organization_audit_events_no_delete
BEFORE DELETE ON organization_audit_events
BEGIN
  SELECT RAISE(ABORT, 'organization audit events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS organization_invitations_identity_immutable
BEFORE UPDATE OF id, organization_id, invitee_email_sha256, token_sha256, role, invited_by_subject, created_at ON organization_invitations
WHEN NEW.id <> OLD.id
  OR NEW.organization_id <> OLD.organization_id
  OR NEW.invitee_email_sha256 <> OLD.invitee_email_sha256
  OR NEW.token_sha256 <> OLD.token_sha256
  OR NEW.role <> OLD.role
  OR NEW.invited_by_subject <> OLD.invited_by_subject
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'organization invitation identity is immutable');
END;

-- Bootstrap only the canonical XûQ workspace. Other organization records remain
-- supported by the membership administration model and its test fixtures.
-- The trigger is restricted to the fixed canonical workspace ID so unrelated
-- organizations do not receive an implicit owner or bootstrap audit event.
CREATE TRIGGER IF NOT EXISTS organization_initial_owner_after_insert
AFTER INSERT ON organizations
WHEN NEW.id = 'xuq-central-command-center'
BEGIN
  INSERT INTO organization_memberships (
    organization_id, subject_id, role, status, joined_at
  ) VALUES (
    NEW.id, NEW.created_by_subject, 'owner', 'active', CURRENT_TIMESTAMP
  );
  INSERT INTO organization_audit_events (
    id, organization_id, actor_subject, event_type, details_json
  ) VALUES (
    lower(hex(randomblob(16))), NEW.id, NEW.created_by_subject,
    'organization.workspace.bootstrapped',
    '{"bootstrap":"one-time","workspace":"XûQ Central Command Center"}'
  );
END;
