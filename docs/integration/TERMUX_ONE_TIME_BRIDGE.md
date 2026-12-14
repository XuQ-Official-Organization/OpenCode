# Termux One-Time Bridge Architecture

## Objective

Keep the user's existing Termux installation and OpenCode Android app. Add a small local bridge that connects a repository-scoped GitHub task inbox to the user's existing OpenCode V2 server.

The bridge is not a remote execution service and accepts only same-device loopback OpenCode server URLs. It is a local intake, validation, encrypted persistence, and queue-only handoff layer.

## Current design

```text
ChatGPT / authorized GitHub actor
        |
        | GitHub Issue: public metadata + encrypted task payload
        v
Public GitHub repository: XuQ-Official-Organization/OpenCode
        |
        | GitHub App Device Flow; Issues read/write
        v
Termux bridge (foreground Node.js process)
        |
        | actor allowlist, X25519 decrypt, task validation,
        | encrypted local task store, replay journal
        v
OpenCode V2 local HTTP server
        |
        | POST session + POST prompt (delivery=queue, resume=false)
        v
OpenCode Android app: pending task for user review
        |
        | user manually resumes
        v
OpenCode agent execution
```

## Why the task payload is encrypted

The target GitHub repository is public. A normal GitHub Issue body would expose task objectives, acceptance criteria, and prompts to the public. Therefore the bridge accepts only `auxqent.task.enc.v1` issue bodies.

The bridge stores a persistent X25519 private key inside the encrypted local task store. ChatGPT receives only the public key. Each task uses a fresh ephemeral X25519 keypair, HKDF-SHA256, and AES-256-GCM. Task metadata and encryption parameters are authenticated as additional data. A metadata or ciphertext change causes decryption failure.

The public key may be published in a public GitHub issue only after the user explicitly types `PUBLISH KEY`, or copied manually. The issue title and body must never contain plaintext task content.

## Security boundaries

- GitHub App installed only on `XuQ-Official-Organization/OpenCode`.
- Required repository permissions: Metadata read-only and Issues read/write.
- Numeric GitHub actor allowlist, verified against `GET /user`.
- Exact repository identity check; repository ID is 1496304845.
- Exact local workspace GitHub `origin` verification using a bounded read-only Git subprocess, repeated before polling/queue handoff.
- Task expiry, strict schema, action allowlist, and bounded payload size.
- AES-256-GCM encrypted local credential and task stores.
- Durable replay journal and staged-to-received task admission.
- Queueing disabled by default and enabled only after explicit local consent.
- Only `task.plan` can be handed off to OpenCode.
- Prompt uses `resume:false`; the bridge never starts the OpenCode agent.
- No shell endpoint, arbitrary tool execution, external MCP, production mutation, merge, or deployment.

## One-time connection flow

The guided CLI command is:

```sh
node ~/.local/share/auxqent-bridge/src/cli.mjs connect
```

It verifies the local OpenCode V2 server, discovers and confirms the workspace and its GitHub origin, enrolls the GitHub App using Device Flow, verifies the repository and actor, offers explicit task-label creation if needed, offers public-key publication or manual copy, and asks for explicit `ENABLE CONNECT` consent. Passphrase input is hidden; the passphrase is never saved.

After consent, polling runs in the foreground. The user can switch to the OpenCode Android app to review queued prompts. The official Android companion v0.9.2 source supports the V2 pending-input queue; same-phone Termux should be added through manual loopback server entry, not a loopback pairing QR. Termux must remain alive; Android process termination is not prevented by the bridge.

If the passphrase is lost, the exact-confirmation `reset-state` command deletes encrypted credentials, queued tasks, the private task key, and replay history while preserving config. It does not revoke GitHub App authorization.

## Implemented vs. not yet verified

Implemented in source and mocked CI tests:
- Termux preflight and pinned installer/uninstaller.
- OpenCode Doctor and V2 queue-only adapter.
- GitHub App Device Flow and repository/actor checks.
- Encrypted credentials, task store, and persistent X25519 keypair.
- Encrypted public-repository task transport.
- Exact workspace-origin verification and hidden passphrase handling.
- Confirmation-gated lost-passphrase reset and internal threat model/security review.
- Replay-safe intake, durable acknowledgement, and poller.
- Guided CLI, explicit default-off policy, and runtime orchestration.

Not yet verified on the user's device:
- Actual Termux Node/npm version and server behavior.
- Actual Android companion app pairing and visibility of API-created sessions (source-level v0.9.2 compatibility is reviewed, device proof remains pending).
- GitHub App registration/install/permissions and task label.
- Public-key publication and ChatGPT-to-Node encryption on a live issue.
- End-to-end encrypted task receipt, queue visibility, and manual resume.
- Android process lifecycle and restart behavior.

**No actual project task should begin until the remaining device verification gates pass.**
