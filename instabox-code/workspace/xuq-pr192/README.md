# XûQ Central Command Center

**Clarity. Connection. Control.**

XûQ Central Command Center is the secure, extensible control plane for the XûQ ecosystem. It is intended to provide one place to discover, understand, coordinate, govern, and monitor authorized organizations, projects, repositories, applications, infrastructure, AI systems, and external services.

The canonical product scope is the 224-capability baseline across 20 domains in `docs/MASTER_FEATURE_CATALOG.md`. That catalog is an initial baseline, not a ceiling. The implementation target includes the complete frontend, backend, database, integrations, authorization, audit, tests, operations, and release evidence described in `docs/PLATFORM_IMPLEMENTATION_BLUEPRINT.md`. A navigation item, route, database table, mock, or passing build alone does not establish feature completion.

## Production environment — verified baseline

- **Product:** XûQ Central Command Center
- **Application:** https://xuq-central-command-center.xuq-official.workers.dev
- **Cloudflare Worker:** `xuq-central-command-center`
- **Cloudflare D1:** `xuq-central-command-center-db`
- **Latest read-only production audit:** 2026-12-07
- **Active Worker deployment:** version 12, serving 100% of traffic
- **Active deployment source commit:** `5015e7f0f951e4a84d248109242711fb1f370754` on `main`
- **Production D1 migration ledger:** `0001` through `0025` confirmed by read-only query
- **Source migrations:** `0001`–`0027` are present in current `main`. Migrations `0026_project_dependencies.sql` and `0027_organization_tenant_identity.sql` were not applied in the last verified production D1 audit.

This is the verified deployed baseline, **not a claim that the complete product has been released**. The active production Worker does not include the newer unmerged implementation work described below. The last production audit is dated 2026-12-07 and was not freshly reverified on 2026-12-08; the available Cloudflare connector resolves to a different account, so Agent Lee must confirm the correct Command Center account and repeat a read-only preflight. A 100% traffic allocation confirms routing only; it does not prove end-to-end product acceptance.

## Product boundaries and modules

The complete target includes Command and Control; Organization and Ecosystem Management; Projects and Resource Registry; GitHub and Cloud Infrastructure; AI Workforce; Central Agent and Orchestration; AI Offices and Collaboration; Knowledge; Automation; Messenger; AI Providers; MCP and External Integrations; Analytics; Monitoring; Security; Administration and Governance; Release Management; Business Continuity; Platform Experience; and Platform Extensibility.

The Command Center owns ecosystem-level identity and policy contracts, canonical resource relationships, integration governance, cross-system operational visibility, and its own audit boundary. Connected projects and services remain authoritative for their domain data unless an explicit, versioned integration contract assigns authority elsewhere.

**aûXQént AI Office remains a separate specialized peer application.** Preserve its service and data boundaries. Do not collapse the applications, share databases implicitly, duplicate active execution, or move/delete functionality without an owner-approved migration and integration design. Existing Command Center modules remain in scope and must not be removed merely because another application has overlapping capabilities.

## Implementation and release status

- The canonical 224-capability feature catalog and implementation matrix are maintained in `docs/`.
- Verified current default-branch head: `414dbb996b936dd4054bc067f19345651bc24f56` (`build: refresh locked dependencies and Worker modules [skip ci]`). This exact main commit has no push CI run; prior PR checks must not be represented as checks for main.
- PR #88 and PR #90 are **merged**. PR #90 adds secure organization invitations and the fail-closed membership resolver foundation.
- PR #91 is open and ready for review; it adds evidence-backed dashboard/Analytics Bar, Donut, Multi-line, grouped project Bar and provider-status charts. Its tested application source commit passed 458/458 tests, typecheck, Worker dry-run build and security checks. Authenticated browser acceptance remains outstanding.
- PR #93 is open and ready for review; it fixes invitation expiry SQL and adds transaction-level actor revalidation for invitation create/revoke. Exact head `21bfe19c54d128aead5e637838ed6a0f307ad916` passed 447/447 tests plus Worker build and security checks.
- PR #94 is a Draft backend Organization membership administration candidate; exact head `edfc61207286a6d47cd13af06db11310e111e7a0` passed 456/456 tests plus Worker build and security checks, including invitation SQL expiry and actor-race hardening. The static API authorization audit records 57 literal route strings and 62 matchers; legacy module records remain owner-scoped pending route-wide tenant migration. It adds subject-scoped tenant discovery and membership-validated tenant selection, alongside actor revalidation, role restrictions and last-owner protection. Canonical tenant provisioning, trusted owner mapping and route-wide legacy data authorization remain blockers.
- PR #95 is a Draft frontend Organization membership/audit UI candidate stacked on PR #91; exact head `15031d04e7e2a17d5af96d76952f82fb45979858` passed 461/461 tests plus Worker build and security checks. It adds a tenant selector backed by authenticated membership discovery and validates each selected organization through PR #94's API.
- PR #97 is a Draft integration candidate combining PR #91's Analytics dashboard, PR #95's Organization UI, and PR #94's Organization backend/security. Exact head `fd6a7512157cce8ec2bf873d33acdf56a6f3e15a` passed 473/473 tests, Worker dry-run build and security checks, including tenant-selection UI copy and credential-vault inventory. It is not merged or deployed; legacy route-wide tenant authorization and production acceptance remain blockers.
- PR #69 and PR #92 are stale documentation branches and must be reconciled before any merge; neither is required to preserve the newer verified work above.
- Current feature matrix: 224 total; **163 Partial, 61 Unverified, 0 Verified**. No capability is marked fully verified without the complete applicable source, test, authorization, runtime, and release evidence.
- Last audited production Worker baseline (2026-12-07): version 12 at 100% traffic from source commit `5015e7f0f951e4a84d248109242711fb1f370754`, behind current `main`. Last audited production D1 ledger is `0001`–`0025`; migrations `0026` and `0027` remain unapplied in that audit. Reverify with Agent Lee before any release.
- Authenticated Android/desktop acceptance, Organization tenant provisioning/route-wide authorization, full provider credential lifecycle, and end-to-end verification remain incomplete. Agent execution, automation dispatch, paid AI, and external MCP execution remain disabled.
- These are source/repository status and a dated deployed baseline, **not a claim that the complete product has been released**. See `docs/IMPLEMENTATION_CHECKLIST.md` for the authoritative continuation and release gates.
- The Organization module has invitation and membership-management implementation candidates, but still lacks a canonical tenant, trusted dynamic member directory, initial owner mapping, legacy data mapping, route-wide tenant authorization and multi-user runtime acceptance.
- Cloudflare provider inventory remains read-only. Provider-side Worker/D1 management and complete credential lifecycle are not represented as implemented.
- Paid AI and external MCP execution remain disabled unless separately approved.

Use `docs/IMPLEMENTATION_CHECKLIST.md` as the continuation ledger. Update it with evidence and exact commits/tests; never mark a capability complete based only on source presence.

## Architecture and security principles

- Cloudflare Access protects the application entry point; the Worker independently validates the Access JWT.
- Enforce authenticated owner/tenant/resource authorization server-side on every protected route.
- Keep provider credentials and secret values server-side; never commit, log, return, or expose them in browser assets.
- Treat provider responses and user-supplied content as untrusted input.
- Separate read-only inventory from remote mutation and execution.
- Require central policy, exact-target approval, one-time approval consumption, and audit events for sensitive operations.
- Preserve owner isolation, existing records, and migration history. Use reviewed migrations, backups, integrity checks, and recovery plans.
- Make automation, autonomous side effects, paid AI, and external MCP execution fail closed until their security, budget, approval, recovery, and owner-approval gates pass.
- Do not represent unavailable, partial, planning-only, read-only, or unverified capabilities as live or complete.

## Repository and release workflow

- The Cloudflare Worker serves the application API and bundled HTML, CSS, and browser JavaScript.
- Cloudflare D1 stores application data through ordered SQL migrations.
- GitHub Actions runs type checks, tests, dependency/security checks, and a Worker build artifact workflow. The build workflow does not deploy to Cloudflare.
- Implement changes on reviewable branches with tests and evidence.
- Never merge a pull request, deploy production, modify production D1/schema/settings/secrets, write to staging, enable paid AI, or activate external MCP execution without the required explicit owner approval.
- Agent Lee coordinates Cloudflare infrastructure. Provide Agent Lee with exact commit, migration, binding, backup, rollback, and verification instructions for any approved infrastructure release.

## Canonical documentation

- [Master feature catalog — 224-capability baseline](docs/MASTER_FEATURE_CATALOG.md)
- [Final platform implementation blueprint](docs/PLATFORM_IMPLEMENTATION_BLUEPRINT.md)
- [Complete frontend and feature completion mandate](docs/COMPLETE_FRONTEND_AND_FEATURE_COMPLETION_MANDATE.md)
- [Capability implementation matrix](docs/FEATURE_IMPLEMENTATION_MATRIX.md)
- [Implementation checklist](docs/IMPLEMENTATION_CHECKLIST.md)
- [Frontend completeness audit](docs/FRONTEND_COMPLETENESS_AUDIT.md)
- [Organization identity and membership gap](docs/ORGANIZATION_IDENTITY_AND_MEMBERSHIP_GAP.md)
- [Cloudflare production audit — 2026-12-07](docs/CLOUDFLARE_PRODUCTION_AUDIT_2026-12-07.md)
- [Agent Lee Cloudflare production release handoff](docs/AGENT_LEE_CLOUDFLARE_RELEASE_HANDOFF.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Unified management architecture](docs/UNIFIED_MANAGEMENT_ARCHITECTURE.md)
- [Deployment runbook](docs/DEPLOYMENT.md)
- [Security](docs/SECURITY.md)

## Development commands

Requires Node.js 22 or later.

```sh
npm ci
npm run typecheck
npm test
npm run check
```

The owner can review repository changes through GitHub and does not need to use a local CLI for routine review. GitHub Actions runs the repository checks automatically.

## License

All rights reserved. This repository is proprietary to its owner.
