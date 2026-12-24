-- Extend the existing owner-scoped incident record for security response ownership.
ALTER TABLE monitoring_incidents ADD COLUMN assigned_to_subject TEXT;

CREATE INDEX IF NOT EXISTS idx_security_incidents_assignee
  ON monitoring_incidents(owner_id, assigned_to_subject, status)
  WHERE issue_code LIKE 'security:%';

CREATE TRIGGER IF NOT EXISTS security_incident_assignee_active_insert
BEFORE INSERT ON monitoring_incidents
WHEN NEW.issue_code LIKE 'security:%'
  AND NEW.assigned_to_subject IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM organization_memberships m
    JOIN organizations o ON o.id = m.organization_id AND o.status = 'active'
    WHERE m.organization_id = NEW.owner_id
      AND m.subject_id = NEW.assigned_to_subject
      AND m.status = 'active'
  )
BEGIN
  SELECT RAISE(ABORT, 'security incident assignee must be an active workspace member');
END;

CREATE TRIGGER IF NOT EXISTS security_incident_assignee_active_update
BEFORE UPDATE OF assigned_to_subject, owner_id, issue_code ON monitoring_incidents
WHEN NEW.issue_code LIKE 'security:%'
  AND NEW.assigned_to_subject IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM organization_memberships m
    JOIN organizations o ON o.id = m.organization_id AND o.status = 'active'
    WHERE m.organization_id = NEW.owner_id
      AND m.subject_id = NEW.assigned_to_subject
      AND m.status = 'active'
  )
BEGIN
  SELECT RAISE(ABORT, 'security incident assignee must be an active workspace member');
END;
