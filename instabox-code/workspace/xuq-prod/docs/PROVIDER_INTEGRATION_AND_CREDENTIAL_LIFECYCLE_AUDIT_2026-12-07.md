# Provider integration and credential lifecycle audit

**Date:** 2026-12-07  
**Source baseline:** `main` at `6a439f1d04f9f56aa91779a6e35fff8e2a3c0505`  
**Code change in this branch:** enable existing Cloudflare R2 bucket and Workers KV adapter discovery through the authenticated API dispatcher, and add a regression test. No production or staging resources were changed.

## Implemented in source

- Provider-neutral adapter contract and catalog for GitHub, Cloudflare, Supabase, and Vercel.
- Read-only health and resource discovery adapters. Provider HTTP requests use fixed HTTPS API origins, GET for inventory operations, bounded request timeouts, normalized output, and pagination validation.
- Credential vault uses AES-256-GCM, random 96-bit IVs, 128-bit authentication tags, and associated data bound to product scope, key version, owner ID, and connection ID.
- Credential payloads are encrypted before persistence. Credential records and provider connections are owner-scoped; raw credential ciphertext and plaintext are not returned by the public connection inventory API.
- Vault supports v1/v2 key selection and an in-memory re-encryption helper. This does not establish a complete operational rotation workflow.
- Provider connection create/disconnect actions pass through the central credential-change approval gate and append audit events.
- Disconnect deletes the locally stored encrypted credential and marks the connection disconnected.
- GitHub uses GitHub App installation authentication and short-lived installation tokens; the token itself is only returned to server-side callers.
- Supabase, Vercel, and Cloudflare API-token verification returns normalized account metadata without echoing tokens.
- The UI already exposed Cloudflare R2 and Workers KV discovery buttons, and the Cloudflare adapter already implemented those resource types. The API dispatcher previously allowed only Workers and D1. This branch aligns the dispatcher with the existing adapter and UI.

## Newly fixed gap

The Cloudflare discovery API allowlist now includes `r2_bucket` and `kv_namespace` alongside `worker` and `d1_database`. A regression test asserts the authenticated API dispatcher accepts all four resource types and that the frontend exposes the matching controls.

## Remaining release blockers

1. **Upstream token revocation:** disconnect removes the local encrypted credential but explicitly reports `upstream_token_revoked: false`. Provider-side revocation/deletion is not performed. The product must distinguish local disconnect from upstream token revocation and document provider-specific manual revocation where no safe API exists.
2. **Credential rotation operations:** key versions and re-encryption primitives exist, but no verified operational rotation job, inventory report, dry run, resumable batch, rollback plan, or post-rotation decrypt verification has been demonstrated.
3. **Token scope and least privilege:** token verification confirms validity and accessible accounts, but does not consistently prove that the token has only the intended read-only scopes. Cloudflare account list access does not prove resource-read scope for every advertised resource. Validate provider-specific permission behavior with least-privilege test credentials.
4. **Connection lifecycle consistency:** review and test retries, replacement of an existing connection credential, failed encryption cleanup, duplicate connection attempts, concurrent disconnect/discovery, stale credentials, and state recovery after partial D1 batch failures.
5. **Provider sync correctness:** validate pagination under provider-side mutations, deleted resources, stale inventory cleanup, partial-page retry, repeated cursors, and per-provider rate-limit backoff. A successful page write does not prove the entire inventory is synchronized.
6. **Provider identity mapping:** verify account IDs, organization slugs, team IDs, installation IDs, and selected resource ownership cannot be substituted across providers or tenant boundaries.
7. **Live integration acceptance:** connect disposable least-privilege accounts for each provider, verify all advertised resource types, test authorization failures and token revocation, and ensure no credential values appear in browser responses, logs, audit details, or error messages.
8. **Coverage limits:** existing adapter unit tests use mocked provider responses. They do not establish live provider availability, current API compatibility, production credential correctness, or Android/desktop authenticated runtime acceptance.

## Provider capability matrix

| Provider | Verification | Health | Resource discovery | Mutation |
|---|---|---|---|---|
| GitHub | GitHub App installation flow | Implemented | Organization, repositories | Disabled |
| Cloudflare | API token and account verification | Implemented | Workers, D1, R2, Workers KV; R2/KV API wiring fixed in this branch | Disabled |
| Supabase | Personal access token and organization verification | Implemented | Organization, projects | Disabled |
| Vercel | API token, personal account, team verification | Implemented | Personal/team accounts, projects | Disabled |

**Assessment:** provider integration foundation is implemented, but full credential lifecycle and live-provider acceptance are not verified. Do not mark Integrations complete or Production Released. No secrets, database, account settings, production deployment, staging write, paid AI, or external MCP execution was changed or activated.
