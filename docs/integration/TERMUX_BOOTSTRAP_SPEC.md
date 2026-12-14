# Termux Bootstrap Specification

## Purpose

Install the AûXQént bridge into the user's existing Termux home directory without replacing Termux, OpenCode, Node.js, or the current OpenCode server setup.

The bridge runs as a local Node.js process and connects GitHub task intake to the existing OpenCode V2 HTTP server. It does not install another Android app or move execution to a VPS/cloud service.

## Current implementation

- One-time installer: `bridge/scripts/install-termux.sh`.
- Confirmation-gated uninstall: `bridge/scripts/uninstall-termux.sh`.
- Confirmation-gated encrypted-state reset: `node ~/.local/share/auxqent-bridge/src/cli.mjs reset-state`.
- Read-only environment preflight: `bridge/scripts/termux-preflight.sh`.
- Guided CLI: `bridge/src/cli.mjs`.
- Private config: `$HOME/.config/auxqent-bridge/config.json`.
- Private encrypted state: `$HOME/.local/state/auxqent-bridge/`.
- Installed source: `$HOME/.local/share/auxqent-bridge/`.

The installer requires an existing Node.js 20+ runtime, Git, curl, tar, and basic Termux utilities. It does not install or upgrade packages. It downloads a pinned repository archive, runs the bridge tests, installs the package, and runs preflight checks. The release pin must always be updated to the exact reviewed bridge commit before installation is offered.

## Guided setup

The intended single guided entry point after installation is:

```sh
node ~/.local/share/auxqent-bridge/src/cli.mjs connect
```

The command:
1. Creates default private config if absent.
2. Verifies the OpenCode V2 server and discovers the active workspace.
3. Confirms the exact workspace with the user and verifies its GitHub `origin` remote matches `XuQ-Official-Organization/OpenCode` using a bounded read-only Git subprocess (no shell).
4. Collects the GitHub App Client ID.
5. Collects a local bridge passphrase without echoing it.
6. Completes GitHub App Device Flow.
7. Verifies the authenticated GitHub actor and exact repository ID.
8. Checks for the `auxqent-task` label and creates it only if the user types `CREATE TASK LABEL`.
9. Offers explicit publication of the task-encryption public key, or prints the key for manual sharing.
10. Requires explicit `ENABLE CONNECT` consent before polling and queue-only handoff begin.

The GitHub App must already be created with Device Flow enabled and installed only on `XuQ-Official-Organization/OpenCode`. Required repository permissions are Metadata read-only and Issues read/write. During guided setup, the bridge checks for `auxqent-task` and creates it only if the user types `CREATE TASK LABEL`.

## Runtime and security

- Polling runs in the foreground. Termux must remain running; Android may suspend or terminate the process.
- GitHub issue task payloads are encrypted to a persistent X25519 public key. The private key is stored only in the encrypted local task store.
- Local credentials and task data are encrypted using AES-256-GCM and scrypt-derived keys.
- The passphrase is never saved in config or source. It is held in memory while the bridge process runs.
- A forgotten passphrase cannot be recovered; `reset-state` deletes encrypted credentials/tasks/private key/replay history after exact confirmation, preserves config, and refuses while the poller holds the journal lock. GitHub App authorization must be revoked separately if required.
- The public GitHub repository sees task metadata and ciphertext, not the task objective or prompt.
- The bridge only queues `task.plan` prompts into OpenCode with `resume:false`; it never starts the agent.
- Shell execution, MCP invocation, `task.execute`, production mutation, merge, and deployment are not activated.
- No secrets are placed in GitHub repository files, issues, comments, or Actions logs.

## Non-goals

- Replacing the Termux environment or OpenCode Android app.
- Installing a background daemon that Android cannot reliably keep alive.
- Persisting a passphrase in plaintext to auto-unlock after reboot.
- Executing queued tasks automatically.
- Enabling paid AI, external MCP, shell, production changes, merges, or deployments.

## Remaining device verification

- Actual Node/npm versions, Git availability, and Android architecture.
- Actual OpenCode V2 server health/auth/workspace.
- Actual companion-app pairing and visibility of API-created sessions.
- GitHub App enrollment, repository installation, Issues permissions, and label existence.
- Python/ChatGPT-to-Node encryption interoperability.
- Real encrypted issue receipt, queue-only handoff, app visibility, and manual resume.
- Android process lifecycle, stop/restart, and reboot recovery.

Do not begin actual project task execution until these gates are verified and the bridge checklist is updated with evidence.
