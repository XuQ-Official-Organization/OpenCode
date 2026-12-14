# GitHub Bridge Enrollment Decision

## Selected approach

Use a GitHub App with Device Flow and a user access token. Do not use a classic personal access token or broad OAuth App scope.

GitHub's current documentation supports Device Flow for GitHub Apps and says the flow must be enabled in the app registration. The user token is constrained by both the app's fine-grained permissions and the repositories the user can access. A repository ID can further restrict the device-flow token to one repository. Request offline access so expiring access and refresh tokens are returned.

Official references:
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
- https://docs.github.com/en/apps/maintaining-github-apps/modifying-a-github-app-registration
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-oauth-apps-and-github-apps

## App registration requirements

An organization owner or repository administrator must create/register the GitHub App and enable Device Flow. The Client ID is public configuration, not a secret. No Client Secret is required for the Device Flow.

The app should initially request only:
- Repository metadata: read-only (required by GitHub Apps).
- Issues: read and write (for task issue polling, receipt acknowledgements, and optional user-approved publication of the public encryption key). The bridge does not create the task label; a repository administrator creates it manually.

Do not request repository contents, pull-request, Actions, administration, organization-member, or secrets permissions in the initial bridge enrollment. Add a permission only when a separately reviewed bridge feature requires it.

Install the app only on the OpenCode repository, not the entire organization, unless the user explicitly chooses otherwise. Device Flow should include repository ID 1496304845 as an additional token restriction.

## Device authorization behavior

1. Bridge requests a device code from GitHub.
2. Bridge displays only the user code and the GitHub verification URL.
3. User completes authorization in the Android browser.
4. Bridge polls at the interval returned by GitHub, respecting authorization_pending and slow_down.
5. Bridge receives an expiring user token and refresh token.
6. Tokens are encrypted locally and never printed, placed in Git, or sent to ChatGPT.
7. On refresh, replace both access and refresh tokens atomically.
8. On access_denied, expired_token, revoked authorization, or refresh failure, stop queue polling and require reauthorization.

The access token is short-lived; the refresh token is also expiring. The bridge must not assume either token is permanent.

## Remaining external prerequisite

The target repository is public. The bridge therefore requires encrypted task payloads; the public issue body contains metadata and ciphertext, not the objective or prompt. The local X25519 private key remains in the encrypted Termux task store.\n\nThe GitHub App Client ID does not exist yet in the repository. It must be created by an organization owner/repository administrator and added to the local bridge configuration during the one-time enrollment. Do not hardcode a fabricated Client ID or attempt to create an app through an unsupported API.

## Approval boundary

Creating the GitHub App, enabling Device Flow, installing it on the repository, and authorizing the Android device are user-controlled steps. No enrollment is initiated automatically. The bridge code can be developed and tested with mocked HTTP responses before this approval.
