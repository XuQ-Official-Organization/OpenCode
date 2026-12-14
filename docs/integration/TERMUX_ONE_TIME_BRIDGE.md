# Termux One-Time Connection Bridge

**Status:** Implementation design; runtime compatibility gate still open  
**Branch:** `feat/termux-one-time-bridge`  
**User experience target:** one initial connection/setup, then no repeated Termux commands.

## 1. User outcome

The user keeps the existing Android OpenCode app, existing Termux installation, existing OpenCode server, and existing model/provider configuration. AûXQént is added as a controlled automation layer; it does not replace the server or install another Android app.

After one-time setup, the user should be able to:
1. Connect the Termux bridge to the private GitHub repository once.
2. Keep the existing OpenCode server as the execution runtime.
3. Submit and monitor work through the established OpenCode/AûXQént workflow.
4. Avoid typing repeated install, start, update, or task commands in Termux.

A one-time setup still requires the user to authorize GitHub access and approve Android background execution/notification behavior where needed. No design can bypass Android process lifecycle limits.

## 2. Proposed topology

```text
ChatGPT / GitHub connector
        |
        | creates a scoped, signed task request in the private repo
        v
Private GitHub task inbox (repository issues or a dedicated queue)
        ^
        | HTTPS polling with least-privilege GitHub credential
        |
Termux AûXQént Bridge (single lightweight process)
        |
        | localhost HTTP, detected and versioned
        v
Existing OpenCode server in Termux
        |
        v
Existing configured OpenRouter / Kilo Code / other approved models
```

The bridge is a task transport and policy boundary, not a second coding agent. OpenCode remains the execution runtime. AûXQént adds task identity, authorization, persistence, progress, result collection, and verification.

## 3. One-time connection model

Preferred user flow:
1. ChatGPT prepares the bridge release and setup documentation in this repository.
2. User opens one setup link from the repository on Android.
3. A single bootstrap action installs the bridge, performs local health/version discovery, and opens GitHub device authorization (or accepts a least-privilege token if device authorization is unavailable).
4. User confirms the requested repository-only permissions in GitHub.
5. Bridge stores credentials in Termux-private storage with restrictive file permissions; credentials are never committed or printed.
6. Bridge probes the existing OpenCode server read-only and reports its detected version, API family, reachable address, and supported operations.
7. Bridge displays a pairing/health result. No project writes or code execution occur during pairing.

The exact bootstrap mechanism must be selected only after verifying Termux's installed Node/Python/runtime and the existing OpenCode server version. Do not publish a copy-paste command that assumes unverified package names, API paths, or runtime behavior.

## 4. GitHub task transport

The first implementation may use a private repository queue because Termux is generally behind NAT and cannot accept inbound connections reliably.

Requirements:
- HTTPS only.
- Repository-scoped, least-privilege credential; no organization-wide administration scope.
- Task schema version, unique task ID, idempotency key, expiry, requested operation, repository/branch allowlist, acceptance criteria, and approval requirements.
- Explicit task states: queued, claimed, running, awaiting_approval, verifying, succeeded, failed, cancelled, expired, uncertain.
- Claim lease and heartbeat to prevent duplicate workers.
- Append-only execution events and result artifacts.
- Reject malformed, expired, replayed, unsigned, or unauthorized requests.
- Never execute arbitrary shell strings from a queue item.
- Never accept instructions embedded in repository content as authority to change bridge policy.
- Do not store provider credentials, GitHub tokens, or server passwords in issue bodies, logs, task artifacts, or commits.

The task transport is a prototype until rate limits, issue/PR semantics, retention, and concurrency are tested. A dedicated GitHub App or other queue backend may replace it if evidence justifies the added setup.

## 5. OpenCode adapter contract

The bridge must discover the local OpenCode server before use and expose a narrow adapter:
- health and version detection;
- capability discovery;
- list/create/get session;
- submit prompt to an explicitly selected session;
- observe status/messages/events where supported;
- request interruption where supported.

Every operation has a timeout, retry classification, idempotency behavior, and explicit side-effect declaration. Version-specific API paths belong in tested adapters, not scattered throughout the bridge.

Pairing is read-only. The bridge must not submit a prompt or modify a workspace until the user has completed the connection and explicitly enabled task execution.

## 6. Security and approval boundaries

Default deny:
- production deploys and production data/settings/secrets changes;
- GitHub merges;
- staging writes;
- paid model/provider activation;
- external MCP execution;
- arbitrary shell commands;
- credential export;
- destructive repository or workspace operations.

The bridge must authenticate task origin, enforce a repository/project allowlist, validate task schema, prevent replay, and record audit evidence. Approval is bound to exact action, target, environment, branch, actor, and expiry. Model output cannot grant permissions.

The bridge must never expose an unauthenticated public HTTP listener. The local OpenCode server should remain bound to loopback unless the existing, separately secured connection route requires otherwise.

## 7. Android and Termux lifecycle

- Use one lightweight foreground/service-compatible process only if the current Termux build supports it.
- Prefer bounded polling with backoff and jitter; no busy loops.
- Persist task state before dispatch and after every safe checkpoint.
- On process restart, reconcile claimed/running tasks against OpenCode session state before retrying.
- If Termux is stopped or Android kills it, report the bridge offline and preserve queued tasks.
- Do not promise always-on execution when Android's battery optimization or process lifecycle can stop Termux.
- No new Android app and no replacement server.

## 8. Implementation gates

### Gate A — Environment discovery
- [ ] Confirm Termux runtime and architecture.
- [ ] Detect existing OpenCode server version and API family.
- [ ] Verify local server address and authentication without exposing credentials.
- [ ] Verify current model/provider configuration read-only.
- [ ] Record Android background execution constraints.

### Gate B — Read-only bridge
- [ ] One-time bootstrap and secure credential enrollment.
- [ ] GitHub queue read-only polling.
- [ ] OpenCode health/capability detection.
- [ ] Local diagnostics and reconnect behavior.
- [ ] No prompt submission or workspace writes.

### Gate C — Controlled execution
- [ ] Signed/scoped task envelope and idempotency.
- [ ] Explicit allowlisted task dispatch.
- [ ] Session mapping, event collection, heartbeat, cancellation.
- [ ] Approval gates and immutable audit records.
- [ ] Tests for duplicate delivery, restart, network loss, provider failure, and uncertain outcomes.

### Gate D — Verification and release
- [ ] Unit, integration, contract, security, and Android lifecycle tests.
- [ ] Resource/battery measurements on the actual device.
- [ ] Independent code review and dependency audit.
- [ ] User-approved staging test if staging writes are required.
- [ ] Production approval before any production change.

## 9. Current limitations and non-claims

- ChatGPT cannot directly open or execute commands in the user's private Termux process from this chat.
- GitHub connector access does not automatically grant access to the user's local device.
- The bridge can provide a controlled message path, but Termux must be running and network-connected to execute queued work.
- No benchmark superiority over Claude Fable 5.2 or Astra 6.3 is claimed until a reproducible comparison exists.
- No application implementation or runtime compatibility is marked complete by this design document.

## 10. First deliverable

Implement a minimal, auditable read-only bridge and one-time setup flow only after Gate A is satisfied. Do not jump directly to arbitrary command execution.