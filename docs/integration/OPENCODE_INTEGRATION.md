# OpenCode Integration Strategy

**Status:** Proposed; validate against the installed OpenCode version before implementation.

## 1. Reuse-first capability map

| Capability | Native OpenCode responsibility | AûXQént addition |
|---|---|---|
| Model selection | Provider/model configuration and session model selection | Optional capability metadata and task-level routing policy |
| Agents/subagents | Agent definitions, modes, model assignment | Decide whether collaboration is justified; track cross-step workflow |
| Instructions | Project/global instructions and agent prompts | Durable project policy and scoped context assembly |
| MCP | Server configuration and connection lifecycle | Approval policy, task-scoped authorization, audit/evidence |
| Tools/plugins/hooks | Tool execution and runtime extensions | Integrate only where required for durable orchestration/observation |
| Permissions | Runtime permission evaluation | Higher-level approval ledger and independent action classification |
| Sessions | Conversation/session lifecycle | Durable task-to-session mapping and recovery |
| Code editing | Native edit/write tools | Acceptance criteria, test orchestration, evidence verification |
| Worktrees | Isolated workspaces where supported | Task/workspace ownership and lifecycle policy |

Do not create a parallel agent manager, MCP client, or model picker unless an explicit gap is demonstrated.

## 2. Integration layers

### Adapter interface
Create a narrow adapter so the control plane is not coupled to one OpenCode API version:
- `health()`
- `capabilities()`
- `createSession(input)`
- `getSession(id)`
- `listSessions(cursor)`
- `sendPrompt(sessionId, input)`
- `switchModel(sessionId, model)` when supported and authorized
- `interrupt(sessionId)`
- `wait(sessionId)`
- `getMessages/sessionContext(sessionId)` where supported
- `collectEvents(cursor)` if an event stream is available
- `closeSession(sessionId)` only for sessions owned by the adapter

Every operation must declare timeout, retryability, idempotency behavior, and expected side effects.

### Version compatibility
- Detect server version and supported API features at startup.
- Maintain an explicit compatibility matrix.
- Fail closed for unsupported security-sensitive operations.
- Add contract tests against the minimum and current supported OpenCode versions.
- Do not assume a feature shown in current online docs exists in the user's installed Termux build.

## 3. Model routing

OpenCode remains the source of truth for configured/available providers. AûXQént may maintain capability observations (coding, reasoning, context size, tool use, latency, reliability, cost where known) but must not invent model availability or silently switch providers.

A task may use the model already selected in OpenCode by default. If AûXQént proposes another model, it must explain why and require provider availability and policy approval. Paid models/providers remain disabled unless explicitly approved.

## 4. Agent collaboration policy

Use one agent/session for simple work. Add reviewer or specialist sessions only when:
- the task has independent workstreams,
- a second perspective can catch material errors,
- the expected quality gain exceeds coordination/token cost, and
- the user/provider policy allows it.

Parallelize only independent steps. Serialize shared-file edits and stateful operations.

## 5. MCP and tools

Treat MCP as an execution boundary, not merely a configuration toggle. An available server does not imply permission to execute it. Maintain per-server, per-tool, per-resource and per-environment policy. External MCP execution defaults to denied until explicit approval.

## 6. Android and local-runtime constraints

The integration must tolerate server restarts, Android app backgrounding, network loss, and low available memory. The control plane should not require a continuously running heavyweight process on the phone. Persist task intent and resume after reconnect.

## 7. Required integration tests

- Server unavailable / reconnect.
- Session creation timeout with uncertain outcome.
- Prompt admission failure.
- Model switch unsupported or rejected.
- Tool/MCP permission denied.
- Duplicate event delivery.
- Interrupted task resume.
- OpenCode version mismatch.
- Session ownership and cross-project isolation.
- No unauthorized side effect during retry.
