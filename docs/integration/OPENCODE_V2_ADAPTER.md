# OpenCode V2 Bridge Adapter

## Official API basis

The adapter is built against the official OpenCode V2 HTTP API schema:
- https://opencode.ai/docs/openapi.json
- https://opencode.ai/docs/server/

The schema documents GET /api/info, GET /api/location, POST /api/session, POST /api/session/{sessionID}/prompt, GET /api/session/{sessionID}/inbox, GET /api/session/{sessionID}/message, and DELETE /api/session/{sessionID}/inbox/{inboxID}.

## Implemented behavior

- Read server identity through GET /api/info and refuse task queueing unless the server reports a 2.x version.
- Resolve the configured workspace using GET /api/location with location[directory].
- Require a local absolute workspace directory and exact repository allowlist before queueing.
- Create a stable, task-derived session ID using POST /api/session.
- Check the session inbox before adding a prompt so retries do not duplicate a message.
- Queue a stable, task-derived message ID using POST /api/session/{sessionID}/prompt.
- Set delivery to queue and resume to false. The OpenCode API defines resume=false as adding the message to the session inbox without starting the agent.
- Read sessions, messages, and inbox state.
- Cancel a pending inbox item using the documented DELETE route.

## Execution boundary

Queueing is disabled by default. Automatic queue-only handoff requires:
1. The user explicitly enables the local allowQueueing policy.
2. Task action exactly task.plan.
3. Exact repository match to the locally configured repository.
4. Exact workspace match to the locally configured absolute directory.
5. A healthy, authenticated OpenCode V2 server.
6. A task that passed GitHub actor allowlisting, X25519 payload decryption, schema/expiry validation, replay checks, and durable local receipt.

The runtime supplies its internal approval signal only after the user has explicitly enabled queue-only handoff. The adapter never calls the shell endpoint, never resumes a session, and never invokes MCP or tools. A queued prompt is not an executed task. The user must review the queued work and manually resume it in OpenCode.

## Compatibility still to verify

- Actual OpenCode server version installed in the user's existing Termux environment.
- Actual Android companion app pairing and visibility of sessions created through the V2 server API.
- Actual default workspace and exact project directory.
- Server authentication settings and local port.
- Android process lifecycle and foreground behavior.

The API adapter has mocked contract tests only. It has not yet been exercised against the user's real OpenCode server.

## Android companion compatibility review (version 0.9.2)

The user's installed app version is 0.9.2. The official Android source tag `anomalyco/opencode-mobile:android/v0.9.2` was inspected at commit `1330c70435b6e342ffb9baf154f5e263c8e85b6f`.

Source-level findings:
- The Android client declares V2 server operations for session creation, prompt delivery, pending-input listing, pending-input delivery changes, and pending-input cancellation in `android/server/.../OpenCodeClient.kt`.
- `LivePrompts.kt` posts prompt admissions to `/api/session/{id}/prompt`, includes the stable message ID and delivery field, reads `/api/session/{id}/inbox`, and cancels with DELETE on the inbox route.
- `SessionFeaturePendingInputs.kt` reads queued inputs and exposes UI actions to send now, move between queue/steer, and cancel.
- `OpenCodeServer.kt` supports manually entered server URLs and Basic authentication. `TransportSecurity.kt` explicitly permits plain HTTP to loopback addresses.

**Implication for the same-phone Termux setup:** the bridge and Android app can target the same local OpenCode server. If the server is listening on loopback, add it in the Android app using the manual server connection with `http://127.0.0.1:4096` (or the actual configured port), username `opencode`, and the server password if authentication is enabled. Do not use a loopback pairing QR/link: the app deliberately rejects loopback pairing links. Manual loopback connection is a separate supported path.

This is source-level compatibility evidence, not a live-device pass. The app must still be connected to the same server and a real queued prompt must be confirmed visible in its pending-input UI before this checklist item can be marked Verified.

Source references:
- https://github.com/anomalyco/opencode-mobile/tree/android/v0.9.2/android/server/src/main/kotlin/ai/opencode/server
- https://github.com/anomalyco/opencode-mobile/blob/android/v0.9.2/android/server/src/main/kotlin/ai/opencode/server/live/LivePrompts.kt
- https://github.com/anomalyco/opencode-mobile/blob/android/v0.9.2/android/feature/session/src/main/kotlin/ai/opencode/feature/session/SessionFeaturePendingInputs.kt
