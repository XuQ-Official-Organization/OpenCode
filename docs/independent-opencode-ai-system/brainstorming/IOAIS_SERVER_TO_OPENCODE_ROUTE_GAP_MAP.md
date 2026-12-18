# IOAIS Existing Server → OpenCode Protocol Route Gap Map

**Date:** 2026-12-19  
**Mode:** PLAN ONLY / read-only source inspection  
**Implementation reference:** `feat/independent-ai-system-v11`  
**Source inspected:** `packages/independent-ai-system/src/server.mjs` (blob `4eb74ebfe9e8ea90e13dd5d6cfeb4d381d2c8095`, 26,741 chars); `src/index.mjs`; `test/phase-ops.test.mjs`; `test/phase-s3.test.mjs`.

## 1. Executive finding

The existing IOAIS server is a valuable, security-conscious **local control-plane API**, but it is not currently an OpenCode Server API implementation. It exposes IOAIS-specific routes for tasks, approvals, providers, memory, knowledge, benchmarks, ecosystem intelligence, audit, checkpoints and health. It binds to loopback by construction, uses IOAIS token principals and an IOAIS UI cookie/header scheme, and explicitly documents itself as not a native Android app or public deployment.

The official OpenCode Android client expects a compatible OpenCode server contract. Therefore, connecting the current Android app directly to this IOAIS server is not supported by the inspected route inventory. This is an integration gap, not a reason to discard or rewrite the IOAIS core.

## 2. Existing server surface (preserve)

The inspected server route map includes:

| Existing route family | Purpose | Disposition |
|---|---|---|
| `GET /` | Serves the existing IOAIS local web console; sets HttpOnly/SameSite cookie | PRESERVE as local admin/diagnostic surface; not the target Android client |
| `GET /api/me` | Authenticated IOAIS principal | PRESERVE; later map identity through a dedicated adapter, not by exposing this token scheme |
| `GET /api/health` | Adapter health/capabilities, DB integrity, audit chain, ledger and migration status | PRESERVE; candidate source for internal health aggregation |
| `GET /api/metrics` | Task counts, audit head/integrity, quota snapshots | PRESERVE; adapt selected safe metrics to OpenCode/client observability only if needed |
| `GET /api/roles`, `/api/agents` | IOAIS role/agent registry | PRESERVE; map to OpenCode agent catalog only through a controlled mapping |
| `/api/tasks` | Enqueue/list/get/claim/dispatch/execute/verify/complete and task lifecycle operations | PRESERVE as core task engine API |
| `/api/approvals`, task approval routes | Request/decide approvals | PRESERVE; do not weaken separation of duties when mapping to native permission UI |
| `/api/vetoes`, `/api/evidence` | Security veto and evidence quarantine | PRESERVE; internal authority remains IOAIS |
| `/api/recover`, `/api/admin/degraded` | Recovery and degraded-mode controls | PRESERVE; owner/admin-only and never map to casual client toggles |
| `/api/providers` | Provider registry and quota/availability data | PRESERVE; expose only sanitized model/provider catalog to the app |
| `/api/memory`, `/api/knowledge` | Memory lifecycle and knowledge ingestion/retrieval/verification | PRESERVE; map to app-facing assistant context internally |
| `/api/benchmarks` | Tier-A runs, ablation and regression check | PRESERVE; admin/diagnostic capability, not ordinary session API |
| `/api/gaps`, `/api/technologies` | Continuous improvement and ecosystem intelligence | PRESERVE; read-only discovery/adoption controls remain separate |
| `/api/audit`, `/api/checkpoints` | Audit verification and signed checkpoint operations | PRESERVE; never expose signing keys or privileged maintenance to client |

The route map is derived from the source inspected at the stated blob SHA. It is not a runtime scan and does not claim there are no routes outside the inspected file.

## 3. Important existing safeguards to retain

- Loopback-only binding is enforced by construction in the current server.
- Mutations require a server-side IOAIS token principal.
- Actor identity/authority is derived from the credential registry; body-supplied actor fields are role hints only.
- Cookie-authenticated requests reject cross-origin origins outside loopback.
- Mutating calls have a loopback rate limit.
- Request bodies are size-limited and JSON-validated.
- Adapter operations use idempotency keys; same key/same payload replays the stored result and same key/different payload conflicts.
- Task execution uses leases/fencing epochs, approval, evidence, independent verification and security veto logic.
- SECRET data is blocked from dispatch; provider routing is fail-closed under the $0 policy.
- ExternalAdapter remains blocked and explicitly does not implement the external wire protocol.
- The existing IOAIS API should not be opened to public networks just to make it reachable by the Android app.

These safeguards are core assets. A future compatibility layer must call the same trusted internal services and must not create alternate weaker code paths.

## 4. OpenCode contract gap inventory

The following OpenCode-facing contract areas are not present in the inspected IOAIS server route map:

| OpenCode contract area | Required by client/server compatibility research | Existing IOAIS route match | Gap |
|---|---|---|---|
| Server identity/readiness | `GET /api/info` | `/api/health` is similar only at a conceptual level | Different schema, version/capability shape and auth contract |
| Pairing / connection | pairing code and redemption | None observed | No OpenCode pairing/session-token flow |
| Projects/locations | location and project discovery | task workspace/project fields only | No client-compatible project/location API |
| Session list/create/get/update/archive/fork | `/api/session...` | IOAIS task/session records exist internally | No OpenCode session API or message-compatible projection |
| Messages and parts | session message list/get and structured parts | task events/evidence | No OpenCode transcript/message/part schema |
| Prompt submission | session prompt enqueue and response | `POST /api/tasks` | Different request semantics, IDs and acceptance criteria |
| Live events | `GET /api/event`, typed events | task event reads | No OpenCode SSE event stream, filtering or event payload schema |
| Reconnect/resync | REST snapshots plus event subscription | internal task event replay | No session/message snapshot reconciliation contract |
| Interrupt/cancel | session interrupt/inbox cancel | task cancel/interruption internals may exist | No mapped session-level route semantics |
| Tools and progress | OpenCode tool lifecycle and parts | task dispatch/evidence lifecycle | No OpenCode tool-call/input/progress/result projection |
| Permissions | permission list/get/reply routes and events | IOAIS approval engine | Similar governance concept but different scope, request schema and UX |
| Forms/questions | form create/list/get/reply/cancel | no direct equivalent identified | Missing native form mapping |
| Agent/model catalogs | OpenCode agent/model/provider APIs | IOAIS roles/agents/providers | Mapping and compatibility schemas missing |
| Compaction/context | session compaction and context usage | memory/knowledge/task context | Not equivalent; no OpenCode session compaction contract |
| Attachments/media | blob/media and message attachment references | no client-compatible route identified | Missing binary upload, content addressing and media projection |
| Terminal/PTy | PTY REST and WebSocket ticket flow | execution adapter is not a user PTY | Missing PTY API; do not conflate with privileged worker execution |
| Push/background | mobile notification and reconnect UX | no direct match in this server | Optional integration; must not be a core dependency |
| Import/export | session transcript import/export | IOAIS backup/evidence export differs | Different schema and lifecycle |

**Important distinction:** IOAIS's own `ioais_sessions` and adapter sessions are not automatically equivalent to OpenCode sessions. Keep separate IDs and define a durable mapping.

## 5. Candidate integration options (no decision yet)

### Option A — Native OpenCode plugin/provider extension

Preserve the upstream server and register IOAIS as a plugin/provider/agent capability where supported.

Potential benefits:
- Native OpenCode session/message/event lifecycle stays owned by OpenCode.
- Less need to reimplement the full API contract.
- Existing Android client remains unchanged.

Risks / unknowns:
- Plugin/provider extension points may not expose every required orchestration and lifecycle hook.
- Provider/model registration alone may not be enough for custom multi-agent task lifecycle, rich progress, durable approvals and session recovery.
- Plugin APIs and some server APIs are version-sensitive.
- Need to verify whether an extension can safely delegate all tools and approvals to the IOAIS control plane without creating duplicate authorization paths.

### Option B — Separate OpenCode-compatible façade

Create a distinct server-facing compatibility layer that speaks the exact OpenCode API expected by the Android client and calls the existing IOAIS core through internal interfaces.

Potential benefits:
- Clear protocol boundary and testable compatibility surface.
- IOAIS internal API can remain stable and security-focused.
- Can implement only the supported subset needed by the pinned client, while documenting explicit capability limits.

Risks / unknowns:
- Reimplementing sessions/messages/parts/events/permissions/forms/attachments is substantial.
- Version drift and experimental endpoints create ongoing maintenance.
- Must not expose the existing loopback-only IOAIS server directly or bypass its authorization.

### Option C — Hybrid (current leading candidate, not selected)

Use native OpenCode extension points for session/model/agent registration and normal prompt dispatch; add a narrow versioned compatibility bridge only for gaps that extension points cannot support. IOAIS remains the authority for tasks, scheduling, quotas, memory policy, approvals, verification, evidence and audit.

Potential benefits:
- Reuse more upstream behavior while avoiding a full API clone.
- Smaller custom surface than Option B if extension points are sufficient.
- Explicit adapter boundary keeps future OpenCode upgrades manageable.

Risks / unknowns:
- More moving parts and version interactions.
- Must prove event ordering, auth propagation, idempotency and error mapping end-to-end.
- Could still require a façade for features not exposed through stable extension points.

## 6. Recommended preservation-first boundary (proposal for evaluation)

Do not rewrite `src/server.mjs`. Keep it as the internal IOAIS control-plane API for the local profile and diagnostics. Do not relax its loopback binding or token principal model.

Evaluate a separate interface boundary with these responsibilities:
1. **OpenCode adapter:** pinned OpenCode client/server version and typed contract.
2. **Session bridge:** maps OpenCode session/message IDs to IOAIS task/run/attempt IDs; persists mapping transactionally and enforces idempotent prompt submission.
3. **Event projector:** translates IOAIS task lifecycle into supported OpenCode event/message parts without fabricating tool success or task completion.
4. **Permission bridge:** routes native permission/form prompts to the IOAIS approval engine; unsupported/high-risk actions fail closed.
5. **Provider/model bridge:** exposes only qualified free-tier models and safe metadata; enforces data classification before prompt dispatch.
6. **Attachment bridge:** stages, hashes, validates, classifies and stores permitted media; no raw mobile URI is treated as a server path.
7. **Auth boundary:** validates OpenCode client authentication, maps to one owner identity internally, and never forwards client credentials to model workers.
8. **Compatibility contract tests:** exact client/server release pair, including version skew and reconnect tests.

This is a design candidate only. No new module or file has been implemented.

## 7. Required next investigations

- [ ] Read the remaining `server.mjs` routes and all server-focused tests to fully enumerate current behavior and edge cases.
- [ ] Inspect `ioais_sessions` schema and mapping semantics without database writes.
- [ ] Inspect provider/agent/role contracts and determine whether they can map cleanly to OpenCode catalog APIs.
- [ ] Inspect OpenCode plugin/provider extension APIs, including lifecycle, tools, permissions and event publication.
- [ ] Compare Options A/B/C against a feature-by-feature support matrix.
- [ ] Identify minimum compatible OpenCode client/server release and exact OpenAPI schema commit.
- [ ] Define session/message/task mapping consistency and crash recovery.
- [ ] Define SSE event projection, backpressure and authoritative snapshot resync.
- [ ] Define attachment retention/deletion and data-class enforcement.
- [ ] Define authentication and TLS boundary without opening the existing IOAIS loopback API.
- [ ] Create a complete route and event contract test plan before coding.

## 8. Test evidence inspected (not re-executed)

- `test/phase-s3.test.mjs` tests IOAIS HTTP principal isolation, forged actor fields, role separation, verifier role gate, approval identity, viewer restrictions and cookie tampering.
- `test/phase-ops.test.mjs` tests provider probe behavior and supervisor backoff; no credentials/no network is a tested behavior.
- These are valuable security tests to retain. They do not constitute OpenCode API compatibility tests.
- This audit did not run tests, contact a running server or mutate any data.

## 9. Sources and evidence

- IOAIS source: `packages/independent-ai-system/src/server.mjs`, blob `4eb74ebfe9e8ea90e13dd5d6cfeb4d381d2c8095`.
- IOAIS test: `packages/independent-ai-system/test/phase-s3.test.mjs`, blob `7f56913f3925ac9e6b78dc7d2a9307ba1dcf0bc5`.
- IOAIS provider/ops test: `packages/independent-ai-system/test/phase-ops.test.mjs`, blob `c1d2f8e646ea71bc01af1f7b7d8c8e18e0eb331b`.
- IOAIS execution adapter: `packages/independent-ai-system/src/adapter.mjs`, blob `86b25b3e0038e2dd280d601be78a23796e91cbae`.
- External adapter: `packages/independent-ai-system/src/external-adapter.mjs`, blob `634f8a9173c2e327d3fe03f27034e7de9adc49d5`.
- OpenCode API: https://opencode.ai/docs/build/api
- Official Android server architecture: https://github.com/anomalyco/opencode-mobile/blob/dev/android/AGENTS.md
- Official Android server parity: https://github.com/anomalyco/opencode-mobile/blob/dev/android/docs/parity/server.md

**No source code, tests, migrations, databases, server settings, credentials, app source, PR state, staging or production resource was changed.**
