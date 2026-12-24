# Full-Platform Backup and Restore Contract

**Status:** v2 export, preview, and atomic restore engine implemented; gated HTTP/UI integration in PR #74 pending review and CI  
**Scope:** Owner-scoped XûQ Central Command Center data  
**Current format:** v1 and v2 manifest-based portable export; v1 import and v2 preview  
**Target format:** v2 manifest-based portable backup with default-off, owner-approved restore  
**Safety:** No secrets, credential ciphertext, encryption keys, sessions, or executable external configuration are portable.

## 1. Current verified limitation

`GET /api/export` now supports v1 and v2. The v2 export is a portable allowlisted dataset snapshot; `POST /api/import/preview` validates it without writes. The legacy `POST /api/import` remains limited to v1 project/shortcut imports. PR #57 added migration 0024 and the atomic additive v2 restore engine; PR #70 integrated migration 0025 for Knowledge derived indexing. The engine is wired through a default-off HTTP gate and explicit owner approval in PR #74, but that integration is not yet merged or deployed. The last audited production D1 ledger remains 0001–0023; migrations 0024 and 0025 require separate owner approval before production application. The restore engine never restores credentials, approvals, memberships, audit history, automation execution, or external MCP execution.

The legacy v1 importer remains separate. The v2 restore engine uses a single bounded D1 batch with an owner-scoped idempotency receipt and is not allowed to split a restore into partially committed batches.

## 1.1 Current gated execution state

- The restore HTTP route is `POST /api/import/restore` and is disabled unless the Worker environment explicitly sets `BACKUP_V2_RESTORE_ENABLED=true`.
- Even when the gate is enabled, migration 0024's `backup_restore_receipts` table must exist or the route returns a migration-required response.
- The preview response includes the exact canonical `source_sha256` fingerprint and whether execution is available. Preview never writes application data.
- The restore idempotency key is deterministically derived from that fingerprint, so re-uploading the same backup cannot create a second restore under a new client-generated key.
- The owner-scoped read-only `GET /api/import/restore/status` endpoint checks the immutable receipt for that fingerprint and prevents the UI from requesting a duplicate approval after a successful restore.
- The UI requires a separate request for a production-risk approval bound to action `backup.restore`, target type `backup`, and that exact fingerprint. The owner must approve it in the Approvals module, check its status, then separately click Restore.
- The restore engine enforces owner-only actor identity, one-use approval consumption, idempotency, bounded validation, and one atomic D1 batch.
- The gate remains unset/default-off in repository configuration. No Worker setting has been changed, no migration has been applied to production, and no restore has been executed by this implementation work.

## 2. Goals and non-goals

### Goals
- Produce a versioned, integrity-checkable export of all supported owner-owned application data.
- Support preview and validation before any restore writes.
- Restore into the currently authenticated owner only; never accept an owner ID from the backup as authority.
- Preserve internal relationships through a source-ID to newly-generated-ID map.
- Make a restore all-or-nothing within explicit size and statement limits.
- Make repeated restore submissions safe through an idempotency key and a recorded restore receipt.
- Clearly disclose unsupported, excluded, skipped, and transformed records.

### Non-goals
- Replicating Cloudflare, GitHub, Supabase, Vercel, or other providers' source-of-truth resources.
- Restoring production infrastructure, Worker settings, bindings, secrets, provider access tokens, encryption keys, sessions, or external credentials.
- Automatically reconnecting providers or activating automation, AI execution, paid AI, or MCP execution.
- Replaying append-only audit/event history as if it were newly occurring activity.
- Cross-owner migration or accepting arbitrary SQL/database dumps.

## 3. Target v2 envelope

The export is a JSON document with:
- `format`: stable identifier, `xuq-central-command-center-backup`.
- `version`: integer format version, initially 2.
- `created_at`: ISO-8601 UTC timestamp.
- `source_app`: exact product name, `XûQ Central Command Center`.
- `schema_version`: highest supported application migration number at export time.
- `manifest`: dataset names, record counts, byte counts, and per-dataset SHA-256 checksums.
- `datasets`: named arrays of validated records.
- `excluded`: machine-readable categories intentionally not exported, with reasons.
- `compatibility`: minimum and maximum supported schema/format compatibility declarations.

The checksum is calculated over a documented canonical UTF-8 JSON serialization of each dataset (stable key ordering, stable record ordering, no insignificant whitespace). A checksum detects corruption; it is not a signature and does not prove who created the file.

## 4. Data inclusion and exclusion policy

### Portable application data (subject to owner-scope and schema validation)
- Projects, hierarchy, and shortcuts.
- Workspace resource inventory and safe provider connection metadata; strip all credential references.
- Tasks, task dependencies, and task templates.
- AI Workforce profile and assignment configuration, but no execution state that would resume work.
- Knowledge documents and version content.
- Orchestration plan definitions and ordered task references.
- AI Office definitions, memberships, resource links, and handoff records.
- Messenger conversation metadata, participants, and messages only if the format explicitly marks them as archived historical content; import must not notify, trigger execution, or impersonate a sender.
- Automation workflow definitions and immutable versions; imported triggers must be disabled and runs must not be resumed.
- AI provider connection/model/routing metadata with all credential references cleared and execution flags forced off.
- MCP server/tool registry metadata only as disabled, untrusted configuration; no credentials and no remote calls.
- Administration display preferences and account profile fields, but not authentication or access-control authority.
- Other mutable owner-owned configuration only after an explicit allowlist entry, relationship mapping, size limit, and regression tests are added.

### Excluded from portable restore
- `provider_credentials`, `ai_provider_credentials`, `mcp_server_credentials`, ciphertext, IVs, key versions, credential references, and all secret-store values.
- Worker secrets, environment variables, Access credentials, signing keys, encryption keys, API tokens, cookies, sessions, and OAuth refresh tokens.
- Approval records and approval-event state. An imported backup must never recreate an approval or preserve the authority to execute a previously approved action.
- Append-only audit and operational event tables (including audit, task, agent, knowledge, orchestration, monitoring, Messenger, automation, provider, MCP, and administration event histories). They may be considered for a separately designed read-only evidence export; they are never replayed into live event tables.
- Rate-limit buckets, transient sync cursors, active locks, ephemeral execution leases, and derived caches.
- Analytics snapshots and monitoring incidents as live state; these are derived/operational and should be recalculated after restore unless a future read-only archive format is explicitly approved.
- External resources themselves. A resource inventory record is metadata, not a provider backup.

## 5. Restore safety model

1. Require an authenticated owner session and same-origin request.
2. Enforce a strict upload byte limit before parsing; reject oversized bodies before allocating dataset structures.
3. Validate format identifier, version, schema compatibility, manifest, checksum, dataset names, record counts, field types, maximum string lengths, enum values, JSON fields, and relationship references.
4. Reject unknown datasets by default. Never silently accept arbitrary table names or column names.
5. Derive `owner_id` from the authenticated session and overwrite any owner field in the backup. Reject cross-owner references.
6. Generate new primary keys for restored entities. Build explicit old-ID to new-ID maps; never trust imported IDs as live identifiers.
7. Resolve relationships in dependency order and validate every parent/child relation before writing.
8. Force safe states: provider connections require re-verification; credential references become null; automation triggers disabled; automation runs omitted; agent assignments become proposed or unassigned; AI/model execution disabled; paid AI disabled; MCP servers/tools disabled and untrusted; no approval restored.
9. Do not call providers, send messages, emit notifications, schedule jobs, run automations, execute agents, or contact MCP endpoints during preview or restore.
10. Require an explicit final confirmation after preview. A generic page load or file selection is not confirmation.
11. Execute all validated inserts and relationship updates in one bounded transactional D1 batch. If the restore cannot fit the documented transaction/statement/size limits, reject it before writing; do not split it into partially committed batches.
12. Persist a restore receipt in the same transaction, keyed by owner and idempotency key, so a retry returns the original result instead of duplicating data.
13. Return imported, skipped, transformed, and rejected counts plus a receipt ID. Do not expose secret values or raw database errors.

## 6. Conflict and identity policy

- Restore is additive by default; it never overwrites or deletes existing live records.
- Duplicate names are allowed only where the underlying schema permits them; otherwise preview reports deterministic conflict handling (for example, a clearly marked imported suffix) before confirmation.
- Imported references may point only to records within the same backup or to explicitly supported, verified existing owner records.
- No backup-supplied external provider IDs are used to mutate remote services.
- A failed validation causes zero writes.
- A failed transactional batch causes zero committed restore records.
- A successful restore is idempotent for the same owner and idempotency key.

## 7. Preview and user experience requirements

The preview must show:
- Backup format and source schema version.
- Creation date and integrity-check result.
- Dataset-by-dataset counts.
- Estimated total records and bytes to be written.
- Conflicts, unsupported datasets, and compatibility warnings.
- Security transformations (for example, provider credentials removed; automation/MCP/AI execution disabled).
- Whether the restore is additive and the exact destination owner/workspace.
- A clear statement that external provider resources are not restored.

The final action must be a separately labelled owner confirmation. The UI must provide a downloadable validation report and a receipt after success.

## 8. Limits and resilience

- Define and test maximum upload bytes, per-dataset records, total records, maximum string/JSON field sizes, maximum relationship depth, and maximum SQL statements.
- Reject duplicate source IDs within a dataset and duplicate manifest dataset names.
- Reject malformed timestamps, invalid enum values, non-finite numbers, unsafe integer values, invalid JSON, missing required fields, and unexpected object keys.
- Use bounded pagination for export; the exported manifest must make truncation impossible to mistake for completeness.
- If export exceeds a limit, fail with a precise error and do not emit a partial backup labelled complete.
- Ensure download responses use `Cache-Control: no-store` and do not persist backup contents in browser caches or application logs.

## 9. Verification matrix

Before marking v2 complete, automated tests must cover:
- Every allowlisted table and every excluded table.
- Owner isolation and cross-tenant foreign-key attempts.
- Schema/format version compatibility and unknown datasets.
- Checksum tampering, truncated files, malformed JSON, duplicate IDs, invalid fields, and oversized payloads.
- Every relationship map and dependency ordering.
- Credentials and secret-like fields never appear in exported bytes or logs.
- Forced-disabled execution states after restore.
- No provider, AI, MCP, automation, notification, or messaging side effects during preview/restore.
- Additive conflict behavior and stable preview output.
- Failure injection at validation, statement construction, D1 batch, and receipt persistence.
- Atomicity: zero restored rows on any failed transaction.
- Idempotency: repeated submission creates no duplicates.
- Export/import round trip across every supported dataset.
- Android and desktop download, upload, preview, confirmation, and receipt flows.
- Production smoke tests only after a separately approved release.

## 10. Delivery sequence and release gates

1. Inventory every migration table, trigger, foreign key, owner guard, append-only rule, and execution guard. Publish the explicit table allowlist and exclusion list.
2. Implement canonical serializer, checksum generation, export pagination/limits, and secret-leak tests.
3. Implement pure validation and restore planning with no database writes.
4. Implement relationship remapping and safe-state transformation with exhaustive unit tests.
5. Implement atomic D1 transaction and idempotency receipt; prove rollback under injected failures.
6. Add authenticated API routes and Android/desktop UI preview/confirmation.
7. Run full tests, dependency audit, secret scanning, Worker build, route security review, and owner-isolation tests.
8. Keep all provider/AI/automation/MCP execution disabled. Obtain explicit approval before any staging writes, production DB changes, production settings/secrets changes, or production deployment.
9. Verify production only after the owner completes authenticated browser smoke tests and the deployment is explicitly approved.

## 11. Current completion status

- [x] Confirm current v1 export/import coverage is projects and shortcuts only.
- [x] Inspect the migration set through 0023 and identify additional data domains and security-sensitive records.
- [x] Define v2 envelope, inclusion/exclusion policy, restore safety, conflict behavior, limits, and verification gates.
- [ ] Implement explicit table inventory and data adapters.
- [ ] Implement v2 export.
- [ ] Implement preview-only validation and restore planning.
- [ ] Implement atomic restore and idempotency receipt.
- [ ] Implement UI and end-to-end tests.
- [ ] Complete security review and release verification.

This contract is a design artifact, not a claim that backup/restore is implemented or production-ready.


## 12. Implementation status update — 2026-12-07

The following code has been added on the open, unmerged backup implementation branch:

- **V2 export:** owner-scoped, read-only D1 queries for the nine explicitly allowlisted datasets; canonical SHA-256 dataset manifests; explicit exclusion counts; validation before returning a complete envelope.
- **Preview:** `POST /api/import/preview` validates a bounded upload and reports dataset counts, relationship counts, new-ID requirements, owner-bound settings, and safe transformations. It runs before owner bootstrap and does not write workspace records.
- **UI:** Android/desktop export-v2 and import-preview controls are wired to the corresponding endpoints; the canonical text asset and public browser bundle are synchronized.
- **Atomic restore engine:** a separate, currently unreferenced service generates fresh IDs, remaps project/shortcut/task relationships, forces safe states, inserts a receipt and audit event in the same D1 batch, and rejects reused idempotency keys with a different backup fingerprint.
- **Migration 0024:** adds only the owner-scoped restore receipt table. It has not been applied to any database.

**Hard safety boundary:** the atomic restore service is deliberately not imported by `src/api.ts` and has no HTTP execution route. The UI only previews v2 files. The engine itself requires an unconsumed owner approval with action `backup.restore`, production risk/environment, and a target ID equal to the exact canonical backup fingerprint; it consumes that approval before constructing the atomic write batch. It also restricts the actor to the authenticated owner. The engine is tested with a mocked D1 interface; no real D1 writes have been executed. A future route must additionally require a default-off feature gate and verified migration 0024 before it can invoke the engine.

The restore engine has a conservative maximum of 900 records per atomic batch. This limit is lower than the envelope validation limit and is enforced before any write. Larger envelopes may be valid for export/inspection but must be rejected by the restore engine until a separately tested transaction strategy exists.

These changes remain code-review artifacts on an open pull request. They are not production released.
