# GitHub OAuth owner access — implementation decision

Status: proposed implementation design on the feature branch. This document does not authorize production configuration changes, database migrations, deployment, or PR merge.

## Required authorization rule

A GitHub identity is eligible only when GitHub's authenticated-user organization-membership endpoint returns both:

- `state = active`
- `role = admin`

The request must use the OAuth access token for the signed-in user against:

`GET https://api.github.com/user/memberships/orgs/XuQ-Official-Organization`

A `404`, `403`, pending membership, ordinary `member` role, malformed response, rate limit, or GitHub outage must fail closed. Do not infer owner status from email, username, public membership, repository access, GitHub App installation, or a cached local role.

## OAuth flow

- Authorization Code flow with PKCE S256 and a cryptographically random, single-use `state`.
- Fixed callback URI: `https://xuq-central-command-center.xuq-official.workers.dev/auth/github/callback`.
- Request only the scopes required for the membership endpoint; use `read:org` and avoid write scopes.
- Exchange the code server-side. Never expose the client secret or access token to browser JavaScript.
- Validate the authenticated GitHub account using `GET /user`, then verify active owner membership.
- Use a short-lived, Secure, HttpOnly, SameSite=Lax session; no localStorage token.
- Logout must clear the session. Membership must be rechecked on authenticated requests, or at a deliberately short interval with a documented revocation window.
- Reject open redirects; return only to the fixed application origin.
- Add rate limits and no-store headers to all authentication responses.

## Two mandatory integration gates

### Cloudflare Access

The current Worker is behind Cloudflare Access and currently expects `Cf-Access-Jwt-Assertion` for every `/api/*` request. A GitHub-only user cannot reach the Worker unless Cloudflare Access is configured to let the OAuth start and callback routes reach it. Any bypass must be narrowly scoped to the exact OAuth routes; all application APIs must retain application-level authentication. Do not broaden the Access bypass or edit production Access policies as part of this branch implementation.

### Canonical workspace identity

The current API uses the Cloudflare Access `sub` as `owner_id` in D1. A GitHub numeric user ID is a different identity and must never be substituted directly for that value. Production D1 currently contains two owner partitions. Do not guess which partition a GitHub owner should inherit, combine partitions, backfill identities, or create a new empty owner partition as a workaround.

Before GitHub OAuth can authorize workspace APIs, implement and test an explicit trusted identity-to-workspace mapping that preserves current records and permissions. Until that mapping exists, GitHub owner verification may establish authentication status only; it must not grant access to owner-scoped workspace data.

## Required tests

- valid active admin owner accepted;
- active ordinary member rejected;
- pending admin rejected;
- non-member / 404 rejected;
- forbidden / rate-limited / unavailable GitHub API rejected;
- invalid state, missing state cookie, replayed state, invalid PKCE exchange rejected;
- expired, malformed, tampered, and logged-out sessions rejected;
- removed/demoted owner loses access within the documented revalidation window;
- no GitHub identity can read or mutate either existing owner partition without an explicit trusted mapping;
- Cloudflare Access JWT authentication remains functional and unchanged.

## Release gates

No production D1 migration, Cloudflare Access policy change, Worker secret change, deployment, or PR merge is authorized by this document. Each requires separate explicit approval after code review and tests.

## Confirmed workspace access model (user decision, 2026-12-08)

The user confirmed that every currently verified GitHub Organization Owner should access the same shared XûQ workspace and the same existing project data.

Implementation requirements:

- Use one canonical XûQ workspace/tenant identity for the shared workspace.
- Authorize a GitHub account only after live GitHub verification confirms active organization membership with owner-level role.
- Authorize a Cloudflare identity only after independently validating its Cloudflare Access JWT against the configured Access issuer and audience.
- Map each verified external identity (provider + immutable provider subject/account ID) to the same canonical workspace ID. Do not use email or mutable usernames as the identity key.
- All workspace APIs must derive the canonical workspace ID from the authenticated server-side identity mapping. Never accept a client-supplied owner/workspace ID as authority.
- Preserve actor identity in audit events so actions remain attributable to the individual GitHub owner or Cloudflare member.
- Keep role and capability checks for sensitive actions; shared workspace access does not mean every actor can bypass approvals or security controls.
- Existing two D1 owner partitions must be inventoried and reconciled before any consolidation. Determine row counts, foreign-key relationships, duplicate/conflicting records, audit history, and ownership references. Produce a dry-run migration report first. Do not perform production writes or migration until the user explicitly approves the reviewed migration plan.
- Existing records must remain accessible in the shared workspace after the approved migration; no silent data loss, overwrites, or privilege escalation.
- Cloudflare Access and GitHub Owner are independent authentication paths into the same canonical workspace. Do not require both providers for the same user unless a separate policy explicitly requires it.

