PRAGMA foreign_keys = ON;

-- Incident Recovery Coordination (capability #201): owner-scoped register of
-- recovery coordination records for incidents, tracking the coordination
-- effort through a recovery-specific phase lifecycle (assessment →
-- stabilization → recovery → validation → closed). Complements the error
-- tracking and root cause investigation registers. Automated coordination,
-- paging or failover remains owner-gated; nothing here pages, coordinates
-- externally or fails over anything.

CREATE TABLE IF NOT EXISTS incident_recovery_coordination (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  incident_ref TEXT NOT NULL CHECK(length(incident_ref) BETWEEN 1 AND 120),
  coordination_title TEXT NOT NULL CHECK(length(coordination_title) BETWEEN 1 AND 160),
  recovery_phase TEXT NOT NULL DEFAULT 'assessment' CHECK(recovery_phase IN ('assessment','stabilization','recovery','validation','closed')),
  assigned_to TEXT NOT NULL DEFAULT '' CHECK(length(assigned_to) <= 120),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 1000),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_incident_recovery_coordination_owner_phase
  ON incident_recovery_coordination(owner_id, recovery_phase);
CREATE INDEX IF NOT EXISTS idx_incident_recovery_coordination_owner_incident
  ON incident_recovery_coordination(owner_id, incident_ref);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS incident_recovery_coordination_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON incident_recovery_coordination
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'incident recovery coordination identity is immutable');
END;

CREATE TABLE IF NOT EXISTS incident_recovery_coordination_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  coordination_id TEXT NOT NULL REFERENCES incident_recovery_coordination(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_incident_recovery_coordination_events_owner_coordination
  ON incident_recovery_coordination_events(owner_id, coordination_id, created_at);

-- Event rows must belong to the same owner as their coordination record.
CREATE TRIGGER IF NOT EXISTS incident_recovery_coordination_events_owner_insert
BEFORE INSERT ON incident_recovery_coordination_events
WHEN NOT EXISTS (
  SELECT 1 FROM incident_recovery_coordination c
  WHERE c.id = NEW.coordination_id AND c.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'incident recovery coordination event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS incident_recovery_coordination_events_no_update
BEFORE UPDATE ON incident_recovery_coordination_events
BEGIN
  SELECT RAISE(ABORT, 'incident recovery coordination events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS incident_recovery_coordination_events_no_delete
BEFORE DELETE ON incident_recovery_coordination_events
BEGIN
  SELECT RAISE(ABORT, 'incident recovery coordination events are append-only');
END;