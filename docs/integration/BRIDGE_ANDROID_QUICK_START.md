# AûXQént Bridge — Android Quick Start

This guide connects the existing Termux OpenCode V2 server to the OpenCode Android companion. It does not replace Termux or install another Android app.

**Do not merge PR #1 or enable task execution.** The bridge is queue-only and remains default-off.

## 1. Create the least-privilege GitHub App

Use the detailed [GitHub App setup guide](GITHUB_APP_SETUP.md).

Required configuration:
- Device Flow enabled.
- Repository Metadata: read-only.
- Repository Issues: read/write.
- No other repository or organization permissions.
- Install on each account/organization whose repositories the bridge may access (personal and multiple organizations supported), selecting only the intended repositories per installation. The bridge discovers accessible repositories from the installations at enrollment; Device Flow is not repository-scoped.
- Copy the GitHub App Client ID. No App private key is needed.

## 2. Install the bridge in Termux

Paste this single command into the existing Termux app:

```sh
curl -fsSL https://raw.githubusercontent.com/XuQ-Official-Organization/OpenCode/d9b7220b6e60a56a8e1a826432e3a9b5d4e1c96f/bridge/scripts/install-termux.sh | sh
```

The installer:
- Requires existing Node.js 20+, Git, and Termux utilities `curl`, `tar`, `mktemp`, `cp`, `mkdir`, `chmod`, and `rm`; it will not install or upgrade packages. If a prerequisite is missing, it stops without changing your existing OpenCode setup.
- Downloads the immutable tested source snapshot.
- Runs the offline test suite before accepting the installation.
- Preserves your existing OpenCode installation and settings.
- Offers to start the guided connection immediately.

Choose `y` when asked to start the guided connection.

## 3. Complete the guided connection

The wizard asks you to:
1. Enter the GitHub App Client ID.
2. Confirm the local OpenCode server URL. Default: `http://127.0.0.1:4096`.
3. Confirm the OpenCode workspace directory. Its GitHub `origin` must match the exact repository. Note: when the server runs as a Termux service, the detected default directory is the service directory (for example `.../usr/var/service/opencode`), which is not a Git checkout. In that case type the absolute path of a local clone instead, for example:
   ```sh
   git clone https://github.com/XuQ-Official-Organization/OpenCode.git ~/work/OpenCode
   ```
   and enter `~/work/OpenCode`'s absolute path at the workspace prompt. The bridge verifies both that the server resolves that exact directory and that its Git `origin` is that directory's actual GitHub repository; it never fabricates a remote. With multiple authorized repositories, the workspace is bound to its clone's repository: tasks for other authorized repositories are received encrypted but queue only into a workspace bound to their own repository.
4. Set a bridge passphrase. It is hidden while typing and is never saved.
5. Complete GitHub Device Flow in the browser.
6. Verify the authenticated GitHub account and exact repository.
7. Type `CREATE TASK LABEL` only if you approve creating `auxqent-task`.
8. Type `PUBLISH KEY` only if you approve publishing the public encryption key. Publishing the public key is safe; never share the private key.
9. Type `ENABLE CONNECT` only when you want polling and queue-only handoff to start.

If you do not enable the connection, polling and queueing remain off.

## 4. Connect the Android OpenCode app to the same server

The official Android companion v0.9.2 source supports the V2 pending-input queue used by the bridge.

Use the app's **manual server connection**, not a loopback QR/pairing link:
- URL: `http://127.0.0.1:4096` (or the port you configured).
- Username: `opencode`.
- Password: the same OpenCode server password, if enabled.

The bridge and app must point to the same running Termux server and workspace. The app's pending-input area should show queued tasks; the bridge does not start the agent. You review the prompt and manually resume it in the app.

## 5. Operating the bridge

- Keep the foreground Termux poller running while you want task polling. Android may suspend or kill Termux; the bridge cannot guarantee always-on background operation.
- Stop safely with Ctrl+C.
- After a stop/restart, run `node ~/.local/share/auxqent-bridge/src/cli.mjs poll` and enter the bridge passphrase.
- Queueing and polling can be disabled in the CLI; they are default-off on fresh install.
- To remove only the bridge code, use `sh ~/.local/share/auxqent-bridge/scripts/uninstall-termux.sh`, confirm `REMOVE`, and stop the poller first. Encrypted state is preserved.
- If the passphrase is lost, use `node ~/.local/share/auxqent-bridge/src/cli.mjs reset-state` and type `RESET ENCRYPTED BRIDGE STATE`. This deletes encrypted tasks/credentials/private key and replay history, preserves config, and does not revoke GitHub App authorization.

## 6. Live verification gate

Do not start actual AûXQént project tasks until all of these pass on the phone:
- Termux Node/Git and OpenCode V2 server preflight.
- GitHub App Device Flow and Issues read/write verification.
- Workspace origin verification.
- Public-key publication/share and task author ID match.
- Encrypted GitHub issue → Termux receipt → OpenCode pending input → Android app visibility.
- Manual resume and cancellation tests.
- Process stop/restart and reset/uninstall safety checks.

Automated CI is not a substitute for these real-device checks.
