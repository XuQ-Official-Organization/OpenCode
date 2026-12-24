# Organization tenant identity foundation — 2026-12-07

## Scope and safety

This change adds an additive D1 schema foundation for a stable organization tenant, subject memberships, invitations, and append-only organization audit events. It deliberately does not migrate, copy, reassign, or expose any existing owner-scoped records. It does not change Worker authentication or production Access policy.

## Schema added in migration 0027

- `organizations`: stable organization ID, display name, lifecycle status, and creator Access subject.
- `organization_memberships`: maps Cloudflare Access `sub` values to a tenant with owner/administrator/operator/viewer roles and invited/active/suspended/revoked states.
- `organization_invitations`: stores SHA-256 hashes of invitee email and invitation token, never raw token or email; invitation roles cannot grant owner.
- `organization_audit_events`: tenant-scoped, actor-attributed, append-only audit events.

## Database invariants

- Tenant membership and invitation rows reference an existing organization with delete restricted.
- Membership identity fields cannot be rewritten to move a user between tenants.
- Every organization must retain at least one active owner; the database blocks suspension, downgrade, or deletion of the last active owner.
- Audit event insertion requires an active member of that organization.
- Audit events cannot be updated or deleted.
- Invitation identity, token hash, invitee hash, tenant, role, and inviter are immutable after creation.

## Explicitly not implemented

- No organization row is pre-created for XûQ; the canonical tenant ID and authoritative identity mapping still require owner/Agent Lee confirmation.
- No current Access subject is automatically attached to a new shared tenant.
- No existing per-owner projects, resources, provider connections, or operational records are reparented.
- No invitation creation/acceptance API, email delivery, expiry worker, member reconciliation job, or role-enforcement middleware is enabled by this migration.
- No Cloudflare API token, new Worker secret, or Access policy change is included.
- No production or staging database migration was run.

## Required follow-up

1. Agent Lee confirms the authoritative Cloudflare Access account/team and least-privilege member directory source.
2. Owner approves the stable organization identifier and explicit mapping of current Access subjects to the tenant.
3. Implement server-side membership resolution before routing any shared-tenant API request; fail closed if membership is absent, suspended, revoked, or ambiguous.
4. Add invitation lifecycle APIs with hashed, single-use, expiring tokens and role/permission checks; do not grant owner via invitation.
5. Migrate legacy owner-scoped data only after a reviewed per-record mapping and rollback/export plan.
6. Add two-tenant adversarial tests across every API route and authenticated browser acceptance with distinct identities.
7. Apply migrations only through the approved production release procedure after backups, migration dry-run, and rollback review.

**Assessment:** additive schema foundation only. Organization and Security remain incomplete. Migration 0027 is not applied to production.
