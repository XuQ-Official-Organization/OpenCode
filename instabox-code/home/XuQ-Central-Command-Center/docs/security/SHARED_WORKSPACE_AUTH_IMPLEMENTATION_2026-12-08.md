# Shared Workspace Authentication Implementation — 2026-12-08

## Implemented on branch

Branch: `feature/github-owner-oauth-2026-12-08`

This branch is based on the current `main` head `f9eb266978ed6a39c0d6d7c4a0e415b8baca1e35`, which includes the rebased release-candidate work merged in PR #98.

### GitHub Organization Owner sign-in

- OAuth Authorization Code flow with PKCE S256.
- One-use, hashed OAuth state with a short expiry.
- Fixed callback URI: `https://xuq-central-command-center.xuq-official.workers.dev/auth/github/callback`.
- Requests only `read:org`.
- Requires authenticated GitHub membership response `state=active` and `role=admin`.
- Uses immutable GitHub numeric account ID as the provider subject.
- Encrypts the OAuth access token before storing it in D1; the encryption key is derived with HKDF from the Worker OAuth client secret.
- Stores only a hash of the browser session ID.
- Revalidates GitHub Owner status periodically during the session and revokes the session when Owner status is lost.
- No OAuth token or client secret is returned to browser JavaScript.

### Cloudflare account-member sign-in

- Cloudflare Access is used as a one-time identity proof at `/cloudflare-auth/session`.
- The Worker exchanges the validated Access JWT identity for a short-lived, HttpOnly Worker session.
- Current Access account members are provisioned as `operator` by default; existing workspace roles are preserved.
- Membership and identity status are checked on each API request.
- Owner and administrator operations are restricted by the API role policy.

### Shared workspace and audit identity

- Both authentication paths resolve to `xuq-central-command-center`.
- The API receives a canonical workspace ID for data scoping and a separate immutable actor subject for audit attribution.
- Approval decisions and sensitive credential changes require an active workspace Owner.
- Administration member listings use canonical organization memberships rather than synthetic legacy owner records.
- Admin audit actor enforcement is migrated to canonical organization memberships.

### Legacy data migration

- Migration 0029 creates the provenance table only; it does not rewrite production data.
- The application provides a read-only dry-run preview.
- The preview blocks if the live production data differs from the reviewed baseline:
  - 17 active project records.
  - 8 duplicate-name groups.
  - 7 control-plane settings records.
  - No shortcuts or resource inventory rows.
  - No unexpected owner partitions.
  - No pre-existing canonical owner-scoped rows.
- A verified workspace Owner must explicitly confirm the migration from the UI.
- The data move updates the 66 audited owner-scoped tables in one D1 batch, preserves all records and actor IDs, and writes provenance plus an organization audit event.
- Duplicate project records are preserved; no deduplication or deletion occurs.
- Application modules remain locked until the post-migration row counts verify successfully.

## Production configuration dependency — not changed

The existing Cloudflare Access application currently protects the entire Worker hostname and only allows current Cloudflare account members. That prevents GitHub-only Organization Owners from reaching the public application and API.

Required Access change, pending explicit approval:

- Change the existing Access application domain from the entire hostname to the exact path `xuq-central-command-center.xuq-official.workers.dev/cloudflare-auth/session`.
- Keep the existing allow policy for current members of Cloudflare account `f21caef01c1871c0b0212b04a58a0cc0`.
- The same Access application ID is retained, so the existing JWT audience binding remains unchanged.
- The Worker will enforce its own HttpOnly session on all API routes; the rest of the hostname becomes reachable for GitHub OAuth and the public application shell.

No Access policy or application settings have been changed.

## Still pending

- Build, typecheck, and automated test results for this branch.
- Review the new OAuth and shared-workspace authorization code.
- Apply migrations 0026–0030 only after the code review and production approval.
- Perform the owner-confirmed data migration only after the live dry-run matches the baseline.
- Change the Cloudflare Access application path only after explicit approval.
- Merge PR only after explicit approval.
- Deploy Worker only after explicit approval.
- Verify GitHub Owner and Cloudflare member sign-in, module authorization, audit attribution, and post-deployment health.

## Release status

Not production-released. No production D1 writes, Access configuration changes, PR merge, or Worker deployment were performed by this implementation branch.
