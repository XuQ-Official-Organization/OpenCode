CREATE TABLE ioais_agents(
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  display_name TEXT,
  independence_domain_id TEXT REFERENCES ioais_independence_domains(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','retired')),
  reliability_json TEXT CHECK(json_valid(reliability_json)),
  created_at INTEGER NOT NULL
);
