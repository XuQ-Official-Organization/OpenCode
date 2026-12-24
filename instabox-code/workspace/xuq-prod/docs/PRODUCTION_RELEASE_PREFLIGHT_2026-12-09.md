# XûQ Central Command Center — Production Release Preflight

**Verified:** 2026-12-09 UTC  
**Repository:** `XuQ-Official-Organization/XuQ-Central-Command-Center`  
**Target:** `xuq-central-command-center`  
**Release status:** PRODUCTION DEPLOYED — POST-DEPLOYMENT INTERACTIVE ACCEPTANCE PENDING

## Verified source and build

- Current `main` HEAD: `50c1994270b21727c11d0831dff972e38c891c6e`.
- Application/security source is on merged main through PR #112 (merge commit `1af5a3ffe2519b27a00be23dd0a0f95891d1c716`). PR #113 is merged and adds the permanent execution handoff.
- PR #91 is merged; the chart-enabled dashboard and Analytics frontend are in main. The current production Worker bundle contains analytics overview, project analytics, snapshot endpoints and chart assets.
- PR #111 and #112 are merged. PR #111 adds migration 0033 and transaction-time owner revalidation. PR #112 adds the explicit operator mutation allowlist and default-deny behavior for unclassified non-owner mutations.
- PR #97 and #69 remain open and stale/divergent. Do not merge either wholesale; selectively recover only unique, still-valid work.
- Exact-main CI run `48107331923`, Production build artifact run `48107331601`, and Repository Security run `48107331587` all completed successfully for `50c1994270b21727c11d0831dff972e38c891c6e`.
- Build artifact ID `16188002531`, size 419,626 bytes; verified SHA-256 `2f44e022befb993a29fd56be0b0be238838fe81e31d0247d30d7f79375fae42d`. The artifact contains the current default-deny policy and analytics frontend/API bundle. Artifact expires 2026-12-15.

## Live production Worker

- Worker `xuq-central-command-center` is deployed at version 16 with 100% traffic.
- Latest observed deployment was created 2026-12-08 07:14:17 UTC; version ID `cc1283d1-d8cc-4cb3-bedd-fc4004f838c7`.
- The live version has no source-commit annotation, so exact source provenance is not established.
- Read-only inspection of the live bundle confirms it does not contain the current `OPERATOR_MUTATIONS` fail-closed route policy. The verified main build does contain it. This is a security-relevant deployment gap and should be closed by deploying the reviewed main artifact after the database prerequisites below.
- Live settings show the expected Worker name, compatibility date/flag, D1 binding, and required secret bindings. Secret values were not read or exposed.

## Live production D1

- Database: `xuq-central-command-center-db`; 79 tables; file size approximately 1.30 MB.
- Read-only migration ledger: `0001` through `0031` applied. Migrations `0032_ai_workforce_governance.sql` and `0033_single_private_workspace.sql` are pending.
- Read-only aggregate state: 1 organization, 2 active memberships (1 owner and 1 operator), 0 legacy owner-partition markers, 17 projects, and 0 agent profiles.
- `PRAGMA foreign_key_check` returned no violations.
- `PRAGMA integrity_check` was denied by Cloudflare with `SQLITE_AUTH`; full database integrity is therefore not verified.
- Application backup/restore receipt table currently has 0 receipts. The D1 database reports storage version `production`, and the read-only Time Travel bookmark endpoint returned a current bookmark. Cloudflare documents Time Travel as always enabled for production D1, with retention dependent on Workers plan (7 days Free / 30 days Paid). The exact bookmark is intentionally not stored in this public repository; capture a fresh bookmark immediately before migration. A restore is destructive and must be explicitly approved. A full SQL export was not run because Cloudflare warns that an in-progress export blocks D1 queries until completion.

## Migration preflight

- Migration 0032 creates AI Workforce governance/version/permission/trust/recovery tables. The current main Worker bundle references these tables, so applying 0032 is required before enabling those current-main endpoints. The live agent profile count is 0, so the migration's initial-version backfill currently has no existing agent profiles to process.
- Migration 0033 adds a unique expression index enforcing the single-private-workspace invariant. The live database has exactly one organization row, so the known duplicate-row precondition is clear. The migration must still be applied only after a verified backup and owner approval.
- No production or staging migration has been run by this preflight.

## Authentication and edge access

- The current Worker hostname Access application allows current members of the intended Cloudflare account. A second Access application targeting the Worker also exists; both were read-only inspected.
- GitHub OAuth source verifies an active `admin` membership in `XuQ-Official-Organization` before granting the GitHub-owner identity. However, the hostname-level Access policy currently admits Cloudflare account members only, so a GitHub Organization Owner who is not also a Cloudflare account member cannot reach the OAuth entrypoint. This is a reachability/policy gap, not a reason to broaden access to all GitHub organization members.
- Cloudflare account-level 2FA enforcement is currently disabled. No Access policy, 2FA setting, account role, Worker setting, or secret was changed.

## Release gates still open

1. Immediately before migration, capture and retain the current D1 Time Travel bookmark outside the public repository; verify the plan's retention window and prepare the restore procedure. Do not run a full SQL export during active traffic unless an approved maintenance window is available.
2. Obtain explicit approval, then apply migrations 0032 and 0033 in order and verify the resulting ledger/schema.
3. Obtain explicit production deployment approval, then deploy the exact reviewed main artifact corresponding to `50c1994270b21727c11d0831dff972e38c891c6e` (or a newer fully checked main SHA), preserving all existing bindings/secrets.
4. Resolve the intended GitHub-Owner versus Cloudflare-member edge-access policy without opening the app to all organization members.
5. Perform authenticated Android and desktop smoke tests: GitHub OAuth owner login, Cloudflare member login, sign-out/session expiry, dashboard charts, core CRUD, authorization denials, and disabled execution states.
6. Verify live Worker version/traffic, health, D1 migration ledger, logs, and rollback readiness after deployment.

Paid AI, agent execution, automation dispatch, and external MCP execution remain disabled unless separately security-accepted and explicitly approved. Unverified modules must show honest disabled/unavailable states; do not present them as complete.

## Change-control record

This document records read-only verification and build-artifact inspection only. No PR merge, production deployment, production/staging database write, migration, Access-policy change, Worker setting/secret change, paid AI activation, or external MCP execution was performed.

**Current conclusion:** The current main build is CI/build/security green and is a viable release candidate, but production is not yet updated to that build. Database migrations, verified backup, edge-auth reachability, authenticated runtime acceptance, and owner approvals remain release gates.

## Production deployment record — 2026-12-09 UTC

**Production deployment completed:** yes. This is a deployment milestone, not a claim that every original product capability is complete.

- Production D1 migrations 0032_ai_workforce_governance.sql and 0033_single_private_workspace.sql were successfully applied in order and recorded as migration IDs 32 and 33.
- Post-migration read-only checks confirmed the four governance tables, the unique single-workspace index, one organization, two active memberships, and no foreign-key violations. The four new governance tables currently contain zero rows; agent execution remains disabled.
- Production Worker version: 17 (81f63c65-e7b4-480d-be01-e3af58630ff5).
- Production deployment: 100% traffic (f92f9d29-223e-4768-a392-add43435927d).
- Deployed source annotation: 50c1994270b21727c11d0831dff972e38c891c6e.
- Worker settings preserved: compatibility date 2026-12-02, nodejs_compat, standard usage model, observability enabled, and existing plain-text, D1, and secret-text bindings. Secret values were not read or changed.
- Cloudflare Access policies were not modified. Paid AI, agent execution, automation dispatch, and external MCP execution remain disabled.
- API verification confirms version 17 is the active 100% deployment and the D1 migration ledger is at 0033.
- An external HTTP/browser smoke test could not be completed from this connector environment: its network guard blocks requests outside the Cloudflare API base URL, and the web reader cannot open the workers.dev hostname. This is a tooling limitation, not a successful app-runtime test. Owner must complete the interactive login and core workflow checks from a normal browser.
- Remaining production acceptance: GitHub Owner login and Cloudflare Access login; session expiry/sign-out; dashboard and analytics charts; project read/write permissions; unauthorized mutation denial; disabled execution states; Android and desktop responsive UI. Account-level 2FA enforcement and GitHub-only Owner edge reachability remain known hardening gaps.

### Rollback reference

A fresh D1 Time Travel bookmark was captured immediately before the migrations. Keep the bookmark in the owner-controlled recovery record, not in this public repository. Restoring a bookmark is destructive and must be used only if recovery is required and explicitly authorized.

### Change-control

The owner explicitly approved migrations 0032/0033 and deployment of main SHA 50c1994. The approved actions were completed. No Access policy, account-level security setting, secret value, paid AI, or external MCP execution setting was changed.
