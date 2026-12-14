# AûXQént Termux Bridge

This package is the local bridge foundation. It is intentionally not yet a background task runner. No project task is executed by the current release.

## Current components

- OpenCode Doctor: read-only GET /api/info, V2 classification, loopback/HTTPS endpoint validation, optional Basic authentication, bounded response size, and redacted output.
- Termux Preflight: read-only platform, architecture, Node.js, npm, OpenCode CLI, and server endpoint discovery. It does not install packages or change OpenCode settings.
- GitHub App Device Flow: device authorization, repository ID restriction, polling interval handling, expiring user tokens, and refresh-token rotation.
- Encrypted Credential Store: AES-256-GCM encryption, scrypt key derivation, owner-only file and directory permissions, and no plaintext fallback.
- Task Envelope: strict schema, Ed25519 signature verification, repository allowlist, expiry, and supported action allowlist.
- Replay Journal: durable fsync-backed task ID/nonce ledger with an exclusive process lock.
- GitHub API client and task inbox: repository-scoped issue polling, numeric actor allowlist, locally attested task admission, durable receipt, and idempotent acknowledgement comments.\n- Task Poller: bounded page iteration, exponential backoff, rate-limit retry timing, and cancellation.\n- Task Admission: verifies the local attestation and persists replay state before marking a task accepted.
- OpenCode V2 adapter: verifies server V2 identity, exact repository and workspace allowlists, and queues task.plan prompts with resume=false only after both a local capability and per-task approval signal are supplied.\n- Default-deny policy: task execution remains disabled; queued prompts are not run automatically.

## Requirements

- Node.js 20 or newer.
- Existing Termux installation retained.
- Existing OpenCode server; default diagnostic endpoint is http://127.0.0.1:4096.
- GitHub App Client ID and installation are not yet configured.

## One-time Termux installation\n\nThe installer is designed for one initial user action. It requires Node.js 20+, curl, and tar; it does not install or upgrade packages. It downloads a pinned repository commit, runs the bundled test suite, installs only under the Termux home directory, and runs the read-only preflight. It does not enroll GitHub, start a background service, or execute tasks.\n\nThe install script is at [scripts/install-termux.sh](scripts/install-termux.sh); the confirmation-gated removal script is [scripts/uninstall-termux.sh](scripts/uninstall-termux.sh). Removal affects only the bridge directory and does not revoke GitHub authorization.\n\n## Read-only diagnostics

From this directory:

```sh
npm run doctor
npm run preflight
```

The preflight is a discovery check, not an installer. It does not upgrade packages, install Node, modify OpenCode configuration, create sessions, or execute tasks.

## Security notes

- No credentials are stored in Git or printed.
- GitHub tokens are encrypted locally and require a passphrase to unlock.
- GitHub Device Flow must be enabled on the registered GitHub App.
- The app is intended to be installed only on the OpenCode repository, with repository metadata read and Issues read/write permissions initially.
- The signed task protocol has no arbitrary shell command action.
- Durable replay admission does not mean task execution is enabled.
- The task inbox/poller code is implemented but not enrolled or activated on a device. OpenCode session creation and task execution are not implemented.

## Not yet release-ready

Actual GitHub App registration/enrollment, Termux device compatibility, OpenCode Android companion pairing, task inbox polling/acknowledgement, foreground lifecycle, cancellation, process restart recovery, and end-to-end tests remain open. See the bridge completion checklist before treating any capability as complete.
