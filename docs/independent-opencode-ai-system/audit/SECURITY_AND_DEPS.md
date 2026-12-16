# Phase 0 — Security Findings, Dependencies, Free-Service Inventory

## Security findings (server.mjs unless noted)
| # | Severity | Finding | Disposition |
|---|----------|---------|-------------|
| S1 | Medium (fixed) | Cookie-auth mutations accepted any Origin; CSRF rested only on SameSite=Strict | FIXED: cross-origin `Origin` on cookie-auth mutations → 403; test in phase0-contract. Token-header auth unaffected. |
| S2 | Low (fixed) | No mutation rate limiting | FIXED: 600 mutations/min/IP (loopback) → 429. |
| S3 | Medium (FIXED 2026-12-16, principal registry) | Identity was client-asserted: `actorId`/`actorRole` came from request bodies; any token holder could assert any role. | FIXED: server resolves a principal from the credential (`principals` registry token→{actorId,roles} in `src/server.mjs:resolvePrincipal`); body actor fields are hints only among held roles; approval requester/purge approver are principal-derived; verdict/claim-verification require the independent-verification-agent role server-side; `GET /api/me` exposes the principal. Tests: `test/phase-s3.test.mjs` (forged role/actor, role separation, self-approval, tampered cookie). Residuals: (a) legacy single-token mode = all-roles local operator principal — use `IOAIS_TOKENS_JSON` role-scoped tokens for shared use; (b) worker/verifier execution labels remain caller-supplied (core fencing/self-verification still enforced); (c) non-loopback deployment still BLOCKED pending TLS/IdP + separate production approval. |
| S4 | Low | Session cookie has no `Secure` flag (correct for http loopback; would be wrong for remote) | Accepted; documented — never expose this server remotely as-is. |
| S5 | Info | Loopback binding enforced in code (`listenLoopback` binds 127.0.0.1 only; createIoaisServer refuses nothing else because it never binds). No CORS headers emitted (same-origin only). 1 MiB body cap. Constant-time token compare (`timingSafeEqual`). | Verified by reading + HTTP tests. |
| S6 | Medium (fixed) | Checkpoint genesis signature verification broken (seq_head INTEGER affinity) | FIXED via migration 0007; regression test. |
| S7 | Info | Secrets: scanSecrets at egress/memory-write; SECRET tasks rejected at claim; unknown class → CONFIDENTIAL floor (egress.mjs). Audit log stores hashes/details only (detail_hash), no payloads. | TESTED (phases 4/6/7). |
| S8 | Low | `GET /` sets the token cookie for any loopback caller — any local process can fetch it. | Accepted loopback model; token also env-pinnable (`IOAIS_UI_TOKEN`). Documented in scripts/ui.mjs. |

No critical findings remain for the **loopback single-operator** operating
model. S3 blocks any remote/multi-user deployment until authenticated
identities are wired into the HTTP layer.

## Dependencies & licenses
- Runtime dependencies: **none** (package.json has no `dependencies`;
  Node ≥22.5 standard library only: node:sqlite, node:http, node:crypto).
- License inventory: system code is original to this branch (Session 2).
  No third-party code vendored. Module 23 registry gates (license review,
  copyleft needs review — ecosystem.mjs) apply to future candidates.
- Supply-chain risk: minimal (no installs). CI uses actions/checkout@v4 +
  actions/setup-node@v4 (pinned major tags, unpinned SHAs — noted).

## Free-service inventory (from registry seeds — dated assertions)
Seeded in `registry.mjs:seedVerifiedProviders` from Phase-1 research:
OpenRouter `:free` pool (50 req/day shared), Groq `gpt-oss-120b`
(~100 req/day/model snapshot), Cloudflare Workers AI (freeVerified,
no snapshot seeded). Zen/Kilo explicitly UNVERIFIED (`freeVerified:false`).
Paid references (Astra/Fable) registered `freeEligible:false` — never routable.
Live quota/probe state during this audit: UNVERIFIED (no keys, no network
calls made). $0 fail-closed behavior is TESTED locally (quota exhaustion →
`NO_FREE_PROVIDER_AVAILABLE`/`QUOTA_EXHAUSTED`, no paid fallback anywhere).

## Critical blockers register
See `BLOCKERS_AND_APPROVALS.md` (single register, owner approvals O1–O5 +
gates G2/G3/U4 + production + Tier-B).
