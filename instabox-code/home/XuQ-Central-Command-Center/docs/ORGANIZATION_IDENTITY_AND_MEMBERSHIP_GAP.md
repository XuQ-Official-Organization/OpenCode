# Organization identity and membership architecture gap

## Verified current behavior

- `src/auth.ts` validates the Cloudflare Access JWT signature, issuer, audience, expiration and not-before claim.
- `src/index.ts` passes the authenticated Access subject (`identity.sub`) to the API as the current owner scope.
- `src/operations/admin-service.ts` still exposes a legacy owner-scoped profile/membership summary; its `membership_management_enabled: false` flag applies only to that legacy summary and does not disable the canonical Organization APIs.
- Migration `0027_organization_tenant_identity.sql` adds stable `organizations`, `organization_memberships`, `organization_invitations`, and append-only `organization_audit_events` records.
- Tenant discovery and selection use only the verified Cloudflare Access subject (`GET /api/organization-memberships`, `GET /api/organization-context`); multiple active tenants require explicit selection.
- Owner/Administrator member management, role/status changes, last-active-Owner protection, single-use expiring invitations, signed-email-bound acceptance, invitation revocation and organization audit history are implemented in the Organization view and API.
- Invitation delivery is manual: the API returns the one-time token for the administrator to deliver out of band. Raw tokens and invitee email addresses are not stored in plaintext.
- The application does not yet automatically reconcile its active organization memberships with the Cloudflare account-member directory. A Cloudflare Access policy alone does not create application membership; every subject still requires a valid tenant membership.

## Consequence

The canonical tenant and membership model now exists, but membership is not yet dynamically synchronized from the authoritative Cloudflare account directory. Do not combine legacy owner-scoped records or treat a matching email domain as proof of organization membership. Do not add a fixed email allowlist as a substitute for dynamic Cloudflare account membership.

The Organization view exposes both the legacy owner-scoped summary and the canonical tenant membership workflow on desktop and mobile. The legacy summary remains read-only; use the active organization selector for canonical member, role, invitation and audit management. The module remains Partial pending trusted dynamic member sync and authenticated multi-user acceptance.

## Required implementation before Organization can be verified

1. Provision and verify the canonical XûQ tenant in the intended Cloudflare account; confirm the actual Access subjects and active memberships for the two Owner identities. Do not infer identities from email text alone.
2. Integrate a least-privilege server-side Cloudflare account-member source for dynamic membership discovery and lifecycle reconciliation. Keep credentials in Worker secrets and never expose them to browser code.
3. Complete a route-by-route authorization matrix for every tenant-scoped API and HTTP method, including cross-tenant IDs, invitation races, role revocation and last-owner edge cases.
4. Decide and implement the approved invitation delivery channel. Until then, clearly label the one-time token as manually delivered and never log or persist it in plaintext.
5. Add authenticated multi-user runtime acceptance for Owner, Administrator, Operator and Viewer, including Android and desktop workflows.
6. Preserve legacy owner-scoped records until a reviewed migration explicitly maps each record to the correct tenant. Never infer or bulk-move ownership.

## Owner / Agent Lee handoff — defer until implementation is ready

- Confirm which Cloudflare Access team/account member directory is authoritative for the Command Center.
- Confirm availability of a least-privilege, server-side credential for member enumeration and lifecycle verification, without weakening the existing Access policy.
- Approve the tenant identity mapping and legacy owner-data migration plan before any production data mutation.

## Current status

**Partial — not verified.** The shared-tenant schema, invitation flow and role/status management are implemented in the repository candidate. Trusted Cloudflare member-directory synchronization, production identity verification, route-wide RBAC certification and authenticated multi-user runtime acceptance remain open. No production settings, secrets, database, or Access policy were changed while documenting this gap.

## Additional read-only Cloudflare membership discovery — 2026-12-07

A read-only query against the verified Command Center Cloudflare account's account-members endpoint succeeded from the connected Cloudflare session and returned two accepted account-member records. Member identities and role details are intentionally not copied into repository documentation.

The Cloudflare API schema lists `GET /accounts/{account_id}/members` as requiring **Account Settings Read** or **SCIM Provisioning** permission. This confirms that a dynamic account-member source is technically available to a suitably authorized server-side integration. It does not establish that the Command Center Worker currently has that permission or a credential to call the endpoint.

The audited Worker binding inventory did not show a Cloudflare account API credential for member discovery. Do not reuse a broad personal API token or add a token to Worker secrets without a separate owner-approved least-privilege credential plan. Agent Lee must confirm the appropriate account scope and permission, token owner/lifecycle, rotation, revocation, and audit requirements.

This discovery narrows the blocker: the membership source exists and is readable from the connected admin session, but the application's stable tenant mapping, Worker-side least-privilege access, invitation/role lifecycle, and route-wide tenant authorization are still unimplemented and unverified.
