# Organization Bootstrap and Identity Release Gate

## Current authentication and bootstrap design

- Human GitHub OAuth is the primary workspace-owner authentication path.
- The OAuth callback verifies the current GitHub user and checks active membership in `XuQ-Official-Organization` with GitHub's organization role `admin` (GitHub's API representation for organization Owner).
- The verified numeric GitHub user ID is stored as the actor subject `github:<id>`.
- GitHub sessions are revalidated against current organization membership at least every 60 seconds; removed or downgraded owners lose the owner session.
- The OAuth callback already creates the canonical `xuq-central-command-center` organization and its owner membership. Migration 0027 creates the first owner membership and append-only bootstrap audit event atomically.
- The explicit `POST /api/organization/bootstrap` endpoint is a fail-closed recovery path. It accepts only an authenticated `owner` role whose actor subject matches `github:<numeric-id>`. It does not rely on a static Cloudflare Access subject secret.
- Cloudflare Access is a separate secondary identity path. It can create an operator membership only after the canonical organization already exists; it cannot initialize the workspace.

## Security invariants

1. A browser-supplied email, display name, username, organization ID, or role is never accepted as proof of ownership.
2. Bootstrap requires both the server-authenticated owner role and a GitHub numeric actor subject.
3. The endpoint is owner-only at the Worker route-policy boundary and repeats the owner/subject check in the service.
4. The canonical workspace ID is fixed in server code; the browser cannot choose a workspace ID.
5. The database trigger creates the first owner and audit event atomically.
6. Bootstrap is idempotent: a second request returns `already_initialized` and does not insert duplicate records.
7. No secret value or OAuth token is returned to the browser.

## Verification and remaining release gates

- Unit tests cover non-GitHub Access identities, non-owner roles, malformed subjects, first initialization, and idempotent repeat requests.
- Migration tests verify the initial owner and audit event.
- Exact-head CI, Worker build, and repository security checks must pass for the final integration commit.
- Authenticated runtime acceptance must verify GitHub Owner sign-in, non-owner denial, removed-owner revocation, session expiry, and the no-organization bootstrap recovery path.
- This code change does not configure secrets, apply migrations, modify Cloudflare Access, merge a PR, or deploy production.
