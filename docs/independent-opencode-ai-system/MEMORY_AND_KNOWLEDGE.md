# Memory and Knowledge (Modules 14–15)

Lifecycle: create → inspect → search → correct → supersede → archive →
tombstone → expire → purge → deletion verification. Provenance + revision
chain (`ioais_memory_revisions`) on every change; FTS5 search excludes
archived/tombstoned. Secrets rejected at write (scanner + classifier) — never
stored as ordinary memory.

Deletion durability: independent ledger DB (separate file/dir, hash-chained).
States: logically_unavailable → purged_active → backups_expired → verified.
No universal-erasure claim; exports are user-responsibility (warned at export).

Knowledge: source registration with content hash + trust grade; ingestion,
chunking, indexing, attributed retrieval, freshness, correction handling.
Unverified model output never becomes trusted knowledge without evidence +
verification. Phase 6.
