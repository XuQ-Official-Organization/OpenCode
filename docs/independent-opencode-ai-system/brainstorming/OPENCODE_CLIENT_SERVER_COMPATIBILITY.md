# OpenCode Android Client / Server Compatibility — Planning Research

**Research date:** 2026-12-19  
**Mode:** PLAN ONLY; official documentation and public repository inspection only  
**Target UX:** keep the owner's existing OpenCode Android Play Store app; customize the backend, not replace the native app.  
**Important:** the installed app's exact package ID/build and its matching server version have not yet been captured. Do not assume that a reported version string alone identifies which Android distribution/release channel is installed.

## 1. Executive finding

The Android client is a first-class constraint, not a UI to casually replace. The official OpenCode Android repository `anomalyco/opencode-android` states that development moved to `anomalyco/opencode-mobile`; the former was archived on 2026-12-10 and v0.8.30 was its final release. The successor repository contains the official iOS and Android apps, with Android implemented in Kotlin/Jetpack Compose. The official Android README describes connecting the app to a separately running OpenCode server, pairing, and manual server entry. Preserve the user's installed app and establish its exact build/package before finalizing compatibility assumptions.

Official references:
- Current official mobile repository: https://github.com/anomalyco/opencode-mobile
- Current official Android README: https://github.com/anomalyco/opencode-mobile/blob/dev/android/README.md
- Current official Android architecture rules: https://github.com/anomalyco/opencode-mobile/blob/dev/android/AGENTS.md
- Android parity map: https://github.com/anomalyco/opencode-mobile/tree/dev/android/docs/parity
- Archived Android repository notice: https://github.com/anomalyco/opencode-android
- Official OpenCode API reference: https://opencode.ai/docs/build/api

## 2. What the official Android client architecture tells us

The current official Android app:
- Is a native Kotlin / Jetpack Compose application; the existing app is not a thin web wrapper.
- Connects to a separate OpenCode server; server hosting is not performed by the Android app.
- Routes requests through a typed `OpenCodeClient` and a single retry layer (`NetworkRetry`).
- Treats REST snapshots as authoritative state; SSE events invalidate/update projections.
- Uses a versioned server contract and location/directory scoping; the server parity document explicitly calls out V2-only routes and `location[directory]` fan-out.
- Keeps sensitive values out of logs: no tokens, credentials, server addresses, pairing codes, message text or file contents.
- Has dedicated modules for app, core, server, session, transcript, composer, media, voice, settings, drawer, system and developer tools.
- Implements native composer attachments, media handling, transcript rendering, tool activity, permission/form requests, agent/model selection and connection flows.

Planning consequence: the backend should preserve the OpenCode server contract and add the Independent AI System behind a server-side orchestration/provider layer. Do not build a replacement Android app, WebView shell, or fork of the upstream client as the default solution.

## 3. Official server API facts observed

The current official API reference labels the HTTP API as an **experimental HttpApi surface for selected instance routes**, documenting 217 operations and 633 schemas. Some individual route groups are explicitly experimental. This means endpoint existence in today's reference is not a promise of long-term stability. We must pin a server/client compatibility target and verify it against the exact release used by the owner.

### 3.1 Connection and pairing

- `GET /api/info` returns server identity, connection URLs, paths and readiness.
- `POST /api/pair` creates a short-lived, single-use pairing code.
- `GET /auth/connect/{code}` redeems it; browser clients receive a cookie/redirect, JSON clients receive a session token usable as the password.
- The official Android README supports pairing via `opencode pair --remote` or manual server entry.

Design implications:
- Keep the user's existing connection/pairing method intact.
- Never log or expose pairing codes, Basic Auth credentials, session tokens or full server addresses.
- Use HTTPS for remote connections; do not expose a password-authenticated server over public plaintext HTTP.
- The compatibility façade must preserve expected auth status codes and avoid leaking server internals.

### 3.2 Sessions and continuity

The API documents:
- Session list with paging, ordering, archive filtering, project/directory filters and parent-session filtering.
- Session create/get/update/delete, fork, move, archive/unarchive and active-session listing.
- Message list/get with pagination and message-type filtering.
- Inbox list/update/cancel.
- Prompt submission, command submission, model/agent switching and session compaction.
- Session prompt returns once queued, not when the agent has completed; clients should wait using execution events or the wait route, then read messages.
- Interrupt endpoint stops a running session agent in the current server process.
- Session import/export exist, but the export route is marked experimental; sanitized export can redact titles, message text, file data, paths and metadata.

Design implications:
- Session IDs, parent-child relationships, message IDs, message ordering and pagination semantics must remain compatible.
- The backend's durable task/agent IDs must be separate from OpenCode session/message IDs, with explicit mapping.
- Do not equate HTTP prompt acceptance with task completion.
- Resume/recovery must be idempotent; reconnect must not duplicate a user message or tool action.
- Preserve import/export compatibility where feasible, but treat experimental endpoints as version-pinned optional features.
- Original Session 2 history recovery is not authorized by this protocol research; do not use import, unarchive, restore or resume on that original session.

### 3.3 Streaming and reconnect

The official API exposes `GET /api/event` as an event stream. It includes session lifecycle, execution, text deltas, reasoning deltas, tool input/call/progress/success/failure, retry, compaction, permissions, forms, filesystem, provider/model and MCP status events.

Crucial reliability property: the event stream is explicitly **volatile**. A slow consumer can overflow and fail the stream, and events emitted during disconnection are missed.

The API also documents an experimental durable session log with an exclusive sequence cursor and optional follow mode. Its experimental status means it cannot be the only continuity foundation without version-pinned contract tests.

Design implications:
- REST snapshots are the authoritative recovery source; SSE is a low-latency notification/streaming channel.
- On connection start/reconnect, resubscribe, refresh session/message/permission/form snapshots, and reconcile active session state.
- Use bounded event buffers, backpressure, deduplication and monotonic per-session event application where supported.
- Treat stream overflow, server restart, phone backgrounding, network switching and process death as normal failure cases.
- Never assume a missing event means the action did not happen; query authoritative state before retrying a non-idempotent operation.

### 3.4 Tool calls, permissions and forms

The API includes explicit events for tool input/call/durable/progress/success/failure, permission asked/replied and form created/replied/cancelled. Permission routes can list requests, retrieve a request and submit a reply. Forms can be listed, created, read, cancelled and replied to.

Design implications:
- Preserve the native app's existing permission/form UI and wire format.
- The AI system's own approval engine remains the policy authority for its tools; do not silently treat OpenCode saved permissions as blanket authorization for independent external actions.
- Map every external action to a clear risk tier and owner approval; fail closed when the client/server cannot represent the required approval.
- Tool progress and final success must be distinct; a tool call event is not proof of successful completion.
- External MCP remains disabled unless separately approved.

### 3.5 Attachments and media

The API reference documents experimental binary blob create/list/get/content routes and media retrieval by content hash. A blob can be associated with a session as a label; deleting a session does not necessarily delete the blob. Some browser-attachment flows use single-use, short-lived tickets.

The Android composer parity document describes file/URI staging, camera/media attachment flows and uploads. Mobile file URIs cannot simply be passed through as if they were server filesystem paths.

Design implications:
- Preserve the Android app's existing staging/upload flow; the backend should accept the server's supported attachment payloads.
- Define size, MIME, hashing, deduplication, retention and deletion policies before accepting attachments.
- Never assume session deletion removes the underlying blob.
- Classify attachments before forwarding to free/unverified model providers; only explicitly permitted PUBLIC/INTERNAL content may leave the trusted boundary.
- Treat experimental blob/media endpoints as version-pinned until compatibility is proven.

### 3.6 Terminal / WebSocket capabilities

The API documents PTY create/list/update/remove, short-lived single-use connect tickets, and a WebSocket route that streams PTY output and accepts terminal input. Some persistent-PTY routes are explicitly experimental/prototype.

Design implications:
- Preserve terminal UX only where supported by the selected client/server release.
- Do not route the AI workforce's privileged command execution through an unrestricted user PTY.
- PTY tickets must be short-lived, single-use, scoped and never logged.
- The Independent AI System's execution sandbox and authorization remain separate from terminal display/transport.

## 4. Compatibility matrix (planning baseline)

| Client-facing capability | Official server contract evidence | Planning status | Required design/test |
|---|---|---|---|
| Server discovery / readiness | `GET /api/info` | Documented | version/capability probe; auth and error mapping |
| Pairing / manual server | pair + redeem routes; Android README | Documented | preserve native flow; secret redaction; HTTPS |
| Session list/create/open/archive | session routes | Documented | paging, filters, IDs, restart and archive tests |
| Messages / transcript | message list/get and event types | Documented | all parts/types, pagination, ordering, large transcript |
| Prompt send | prompt route queues work | Documented | duplicate-send prevention; accepted ≠ completed |
| Live response streaming | `/api/event` | Documented but volatile | slow consumer, disconnect, reconnect, replay/resync |
| Reasoning and text deltas | event types | Documented | display only supported/safe fields; no hidden reasoning leakage |
| Tool progress/results | tool event family | Documented | lifecycle mapping, failure and cancellation |
| Permissions | permission routes/events | Several routes experimental | approval mapping, deny/ask/allow, stale request handling |
| Forms/questions | form routes/events | Documented; verify target build | validation, cancellation, reconnect |
| Agent/model selection | agent/model routes | Some model routes experimental | server catalog mapping and fallback behavior |
| Context compaction | session compact/context routes | Mixed/experimental | preserve message history and compaction semantics |
| File/image/media attachment | blob/media APIs and native composer staging | Experimental server APIs | URI staging, MIME/size/hash, retention/deletion |
| Terminal | PTY REST + WebSocket tickets | Experimental PTY routes | ticket expiry, reconnect, process isolation |
| Push/background notifications | mobile repo includes relay/push integration | Build/release-specific | optional; not a prerequisite for core correctness |
| Session export/import | experimental export/import | Experimental | sanitized export, round-trip and version migration |
| MCP status/resources | event/API routes | Experimental | read-only discovery first; execution stays disabled |

## 5. Proposed backend-only integration pattern (not yet approved as final architecture)

**Preferred candidate:** preserve the OpenCode server's client-facing protocol, then connect it to the Independent AI System through a versioned internal adapter/orchestration boundary.

Conceptual flow:
1. Existing OpenCode Android app connects to a compatible OpenCode server endpoint.
2. The server's supported plugin/provider/agent extension points or a carefully versioned compatibility façade expose the Independent AI System as a selectable agent/model capability.
3. User prompt enters the normal OpenCode session/message contract.
4. Backend maps the request to an IOAIS task and records an idempotent mapping between OpenCode session/message IDs and IOAIS task/run IDs.
5. Deterministic control plane handles planning, role selection, quotas, approvals, scheduling, memory retrieval and evidence requirements.
6. Model workers are interchangeable provider adapters; free-tier and egress rules apply before prompt dispatch.
7. Tool results return through the OpenCode-compatible event/message lifecycle; the independent verifier decides task completion before finalization.
8. Android client continues to display transcript, tool activity, forms and permissions using its existing native UI.

This is a candidate, not a final choice. The next architecture pass must compare:
- A. Native OpenCode plugin/provider integration.
- B. Standalone compatible server façade/proxy that owns IOAIS orchestration.
- C. Hybrid: native extension where stable, versioned façade only for unsupported contracts.

Decision criteria: no fork required, client compatibility, API stability, ability to stream rich events, auth boundary, session persistence, tool/permission semantics, zero-cost resource profile, portability and low risk to the existing app/server.

## 6. Mandatory compatibility requirements before coding

- [ ] Capture installed Android app package ID, exact version/build number and release channel from its About/Settings screen (no credentials or screenshots of secrets).
- [ ] Capture the server's exact version and API version through a safe read-only status endpoint; do not expose credentials.
- [ ] Pin the official client source tag/commit matching that installed build.
- [ ] Pin the matching OpenCode server release and its OpenAPI/schema snapshot.
- [ ] Generate a route/method/request/response/event compatibility diff between the server target and current docs.
- [ ] Confirm which routes are stable, experimental, deprecated or client-only.
- [ ] Map the existing IOAIS `src/server.mjs` and extension modules to the actual OpenCode protocol; identify missing behavior without changing code.
- [ ] Decide whether plugin/provider integration can expose all desired IOAIS capabilities without client changes.
- [ ] Define session/message/task ID mapping and transactional/idempotent send behavior.
- [ ] Define REST snapshot + SSE reconnect/resync protocol, bounded buffering and event deduplication.
- [ ] Define tool/permission/form mapping and fail-closed behavior.
- [ ] Define attachment staging, data classification, storage retention and deletion.
- [ ] Define auth, TLS, CORS/origin, rate limits, CSRF and secret-redaction requirements.
- [ ] Define server upgrade/version-skew policy and rollback compatibility.
- [ ] Build contract tests for the exact target client/server pair before integration.
- [ ] Run Android device acceptance only after the owner authorizes a safe isolated test environment.

## 7. Acceptance test plan (design only)

1. Connection: correct credentials, incorrect credentials, expired pairing code, manual server URL, TLS failure, unsupported version.
2. Session: create/list/open/archive/unarchive/fork; pagination; parent/child; server restart.
3. Prompt: exactly-once submission semantics under timeout/retry; queued-vs-completed state.
4. Streaming: token/text/tool deltas; event buffer overflow; dropped network; app background/foreground; reconnect snapshot reconciliation.
5. Permissions/forms: ask/deny/approve once/saved permission; stale/duplicate replies; form validation and cancellation.
6. Attachments: image/file/text; URI staging; large/unsupported file; hash mismatch; session deletion vs blob retention; provider egress rejection.
7. Tool lifecycle: input, running, progress, success, failure, cancellation, timeout, duplicate event.
8. Terminal: ticket reuse/expiry, websocket disconnect, process exit, authorization and sandbox separation.
9. Version skew: supported minor version, unsupported server version, experimental route missing, changed event schema.
10. Security: no credentials in logs, path traversal, CORS abuse, cross-session access, prompt injection, malicious attachment metadata, replay.
11. Resource behavior: slow mobile network, server sleeping/restarting, bounded buffers, bounded worker concurrency.
12. Recovery: no duplicate task/message after crash, durable snapshot restore, no false completed state.

## 8. Current conclusion

The user's desired backend-only direction is technically plausible at the protocol level: the official Android client is explicitly designed to connect to an external OpenCode server, and the server exposes sessions, messages, events, permissions, forms, attachments, providers, agents and terminal APIs. However, exact compatibility is **not yet proven** for the user's installed build. The event stream is volatile and the current documented API surface contains experimental routes, so a version-pinned contract and robust REST resynchronization strategy are mandatory.

Do not replace the existing Android app or throw away the IOAIS implementation. Preserve the existing deterministic core and plan the narrowest compatible backend integration after the exact client/server versions are identified.

## 9. Sources reviewed

1. Official OpenCode API reference: https://opencode.ai/docs/build/api (217 operations / 633 schemas; server info, pairing, sessions, messages, prompt, permissions, forms, events, blobs, PTY).
2. Official Android successor README: https://github.com/anomalyco/opencode-mobile/blob/dev/android/README.md (separate server, pairing, manual connection, app build/release details).
3. Official Android architecture rules: https://github.com/anomalyco/opencode-mobile/blob/dev/android/AGENTS.md (typed client, REST snapshots authoritative, SSE projections, one retry layer, logging restrictions, native app modules).
4. Official Android server parity: https://github.com/anomalyco/opencode-mobile/blob/dev/android/docs/parity/server.md (V2 routes, connection, API coverage, capability mapping).
5. Official Android composer parity: https://github.com/anomalyco/opencode-mobile/blob/dev/android/docs/parity/composer.md (attachment staging/upload, permissions and forms).
6. Official Android transcript parity: https://github.com/anomalyco/opencode-mobile/blob/dev/android/docs/parity/transcript.md (streamed text/transcript behavior).
7. Official archived Android repository: https://github.com/anomalyco/opencode-android (archived 2026-12-10; directs development to opencode-mobile; v0.8.30 last release).
8. Community unofficial mobile client was not selected as the target: https://github.com/opencode-mobile/opencode-mobile (different project; not affiliated with OpenCode maintainers).

**No code, app, server, account, database, credentials, provider, MCP, staging or production resource was changed or activated during this research.**
