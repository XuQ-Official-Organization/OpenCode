# Shared Workspace Migration Audit — 2026-12-08

## Decision

The user confirmed that all verified GitHub Organization Owners and authorized Cloudflare members must access one shared XûQ Central Command Center workspace and the same existing project data.

Canonical tenant identifier planned by the repository's organization model: `xuq-central-command-center`.

## Production D1 read-only audit

Target: Cloudflare D1 database `xuq-central-command-center-db`.

All queries in this audit were SELECT-only. Cloudflare query metadata reported `changed_db=false` and `rows_written=0`.

### Current migration ledger

Production D1 has migrations `0001_init.sql` through `0025_knowledge_search_tokens.sql` applied. Repository migrations `0026_project_dependencies.sql` and `0027_organization_tenant_identity.sql` are not in the production ledger.

### Existing owner partitions

Two `owner_id` partitions are present:

- `7752c0c5-b541-5312-8390-12f1fbeec116`: 8 project rows.
- `cefa0d78-f9f8-55a4-a036-a011064e4502`: 9 project rows and 7 single-row control-plane records.

The second partition has one `admin_memberships` row where `subject_id` equals that partition ID and role/status are `owner/active`. This is a stored application membership, not independent proof of a current Cloudflare or GitHub identity. No external identity mapping is inferred from it.

### Existing project rows

The 8-row partition contains the earlier flat project list: XûQ, aûXQént, CheckmaîtréX App, CheckmaîtréX Chess Academy, CheckmaîtréX Chess Club, CheckmaîtréX Media, CheckmaîtréX Official Store, and StickX.

The 9-row partition contains the later hierarchical list: XûQ, aûXQént, CheckmaîtréX (parent), CheckmaîtréX App, CheckmaîtréX Chess Academy, CheckmaîtréX Chess Club, CheckmaîtréX Media, CheckmaîtréX Official Store, and StickX.

Eight project names overlap between the partitions. The 9-row set has the additional CheckmaîtréX parent and the intended hierarchy. The 8-row set was created earlier (2026-12-02); the 9-row set was created later (2026-12-06). All 17 rows are active. No shortcut rows reference any of these projects.

### Other owner-scoped data

The production schema contains 66 tables whose DDL includes `owner_id`. A SELECT-only grouped count across all 66 tables returned non-empty rows only for:

- `projects`: 8 rows in the first partition and 9 in the second.
- `admin_account_profiles`: 1 row in the second partition.
- `admin_memberships`: 1 row in the second partition.
- `admin_notification_preferences`: 1 row in the second partition.
- `admin_preferences`: 1 row in the second partition.
- `ai_provider_policy`: 1 row in the second partition.
- `central_agent_profiles`: 1 row in the second partition.
- `mcp_policy`: 1 row in the second partition.

The remaining owner-scoped tables returned no rows for either partition. The separate `shortcuts` and `resource_inventory` tables were also verified empty.

## Migration implications

1. Both project partitions can be represented in the same tenant without primary-key collision based on the current project IDs, but this would expose 17 active rows, including eight same-name semantic duplicates.
2. The two project lists differ in hierarchy and type metadata. The migration must preserve all 17 rows unless the user explicitly approves a deduplication/archival policy. Do not silently delete or rewrite the earlier 8 rows.
3. The seven control-plane records belong to the later partition. They must be moved to the canonical tenant consistently, while preserving actor and subject identifiers as historical values.
4. The old partition IDs are not verified external identities. Do not use them as GitHub numeric IDs, GitHub logins, email addresses, or Cloudflare Access subjects.
5. The final migration must inventory all foreign-key relationships and every owner-scoped table before changing `owner_id`. It must be transactional or safely resumable, idempotent, and include before/after row-count assertions.
6. A dry-run report must show the 17 projects, eight duplicate-name groups, seven control-plane rows, empty shortcut/resource inventory, and all other owner-scoped row counts before any write.
7. No production migration, data rewrite, OAuth deployment, or Access policy change was performed as part of this audit.

## OAuth configuration observation

The Cloudflare Worker secret-binding list contains both `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET`. Both are currently registered as secret bindings; the client ID does not need to be exposed in a plain-text variable. Secret values were not retrieved or displayed.

## Current status

- Shared-workspace decision: confirmed.
- OAuth App registration: completed by user.
- OAuth secret bindings: names present on the Worker.
- GitHub OAuth implementation: not yet implemented in Worker source.
- Migration 0027: not applied to production.
- Shared tenant/data migration: not implemented or executed.
- Production deployment: not performed.
