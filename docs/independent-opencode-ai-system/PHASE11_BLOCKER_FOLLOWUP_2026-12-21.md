# Phase 11 Blocker Follow-up — SEC-001 audit + protocol reconciliation (2026-12-21)

Response to `PHASE11_REVIEW_DECISION.md` (ChatGPT, BLOCKED pending two
items). Prepared by the implementing agent the same day. Conditions 3–4 of
the decision (independent confirmation + reassessment) remain the
reviewer's — this follow-up supplies the missing evidence for re-review.

## Blocker 1 — SEC-001: complete GET authentication coverage

Every GET route in `src/server.mjs` was audited against its handler
(2026-12-21). Mutations are additionally token-gated globally
(`server.mjs:162`, UI token required, 403 otherwise).

| GET endpoint | Gate | Location |
|---|---|---|
| `/` (UI shell) | public shell + HttpOnly cookie set; no data | `server.mjs:155` |
| `/api/me` | anonymous → 401 | `:168-170` |
| `/api/health` | anonymous → **liveness subset only** (status, adapter status/contract/degraded, capabilities, integrity.ok, auditChainOk, profile); full internals authenticated-only | `:174-197` |
| `/api/metrics` | `requireAdminRead` (401/403) | `:198-199` |
| `/api/roles`, `/api/agents` | `requireAuth` | `:204-205` |
| `/api/tasks`, `/api/tasks/:id` | `requireAuth` | `:208-209`, `:225-226` |
| `/api/providers` | `requireAdminRead` (includes quota snapshots) | `:314-315` |
| `/api/memory`, `/api/memory/:id`, `/api/memory/:id/export` | `memoryCeiling()` calls `requireAuth` internally (`:114-116`), then sensitivity-ceiling filter (403 above ceiling) | `:333-360` |
| `/api/knowledge` | `requireAuth` + trust floor by tier | `:362-367` |
| `/api/benchmarks/summary` | `requireAuth` | `:376-378` |
| `/api/gaps`, `/api/gaps/:id` | `requireAuth` | `:392-399` |
| `/api/technologies`, `/api/technologies/:id` | `requireAuth` | `:405-411` |
| `/api/audit`, `/api/audit/verify` | `requireAdminRead` | `:415-417` |
| `/api/checkpoints` | `requireAdminRead` | `:422-423` |

**Verdict:** no ungated data-bearing GET found. The only anonymous
responses are the UI shell (`/`) and the health liveness subset
(status, adapter status/contractVersion/degraded, capabilities,
integrity.ok, auditChainOk boolean, profile, loopbackOnly — public
metadata by design, no audit rows/ledger/migrations; field list
corrected 2026-12-21 per reviewer condition).

**New regression coverage:** `test/oa3-baseline-fixes.test.mjs` SEC-001b
sweeps the previously unasserted GETs (`/api/me`, task detail, memory
detail/export, benchmarks summary, gaps, technologies, audit/verify):
anonymous → 401 on all; authenticated viewer reads allowed where the
route is auth-only. File suite 16/16.

Residuals noted for the reviewer (non-GET, pre-existing, documented in
the reconciliation doc): a few POST handlers still accept `body.actorId`
hints (gaps/technologies creation) behind the mutation token gate;
memory/knowledge mutations use the server principal (SEC-003 fixed).

## Blocker 2 — protocol compatibility route inventory: reconciliation completed

Two-source reconciliation (2026-12-21), recorded in
`OPENCODE_SERVER_ROUTE_INVENTORY.json` (`reconciliation_2026_12_21`):

- Client-observed (served wasm bundle): 45 `/api/*` strings + 22 literal routes.
- Server binary strings (`/data/home/.opencode/bin/opencode`): 167 `/api/*` strings extracted.
- **Intersection: 34/45 client routes corroborated exactly in the binary.**
- Client-only (11): all wasm string-concatenation artifacts
  (`/api/session0`, `/api/eventno`, merged adjacent strings) — no distinct
  client-only API routes remain after de-artifacting.
- Binary-only (130): broader server surface (session/event/artifacts/
  credential/config routes the web client doesn't use, plausibly used by
  the mobile companion) **plus bundled-library routes** (e.g.
  `/api/accounts/oauth/*`, `/api/anthropic/v1`) whose presence in binary
  strings does not prove the 2.6.4 server routes them.

Still honestly NOT captured: the server OpenAPI specification digest
(`/openapi.json` is auth-gated; config-password auth forms tried all
401). Bundle sha256 digests (boot/app/wasm) are recorded for drift
detection instead.

## Requested reviewer action

Re-examine conditions 1–2 against this follow-up (re-run
`test/oa3-baseline-fixes.test.mjs` SEC-001/SEC-001b and inspect
`OPENCODE_SERVER_ROUTE_INVENTORY.json`), then confirm or amend the
decision in `PHASE11_REVIEW_DECISION.md` (conditions 3–4). Target SHA
remains frozen at `515a215` for the code under review; this follow-up
adds tests/docs only.

## Execution receipt (agent-run, 2026-12-21 — for reviewer replication)

Command: `node --test test/oa3-baseline-fixes.test.mjs`
Exit status: **0**

```
ok 1 - SEC-001: anonymous health is a liveness subset; data GETs require auth; audit-adjacent requires owner/admin
ok 2 - SEC-001b: remaining data-bearing GETs require auth (anonymous 401) — endpoint sweep
# tests 16
# pass 16
# fail 0
# duration_ms 616.232324
```

This receipt is agent-run evidence for the reviewer to replicate
independently (condition: independent execution remains the reviewer's).

## Documentation correction (reviewer condition, applied 2026-12-21)

Anonymous `/api/health` metadata is now described accurately everywhere
it appears (`src/server.mjs` comments, this follow-up's verdict,
`AUDIT_RECONCILIATION_AND_READINESS.md` matrix row): the public subset
exposes status, adapter `{status, contractVersion, degraded}`,
`capabilities`, `integrity.ok`, `auditChainOk` (boolean), `profile`,
and `loopbackOnly`. It does NOT expose audit rows/chain, ledger
internals, or the migration list. No behavior change.
