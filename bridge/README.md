# AûXQént Termux Bridge

Android-first setup instructions: [Bridge Android Quick Start](../docs/integration/BRIDGE_ANDROID_QUICK_START.md).

The bridge is the local, user-controlled connection between GitHub task intake and the existing OpenCode V2 server in Termux. It does not replace Termux, install a new Android app, or execute production work.

## Implemented components

- **OpenCode Doctor and V2 adapter:** read-only health/version checks, workspace discovery, exact workspace/repository allowlists, stable session/message IDs, idempotent queue retries, and queue-only prompt handoff with `resume:false`.
- **Termux Preflight:** read-only platform, architecture, Node.js, npm, OpenCode CLI, and server endpoint discovery.
- **GitHub App Device Flow:** repository-scoped authorization, token expiry handling, and refresh-token rotation.
- **Encrypted credential store:** AES-256-GCM, scrypt key derivation, and private local permissions.
- **Encrypted task store:** encrypted task payloads and the persistent X25519 private key, staged-to-received admission, bounded capacity, and constrained lifecycle transitions.
- **Public-repository task privacy:** GitHub issue bodies contain X25519/HKDF/AES-GCM ciphertext, never plaintext task objectives or prompts.
- **Replay journal:** durable fsync-backed task ID/nonce ledger with an exclusive process lock.
- **GitHub API client and task inbox:** repository-scoped issue polling, numeric actor allowlist, local admission attestation, durable receipt, and idempotent acknowledgement comments.
- **Task poller:** bounded page iteration, exponential backoff, rate-limit retry timing, and cancellation.
- **Bridge runtime and CLI:** guided configuration, GitHub enrollment, explicit policy enablement, foreground polling, queue-only handoff, status, and cancellation.

## Requirements

- Node.js 20 or newer.
- Git CLI available on PATH (read-only verification of the exact workspace origin).
- Installer utilities available on PATH: `curl`, `tar`, `mktemp`, `cp`, `mkdir`, `chmod`, and `rm` (the installer checks for these and does not install or upgrade packages).
- Existing Termux installation retained.
- Existing OpenCode V2 server running locally; default endpoint is `http://127.0.0.1:4096`.
- A GitHub App with Device Flow enabled, installed on each account/organization whose repositories the bridge may access (personal and multiple organizations supported). The bridge discovers accessible repositories per installation; one installation never implies access to another account.
- Repository permissions: Metadata read-only and Issues read/write, on every installation.
- The `auxqent-task` label, which the guided setup can create only after explicit user confirmation.

See [GitHub App setup](../docs/integration/GITHUB_APP_SETUP.md), [task inbox protocol](../docs/integration/GITHUB_TASK_INBOX_PROTOCOL.md), [Python task encryption sender contract](../docs/integration/TASK_ENCRYPTION_INTEROP.md), and [OpenCode V2 adapter](../docs/integration/OPENCODE_V2_ADAPTER.md).

## One-time installation

The installer is designed for one initial user action. It requires Node.js 20+, Git, and the standard Termux utilities `curl`, `tar`, `mktemp`, `cp`, `mkdir`, `chmod`, and `rm`; it does not install or upgrade packages. If any prerequisite is missing, installation stops without changing your existing OpenCode setup. It downloads a pinned repository commit, runs the bundled tests, installs under the Termux home directory, and runs read-only preflight checks.

The install script is [scripts/install-termux.sh](scripts/install-termux.sh). From Termux, the one-time install command is:

```sh
curl -fsSL https://raw.githubusercontent.com/XuQ-Official-Organization/OpenCode/d9b7220b6e60a56a8e1a826432e3a9b5d4e1c96f/bridge/scripts/install-termux.sh | sh
```

After installation and read-only preflight, the installer offers to launch the guided connection immediately; choose `y` to complete setup in the same session, or `N` to connect later with the command below.

The confirmation-gated removal script is [scripts/uninstall-termux.sh](scripts/uninstall-termux.sh). Stop the foreground poller with Ctrl+C before uninstall; the script refuses removal while the replay lock is active. Removal affects only bridge code and preserves encrypted state and GitHub authorization.

## Guided connection

Before running `connect`, create and install the least-privilege GitHub App using [the exact GitHub App setup guide](../docs/integration/GITHUB_APP_SETUP.md). The guided command then handles Device Flow authorization and local enrollment.


After installation, the guided command is:

```sh
node ~/.local/share/auxqent-bridge/src/cli.mjs connect
```

It guides the user through:
1. GitHub App Client ID and OpenCode server URL.
2. OpenCode V2 verification on a same-device loopback URL and confirmation of the exact workspace directory. The detected directory is the server's default location; for a service-managed server that may be a service directory rather than a Git checkout (the cause of the historical `workspace_origin_remote_unavailable` failure). You may type the absolute path of an explicit local clone instead; the server must resolve that exact directory.
3. Read-only Git `origin` verification that the selected workspace is the exact `XuQ-Official-Organization/OpenCode` repository. If verification fails, the wizard prints the exact `git clone` command to create a valid checkout and stops; repository identity is never fabricated or weakened.
4. A local bridge passphrase (input hidden; never saved in config).
5. GitHub Device Flow authorization in the browser.
6. Verification of the authenticated GitHub actor and exact repository.
7. Verification of the `auxqent-task` label; if missing, it is created only after the user types `CREATE TASK LABEL`.
8. Optionally publish the public encryption key in a public GitHub issue after explicit confirmation, or copy the key for ChatGPT.
9. Explicit opt-in to polling and queue-only handoff.

The bridge does not silently enable polling or queueing. The user must type `ENABLE CONNECT` to enable both. Otherwise authorization is saved while both capabilities remain disabled.

## Connect the Android companion app to the same Termux server

The official Android app v0.9.2 source supports the OpenCode V2 pending-input inbox used by this bridge. For a same-phone Termux server listening on loopback, use the app's manual server connection with:
- Server URL: `http://127.0.0.1:4096` (replace the port if your server uses another one).
- Username: `opencode`.
- Password: the existing OpenCode server password, if enabled.

Use manual server entry rather than a loopback pairing QR/link; the app rejects loopback pairing links by design. The app and bridge must point to the same running server and workspace. This is a setup instruction based on the app's v0.9.2 source; the actual phone connection still requires live verification. See [Android companion compatibility evidence](../docs/integration/OPENCODE_V2_ADAPTER.md).

## Lost-passphrase recovery

The bridge deliberately never stores its passphrase, so a forgotten passphrase cannot be recovered or changed in place. Stop the foreground poller first, then run:

```sh
node ~/.local/share/auxqent-bridge/src/cli.mjs reset-state
```

The command requires the exact confirmation phrase `RESET ENCRYPTED BRIDGE STATE`. It removes only encrypted credentials, queued task data, the private task key, and replay history; it preserves the non-secret bridge config. It refuses to run while the poller owns the replay lock. After reset, reconnect, publish/share the new public key, and enable polling only after verification. Previously encrypted tasks for the old key cannot be recovered. GitHub App authorization is not revoked by the local reset; revoke it separately in GitHub Settings if needed.

## Multi-repository support

Device Flow enrollment is deliberately **not** repository-scoped (no `repository_id` is sent during device-code creation or token exchange, per current GitHub App documentation). After authorization, the bridge discovers every repository granted by the app's installations for the authorized user — personal repositories and multiple organizations included — via `GET /user/installations` and `GET /user/installations/{id}/repositories`, and stores the result as a local inventory (`github.repositories` in config: numeric ID + canonical `owner/repo` for each). Installation boundaries are respected: repositories are only ever taken from installations of the authorized app for the authorized user.

Security is enforced per task against that inventory, never by the token's scope alone:

- Polling reads the `auxqent-task` inbox of every inventory repository.
- A task is admitted only if its (encrypted, signed) repository is in the inventory and matches the repository whose issues contained it; cross-repository task bodies are rejected.
- Queueing additionally requires the task's repository to be the one bound to the local OpenCode workspace (verified from the workspace clone's Git origin during `configure`). Tasks for other authorized repositories are received encrypted but are not queued into a mismatched workspace.
- Repositories removed from the installations disappear from the inventory at the next enrollment and immediately stop being authorized.
- Pre-existing single-repository configs keep working: the legacy `repository`/`repositoryId` pair acts as a one-entry seed inventory until first enrollment discovers the full set.
- Enrollment recovery: credentials are saved encrypted **before** discovery runs, so a discovery failure (for example `github_repository_discovery_no_installations`, `github_repository_discovery_no_repositories`, or an API/permission error — all reported distinctly) never loses a completed browser authorization. Run `auth rediscover`, enter the existing bridge passphrase once (hidden), and the saved credentials are reused to rerun discovery — no new Device Flow authorization is needed. Only `github_credentials_not_saved` (no credential file at all) means a fresh authorization is genuinely required.

## Runtime behavior and limits

- Polling runs in the foreground in Termux. Keep Termux running; Android may suspend or terminate background processes, so continuous availability is not guaranteed.
- With polling enabled, task payloads are end-to-end encrypted to the bridge public key before they are posted to the public GitHub repository, then stored encrypted locally before acknowledgement.
- With queueing enabled, only `task.plan` tasks are automatically added to an OpenCode session inbox.
- The prompt is submitted with `resume:false`; the OpenCode agent is not started. Review the pending task in the OpenCode app and resume it manually when ready.
- `diagnostic` and `task.execute` actions are rejected; arbitrary shell commands, arbitrary tool calls, and MCP execution are not activated.
- When queueing is disabled, tasks can be received and stored but are not sent to OpenCode.
- The bridge passphrase is required when reopening the runtime. The passphrase is held in process memory only.
- The bridge private task-encryption key is stored only inside the encrypted local task store. ChatGPT receives only the public key.
- The bridge cannot run while Termux is stopped or Android has killed its process.

## Useful commands

```sh
node ~/.local/share/auxqent-bridge/src/cli.mjs status
node ~/.local/share/auxqent-bridge/src/cli.mjs doctor
node ~/.local/share/auxqent-bridge/src/cli.mjs poll
node ~/.local/share/auxqent-bridge/src/cli.mjs auth clear
```

Polling and queueing can be separately enabled or disabled with `enable-polling`, `disable-polling`, `enable-queueing`, and `disable-queueing`. Manual `queue` and `cancel` commands require the polling process to be stopped first.

## Verification status

The bridge has automated unit/contract tests and CI. Those tests use mocked GitHub and OpenCode APIs. They do not establish compatibility with the user's actual Termux server or prove that the Android companion app displays sessions created through the V2 API. Real-device pairing, foreground lifecycle, actual task round-trip, and security review remain release gates. See the [bridge completion checklist](../docs/integration/BRIDGE_COMPLETION_CHECKLIST.md).
