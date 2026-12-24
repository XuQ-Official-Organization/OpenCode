# Organization membership resolution foundation — 2026-12-07

## Implemented on this branch

- Resolve a tenant membership using an organization ID and the authenticated Cloudflare Access subject supplied by the server authentication boundary.
- Require both the organization and membership to be active.
- Reject invited, suspended, revoked, missing, malformed, and unknown-role membership records.
- Apply a least-privilege permission map: owner, administrator, operator, viewer.
- Provide one fail-closed authorization helper for future tenant-scoped routes.
- Add tests for subject binding, inactive states, unknown roles, and role permissions.

## Deliberate boundaries

This service is not wired into existing owner-scoped APIs because the canonical XûQ organization ID and approved subject-to-tenant mapping have not yet been confirmed. Wiring it before that mapping exists could lock out the owner or silently reassign existing records. It does not create memberships, invite users, send email, call Cloudflare APIs, or alter production/staging data.

## Required next work

1. Confirm canonical tenant identifier and trusted member directory with the owner and Agent Lee.
2. Add controlled organization bootstrap and subject membership provisioning.
3. Wire the resolver into every organization-scoped route before reading or mutating tenant data.
4. Add invitation lifecycle and dynamic member synchronization with revocation handling.
5. Complete two-tenant cross-access tests and authenticated browser acceptance.

**Status:** secure resolver foundation only; Organization is not complete and no production migration or deployment has occurred.
