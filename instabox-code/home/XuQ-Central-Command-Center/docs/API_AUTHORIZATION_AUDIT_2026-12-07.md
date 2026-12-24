# API authentication, authorization, and tenant-isolation audit

**Audit date:** 2026-12-07  
**Repository baseline examined:** `main` at `6a439f1d04f9f56aa91779a6e35fff8e2a3c0505`  
**Scope:** source inspection only; no runtime or production writes.

## Verified source behavior

### Worker authentication boundary

- `src/index.ts` sends every `/api/*` request except `OPTIONS` through `authenticate(request, env)` before calling `handleApi`.
- Requests without an accepted Cloudflare Access JWT return HTTP 401.
- The authenticated Access `sub` is passed to the API as `ownerId`; browser-supplied owner IDs are not used as the principal in this boundary.
- `src/auth.ts` checks RS256, signing-key ID and signature, issuer, configured audience, expiry, and not-before. It caches Cloudflare Access JWKS and refreshes for an unknown key ID with a cooldown.
- The API's `OPTIONS` preflight path is handled before authentication and returns no application data. Confirm this behavior remains limited to preflight and does not become an unauthenticated data path.

### API request protections

- The API source contains 54 distinct explicit `path === "/api/..."` route paths.
- All state-changing methods pass through a global same-origin JSON check and bounded-body check before route dispatch.
- State-changing methods also pass through the API rate limiter; rate-limit service errors fail closed with HTTP 503.
- `/api/health` is still behind Worker-level Access authentication because the Worker authenticates before invoking `handleApi`.
- Credential changes use the shared action-approval/control-plane authorization boundary.

### Tenant isolation evidence

- `tests/tenant-isolation.test.mjs` contains 25 service-level tests for selected foreign-owner read/mutation cases across AI Offices, Messenger, Knowledge, Tasks, Monitoring, MCP, Automation, Orchestration, and AI Workforce.
- `src/db.ts` derives seeded project IDs from the authenticated owner subject and scopes project/shortcut queries by owner.
- These tests cover selected services and query paths only. They are not a proof that all 54 routes, all SQL statements, exports, imports, analytics joins, and every identifier relationship are tenant-isolated.

### Current administration limitations

- `src/operations/admin-service.ts` seeds a single owner membership for each owner-scoped account and returns `membership_management_enabled: false`.
- The service explicitly reports that additional members require an identity/invitation flow.
- `tests/admin-control-plane.test.mjs` confirms that Administration currently exposes profile, preferences, and notifications only; no member, role, invitation, security-policy, or secret-management API is exposed.
- The application does not itself inspect Cloudflare Access JWT group claims or map an Access identity to an organization-owner membership record.

## Release-blocking gaps

1. **Organization identity model:** define a stable organization/tenant ID distinct from an individual Access `sub`, including migration and data ownership rules.
2. **Dynamic owner membership:** implement a trusted membership source, invitation lifecycle, active/suspended/revoked states, role permissions, and owner recovery. The read-only Cloudflare account-members API discovery is not yet integrated into the Worker.
3. **Access policy evidence:** verify the production Cloudflare Access application policy enforces the intended organization-owner population. The Worker source only verifies JWT authenticity and audience; it does not enforce group membership itself.
4. **Route-wide authorization coverage:** build a route-to-service-to-query authorization inventory for all 54 API routes, including nested identifiers, joins, pagination, exports, imports, and audit events. Add adversarial cross-tenant tests for every route class.
5. **Runtime verification:** execute authenticated Android and desktop tests with at least two distinct owner identities, and verify denied access, tenant isolation, session expiry, key rotation, and Access policy behavior.
6. **Independent security review:** inspect production Access policies, account membership, Worker bindings, rate-limit behavior, logging, and incident response. Source tests are not an independent penetration test.

## Current assessment

| Control | Assessment |
|---|---|
| Cloudflare Access JWT cryptographic validation | Implemented in source; production authenticated runtime acceptance outstanding |
| API authentication before application routes | Implemented in source |
| Same-origin JSON / bounded mutation body | Implemented in source; selected tests exist |
| API rate limiting | Implemented in source; production behavior not fully accepted |
| Tenant isolation | Partial evidence; 25 selected tests, not exhaustive |
| Dynamic organization membership | Not implemented |
| Application-enforced organization-owner role | Not implemented |
| Full 54-route authorization evidence | Not verified |
| Authenticated Android/desktop acceptance | Not verified |

**Do not mark Security or Organization complete. Do not deploy on the basis of this source audit.** No production, staging, database, settings, secret, or external-execution changes were made.

## Supplemental SQL ownership scan

A static scan of `src/api.ts` found 84 direct `DB.prepare(...).bind(...)` statements. Three SQL literals did not contain `owner_id` in the literal itself:

- The two `INSERT INTO shortcuts` statements. The interactive create route checks `ownsProject(env, ownerId, projectId)` before inserting. The backup import path creates new project IDs under the authenticated owner and inserts shortcuts against those newly generated IDs. These are indirect ownership controls and should remain covered by regression tests.
- The resource-inventory count query builds its `WHERE` clause dynamically. The filter array is initialized with `r.owner_id = ?` and the first bound value is the authenticated `ownerId`; the corresponding item query reuses the same filter.

This is a source-pattern scan, not a formal SQL taint analysis. It does not replace a full review of every service-layer statement, migration trigger, export/import edge case, or runtime cross-tenant test.


## Supplemental Project API and legacy-tenant audit — 2026-12-08

**Candidate source examined:** PR #97 integration branch `integration/organization-full-stack-2026-12-08`, head `fd6a7512157cce8ec2bf873d33acdf56a6f3e15a`. This is a source review of an unmerged candidate, not production runtime evidence.

### Project-family findings

- `handleApi` receives the authenticated Cloudflare Access subject as `ownerId`. Before ordinary route dispatch, `ensureOwnerData(env, ownerId)` is called globally. The bootstrap checks whether that subject already has rows in `projects`; if not, it creates a deterministic set of owner-specific default projects and hierarchy rows.
- The current project list/create/update/delete routes, parent validation, project dependency endpoints, shortcut routes, resource-to-workspace assignment, analytics project queries, and backup/import/export paths are built around `owner_id = ownerId` or ownership inherited through a project join.
- `migrations/0026_project_dependencies.sql` enforces that both ends of a dependency edge belong to the same `owner_id`. It does not yet model a shared organization tenant key.
- The organization membership resolver/UI in the candidate establishes membership discovery and explicit selection, but this alone does not migrate the Projects data model or make these project-family queries tenant-aware.
- Consequently, a selected organization context cannot safely be treated as the owner of existing project data. Simply substituting an organization ID for the Access subject would cause missing/duplicated bootstrap data and would not migrate or correctly scope related shortcuts, dependencies, resource inventory, analytics, backup/import records, and other project-linked data.

### Required implementation before Projects can be marked tenant-complete

1. Define one canonical tenant identity and a trusted initial owner-to-tenant mapping, with explicit behavior for users belonging to multiple organizations.
2. Design a forward-only, idempotent migration that maps every existing owner-scoped project and all dependent records to the approved tenant identity while preserving stable IDs, parent relationships, shortcuts, dependency edges, audit provenance, resource links, and backup compatibility.
3. Replace global owner bootstrap with an explicit, idempotent tenant bootstrap/provisioning operation that cannot silently create a personal tenant or select an arbitrary organization.
4. Update every Projects-family API route, service, SQL join, analytics query, export/import flow, resource workspace association, and dependency trigger to use the same resolved active tenant and role authorization.
5. Add adversarial multi-tenant tests for read, create, update, delete, parent changes, dependency replacement, shortcut mutation, resource assignment, analytics, import/export, and identifier substitution. Include membership suspension/revocation and concurrent role-change cases.
6. Verify migration ordering, D1 engine compatibility, backup/restore and rollback strategy, and authenticated Android/desktop acceptance with distinct member identities before release.

### Assessment

| Project-family control | Assessment |
|---|---|
| Authenticated Access subject passed to API | Implemented in source |
| Legacy per-subject project isolation | Implemented in source for reviewed queries |
| Organization membership discovery and selection | Candidate implementation; not merged/deployed |
| Stable organization identity and initial owner mapping | Blocked |
| Project/shortcut/dependency migration to tenant identity | Not implemented |
| Route-wide tenant role checks for Projects family | Not verified / incomplete |
| Adversarial multi-tenant Projects acceptance | Not verified |
| Production D1 migration and runtime acceptance | Not performed |

**Release decision:** Projects and Organization remain incomplete. Do not apply migration 0026/0027 or change the current owner-scoped data model in production on the basis of this source review. No production or staging writes, merges, deployments, settings/secrets changes, paid AI, or external MCP execution were performed.


## Project dependency regression tests — 2026-12-08

- Added three tests to PR #97 candidate test suite `tests/tenant-isolation.test.mjs` for foreign-owner project dependency listing, dependency replacement, and project impact-report access.
- Test commit: `b3f7dbcaad017355ab3f1848aa41d9452604b497` on `integration/organization-full-stack-2026-12-08`.
- The tests assert the authenticated owner is bound in the initial project lookup and that foreign-owner identifiers are rejected before dependency reads or writes.
- Exact-commit CI results were not available at the time of this update. These are added regression tests, **not yet CI-verified** and not a substitute for full route-level multi-tenant tests or runtime acceptance.


## Exact-head CI verification — Project dependency tests — 2026-12-08

The PR #97 integration branch advanced to exact head `b3f7dbcaad017355ab3f1848aa41d9452604b497`. GitHub Actions results fetched for that exact commit:

- CI run `47963737371`: passed TypeScript typecheck, test suite, browser JavaScript syntax, and formatting/whitespace checks.
- Test log summary: **476 tests passed, 0 failed**. The three new Project dependency isolation tests are present as tests 447–449 and passed.
- Production build artifact run `47963737454`: dependency audit and Cloudflare Worker build without deployment passed; lockfile/artifact upload completed.
- Repository Security run `47963737370`: secret scanning and dependency audit passed.
- This is candidate-branch CI/build evidence only. The build workflow explicitly did **not** deploy. PR #97 remains open and unmerged; no production runtime, D1 migration, Android/desktop acceptance, or tenant-wide isolation proof is implied.

## Cloudflare connector identity recheck — 2026-12-08

A fresh read-only `whoami` call still identifies the connected Cloudflare profile as `elianssotero11@gmail.com`, not the expected XûQ Command Center account `xuq.official@gmail.com`. Production resource inspection and release preflight remain blocked until the correct account is connected. No Cloudflare resources were changed.


## Organization membership discovery regression coverage — 2026-12-08

**Candidate source:** PR #97 integration branch, test commit `811ce91d493d1054b3596acac08893e0b777bbbb`.

Added three focused tests to `tests/organization-membership.test.mjs`:

- Membership discovery returns only active memberships for the authenticated Access subject, excluding suspended organizations, inactive memberships and unknown roles.
- The unique-membership resolver returns no implicit tenant when two active memberships exist; it queries at most two rows and requires explicit selection.
- The unique-membership resolver returns the sole active membership and rejects an empty subject without issuing a database query.

These tests strengthen the membership discovery/selection contract only. They do **not** establish route-wide tenant authorization: `src/api.ts` invokes organization membership/context resolvers only in the Organization membership/context routes, while ordinary module routes still reach the legacy `ensureOwnerData(env, ownerId)` bootstrap and owner-scoped services. No migration of existing project/module data to a canonical organization tenant has been implemented.

**Verification status:** the exact commit was checked through the available GitHub Actions run and combined-status readers; neither returned a workflow run or status for this commit at the time of audit. Therefore the new tests are committed but **not CI-verified**. Do not reuse the previous 476/476 result from commit `b3f7dbcaad017355ab3f1848aa41d9452604b497` as evidence for this newer commit.

No PR was merged, no deployment or D1 write occurred, and no production/staging settings, secrets, paid AI or external MCP execution were changed.


## Tenant membership discovery hardening and migration gate — 2026-12-08

### Membership discovery defensive filtering

The integration candidate now defensively filters membership query results in application code as well as in SQL. A row is returned only when both the organization and membership are active and the role is one of the four supported roles. This is defense in depth against malformed/mock adapter results and future query changes.

- Candidate implementation commit: `97b4ae571b356ef4f3da6262eaae4fa31c39e1e8`.
- The three associated membership discovery tests are present on the integration branch.
- Exact-head workflow lookup and combined status lookup returned no CI runs/statuses. This code is committed but not CI-verified. Do not mark the checks passed.

### Required canonical tenant migration sequence

Do not change legacy owner-scoped records to organization scope by a broad SQL rewrite. The migration must be staged as a reviewed, repeatable data migration with explicit ownership evidence.

1. **Inventory and freeze the mapping contract.** Enumerate every owner-scoped table, dependent/child table, unique constraint, foreign key, index, API route, service, export/import path, background task and analytics query. For every row, identify the current `owner_id`/subject source and the intended canonical `organization_id`. Unknown or ambiguous ownership must remain unmigrated and block cutover.
2. **Provision the canonical organization explicitly.** Establish the immutable organization ID and initial owner membership from a trusted, owner-approved identity mapping. Never infer initial ownership from a display name, email string alone, a browser-supplied tenant ID, or whichever Cloudflare profile happens to be connected.
3. **Additive schema first.** Add nullable tenant identity and supporting indexes/constraints without dropping or rewriting legacy columns. Preserve legacy IDs and relationships. Define compatibility behavior for rows not yet mapped.
4. **Dry-run mapping report.** Produce counts by table and owner, duplicate/conflict reports, orphan checks, relationship checks, and a deterministic mapping preview. Require zero unexplained rows and zero cross-tenant relationship conflicts before any write.
5. **Idempotent, bounded backfill.** Backfill in resumable batches using a stable mapping table and deterministic conflict handling. Record a migration ledger with source counts, target counts, checksums, timestamps and migration version. Never guess a tenant for a missing owner mapping.
6. **Dual-read validation, then route cutover.** Update each API route and service to resolve the authenticated Access subject's active organization membership server-side. Every SQL read/write, nested lookup, task/automation dispatch, analytics aggregate, export/import and dependency edge must include the canonical tenant boundary. Browser-supplied tenant IDs are selectors only and must be re-authorized on every request.
7. **Adversarial acceptance.** Test every route class with two organizations, including list/get/create/update/delete, nested IDs, bulk operations, exports, restores, analytics, tasks, automation, provider credentials, audit logs and concurrent membership revocation. Verify no cross-tenant read, write, count, event or timing-sensitive existence leak.
8. **Rollback and cutover.** Keep legacy ownership fields and a tested reverse/restore plan until post-cutover acceptance passes. Back up D1 and verify restore in an isolated environment before any production migration. Production D1 writes/migrations require separate explicit approval.
9. **Retire legacy owner-only paths only after evidence.** Remove compatibility code only when every table and route is accounted for, parity checks pass, rollback is proven and runtime telemetry confirms the new tenant path.

### Release gate

The current Organization membership feature is not a tenant migration. The additive `0027_organization_tenant_identity.sql` intentionally creates organization/membership tables but does not backfill existing module data. The legacy `owner_id` data model and global `ensureOwnerData(env, ownerId)` bootstrap remain in use for ordinary modules. Production release must remain blocked until the sequence above is implemented and verified; do not apply migration 0027 or any future tenant migration to production based only on CI or source inspection.


## Architecture clarification — one XûQ workspace, not multiple customer organizations — 2026-12-08

**Owner intent clarified:** XûQ Central Command Center is a private, single control workspace for the XûQ ecosystem. The application must not assume that the owner wants a multi-customer SaaS product or a directory of unrelated organizations.

### Canonical model

- The product has **one canonical workspace**: XûQ Central Command Center / the XûQ ecosystem workspace.
- The existing `organizations` and `organization_id` schema names may be retained as an internal implementation detail for the one workspace record; they do not imply a separate legal entity, an external GitHub organization, or support for creating multiple customer tenants.
- The Organization module should manage this workspace's identity, its authenticated members/roles (if enabled), invitations and audit history. It should not expose create/switch-between-many-organizations behavior unless the owner later explicitly requests that product scope.
- GitHub's `XuQ-Official-Organization` is a separate external integration/account boundary. It is not the canonical database workspace ID.
- A Cloudflare Access `sub` remains the authenticated person identifier. A trusted membership record maps that subject to the single XûQ workspace and role. Do not infer membership from an email address or a connected Cloudflare account identity alone.
- Existing `owner_id` records must not be blindly reassigned to an organization ID. Preserve the current per-subject isolation until the owner identity mapping and sharing semantics are explicitly verified.

### Revised implementation sequence

1. Define and provision exactly one stable XûQ workspace record and its initial owner membership from the verified Access subject. Do not create arbitrary organizations or infer an ID from a display name.
2. Decide which existing owner-scoped records belong to the workspace owner and which, if any, should be shared with invited workspace members. Keep private-by-default behavior until that policy is explicit.
3. If the workspace will support multiple authenticated members accessing shared data, add a trusted subject-to-workspace membership check and migrate each relevant table/query/route to the single workspace boundary. Preserve private records where the owner has not approved sharing.
4. If the product remains single-user, retain the existing Access-subject `owner_id` boundary; do not perform a needless owner-to-organization data migration merely to satisfy a multi-tenant architecture pattern.
5. Remove or hide multi-organization discovery/selection UX that is not part of the single-workspace product contract. Keep member administration only if it serves the one workspace and is protected by role checks.
6. Test both the intended single-owner flow and, if member sharing is implemented, invited-member role boundaries and cross-user isolation. Do not invent a second customer organization just to test a multi-tenant SaaS model; use isolated test fixtures that cannot affect production data.

### Release-gate correction

The prior section's phrase “canonical organization-wide tenant migration” is too broad for the clarified product intent. The actual blocker is **a consistent, verified single-workspace identity and authorization model**. A full multi-customer organization platform is not a release requirement. Whether owner-scoped data must be migrated depends on the final single-workspace sharing policy; until that is established, do not rewrite production data or apply a tenant migration. The source/runtime security and release gates remain in force.


## Integration candidate recheck — 2026-12-08

- Rechecked PR #97 candidate commit `97b4ae571b356ef4f3da6262eaae4fa31c39e1e8`.
- Exact-head CI run `47965168035` passed TypeScript and **479/479 tests**, plus browser JavaScript syntax and formatting checks.
- Exact-head Production build artifact run `47965168029` passed dependency audit, Cloudflare Worker build dry-run and artifact upload. No deployment was performed.
- Exact-head Repository Security run `47965167921` passed dependency audit and Gitleaks secret scanning.
- These checks validate the integration candidate's build and automated suite only. They do not establish authenticated Android/desktop runtime acceptance, live provider acceptance, production Cloudflare account membership/permissions, D1 migration/backup/restore, or post-deployment health.
- PR #97 remains draft/open/unmerged. Production remains unreleased.
- Architecture scope is one private XûQ ecosystem workspace. Do not implement a multi-customer organization directory or rewrite owner-scoped records without a verified owner mapping and explicit sharing policy.
