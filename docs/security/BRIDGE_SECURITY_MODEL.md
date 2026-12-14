# Termux Bridge Security Model

## Security posture

The bridge is a local, user-controlled companion process. Its initial release is diagnostic-only. Receiving a task is not permission to execute it. Every action is denied unless its capability is explicitly enabled in local policy and, where required, the task carries a valid approval.

## Trust boundaries

1. Android application UI: untrusted input; never receives server credentials.
2. Termux bridge process: local trust boundary; secrets are read from local environment or protected local configuration, never committed to Git.
3. OpenCode server: accessed through its documented HTTP API. Plain HTTP is allowed only on loopback; remote endpoints require HTTPS.
4. GitHub task transport: untrusted until repository allowlist, signature, expiry, nonce, and schema checks pass.
5. Workspace and tools: no access until separately authorized; no arbitrary shell command field exists in the task protocol.

## Required controls

- Least-privilege GitHub authorization; repository-scoped access only.
- Ed25519 signature verification against a locally pinned public key.
- Strict task schema; reject unknown fields and unsupported actions.
- Short task lifetime (maximum 15 minutes by default), clock-skew tolerance, unique task IDs and nonces.
- Durable replay/idempotency journal before task execution is enabled.
- Explicit local capability policy; diagnostic, planning, and execution are separate switches.
- No arbitrary shell, raw tool-call, MCP invocation, secret mutation, deployment, merge, or production-write action in the initial protocol.
- Redact credentials and never log request authorization headers, private response bodies, environment variables, provider configuration, or filesystem paths.
- HTTPS for non-loopback endpoints; redirects rejected for the local API probe.
- Bounded request timeouts, response sizes, retries, and queue polling.
- Audit events record task ID, action, result, and timestamps without secrets or prompt content by default.

## Approval model

The bridge must distinguish:
- User enrollment: authorizes this device/bridge identity.
- Repository grant: limits which repository may send tasks.
- Capability grant: enables a specific class of operation.
- Per-task approval: authorizes a particular sensitive operation.

No one grant implies another. A valid signature proves origin/integrity, not user approval.

## Incident and recovery behavior

- Invalid signature, replay, expired task, unknown repository, malformed payload, or policy denial: reject and record a redacted reason.
- Network loss: pause polling; do not infer task failure or repeat non-idempotent work.
- Process restart: recover only from a durable journal; reconcile in-flight task state before retry.
- Credential revocation: stop polling and clear in-memory credentials; require re-enrollment.
- Suspected compromise: disable bridge capabilities, revoke GitHub authorization, rotate local signing material, inspect audit events.

## Release gate

Execution must remain disabled until the durable replay journal, authorization flow, approval binding, workspace scoping, cancellation, timeout, crash recovery, and adversarial tests are implemented and independently reviewed.
