PRAGMA foreign_keys = ON;

-- Knowledge Gap Detection (capability #93): owner-scoped knowledge gap register
-- with lifecycle and append-only history. Gaps are recorded explicitly from
-- organizational review (onboarding, incidents, task clusters); the platform
-- tracks, surfaces and audits them. Detection heuristics over document content
-- remain a separate future capability; nothing here fabricates inferred gaps.

CREATE TABLE IF NOT EXISTS knowledge_gaps (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  topic TEXT NOT NULL CHECK(length(topic) BETWEEN 1 AND 160),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 2000),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','investigating','resolved')),
  source_hint TEXT NOT NULL DEFAULT '' CHECK(length(source_hint) <= 240),
  resolution_notes TEXT NOT NULL DEFAULT '' CHECK(length(resolution_notes) <= 2000),
  created_by TEXT NOT NULL CHECK(length(created_by) BETWEEN 1 AND 255),
  updated_by TEXT NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_knowledge_gaps_owner_status
  ON knowledge_gaps(owner_id, status, priority);
CREATE INDEX IF NOT EXISTS idx_knowledge_gaps_owner_created
  ON knowledge_gaps(owner_id, created_at);

-- Identity and provenance are immutable; lifecycle and content evolve.
CREATE TRIGGER IF NOT EXISTS knowledge_gaps_identity_immutable
BEFORE UPDATE OF owner_id, created_by, created_at ON knowledge_gaps
WHEN NEW.owner_id <> OLD.owner_id
  OR NEW.created_by <> OLD.created_by
  OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'knowledge gap identity is immutable');
END;

CREATE TABLE IF NOT EXISTS knowledge_gap_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL CHECK(length(owner_id) BETWEEN 1 AND 255),
  gap_id TEXT NOT NULL REFERENCES knowledge_gaps(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
  event_type TEXT NOT NULL CHECK(length(event_type) BETWEEN 1 AND 80),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_knowledge_gap_events_owner_gap
  ON knowledge_gap_events(owner_id, gap_id, created_at);

-- Event rows must belong to the same owner as their gap record.
CREATE TRIGGER IF NOT EXISTS knowledge_gap_events_owner_insert
BEFORE INSERT ON knowledge_gap_events
WHEN NOT EXISTS (
  SELECT 1 FROM knowledge_gaps g
  WHERE g.id = NEW.gap_id AND g.owner_id = NEW.owner_id
)
BEGIN
  SELECT RAISE(ABORT, 'knowledge gap event owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS knowledge_gap_events_no_update
BEFORE UPDATE ON knowledge_gap_events
BEGIN
  SELECT RAISE(ABORT, 'knowledge gap events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS knowledge_gap_events_no_delete
BEFORE DELETE ON knowledge_gap_events
BEGIN
  SELECT RAISE(ABORT, 'knowledge gap events are append-only');
END;