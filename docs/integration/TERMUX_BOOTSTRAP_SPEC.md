# One-time Termux Bootstrap — Implementation Specification

## Goal

Install and enroll the bridge once from the existing Android/Termux environment, without replacing Termux, replacing OpenCode, moving execution to a VPS, or requiring the user to repeat setup for every task.

## What one-time means

One-time setup consists of:
1. A single user-initiated bootstrap action in Termux.
2. Read-only discovery of the existing runtime and OpenCode server.
3. User-mediated GitHub authorization in a browser/device flow.
4. Local creation of a bridge identity and protected credential store.
5. A final pairing confirmation in the OpenCode Android app or local browser, if the app exposes a supported pairing flow.

It does not mean zero initial action. Android may stop background processes; the bridge cannot work while Termux is force-stopped, the device is offline, or Android denies its background execution.

## Discovery requirements

The installer must report, without modifying the system:
- Android/Termux environment and CPU architecture.
- Node.js and npm versions, if present.
- OpenCode executable path and version, if discoverable.
- Existing OpenCode server reachability using only GET /api/info.
- Server API family and authentication requirement.
- Available storage and writable bridge directory.
- Whether Termux:Boot or a supported foreground service is installed; never install either automatically.

Discovery must not print secrets, full environment variables, private paths, or provider configuration.

## Installation behavior

- No system-wide package upgrades, no package replacement, no global npm install, no changes to OpenCode configuration.
- Prefer a self-contained, pinned bridge release with integrity verification.
- If a required runtime is missing or unsupported, stop and explain; do not silently install or upgrade it.
- Install only under a dedicated bridge directory.
- Back up any bridge-owned config before an update; never overwrite user-owned OpenCode files.
- Provide uninstall that removes only bridge-owned files and revokes bridge authorization after explicit confirmation.

## Credential handling

- Never ask the user to paste tokens/passwords into ChatGPT.
- Prefer GitHub OAuth Device Flow with a registered public OAuth client and repository-scoped authorization. This requires a configured client ID and verified GitHub OAuth app settings before implementation.
- Do not fall back to broad personal access tokens or embed client secrets in the repository.
- Store refresh/access credentials only in app-private/Termux-private storage with restrictive permissions; Android shared storage is prohibited.
- If secure storage cannot be established, require interactive re-authentication instead of writing plaintext credentials.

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
