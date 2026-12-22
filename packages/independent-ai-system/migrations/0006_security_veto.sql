CREATE TABLE ioais_security_vetoes(
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES ioais_tasks(id),
  verification_id TEXT,
  actor TEXT NOT NULL,
  reason TEXT,
  evidence_ref TEXT,
  created_at INTEGER NOT NULL,
  lifted_at INTEGER,
  lifted_by TEXT
);
CREATE INDEX idx_veto_task ON ioais_security_vetoes(task_id, lifted_at);
