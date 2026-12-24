PRAGMA foreign_keys = ON;

-- In the shared-workspace model, authenticated actor identity is stored in
-- organization_memberships. Keep admin audit writes bound to that canonical
-- membership source instead of the legacy admin_memberships table.
DROP TRIGGER IF EXISTS admin_audit_events_actor_owner_guard;

CREATE TRIGGER admin_audit_events_actor_owner_guard
BEFORE INSERT ON admin_audit_events
WHEN NOT EXISTS (
  SELECT 1 FROM organization_memberships m
  WHERE m.organization_id = NEW.owner_id
    AND m.subject_id = NEW.actor_id
    AND m.status = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'administrative audit actor must be an active workspace member');
END;
