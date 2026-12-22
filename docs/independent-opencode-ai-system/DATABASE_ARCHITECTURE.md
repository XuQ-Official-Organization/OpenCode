# Database Architecture (SQLite-first)

Namespace `ioais_*`. Numbered, checksummed, append-only migrations;
forward-repair only (no destructive down); checksum mismatch halts boot.
`PRAGMA foreign_keys=ON`, WAL, `BEGIN IMMEDIATE` transactions; every state
transition writes its event in the same transaction. UTC epoch-ms timestamps.

Core tables (Phase 1.1 §G, amended by ADR-C2): schema_migrations, identities,
memberships, projects, tasks, task_steps, task_attempts, task_events,
sessions, evidence, verifications, approvals, memory_items (+FTS5),
memory_revisions, knowledge_sources, independence_domains,
independence_domain_evidence, providers, models, provider_probes,
quota_snapshots, benchmark_runs, gap_registry, experiments, audit_log,
checkpoints, technology_registry (Module 23). Lease columns on tasks/
verifications are the current fencing projection (epoch incremented on
claim/reclaim/cancel).

Deletion ledger: separate SQLite file (`ioais_deletion_ledger.db`), separate
directory from primary DB, hash-chained, generation watermarks. Restore
replays tombstones/purges before serving; ledger unavailable ⇒ restricted
read-only mode.

## SQLite / D1 divergence (no compatibility claimed beyond this)
FTS5 absent on D1 (LIKE fallback, documented ranking divergence); FK pragma
N/A on D1; BEGIN IMMEDIATE interactive txs vs D1 batch orientation (reimplemented
per-profile behind StorageAdapter); JSON subset (app-level parse preferred);
D1 free caps 100k writes/day, 500 MB/DB, 30 s queries. Local core needs no D1.
