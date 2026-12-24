# Production deployment runbook

## Current authoritative state — 2026-12-07

This runbook records the current verified baseline and release gates. Older dated release records below are historical evidence only and must not be used as current production state.

- Product: **XûQ Central Command Center**.
- Production Worker: `xuq-central-command-center`, version 12, serving 100% traffic from source commit `5015e7f0f951e4a84d248109242711fb1f370754`.
- Current GitHub `main`: `6a439f1d04f9f56aa91779a6e35fff8e2a3c0505`; production is behind this commit.
- PR #82 and #84 are closed and merged. PR #85 is an open, unmerged documentation-only reconciliation PR; its CI passed 427 tests, typecheck, security checks and a no-deploy build artifact.
- Production D1 database: `xuq-central-command-center-db`, UUID `8d5cead5-8016-4aa5-94de-b2d0ec0a75cd`; migration ledger `0001`–`0025`.
- Candidate migration `0026_project_dependencies.sql` is not applied. Do not apply it until its exact SQL, D1 compatibility, backup/restore and rollback are independently reviewed and the owner explicitly approves that exact migration.
- Feature matrix: 224 capabilities; 163 Partial, 61 Unverified, 0 Verified. This is not a completed production release.
- Outstanding: exact-main release validation, full feature acceptance, authenticated Android/desktop browser acceptance, Organization tenant/membership architecture, full provider lifecycle, Cloudflare backup/rollback preflight and post-deployment smoke tests.
- Agent execution, automation dispatch, paid AI and external MCP execution remain disabled.
- No production mutation is authorized by this runbook. No staging writes.

## Release gates

1. Verify the exact source commit, tests, security checks, reproducible build artifact and digest.
2. Complete the 224-capability audit and resolve or explicitly disposition all blockers.
3. Complete authenticated browser acceptance for Android and desktop, including every sidebar destination and interactive control.
4. Obtain Agent Lee's read-only Cloudflare preflight, backup/restore evidence and rollback plan.
5. Obtain separate explicit owner approval immediately before any production D1 migration, production Worker deployment, settings/secrets change, paid AI enablement or external MCP execution.
6. Deploy only the exact approved artifact and migration set, then verify Worker version/traffic, Access, API behavior, owner workflows, D1 ledger, logs and rollback readiness.

Do not mark production released until all applicable gates and post-deployment evidence pass.

---

## Historical deployment records

The sections below are retained for audit history; their dated version numbers, commits, migration counts and status statements are not current unless re-verified.
# Production deployment runbook

**Product:** XûQ Central Command Center  
**Environment:** Production only. No staging environment is created.

## Production architecture

- Application: https://xuq-central-command-center.xuq-official.workers.dev
- Official product name: XûQ Central Command Center
- Cloudflare Worker: `xuq-central-command-center`
- Bundled UI: HTML, CSS, and browser JavaScript uploaded as Worker text modules.
- Cloudflare D1: `xuq-central-command-center-db` (APAC)
- Cloudflare Access: self-hosted application protecting the entire Worker hostname
- GitHub Actions: typecheck, tests, dependency audit, secret scanning, and Wrangler dry-run build. It does not deploy to Cloudflare.

## Current production release

- Release date: 2026-12-04.
- Application source commit: `b3db125fa699e4d402cb3ed74f4bc8c49a873a33` (portfolio expansion merged to `main`).
- Production Worker version: `cd65fa84-8a1c-4fa8-a04b-e661bfb97098` (version 3).
- Cloudflare deployment ID: `976715c1-cb71-4f77-b9ee-b188b2c8bf55`.
- Traffic allocation: 100%.
- Deployment message: `Deploy XûQ Central Command Center portfolio expansion`.
- Production application code is now the portfolio expansion build.

## Verified production resources

- D1 database and migration retained; `projects` and `shortcuts` tables were previously verified.
- Worker updated with the redesigned HTML, CSS, and browser JavaScript.
- D1 binding `DB` retained with the existing database ID.
- Access audience and team-domain bindings retained.
- `APP_NAME` updated to **XûQ Central Command Center**.
- Workers.dev subdomain remains enabled; Preview URLs remain disabled.
- Owner-only Cloudflare Access policy remains in place.
- Worker observability and invocation logs remain enabled.
- Migrations 0002 and 0003 were applied to production; existing project and shortcut rows were not rewritten.

## Portfolio expansion production release

The owner explicitly chose direct production rollout without a staging environment on 2026-12-04.

- Production D1 database: `xuq-central-command-center-db`.
- Migrations `0002_business_hierarchy.sql` and `0003_resource_metadata.sql` were applied directly to production on 2026-12-04.
- The `d1_migrations` table records `0001_init.sql`, `0002_business_hierarchy.sql`, and `0003_resource_metadata.sql`.
- Verified workspace columns: `kind`, `parent_id`, and `status`.
- Verified resource columns: `environment` and `provider`.
- Verified indexes: `idx_projects_parent` and `idx_shortcuts_environment`.
- Existing records remained 8 projects and 0 shortcuts. The 8 existing projects retain the default `project / active` state.
- `PRAGMA foreign_key_check` returned no violations; owner-scoped parent integrity check returned zero invalid parents.
- A pre-migration D1 export completed and returned a Time Travel bookmark. The export was not downloaded as a separate backup file; do not describe it as a locally stored backup.
- No staging environment was created, per the owner's direction.

### Worker rollout

- Uploaded version 3 from the successful build artifact generated from commit `b3db125fa699e4d402cb3ed74f4bc8c49a873a33`.
- Created a production deployment routing 100% of traffic to version `cd65fa84-8a1c-4fa8-a04b-e661bfb97098`.
- Explicitly preserved the existing `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`, `APP_NAME`, and D1 `DB` bindings.
- Verified the deployment record, runtime compatibility date/flags, D1 binding ID, and observability configuration through the Cloudflare API.
- `wrangler.toml` now records the account ID and `keep_vars = true` so future Wrangler deployments preserve dashboard-managed variables.
- The one-time GitHub deployment workflow was removed after its preflight correctly detected that the repository does not contain a `CLOUDFLARE_API_TOKEN` secret. The approved deployment was completed directly through the connected Cloudflare account; no repository secret was created or changed.

### Remaining verification gates

1. Complete owner-authenticated browser smoke tests: Access login, dashboard load, hierarchy CRUD, resource CRUD, backup export/import, and Android layout.
2. Review live Worker logs after the owner smoke test.

The application is deployed to production. Automated CI, dependency audit, build, and Gitleaks checks are passing. The release is not marked fully verified until owner-session browser smoke tests and live Worker log review pass.
## Unified-management implementation status

PR #17, [Define provider-independent unified management architecture](https://github.com/XuQ-Official-Organization/XuQ-Central-Command-Center/pull/17), was merged into `main` on 2026-12-06. Merge commit: `344f7e9b532c53d7d2ec53935b2e9e68bebc275b`. The current `main` branch head was verified as `6e22be63193cf9df727f4187c486d945f24df96e`. CI, Repository Security, and Production build artifact workflows passed for the merge commit. The build artifact was not automatically deployed.

The latest independently checked production Worker deployment still predates the PR #17 merge: deployment `b3401904-9646-493a-8a14-c054a0f23114`, version `1c063214-ff56-4238-a30c-6fe70959b82b`, created 2026-12-06T12:34:22Z and receiving 100% traffic. Therefore the merged unified-management code is not yet verified as running in production.

Migrations 0001–0023 are recorded in the production D1 migration ledger; `PRAGMA foreign_key_check` returned zero violations; 17 projects and 0 shortcuts were preserved. `PROVIDER_CREDENTIAL_ENCRYPTION_KEY` is configured as a Worker secret. The dedicated GitHub App was created and installed for `XuQ-Official-Organization`; read-only Metadata permission and installation were confirmed by the owner. Worker binding names `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, and `GITHUB_APP_SLUG` were observed, but secret values are masked and the app callback/health/discovery flow has not yet been verified against the running merged implementation. No paid AI, external MCP execution, or provider mutation has been activated.

The branch's latest verified commit and workflow results must be checked on the pull request before release review. Successful branch checks do not mean the changes are live in production.

## Automated release checks

The merged release passed:
- Typecheck and automated tests.
- Browser JavaScript syntax validation.
- Static bundle synchronization and official branding regression tests.
- Dependency audit.
- Gitleaks secret scanning with pinned `ghcr.io/gitleaks/gitleaks:v8.30.1` container (both Dependency audit and Secret scanning jobs passed on the current main workflow).
- Wrangler production dry-run build and artifact upload.

The production Worker was uploaded from the successful GitHub Actions build artifact. Upload metadata explicitly retained the existing Access and D1 bindings.

Latest verification commit: `f5f0982f35056a62193d664bec93c78a49128bad`; CI, security workflow, and production build artifact all passed.

## Final owner smoke test

1. Open the production URL in the owner's browser.
2. Complete Cloudflare Access email verification using the configured owner identity. Never share the one-time code or credentials in chat.
3. Confirm the browser title and visible brand read **XûQ Central Command Center**.
4. Confirm the dashboard loads and the project list appears.
5. Create, edit, and delete a temporary project and shortcut, then confirm changes persist after refresh.
6. Export a backup and confirm the downloaded JSON contains the expected project and shortcut data. Test import only with a disposable test backup to avoid duplicate entries.
7. Confirm the app works at mobile width.
8. Review Worker logs for runtime errors after these checks.

These owner-session checks cannot be completed from the deployment API session. Do not mark production release fully verified until they pass.

## Safety

- Do not create a staging environment.
- Do not commit credentials or tokens.
- Do not configure paid AI or external MCP execution.
- Do not enable automatic production deployment.
- Keep production access restricted to the owner.


## GitHub App integration (merged source; production runtime verification pending)

The merged source contains an owner-authenticated GitHub App installation flow and read-only organization/repository discovery. The latest production Worker deployment predates the merge, so this flow is not yet verified in production. It depends on the provider inventory and encrypted vault migrations 0004–0005 plus GitHub state migration 0007. Approval migration 0006 is also part of the draft branch but is not required for read-only GitHub discovery.

Before live verification, an owner-approved GitHub App must be created/configured with:
- App slug as non-secret Worker configuration `GITHUB_APP_SLUG`.
- App ID as a protected Worker secret/binding `GITHUB_APP_ID`.
- App private key as a protected Worker secret `GITHUB_APP_PRIVATE_KEY`.
- Setup URL `https://xuq-central-command-center.xuq-official.workers.dev/api/github/installations/callback`.
- Read-only organization and repository metadata permissions only.

The Worker encryption key is configured. The owner created and installed the dedicated GitHub App, and read-only Metadata permission was confirmed. The three GitHub App Worker binding names are present, but Cloudflare masks their values; exact value matching and live callback, health, and discovery tests remain pending. No provider credentials have been stored.


## Supabase read-only integration (Draft PR #17 only)

The draft branch now includes a Supabase Management API adapter for scoped PAT verification, organization health checks, and read-only organization/project discovery. It uses only GET requests and stores the PAT only in the encrypted Worker credential vault. This integration is not live in production.

Migrations 0004 and 0005 are applied and the Worker encryption key is configured. For live Supabase verification, create a scoped Supabase PAT with only Organizations Read and Organization Projects Read access for the intended organization. Do not use a legacy full-access token. Connect and verify from the authenticated Command Center browser session; then check the organization and discover projects. No database content, API keys, project secrets, or SQL access is requested by this adapter.
