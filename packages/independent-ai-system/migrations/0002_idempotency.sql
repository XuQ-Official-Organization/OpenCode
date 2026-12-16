CREATE TABLE ioais_idempotency(
  idem_key TEXT PRIMARY KEY,
  method TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
