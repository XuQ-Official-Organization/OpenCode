# OpenCode V2 Bridge Adapter

## Official API basis

The adapter is built against the official OpenCode V2 HTTP API schema:
- https://opencode.ai/docs/openapi.json
- https://opencode.ai/docs/server/

The API schema documents GET /api/info, GET /api/location, POST /api/session, POST /api/session/{sessionID}/prompt, GET /api/session/{sessionID}/inbox, GET /api/session/{sessionID}/message, and DELETE /api/session/{sessionID}/inbox/{inboxID}.

## Implemented behavior

- Read server identity through GET /api/info and refuse task queueing unless the server reports a V2 version.
- Resolve a configured workspace using GET /api/location with location[directory].
- Require a local absolute workspace directory and exact repository allowlist before queueing.
- Create a stable, task-derived session ID using POST /api/session.
- Queue a stable, task-derived message ID using POST /api/session/{sessionID}/prompt.
- Set delivery to queue and resume to false. The OpenCode API explicitly defines resume=false as adding the message to the session inbox without starting the agent.
- Read sessions, messages, and inbox state.
- Cancel a pending inbox item using the documented DELETE route.

## Execution boundary

Queueing is disabled by default. Queueing requires all of:
1. The local allowQueueing capability enabled.
2. An explicit per-task approved=true signal.
3. Task action exactly task.plan.
4. Exact repository match to the locally configured repository.
5. Exact workspace match to the locally configured absolute directory.
6. A healthy, authenticated OpenCode V2 server.

The adapter never calls the shell endpoint, never resumes a session, and never invokes MCP or tools. A queued prompt is not an executed task. The user must explicitly resume the session in OpenCode after reviewing the queued work.

## Compatibility still to verify

- Actual OpenCode server version installed in the user's existing Termux environment.
- Actual Android companion app pairing and visibility of sessions created by the V2 server API.
- Actual default workspace and exact project directory.
- Server authentication settings and local port.
- Android process lifecycle and foreground service behavior.

The API adapter has mocked contract tests only. It has not yet been exercised against the user's real OpenCode server.
