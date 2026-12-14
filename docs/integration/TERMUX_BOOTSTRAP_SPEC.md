# One-time Termux Bootstrap — Implementation Specification

## Goal

Install and enroll the bridge once from the existing Android/Termux environment, without replacing Termux, replacing OpenCode, moving execution to a VPS, or requiring the user to repeat setup for every task.

## What one-time means

One-time setup consists of:
1. A single user-initiated bootstrap action in Termux.
2. Read-only discovery of the existing runtime and OpenCode server.
3. User-mediated GitHub App Device Flow authorization in the Android browser.
4. Local creation of a bridge identity and an encrypted credential store protected by a user passphrase.
5. A final pairing confirmation in the OpenCode Android app or local browser, if the app exposes a supported pairing flow.

It does not mean zero initial action. Android may stop background processes; the bridge cannot work while Termux is force-stopped, the device is offline, or Android denies its background execution.

## Discovery requirements

The installer must report, without modifying the system:
- Android/Termux environment and CPU architecture.
- Node.js and npm versions, if present. Node.js 20 or newer is required; npm is not required to run the dependency-free bridge.
- OpenCode executable path and version, if discoverable.
- Existing OpenCode server reachability using only GET /api/info.
- Server API family and authentication requirement.
- Available storage and writable bridge directory.
- Whether Termux:Boot or a supported foreground service is installed; never install either automatically.

The read-only preflight is implemented at bridge/scripts/termux-preflight.sh. Discovery must not print secrets, full environment variables, private paths, or provider configuration.

## Installation behavior\n\nA pinned-commit installer now exists at bridge/scripts/install-termux.sh. It requires Node.js 20+, curl, and tar; downloads the pinned source archive over HTTPS; installs only to $HOME/.local/share/auxqent-bridge; runs the bundled automated tests; and then runs the read-only preflight. It refuses to overwrite an existing bridge directory. The installer does not install/upgrade packages, modify OpenCode configuration, enroll GitHub, or start a background process.\n\nA confirmation-gated removal script exists at bridge/scripts/uninstall-termux.sh. It removes only the bridge-owned directory; GitHub authorization must be revoked separately in GitHub Settings.

- No system-wide package upgrades, no package replacement, no global npm install, no changes to OpenCode configuration.
- Prefer a self-contained, pinned bridge release with integrity verification.
- If a required runtime is missing or unsupported, stop and explain; do not silently install or upgrade it.
- Install only under a dedicated bridge directory.
- Back up any bridge-owned config before an update; never overwrite user-owned OpenCode files.
- Provide uninstall that removes only bridge-owned files and revokes bridge authorization after explicit confirmation.

## Credential handling

- Never ask the user to paste tokens/passwords into ChatGPT.
- Use GitHub App Device Flow with a registered Client ID, enabled Device Flow, and an installation restricted to the OpenCode repository. The device request and token polling must include the repository ID. The app initially requests only metadata read and Issues read/write. See GITHUB_BRIDGE_ENROLLMENT.md.
- Do not fall back to broad personal access tokens or embed client secrets in the repository.
- Store refresh/access credentials only in Termux-private storage using the implemented AES-256-GCM encrypted credential store and owner-only directory/file permissions. The user passphrase is not stored. Android shared storage is prohibited.
- If the user cannot unlock the encrypted credential store, require interactive re-authentication instead of writing plaintext credentials.

## Lifecycle

The bridge should run as an explicit foreground process initially. Optional boot integration is a separate opt-in and must explain Android battery/background restrictions. It must expose status, pause, resume, and stop controls without exposing secrets.

## Acceptance tests

- Fresh Termux install and existing Termux install.
- Node runtime supported/unsupported/missing.
- OpenCode server stopped, started, authenticated, unauthenticated, legacy, and V2.
- GitHub authorization denied, expired, revoked, and successful.
- Network loss, Android process death, device reboot, and restart recovery.
- No changes to OpenCode configuration or provider settings.
- No secrets in logs, output, Git history, or crash reports.
