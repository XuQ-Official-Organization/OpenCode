# Knowledge search index implementation notes

**Status:** schema, write-path indexing, bounded resumable backfill, exact token-row verification, and verified-index search with LIKE fallback are implemented in PR #63. The index remains opt-in until migration 0025 is applied and owner-wide verification is completed.

## Current behavior

- `knowledge_documents` remains the authoritative source.
- `knowledge_search_tokens` is a derived, ordinary relational D1 table, not an FTS virtual table.
- The tokenizer normalizes Unicode text with NFKC and locale-independent lowercase, splits on Unicode letters/numbers, caps token length at 64 code points, caps unique terms at 512 per document, and caps per-field hit counts at 1,000.
- Title, description, body, and tags are represented by separate hit counters. The index stores tokens and counts only; it does not copy document content or source URLs.
- Document creation writes index rows in the same D1 batch as the document, immutable version, and audit event.
- Content-changing updates condition index replacement on the expected post-update document version and exact indexed fields. This avoids replacing the index from a stale concurrent update.
- Knowledge create/update checks whether both search-index tables exist before writing derived rows. If migration 0025 is absent or rolled back, document CRUD continues and search uses the existing LIKE fallback.
- Each index insert statement is bounded to at most 70 rows (910 bind parameters in the guarded update path).
- Indexed search is used only when every document for the authenticated owner has a current marker and successful exact-row verification. Otherwise, or for unsupported query shapes, the existing owner-scoped LIKE search remains the fallback.
- A companion per-document marker records indexed version and token count, including zero-token documents. New and updated documents reset verification until the exact token rows are checked.
- Owner-scoped API operations expose bounded keyset backfill, exact row verification, and readiness status. Each request processes at most 10 documents; the Knowledge UI provides a maintenance control that continues using the returned cursor.
- Verification compares normalized token rows and field hit counts, not only row counts. The readiness status becomes true only when every owner document has a matching version marker and a successful verification timestamp.

## Migration and release ordering

- PR #57 supplies migration 0024 for backup restore receipts.
- PR #63 supplies migration 0025 for Knowledge tokens.
- Keep these migrations in numeric order. Neither migration has been applied to staging or production by this work.
- The token table is derived data and must remain excluded from portable backup v2 exports. After any approved restore, rebuild the index before enabling index-only queries.

## Remaining acceptance criteria

1. Test backup export exclusion and post-restore rebuild behavior.
2. Apply migration 0025 only after explicit owner approval; do not change production/staging data or deploy without separate approval.

## Migration rollback behavior

Migration 0025 is additive. To roll it back, first ensure the Worker version with the optional-index guard is deployed, then drop the four search-index owner triggers, the three search-index indexes, and the two derived tables. The Knowledge source documents, versions, and events are not modified. With either index table absent, the application skips derived writes and retains owner-scoped LIKE search. Reapply migration 0025 and rerun bounded backfill plus exact verification to restore indexed search readiness.

The rollback sequence must be approved and executed by the database owner; it is not performed by this PR.

## Integration coverage

The new `tests/knowledge-search-index.integration.test.mjs` applies the complete migration chain to an in-memory SQLite database and exercises the service through a D1-compatible adapter. It covers bounded multi-page backfill, zero-token documents, owner isolation, exact verification, relevance ordering, fallback when a new document makes the owner index unready, and atomic create/content-update index maintenance. Additional cases verify foreign-key cascade of derived rows, post-restore readiness remaining false until backfill and exact verification finish, and portable export excluding both derived tables. This is local SQLite integration coverage; it is not a live Cloudflare D1 or production runtime test.
