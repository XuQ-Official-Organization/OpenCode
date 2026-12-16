ALTER TABLE ioais_memory_items ADD COLUMN superseded_by_id TEXT REFERENCES ioais_memory_items(id);
ALTER TABLE ioais_memory_items ADD COLUMN expires_at INTEGER;
CREATE TABLE ioais_knowledge_chunks(
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES ioais_knowledge_sources(id) ON DELETE CASCADE,
  chunk_no INTEGER NOT NULL,
  text TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(source_id, chunk_no)
);
CREATE VIRTUAL TABLE ioais_knowledge_fts USING fts5(text, tokenize='unicode61');
CREATE INDEX idx_kchunks_source ON ioais_knowledge_chunks(source_id, chunk_no);
