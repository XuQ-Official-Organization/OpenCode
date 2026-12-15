# GitHub App Setup for AûXQént Bridge

## Target

- Repository: any repository granted by the app's installations for the authorized user (personal repositories and multiple organizations supported; the bridge discovers them dynamically — there is no single hardcoded target repository)
- Required authentication: GitHub App Device Flow (not repository-scoped; no `repository_id` is sent during device-code creation or token exchange)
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
- Installations: install the app on each account/organization whose repositories the bridge may access (for example the personal account and/or each organization), selecting only the repositories that should be reachable on that installation. An installation on one account never grants access to another account's repositories, and the bridge never assumes otherwise — it uses only what each installation actually grants.

Create the app, copy its **Client ID**, and enter that value in the guided Termux setup. Do not create or copy an app private key for this bridge.

The bridge then calls GET /user to obtain the numeric actor ID, discovers the repositories granted by the app's installations for that user (GET /user/installations, then GET /user/installations/{id}/repositories per installation), and stores them as a local authorized inventory. That numeric actor ID is added to the local allowlist. Every task is later verified against the inventory (numeric repository ID + canonical full name) and, for queueing, against the repository bound to the local OpenCode workspace. Task payloads are encrypted to the device's X25519 public key; plaintext task objectives and prompts must never be posted in issues or comments.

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
