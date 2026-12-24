# Organization membership administration

**Product:** XûQ Central Command Center  
**Implementation branch:** `feat/organization-membership-management-2026-12-08`  
**Schema foundation:** `migrations/0027_organization_tenant_identity.sql`

## Implemented in this change

| Method | Endpoint | Authorization | Behavior |
|---|---|---|---|
| GET | `/api/organizations/{organization_id}/members` | Active owner or administrator | Lists tenant membership records, including invited, active, suspended and revoked states. |
| PATCH | `/api/organizations/{organization_id}/members` | Active owner or administrator | Updates one existing member's role and status using `subject_id`, `role`, and `status` in the JSON body. |
| GET | `/api/organizations/{organization_id}/audit-events` | Active owner or administrator | Returns the latest 200 tenant audit events with parsed, bounded-by-record JSON details. |

Every actor is taken from the Cloudflare Access subject validated by the Worker. The API never accepts an actor subject from the browser.

## Authenticated tenant discovery and selection

| Method | Endpoint | Authorization | Behavior |
|---|---|---|---|
| GET | `/api/organization-memberships` | Verified Cloudflare Access subject | Lists only that subject's active memberships in active organizations; does not accept a subject ID from the browser. |
| GET | `/api/organization-context` | Verified Cloudflare Access subject | Resolves the sole active tenant automatically, or accepts `organization_id` only when the authenticated subject is an active member of that organization. |
 
When no organization ID is supplied and the subject belongs to multiple active organizations, the context endpoint returns HTTP 409 with `selection_required: true` and the subject's own active memberships. It never silently selects the first tenant. A supplied organization ID that is not an active membership returns HTTP 404. A subject with no active membership receives HTTP 403.

These endpoints provide a safe tenant-selection primitive; they do not yet change the owner-scoped data model used by legacy modules.

## Role and lifecycle rules

| Actor | Can manage operator/viewer | Can manage administrator | Can manage owner | Can grant administrator/owner |
|---|---:|---:|---:|---:|
| Owner | Yes | Yes | Yes | Yes |
| Administrator | Yes | No | No | No |
| Operator | No | No | No | No |
| Viewer | No | No | No | No |

- Administrators cannot modify their own membership.
- Only active and suspended memberships can be updated through this API.
- Revoked memberships are terminal; re-entry requires a new invitation and acceptance.
- Invitation acceptance remains the only membership creation path.
- The database trigger prevents demotion, suspension, or deletion of the last active owner.
- Membership changes revalidate the actor's active tenant membership and current role in the mutation SQL, preventing a stale authorization check from surviving a concurrent suspension or role change.
- Invitation creation and revocation also revalidate the actor's active membership and current role inside their mutation SQL; administrator invitations remain owner-only even if the actor is concurrently demoted.
- Invitation acceptance checks expiry using SQLite `julianday` comparisons and consumes the invitation, creates the membership, and appends the acceptance audit event in one D1 batch.
- Membership changes and their audit events are written in one D1 batch.
- Audit events are append-only and the database requires the audit actor to be an active member.

## Tests

- SQLite-backed tests execute migration 0027 and verify tenant-scoped member listing.
- Tenant discovery tests verify results are limited to the authenticated subject, explicit tenant selection rejects foreign/inactive memberships, and ambiguous tenant contexts are not implicitly selected.
- Role tests verify administrator restrictions and owner-only privileged role assignment.
- Last-owner tests verify the migration trigger and ensure failed changes leave no audit event.
- Race regression tests suspend or demote the actor after the initial authorization read but before invitation or membership mutation batches, verifying that unauthorized writes and their audit events do not occur.
- Invitation SQL tests cover acceptance expiry, complete acceptance-batch behavior and rollback. Revoked-membership tests verify that revoked records cannot be silently reactivated.
- API tests verify that routes use the authenticated Access subject and do not expose a direct deletion or invitation bypass.

## Explicitly incomplete release prerequisites

This API work does **not** provision the canonical XûQ organization or decide which Access subject is its initial owner. It does not establish the trusted dynamic Cloudflare account-member directory or map all legacy owner-scoped application tables into a shared tenant. It therefore does not yet authorize other modules to share records between organization members.

Before production use:
1. Confirm the authoritative Cloudflare account and dynamic member source with Agent Lee.
2. Approve a least-privilege Worker-side membership-directory credential and its rotation/revocation plan.
3. Establish the canonical organization ID and owner-subject mapping without inferring ownership from email domains.
4. Review the legacy data mapping and route-wide authorization design across all modules.
5. Add multi-identity adversarial tests and authenticated Android/desktop acceptance.
6. Review and separately approve migration 0027 before applying it to production.
7. Merge and deploy only after exact-SHA checks and owner approval.

No production or staging database writes, migrations, settings/secrets changes, deployment, paid AI, or external MCP execution are performed by this implementation branch.
