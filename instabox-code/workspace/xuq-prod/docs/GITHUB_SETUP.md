# GitHub setup

## Repository and production target

- Repository: `XuQ-Official-Organization/XuQ-Central-Command-Center`
- Product name: **XûQ Central Command Center**
- Production Worker: `xuq-central-command-center`
- Production URL: https://xuq-central-command-center.xuq-official.workers.dev
- Production D1: `xuq-central-command-center-db`
- Worker Access domain: `xuq-official.cloudflareaccess.com`

## Dedicated GitHub App

Use a separate GitHub App owned by the `XuQ-Official-Organization` organization. Do not reuse the aûXQént AI Office GitHub App or its private key.

Create the App from the organization settings:

1. Open the GitHub organization, then **Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Set the App name to **XûQ Central Command Center**.
3. Set the Homepage URL to the production URL above.
4. Set the **Setup URL** to:
   `https://xuq-central-command-center.xuq-official.workers.dev/api/github/installations/callback`
5. Do not enable the webhook; this integration uses GitHub's installation flow and read-only REST requests.
6. Under **Repository permissions**, grant **Metadata: Read-only** only. Do not grant contents, administration, actions, or write permissions.
7. Leave organization permissions at **No access** and do not subscribe to webhook events.
8. Choose **Only on this account** if the App is created under the organization and the UI offers that option.
9. Create the App. Record its numeric **App ID** and URL slug (the slug is the final part of `https://github.com/apps/<slug>`).
10. Generate a private key and download it. Keep the file private; never upload it to this repository, send it in chat, or paste it into an issue.

The application uses a short-lived App JWT to verify an installation, then mints an installation token in Worker memory for read-only organization/repository inventory. It rejects personal-account installations. Repository metadata read access is the only permission needed by the implemented adapter.

## Worker configuration — owner action required

The following configuration belongs on the Cloudflare Worker, not in GitHub Actions:

| Name | Cloudflare type | Value |
|---|---|---|
| `GITHUB_APP_ID` | Variable | Numeric App ID |
| `GITHUB_APP_SLUG` | Variable | App URL slug |
| `GITHUB_APP_PRIVATE_KEY` | Secret | Entire downloaded PEM private key, including BEGIN/END lines |
| `PROVIDER_CREDENTIAL_ENCRYPTION_KEY` | Secret | Already configured; do not replace it |

Do not put private-key contents in `wrangler.toml`, `.env.example`, GitHub repository files, commits, or chat. The existing encryption key must remain unchanged while encrypted credentials may exist.

After the App and Worker configuration are ready, an authenticated workspace owner starts the connection from **Integrations → Connect GitHub App**. The Worker creates a short-lived, one-time state bound to the authenticated owner, sends the browser to the GitHub installation page, verifies the returned installation against the configured App, and stores only the installation reference encrypted in D1.

The App slug, ID, and private key must all be configured before the connection flow can work. A successful GitHub installation alone is not sufficient: complete the in-app health check and organization/repository discovery, then verify the resulting inventory and audit event.

## Security and release constraints

- Do not reuse AI Office App credentials.
- Never log, expose, or persist installation access tokens in browser code.
- Keep GitHub permissions read-only.
- Do not activate provider-side mutations, paid AI, autonomous execution, or external MCP execution as part of this setup.
- Configuring production Worker variables/secrets changes production configuration and requires owner approval. Do not make that change until the owner explicitly approves the exact values and action.
- No GitHub Actions secret is needed for CI. Deployment credentials are separate and are not part of this GitHub App setup.

## Public repository warning

The repository is currently public at the owner's request. Source code and commit history are visible to everyone. Keep private data and credentials out of Git. The app itself must remain protected by Cloudflare Access before real personal data is entered.
