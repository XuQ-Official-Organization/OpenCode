# AûXQént Termux Bridge

This package is the local bridge foundation. It is intentionally not yet a background task runner. No project task is executed by the current release.

## Current components

- OpenCode Doctor: read-only GET /api/info, V2 classification, loopback/HTTPS endpoint validation, optional Basic authentication, bounded response size, and redacted output.
- Termux Preflight: read-only platform, architecture, Node.js, npm, OpenCode CLI, and server endpoint discovery. It does not install packages or change OpenCode settings.
- GitHub App Device Flow: device authorization, repository ID restriction, polling interval handling, expiring user tokens, and refresh-token rotation.
- Encrypted Credential Store: AES-256-GCM encryption, scrypt key derivation, owner-only file and directory permissions, and no plaintext fallback.
- Task Envelope: strict schema, Ed25519 signature verification, repository allowlist, expiry, and supported action allowlist.
- Replay Journal: durable fsync-backed task ID/nonce ledger with an exclusive process lock.
- Task Admission: verifies the signature and persists replay state before marking a task accepted.
- Default-deny policy: task execution remains disabled unless a later, separately reviewed local policy enables it.

## Requirements

- Node.js 20 or newer.
- Existing Termux installation retained.
- Existing OpenCode server; default diagnostic endpoint is http://127.0.0.1:4096.
- GitHub App Client ID and installation are not yet configured.

## Read-only diagnostics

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
- No remote task polling, OpenCode session creation, or task execution is implemented yet.

## Not yet release-ready

Actual GitHub App registration/enrollment, Termux device compatibility, OpenCode Android companion pairing, task inbox polling/acknowledgement, foreground lifecycle, cancellation, process restart recovery, and end-to-end tests remain open. See the bridge completion checklist before treating any capability as complete.
