PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS knowledge_relationships (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  source_document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  target_document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL CHECK(relationship_type IN ('related','depends_on','supersedes','supports','contradicts')),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(source_document_id <> target_document_id),
  UNIQUE(owner_id, source_document_id, target_document_id, relationship_type)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_relationships_owner_source
  ON knowledge_relationships(owner_id, source_document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_relationships_owner_target
  ON knowledge_relationships(owner_id, target_document_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS knowledge_relationships_owner_insert
BEFORE INSERT ON knowledge_relationships
WHEN NEW.source_document_id = NEW.target_document_id
  OR NOT EXISTS (
    SELECT 1 FROM knowledge_documents source
    JOIN knowledge_documents target ON target.id = NEW.target_document_id
    WHERE source.id = NEW.source_document_id
      AND source.owner_id = NEW.owner_id
      AND target.owner_id = NEW.owner_id
  )
BEGIN
  SELECT RAISE(ABORT, 'knowledge relationship owner mismatch');
END;

CREATE TRIGGER IF NOT EXISTS knowledge_relationships_identity_immutable
BEFORE UPDATE OF id, owner_id, source_document_id, target_document_id, created_by ON knowledge_relationships
WHEN NEW.id <> OLD.id
  OR NEW.owner_id <> OLD.owner_id
  OR NEW.source_document_id <> OLD.source_document_id
  OR NEW.target_document_id <> OLD.target_document_id
  OR NEW.created_by <> OLD.created_by
BEGIN
  SELECT RAISE(ABORT, 'knowledge relationship identity is immutable');
END;

CREATE TRIGGER IF NOT EXISTS knowledge_relationships_no_update
BEFORE UPDATE ON knowledge_relationships
BEGIN
  SELECT RAISE(ABORT, 'knowledge relationships are immutable');
END;
