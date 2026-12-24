# XûQ Central Command Center — Deep Source, Identity, Route and Acceptance Audit

**Audit date:** 2026-12-08  
**Source baseline:** `main` at `99bc48d5bedf9c1fe8d43da5536582a0e8b03693`  
**Repository:** `XuQ-Official-Organization/XuQ-Central-Command-Center`  
**Scope:** All 20 canonical product domains, application source inventory, identity/session architecture, route authorization, migrations, tests, frontend, integrations, production Worker/D1 and release evidence.  
**Method:** Read-only GitHub source inspection and read-only Cloudflare API/D1 queries. No merge, deployment, production/staging write, secret read, setting change, paid AI activation, or external MCP execution.

This is the third audit layer and must be read with:
- [Full Project Audit](FULL_PROJECT_AUDIT_2026-12-08.md)
- [Live Production Audit Supplement](FULL_PROJECT_AUDIT_RUNTIME_SUPPLEMENT_2026-12-08.md)
- [Canonical feature matrix](FEATURE_IMPLEMENTATION_MATRIX.md)
- [Canonical feature catalog](MASTER_FEATURE_CATALOG.md)

## 1. Source-of-truth and scope reconciliation

The canonical catalog contains **224 capabilities across 20 domains**. The current matrix records **163 Partial, 61 Unverified, and 0 Verified**. No capability is promoted based solely on code, UI, route, table, or unit-test presence.

At the audited main SHA:
- Git tree: 221 entries including directories.
- TypeScript application source: 50 files under `src/` matching `.ts` or `.js`.
- SQL migrations: 31 files (`0001`–`0031`).
- Test suite: 65 `tests/*.test.mjs` files.
- Documentation: 39 Markdown files under `docs/`.
- Workflows: CI, Production Build Artifact, Repository Security.

The package scripts are `typecheck`, `test`, `check`, `dev`, and `deploy`. Runtime engine requirement is Node >=22.12.0. `npm test` runs `node --test tests/*.test.mjs`. The audit session did not execute the suite; previously recorded 458/458 test evidence belongs to PR #91's exact candidate commit, not current main. Current main has no push workflow run or combined status returned for its exact SHA.

## 2. Current application architecture — source inspected

### Worker entry and frontend delivery

- `src/index.ts` is the Worker entry point and serves the HTML, JS, CSS, manifest, icon and service worker from bundled assets.
- Security headers include CSP, frame denial, MIME sniffing prevention, referrer policy and a restrictive Permissions Policy.
- API requests are authenticated before `handleApi`; static assets are returned by the Worker shell.
- API identity is resolved from either a GitHub OAuth session or a Cloudflare Access proof exchanged for a short-lived application session.
- `wrangler.toml` binds the expected production D1 database and names the application exactly `XûQ Central Command Center`.
- The current Worker has only a `fetch` handler and no Cron/scheduled handler.

### Backend domain service inventory

The following service modules and exports were directly inspected. This confirms implementation surfaces, not complete product behavior.

| Domain | Source modules | Current implementation boundary |
|---|---|---|
| Projects / data foundation | `src/db.ts`, project dependency service | Owner/workspace-scoped project and shortcut records; dependency graph and impact analysis |
| Task Engine | `task-service.ts`, `task-enhancements-service.ts` | Task CRUD, dependencies, comments, templates, run lifecycle; execution is manual-only |
| AI Workforce | `agent-service.ts` | Agent registry, assignment, status, performance and routing preview; no autonomous model runtime |
| Central Agent | `central-agent-service.ts` | Profile/context/intake records; not a complete reasoning/inference executor |
| Orchestration | `orchestration-service.ts` | Plan lifecycle, ordered steps, simulation and events; planning, not external execution |
| Automation | `automation-service.ts` | Workflow/version/trigger/run planning and cancellation; no active schedule/event executor |
| AI Offices | `ai-office-service.ts` | Office/member/resource/handoff management records; cross-application live operation not proven |
| Messenger | `messenger-service.ts` | Conversations, messages, read markers, status and events; real-time transport/notification delivery not proven |
| Knowledge | `knowledge-service.ts` | Documents, versions, events, freshness, token index, backfill and verification |
| AI Providers | `src/ai/providers/*`, provider APIs/adapters | Provider catalog, routing preview, connection and credential foundations; inference/billing/failover not fully enabled |
| MCP | `mcp-registry-service.ts` | Server/credential/tool metadata, review and preview; execution explicitly disabled |
| Analytics | `analytics-service.ts`, `analytics-snapshot-service.ts` | Aggregates and persisted snapshots; production snapshot table empty at query time |
| Monitoring | `monitoring-service.ts`, `monitoring-incident-service.ts` | Health overview, incident evaluation and incident lifecycle; external probes/telemetry scheduling absent |
| Administration | `admin-service.ts`, audit export | Profile/preferences/notifications and audit surfaces; broader governance incomplete |
| Organization | membership, invitation, bootstrap services | Canonical workspace membership, invitations and role resolution foundations; must reconcile provider identities and route data ownership |
| Security | auth, request guards, rate limit, route policy, action policy/gate | Access/session auth, same-origin JSON, bounded request body, rate limit, RBAC and disabled execution gates |

### Integrations

- GitHub adapter: repository metadata, branches, commits, PRs, workflows, artifacts, default-branch protection metadata, Dependabot and code-scanning alerts, CODEOWNERS.
- Cloudflare adapter: token verification, account health and bounded read-only discovery for Worker/D1 resources.
- Supabase adapter: token verification and project discovery.
- Vercel adapter: token verification and project/team/user discovery.
- Provider credential vault: AES-GCM encryption/decryption and version-aware re-encryption helpers.
- Integration registry explicitly describes connected adapters as read-only; provider mutations remain disabled.
- Upstream credential revocation is not implemented merely by deleting a local encrypted credential.

## 3. Identity and workspace model — critical architecture finding

The current source has moved beyond the older audit's simple Cloudflare-subject-as-owner description.

### GitHub organization Owner sign-in

- GitHub OAuth uses PKCE S256, a one-time hashed state value, HttpOnly/Secure/SameSite=Lax cookies, short-lived session cookies, and encrypted storage of the OAuth access token.
- GitHub identity is verified against `GET /user` and `GET /user/memberships/orgs/XuQ-Official-Organization`.
- The flow requires membership state `active` and role `admin`, which is GitHub's organization-owner/admin membership representation.
- The canonical workspace ID is `xuq-central-command-center`.
- Successful GitHub Owner verification creates/refreshes the canonical workspace owner membership and immutable external-identity mapping.
- GitHub sessions re-check live organization-owner status at least every 60 seconds; loss of owner status revokes the external identity and session.
- GitHub session API identity resolves to the canonical workspace ID and the actor subject `github:<numeric GitHub user ID>`.

### Cloudflare Access sign-in

- Cloudflare Access JWT is verified on `/cloudflare-auth/session`, then exchanged for a 30-minute HttpOnly app session.
- The Cloudflare identity is linked to the canonical workspace only after that workspace exists.
- A first-time Cloudflare Access identity with no existing mapping is provisioned as an `operator` membership; an existing non-active membership is denied.
- Each subsequent session check revalidates the active membership, external identity mapping and workspace status.
- Cloudflare Access therefore acts as a second identity provider, with automatic operator provisioning for eligible Cloudflare Access users. GitHub organization Owners authenticate as workspace Owners.
- The Cloudflare Access edge policy currently requires Cloudflare account membership before Worker requests reach the app. Thus a GitHub organization Owner who is not a Cloudflare account member may be blocked at the edge even though the application has GitHub Owner OAuth. The intended account/organization access policy must be decided and reconciled.

### Tenant data partition and migration state

- Migrations 0027–0031 add organization membership, invitations, external identities, GitHub and Cloudflare sessions, owner-partition provenance and audit actor constraints.
- Migration 0029 creates the legacy partition ledger; it does not itself rewrite application rows.
- `src/operations/shared-workspace-migration-service.ts` contains a dry-run/apply mechanism with expected partition row counts, a fingerprint and guard statement.
- Production currently has 0 organizations and 0 organization memberships, while 17 project rows exist under legacy owner partitions (per the earlier live D1 count query).
- The canonical workspace has therefore not yet been bootstrapped in production at audit time. GitHub Owner OAuth is the source-code bootstrap path; Cloudflare Access session exchange refuses access until the canonical workspace exists.
- The two legacy owner partitions must not be consolidated by guesswork. The migration service expects a precise baseline and explicit owner-reviewed dry-run fingerprint. A successful test fixture does not prove production apply readiness.
- The application route passes the canonical workspace ID as the owner/workspace key after provider authentication. This is the intended shared-workspace partition model; actual production row consolidation is still not complete/verified.

### Identity conclusion

The design now supports dynamic GitHub Organization Owner verification and Cloudflare Access operator identity. It is not yet accepted end-to-end because production organization rows are empty, the first-login bootstrap has not been exercised against the live account, and edge Access policy may exclude GitHub Owners who are not Cloudflare account members. The final access policy must align edge policy and application authorization.

## 4. API and route authorization — updated current-main extraction

Static extraction from current `src/api.ts` found:
- **60 unique literal `path === "/api/..."` checks**.
- **62 `path.match(...)` regex matcher occurrences**.
- Method comparison literals in the API source include GET, POST, DELETE, PATCH and PUT; these counts are source comparisons, not unique method-route pairs.
- The existing `API_ROUTE_AUTHORIZATION_INVENTORY_2026-12-08.md` reports 56 literal paths and 60 matchers from an earlier source snapshot. Its counts are stale and should be regenerated from the exact main SHA before the final prompt is authored.

Global authorization source:
- `src/index.ts` authenticates GitHub session first, otherwise Cloudflare Access app session.
- `authorizeWorkspaceRoute` applies role policy before API dispatch.
- `src/security/workspace-route-policy.ts` gives owners all routes; restricts provider credential changes, MCP mutations, approval decisions, import/restore, GitHub installation and bootstrap/migration apply to owner; reserves selected membership/admin/index/audit operations for administrators; denies viewer mutations except explicitly allowed preview/invitation acceptance; permits operator normal workflows.
- `src/api.ts` still requires method-by-method review for nested IDs, query/body identifiers, export/import, resource relationships, and downstream SQL. A route role decision does not prove row-level tenant authorization.
- Existing tests include workspace-route-policy, tenant-isolation, organization membership, invitation race/SQL, auth, OAuth, Cloudflare sessions, request guards and rate limits.
- The route inventory remains a pattern inventory, not a full route-method-service-SQL authorization proof.
- The older API audit's statement that all requests derive owner directly from Cloudflare Access `sub` is obsolete for current main and must not be copied into future prompts.

### Critical route/tenant acceptance gaps

1. Rebuild the exact route-to-method-to-handler-to-service-to-SQL matrix at current main.
2. Verify every nested resource ID and cross-resource relationship against the canonical workspace ID.
3. Add adversarial two-identity tests for all modules, including pagination, analytics joins, event children, exports/imports and backup restore.
4. Verify role behavior against the actual edge Access policy and both identity providers.
5. Run D1-engine concurrency and rollback tests for invitation acceptance, role changes, session revocation and shared-workspace migration.
6. Verify organization bootstrap and owner removal/revocation behavior in a disposable database before production use.

## 5. Frontend and analytics audit reconciliation

- Current main contains a substantial SPA shell and chart renderers in the source/bundled asset pair. The chart implementation described in PR #91 is a separate branch candidate and is not proven to be in current production.
- Existing PR #91 CI evidence: 458/458 tests, typecheck, browser JS syntax, Worker dry-run build, dependency audit and Gitleaks passed for PR #91's exact source commit. These results do not establish that current main or production Worker version 16 contains those changes.
- Current production D1 has 0 tasks and 0 analytics snapshots, so task-status and historical trend charts cannot show real operational activity from those sources at the audit timestamp.
- Authenticated Android/desktop visual and interaction acceptance, keyboard/screen reader, physical viewport and dark/light theme acceptance remain unperformed.
- Every visible action still requires module-by-module UI-to-API wiring and disabled/inert action review.

## 6. Build, CI and release controls

- CI runs TypeScript typecheck, tests, browser JS syntax and whitespace validation on main push and PRs.
- Production Build Artifact runs `npm ci`, `npm run check`, high-severity npm audit, Worker dry-run, uploads an artifact, and on main push automatically commits/pushes `.generated/*`, `package-lock.json` using `contents: write`.
- Security workflow runs scheduled and push/PR dependency audit and full-history Gitleaks.
- Exact current main SHA has no push workflow run or combined status in the queried GitHub evidence.
- Worker version 16 is live at 100% traffic, but Cloudflare version/deployment metadata did not expose a source commit SHA. Build-to-deployment provenance is not verified.
- No Cron trigger exists; no scheduled Worker handler exists.
- Branch API returned 107 branches; all branch objects reported unprotected. Repository rulesets endpoint returned empty. Classic branch protection details could not be read (403). Treat protection enforcement as not verified and likely absent, not proven configured.
- The workflow's automated push-back to main should be explicitly reviewed for concurrency, generated-artifact drift, lockfile determinism and release provenance.

## 7. Security findings and controls

### Existing controls observed in source/docs

- Cloudflare Access JWT signature/issuer/audience/expiry/not-before verification.
- GitHub OAuth PKCE, state single-use, session hashing, encrypted OAuth token at rest and periodic org-owner revalidation.
- Cloudflare app sessions are random, hashed in D1, short-lived and membership/identity checked.
- Same-origin JSON guard, 1 MiB bounded request body, rate-limit controls and security headers.
- Parameterized D1 statements and owner/workspace-scoped queries across module services.
- AES-GCM provider/MCP credential vault.
- Action policy independently disables staging writes, production writes, external execution and paid AI.
- MCP tool preview returns `execution_allowed: false`; automation/task run paths remain planning/manual-only.
- Append-only event/audit triggers in selected modules.
- GitHub CI includes dependency audit and Gitleaks.

### Open security risks / incomplete evidence

- Cloudflare Access has two overlapping applications/policies; both currently require Cloudflare account membership, neither requires MFA; account-level 2FA enforcement is false.
- Edge policy may block otherwise valid GitHub Organization Owners who are not Cloudflare account members.
- Organization is not yet bootstrapped in production; 0 org/membership rows.
- Full route-to-SQL authorization and adversarial multi-identity tests are incomplete.
- No independent penetration test or external security review is recorded.
- Secret values intentionally were not read; secret binding names alone do not prove correct value, rotation, least privilege or live integration.
- No complete provider-side token revocation, key rotation drill, signed artifact provenance or incident-response drill is evidenced.
- SSRF DNS rebinding and egress pinning remain future work before any external execution is enabled.
- Session/device inventory, retention enforcement and safe account recovery are incomplete.
- MFA/Access policy and disabled account 2FA need owner decision and correction before release.

## 8. Per-module operational acceptance

| Module family | Source/API foundation | Test evidence | Live production evidence | Audit disposition |
|---|---|---|---|---|
| Organization and identity | Membership, invitation, OAuth, Cloudflare sessions, bootstrap and migration services | Dedicated auth/OAuth/membership/invitation tests | Production org/member tables empty; no authenticated owner flow observed | Blocked |
| Projects/resources | CRUD, dependencies, registry and owner partition | Project dependency and tenant tests | 17 projects; full browser flow not observed | Partial |
| GitHub | OAuth owner verification and read-only repository adapter | OAuth, GitHub adapter, installation tests | No successful live application OAuth/integration test | Partial |
| Cloudflare/Supabase/Vercel | Read-only adapters and credential vault | Adapter and vault tests | No disposable-token acceptance; secret values not inspected | Partial |
| Task Engine | Tasks, dependencies, templates, manual runs/events | Task, filter, enhancement, tenant tests | 0 tasks and 0 task runs | Partial |
| AI Workforce | Agent registry, assignments, routing preview | Workforce, tenant tests | 1 agent profile; no autonomous runtime | Partial |
| Central Agent | Profile, context and intake APIs | Central agent tests | 0 central agent profiles/intakes at query time | Partial |
| Orchestrator | Plan lifecycle and simulation | Orchestration tests | No plan data / no execution | Partial |
| AI Offices | Office/member/resource/handoff records | AI Office tests | No live workflow acceptance | Partial |
| Messenger | Conversation/message/read APIs | Messenger tests | 0 conversations | Partial |
| Knowledge | Documents, versions, freshness, token search | Knowledge and search-index tests | 0 documents; index not operationally proven | Partial |
| Automation | Workflow/version/trigger/run planning | Automation tests | 0 workflows; no schedules/Cron | Partial |
| AI Providers | Provider catalog/routing/credential records | Provider and routing tests | Paid inference disabled; no usage/metering evidence | Blocked for live inference |
| MCP | Registry, credentials, tool schema preview | MCP registry tests | 0 servers; external execution disabled | Blocked for execution |
| Analytics | Aggregate APIs, snapshots and chart renderer | Analytics and chart tests (PR #91 candidate) | 0 snapshots; exact production UI chart acceptance absent | Partial |
| Monitoring | Health overview and incident lifecycle | Monitoring tests | 0 incidents; no scheduled probes/telemetry evidence | Partial |
| Administration | Profile/preferences/notifications and role policy | Admin/security tests | Not fully browser-accepted | Partial |
| Security/governance | Auth, route RBAC, approvals, guards, rate limit | Security suites | Access/MFA and full route acceptance gaps | Blocked |
| Backup/recovery | V2 export/validation/preview/restore and receipts | Backup tests | 0 restore receipts; no completed production restore drill | Partial |
| Release/deployment | CI/build/security and Cloudflare Worker | Older exact-PR checks | Version 16 at 100%, source SHA unlinked, exact-main checks absent | Blocked |

## 9. Final audit boundary and readiness decision

### Completed in this audit

- Canonical 224-capability/20-domain scope reconciled.
- Current main tree, source module and test inventory counted.
- Core entry, auth/session, route policy, API entry, project DB scope and domain service files inspected.
- Identity-provider flows and shared-workspace migration design inspected.
- All 31 migration filenames and production migration ledger reconciled.
- Selected production row counts and Cloudflare Access policy/account MFA state queried read-only.
- Current GitHub branches, open PRs, exact-main workflow evidence and selected branch divergence inspected.
- Existing frontend/analytics, API authorization, route inventory, threat model and runtime acceptance documentation reconciled.
- Main-vs-candidate and source-vs-production evidence distinctions recorded.

### Still impossible to mark complete from available access

- Authenticated production browser walkthrough on the owner's Android and desktop.
- Full route-by-route dynamic API/SQL adversarial execution using two live identities.
- Exact Worker v16 source-to-artifact provenance.
- Live OAuth callback and membership revalidation in production.
- Production first-owner bootstrap and shared-workspace migration readiness.
- Live disposable provider connection, credential rotation and upstream revocation tests.
- Full accessibility manual acceptance.
- Restore/rollback/incident-response drills.
- Independent security review.

Browser connector reported that no originating browser context was available in this audit session. No credentials or secrets were requested. These items must remain **BLOCKED / NOT VERIFIED**, not inferred.

### Release decision

**NOT PRODUCTION READY.** This is not a statement that the project has no implementation; it is the result of explicit acceptance gates and observed production data/configuration. The 224-feature matrix remains 163 Partial, 61 Unverified, 0 Verified.

The audit is now sufficiently deep to begin preparing the implementation execution plan and Master Prompt architecture, but the prompt must carry the blocked tests as mandatory gates and must never claim they were completed. It must preserve all owner approval rules: no PR merge, production deployment, production/staging write, production setting/secret change, paid AI enablement or external MCP execution without specific explicit approval.
