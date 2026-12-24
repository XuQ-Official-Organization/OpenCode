# Knowledge portable search index design

**Status:** approved engineering design; implementation and runtime verification pending.

## Decision

Implement Knowledge search with an ordinary relational D1 table populated by application code. Do not use SQLite FTS5 virtual tables for this feature. The index must remain part of a standard D1 export/import workflow and must never be treated as authoritative document data.

## Requirements

- Preserve owner isolation in every index write, lookup, backfill, and search query.
- Keep the existing `knowledge_documents` and immutable `knowledge_versions` records authoritative.
- Avoid virtual tables, custom SQLite extensions, external search services, and network ingestion.
- Make document mutation and corresponding index maintenance atomic in one D1 batch.
- Bound token count, query token count, result count, and backfill batch size.
- Keep existing LIKE search available as a compatibility fallback until index backfill is verified complete.
- Do not fetch linked HTTPS references automatically.

## Proposed relational shape

Add a migration-created table with these logical columns:

- `owner_id TEXT NOT NULL`
- `document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE`
- `token TEXT NOT NULL`
- `title_hits INTEGER NOT NULL DEFAULT 0`
- `description_hits INTEGER NOT NULL DEFAULT 0`
- `content_hits INTEGER NOT NULL DEFAULT 0`
- `tag_hits INTEGER NOT NULL DEFAULT 0`
- primary key `(owner_id, document_id, token)`

Add indexes for owner/token lookup and owner/document maintenance. Add a database guard ensuring the indexed document belongs to the same owner. The table stores derived tokens only; it must not contain copied source URLs, credentials, or document content.

## Tokenization contract

- Normalize with Unicode NFKC and locale-independent lowercase.
- Split on non-letter/non-number boundaries using Unicode-aware tokenization.
- Discard empty tokens and tokens longer than a fixed bound (proposed 64 code points).
- Cap unique tokens per document (proposed 2,048) and query terms (proposed 8).
- Deduplicate query terms before building SQL.
- Count occurrences separately for title, description, content, and normalized tags.
- Never interpolate token values into SQL; bind every value.

The tokenizer must be deterministic and covered by tests for accents, CJK text, punctuation, repeated words, whitespace, emoji, and malformed tag JSON.

## Write-path maintenance

For create and content-changing update operations, compute token rows in application code and append their deletion/replacement statements to the same D1 batch as the document, version, and audit-event writes. Use owner and document IDs in every delete predicate. A status-only change does not require re-tokenization.

For document deletion, rely on the foreign-key cascade and verify the database connection enforces foreign keys. Any bulk import/restore path must either rebuild token rows atomically with imported documents or leave search in fallback mode until a bounded rebuild completes.

## Search behavior

Search only documents belonging to the authenticated owner. Use a bound token set, aggregate the per-field hit counts, and rank title and tags above description and body content. Require all normalized query terms to match for multi-term queries; define and test deterministic tie-breaking by document update time and ID. Preserve status filtering and the existing bounded result limit.

Until backfill is complete, use the current owner-scoped LIKE query. Do not silently return incomplete indexed results.

## Backfill and recovery

- Add an owner-scoped, resumable backfill operation using stable document-ID keyset pagination.
- Process a small bounded batch per invocation; make each document replacement idempotent.
- Persist progress separately from document content, or derive progress from the last processed ID.
- Do not mark an owner/index ready until a final verification pass confirms every eligible document has the expected token rows.
- On failure, keep that owner on LIKE fallback and expose a diagnostic state; retry safely.
- Provide an explicit rebuild path after portable restore. The derived index itself should not be required in backup v2 exports.

## Backup/restore compatibility

The index is derived data and is excluded from the portable backup envelope. After a future restore activation, restore must enqueue or perform bounded reindexing before the owner is marked search-ready. The current unconnected restore engine remains unconnected; this design does not authorize activating it or applying any migration.

## Required verification before implementation is complete

1. Migration applies cleanly to a disposable D1-compatible database and can be rolled back/recreated safely.
2. Unit tests establish tokenizer determinism and all bounds.
3. D1 integration tests establish owner isolation, FK cascade, unique keys, ranking, status filtering, and atomic write-path consistency.
4. Backfill tests cover empty, partially indexed, interrupted, retried, and fully indexed owners.
5. Backup v2 export remains portable and omits derived tokens; restore/rebuild tests establish eventual search readiness.
6. Existing LIKE behavior remains available when the index is missing, stale, or rebuilding.
7. CI, repository security, production build artifact, and browser tests pass.
8. No production/staging migration, database write, setting, secret, deployment, or provider activation is implied by this design.

## Non-goals

This change does not add semantic/vector search, AI embeddings, external ingestion, automatic URL fetching, paid provider usage, or remote MCP execution.
