# Organization invitation lifecycle

## Scope

This change adds tenant-scoped invitation creation, listing, revocation, and acceptance. It is a foundation for dynamic membership; it does not provision the canonical XûQ organization or establish the initial owner subject.

## API

All endpoints are behind the Worker Cloudflare Access JWT authentication boundary and the common same-origin JSON, bounded-body, and mutation-rate-limit checks.

- `POST /api/organizations/:organizationId/invitations` — administrator-only. Accepts an email, role (`administrator`, `operator`, or `viewer`), and optional expiry from 1 to 168 hours. Returns a random one-time token once. Delivery is manual; no email provider is called.
- `GET /api/organizations/:organizationId/invitations` — administrator-only. Returns bounded invitation metadata and never returns email or token hashes.
- `DELETE /api/organizations/:organizationId/invitations/:invitationId` — administrator-only. Revokes a pending, unexpired invitation.
- `POST /api/organization-invitations/accept` — requires a one-time token and the signed-in Cloudflare Access identity to contain an email claim matching the invitation.

The Organization view exposes invitation creation, listing, revocation, and acceptance controls. The canonical organization ID must be provisioned by the owner; the interface does not create or guess it.

## Security properties

- The invitation token is 256 bits of cryptographically random data. Only its SHA-256 hash is persisted.
- Invitee email is normalized and only its SHA-256 hash is persisted.
- The owner role cannot be granted by invitation. Only an organization owner may invite a new administrator; administrators may invite operators and viewers.
- Acceptance binds both the signed Access email claim and the authenticated Access subject supplied by the Worker. The browser cannot choose the subject.
- Expired, reused, revoked, mismatched, and suspended-organization invitations fail closed.
- Invitation consumption, membership creation, and the append-only audit event are performed in a single D1 batch.
- The raw token is returned only on creation; the UI or caller must deliver it securely. It cannot be retrieved later.
- No email, external provider, paid AI, MCP execution, production/staging write, migration, or deployment is performed by this code.

## Preconditions and remaining work

1. This branch includes the membership resolver foundation from PR #88; the two PRs are parallel candidates. Do not merge both.
2. Confirm the canonical XûQ organization ID and provision its first owner membership through an owner-approved process. These routes intentionally do not bootstrap an organization or infer the owner from the first request.
3. Complete dynamic member directory synchronization, suspension/revocation propagation, duplicate/existing-member handling, invitation delivery, and full route-wide tenant authorization.
4. Add D1 integration tests against the actual SQLite/D1 engine for transaction rollback, concurrent redemption, and the `changes()`-guarded single-use batch.
5. Complete authenticated Android/desktop acceptance and independent security review before release.

**Status:** implementation candidate; typecheck and full tests must pass on the latest exact PR head. Not production-ready and not enabled until the canonical tenant and owner mapping are established.
