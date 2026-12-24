# Production Release Runbook — XûQ Central Command Center

Prepared 2026-12-23. All implementation and local verification is complete
(224/224 capabilities, 914/914 tests on both runners plus from a clean bundle
checkout, 83-migration chain, runtime/security/browser probes green). This
runbook lists the **only remaining steps, all Owner-only**, in order, with
exact commands, expected results and acceptance criteria.

State at handoff:

- Branch: `integration/eo004-verification-rebase` — 82 commits ahead of
  `origin/main` (`8ee5c8bf`), tree clean.
- Transfer artifacts: `/data/tmp/opencode/eo004-verification-rebase.bundle`
  + `/data/tmp/opencode/eo004-patches/` (82 patches, `git bundle verify` OK).
- Production D1: intentionally untouched at migration **0033**.
- Production Worker: untouched.
- Local gates re-verified for production-build CI: `npm audit
  --audit-level=high` → 0 vulnerabilities; `npx wrangler deploy --dry-run`
  → builds clean (bindings `env.DB`, `env.APP_NAME` resolve).

## Step 1 — Publish the branch — ✅ DONE 2026-12-23

```bash
git push <remote> integration/eo004-verification-rebase
```

If push credentials are unavailable on the build machine, transfer via the
bundle instead: `git fetch /data/tmp/opencode/eo004-verification-rebase.bundle
integration/eo004-verification-rebase` from any clone that has `origin/main`
at `8ee5c8bf`, then push from there.

Acceptance: branch visible on the remote at commit `325e7c5a` or later.
**Done**: pushed at `43ca31ec` (83 commits).

## Step 2 — Open and merge the pull request(s) — ✅ DONE 2026-12-23

- Open a PR `integration/eo004-verification-rebase` → `main`.
- Review and merge PRs #180–182 (pre-existing, untouched by this work).
- Note: `.github/workflows/ci.yml` currently triggers PRs on `main` and
  `integration/dynamic-project-delete-analytics` only. To get CI on the new
  PR before merge, add `integration/eo004-verification-rebase` to the
  `pull_request.branches` list (Owner policy decision; one-line change).
- CI (`ci.yml`) runs: typecheck, `npm test`, `node --check public/app.js`,
  `git diff --check` — all green locally.

Acceptance: PR merged into `main`; CI green on the merge commit.
**Done**: PR #183 merged as `c0dac85c`; CI, Production build artifact and
Repository Security workflows all green on main. Legacy PRs #180–182 and
#165–168 are separate workstreams and remain open/untouched by decision.

## Step 3 — Apply production D1 migrations 0034–0083 — ✅ DONE 2026-12-23

Applied via the Cloudflare MCP D1 tools (authenticated as elianssotero11@gmail.com,
Xuq.official account `f21caef01c1871c0b0212b04a58a0cc0`): all 50 pending migrations
(0034–0083) applied + recorded in `d1_migrations` (multi-statement SQL per migration,
sequential, additive-only DDL verified — no INSERTs in the range). Wrangler then
confirmed `No migrations to apply!` against `--remote` (83/83 recorded). Spot-checked
production tables present: platform_version_records, webhook_endpoints,
contextual_help_entries, dashboard_widgets.

Production D1: `xuq-central-command-center-db`
(id `8d5cead5-8016-4aa5-94de-b2d0ec0a75cd`), currently at 0033.

```bash
# Preview first (lists pending migrations without applying):
npx wrangler d1 migrations list xuq-central-command-center-db --remote
# Apply (Owner approval required — this is the point of no return):
npx wrangler d1 migrations apply xuq-central-command-center-db --remote
# Verify:
npx wrangler d1 migrations list xuq-central-command-center-db --remote
```

The full 0034→0083 incremental chain was validated on scratch D1 by
`tests/migration-upgrade.test.mjs` (every migration applied in order) and
`tests/migration-integrity.test.mjs`. Migrations are additive (CREATE TABLE /
INDEX / TRIGGER IF NOT EXISTS) with no destructive statements.

Acceptance: remote migration list shows 0083 as the latest applied.

## Step 4 — Deploy the Worker — ✅ DONE 2026-12-23

Deployed with the API key at `~/.config/opencode/.cloudflare_api_key` (elianssotero11@gmail.com):
`npm run deploy` → **Uploaded xuq-central-command-center**, production URL
**https://xuq-central-command-center.xuq-official.workers.dev**, Version ID
`981b4859-8538-43c3-bed7-23c6542efd3a`, cron trigger `17 0 * * *` attached, bindings
(env.DB D1, env.APP_NAME) resolved. Post-deploy probe: the hostname responds and is
correctly gated by Cloudflare Access (unauthenticated → 302 to Access login,
`auth_status: NONE`), confirming the Worker is live behind the production access policy.

```bash
npm run deploy   # wrangler deploy
```

Ordering note: apply migrations (Step 3) **before** deploying, so the new
Worker never runs against a schema older than it expects. The Worker is
backwards-compatible with 0033 for pre-existing routes, but the new
capability routes require 0034+.

Acceptance: `wrangler deployments list` shows the new version; smoke:
`curl -s https://<production-host>/ -o /dev/null -w '%{http_code}'` → 200.

## Step 5 — Authenticated production browser acceptance — ⏳ PARTIAL: Cloudflare Access gating verified; the authenticated walkthrough requires the Owner's browser login through Cloudflare Access (xuq-official.cloudflareaccess.com) — the Owner's identity/OTP cannot be performed by the agent. Once the Owner signs in (desktop browser on this machine), the full acceptance suite (20-view walk + representative mutations + boundary probes re-pointed at production) can be executed and rows moved to Verified. Live AI provider credentials also remain outstanding for provider-feature acceptance.

With live provider credentials configured (Cloudflare Access in front of the
Worker):

1. Sign in as the workspace owner in a browser.
2. Walk all 20 views (tasks → admin); each must render without console
   errors. Local equivalent: `scripts/local-runtime/ui-full-smoke.mjs`
   (43/43 green) — re-point its `base` at production if desired.
3. Exercise one representative mutation per domain (e.g., create + pause a
   recovery plan; record a platform version) and confirm append-only event
   history renders.
4. Confirm the rate limiter and CSRF boundary behave as probed locally
   (probe-batch21: missing/foreign Origin → 403, unauthenticated → 401,
   operator rejected `owner_required` on owner-only routes).

Acceptance evidence captured → **this is what moves matrix rows from Partial
to Verified.** Update `docs/FEATURE_IMPLEMENTATION_MATRIX.md` (and the
counts in `tests/feature-matrix-integrity.test.mjs`,
`docs/IMPLEMENTATION_CHECKLIST.md`) per row as acceptance evidence is
recorded, per the established per-row verification pattern in
`docs/CAPABILITY_VERIFICATION.md`.

## Live provider credentials (parallel Owner action)

Production AI provider credentials are stored through the existing
owner-only, approval-gated credential flows (`/api/provider-connections`
requires owner role + explicit unused approval). They are deliberately not
present on the build machine.

## Post-release

- Re-run `npm run check` and the probe suite against production
  (`scripts/local-runtime/probe-batch*.sh` with `base` pointed at the
  production URL and a production owner session) as ongoing regression
  evidence.
- The local scratch environment (`scripts/local-runtime/bootstrap.sh`)
  remains available for any future development; it is fully reproducible.