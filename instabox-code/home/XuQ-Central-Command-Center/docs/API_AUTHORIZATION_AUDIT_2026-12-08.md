# API authentication, authorization and tenant-isolation audit — 2026-12-08

**Product:** XûQ Central Command Center  
**Repository:** `XuQ-Official-Organization/XuQ-Central-Command-Center`  
**Candidate source:** PR #94, head `065aa24f84b1be262fb79e83207ced80293abaa4`  
**Scope:** static source inspection and test-led review only. No production or staging queries/writes were performed.

## Authentication boundary

- Worker-level API authentication validates Cloudflare Access JWT signature, issuer, audience, expiry and not-before before dispatching authenticated API requests.
- The authenticated Access `sub` is passed to `handleApi` as `ownerId`; browser-provided owner/actor IDs are not accepted as the authentication principal.
- OPTIONS preflight is handled separately and does not return application data.
- State-changing API requests pass the global same-origin JSON, bounded-body and rate-limit guards before route dispatch.
- Production Access policy, actual identity membership, signing-key rotation and authenticated browser behavior remain runtime acceptance items.

## Current route inventory

A static scan of `src/api.ts` at the PR #94 candidate head found:

- **57 unique literal `path === "/api/..."` route strings.**
- **62 `path.match(...)` route matchers.**
- The matcher count is not a count of unique user journeys: matchers can overlap and a single matcher can serve multiple HTTP methods.
- The inventory is a source-pattern count, not a formal route graph or proof of complete authorization coverage.

## Organization identity and membership routes

The candidate includes:

| Method | Route | Principal / authorization |
|---|---|---|
| GET | `/api/organization-memberships` | Lists active memberships for the verified Access subject only. |
| GET | `/api/organization-context` | Resolves one active membership or requires explicit selection; selected organization is revalidated against the verified subject. |
| GET | `/api/organizations/{id}/members` | Active organization owner/administrator. |
| PATCH | `/api/organizations/{id}/members` | Active organization owner/administrator; role and last-owner rules enforced in service/SQL. |
| GET | `/api/organizations/{id}/audit-events` | Active organization owner/administrator. |
| GET/POST/DELETE | `/api/organizations/{id}/invitations[/{invitation_id}]` | Active organization owner/administrator, with owner-only privileged invitation rules. |
| POST | `/api/organization-invitations/accept` | Verified Access subject plus matching authenticated email claim and one-time invitation token. |

Invitation creation/revocation revalidates the actor's active role inside mutation SQL. Acceptance uses SQLite expiry comparison and atomically consumes the invitation, creates membership and writes the audit event.

The tenant selector fails closed: it never trusts a browser-supplied subject, never silently selects the first of multiple active organizations, and returns no context for missing, suspended, revoked or invalid-role memberships.

## Legacy module authorization boundary

- Legacy module services continue to use the authenticated Access subject as their `owner_id` / owner scope.
- This is a useful single-owner isolation boundary, but it does **not** make those records shared organization resources.
- The new Organization membership endpoints do not automatically authorize Tasks, Projects, AI Workforce, Central Agent, Orchestrator, Automation, AI Providers, MCP, Monitoring, Messenger, Knowledge, AI Offices, imports/exports, analytics or Administration to read/write another member's owner-scoped records.
- Do not infer tenant isolation from the presence of an organization ID in a URL or from service-level tests alone.

## Required completion work

1. Provision the canonical XûQ organization ID and a trusted initial owner subject mapping through the owner-approved process; do not infer ownership from email domain or browser input.
2. Establish the authoritative dynamic membership source and its least-privilege credential, expiry, rotation, revocation and outage behavior.
3. Produce a route-to-handler-to-service-to-SQL inventory for all literal and parameterized routes, including exports/imports, nested resource IDs, joins, pagination and audit data.
4. Design and apply a reviewed legacy-data ownership migration so existing owner-scoped rows are mapped to a canonical tenant without cross-account data exposure.
5. Convert every relevant module read/write/export/import path to validate the selected tenant and actor's active membership/role, preferably at the query/write boundary to prevent authorization races.
6. Add adversarial tests for every route class using at least two distinct tenant identities, including ID substitution, nested foreign IDs, pagination, export/import, suspended/demoted actor races and audit isolation.
7. Complete authenticated Android and desktop acceptance against the intended Cloudflare Access policy.

## Verification status

| Control | Status |
|---|---|
| Cloudflare Access JWT source validation | Implemented in source; production runtime acceptance outstanding |
| API authentication before application handlers | Implemented in source |
| Same-origin / bounded mutation body / rate limiting | Implemented in source; production behavior not fully accepted |
| Organization membership and tenant selection primitives | Implemented in PR #94 candidate; exact-head CI/build/security passed |
| Organization member UI | Implemented in PR #95 candidate; exact-head CI/build/security passed |
| Legacy module shared-tenant authorization | **Not implemented / not verified** |
| Complete route-to-SQL authorization matrix | **Not complete** |
| Multi-tenant adversarial test suite across every route | **Not complete** |
| Authenticated Android/desktop runtime acceptance | **Not complete** |
| Production Access policy and canonical owner provisioning | **Not verified** |

**Release decision:** Security and Organization must remain incomplete. Do not merge, migrate, or deploy on the basis of this source audit. PR #94 and PR #95 remain unmerged candidates. No production/staging writes, migrations, settings/secrets changes, paid AI or external MCP execution were performed.
