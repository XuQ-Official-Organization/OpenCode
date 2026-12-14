# GitHub App Setup for AûXQént Bridge

## Target

- Repository: XuQ-Official-Organization/OpenCode
- Repository ID: 1496304845
- Required authentication: GitHub App Device Flow
- The bridge does not use a personal access token pasted into chat or stored in Git.

## Create and install the GitHub App

In GitHub, open **Settings → Developer settings → GitHub Apps → New GitHub App**. A suggested name is `AûXQént Termux Bridge`; the name is not used for authorization.

Set the app up as follows:
- Homepage URL: `https://github.com/XuQ-Official-Organization/OpenCode`.
- Webhook: inactive; no webhook URL or webhook secret is needed.
- Device Flow: enabled.
- Repository permissions:
  - Metadata: Read-only.
  - Issues: Read and write.
  - Every other repository permission: No access.
- Organization permissions: none.
- Subscribe to events: none.
- Install on only `XuQ-Official-Organization/OpenCode`, not all repositories.

Create the app, copy its **Client ID**, and enter that value in the guided Termux setup. Do not create or copy an app private key for this bridge.

1. Enable Device Flow in the GitHub App settings.
2. Set repository permissions:
   - Metadata: Read-only (required by GitHub).
   - Issues: Read and write (list task issues, post receipt acknowledgements, and optionally publish the public encryption key issue after the user explicitly approves).
3. Do not grant Contents, Actions, Administration, Secrets, Workflows, Deployments, Checks, Packages, or organization-wide permissions.
4. Install the app on only XuQ-Official-Organization/OpenCode.
5. Copy the App Client ID. The bridge asks for this during guided configuration.
6. Complete the Device Flow authorization in the browser when the bridge displays a one-time code.

The bridge then calls GET /user to obtain the numeric actor ID and GET /repos/XuQ-Official-Organization/OpenCode to verify the exact repository identity. That numeric actor ID is added to the local allowlist. The target repository is public, so task payloads are encrypted to the device's X25519 public key; plaintext task objectives and prompts must never be posted in issues or comments.

## Task encryption public key

During guided connection, the bridge can publish a public-key-only issue after the user types `PUBLISH KEY`, or print the public key for manual sharing. The matching private key remains inside the encrypted Termux task store. Publishing the public key is safe; publishing a private key is never permitted.

## Task label

Create a repository label named exactly `auxqent-task`. During guided setup, the bridge checks whether it exists and can create it only after the user types `CREATE TASK LABEL`. Task discovery filters open Issues by this label.

## Local security

- The Client ID is public app metadata and is stored in the private local config file.
- Access and refresh tokens are encrypted in the Termux private state directory using AES-256-GCM with a passphrase-derived key.
- The passphrase is never written to config or Git.
- The bridge does not store credentials in GitHub Actions, repository secrets, or source files.
- Clearing local credentials does not revoke the GitHub App authorization. Revoke it separately in GitHub Settings if needed.

## Permission boundary

Issues read/write is the only write-capable GitHub permission required. The bridge creates acknowledgement comments after durable local task receipt. It does not create branches, commits, pull requests, releases, deployments, or modify repository contents.
