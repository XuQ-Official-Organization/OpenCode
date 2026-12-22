-- Module 8: Independence evidence table for shared-provider/infrastructure detection.
CREATE TABLE ioais_independence_evidence(
  id TEXT PRIMARY KEY,
  domain_id TEXT NOT NULL REFERENCES ioais_independence_domains(id) ON DELETE CASCADE,
  evidence_type TEXT NOT NULL,
  source_uri TEXT NOT NULL,
  confidence TEXT CHECK(confidence IN ('low','medium','high')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_indep_evidence_domain ON ioais_independence_evidence(domain_id);
