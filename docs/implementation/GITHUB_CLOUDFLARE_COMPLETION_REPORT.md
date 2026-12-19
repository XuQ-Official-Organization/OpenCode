# GitHub + Cloudflare Completion Report (Phase 5)

## Workerd D1 import-graph hardening — 2026-12-18

- Static review found D1Ledger importing shared constants from `ledger.mjs`, which statically imports Node `node:sqlite`. This would contaminate the Workerd dependency graph.
- Corrected by extracting schema and shared operation policy into runtime-neutral `packages/remote-coordinator/src/ledger-schema.mjs`. Node SQLite Ledger imports/re-exports the shared constants; D1Ledger imports the neutral module directly.
- Added `test/workerd-import-graph.test.mjs` to guard that D1Ledger's direct shared-schema edge is runtime-neutral and does not import Node built-ins.
- Commit: `ce5f25acd50d4ec9324792dcae400be71175c793`. Latest CI for this commit is pending; no successful result is claimed yet.
- This is static import-graph hardening only. Full transitive Workerd bundle, SDK/runtime compatibility, real D1 binding, Android protocol, and workspace isolation remain unverified. No Cloudflare resource or external provider was provisioned.


## GitHub governance and security settings audit — 2026-12-18 (read-only)

- Repository visibility is **PUBLIC**; default branch is `main`.
- GitHub branch metadata reports `main.protected = false`. Repository rulesets API returned an empty list. Together these verify no visible branch protection/ruleset currently guards `main`.
- CODEOWNERS was not found at repository root or `.github/CODEOWNERS`; the recursive branch tree contains no CODEOWNERS path.
- Repository settings currently allow squash, merge-commit, and rebase merges; auto-merge is disabled; automatic branch deletion on merge is disabled.
- The branch-protection detail endpoint returned 403 `Resource not accessible by integration`; the branch metadata and empty rulesets are the available independent read-only evidence. No attempt was made to change settings.
- CI workflow `.github/workflows/coordinator-tests.yml` uses minimal `contents: read`, checkout with `persist-credentials: false`, SHA-pinned Actions, zero-dependency enforcement, and a dependency-free tracked-file secret scan. The custom scanner is supplemental and is not equivalent to GitHub native secret scanning or push protection.
- **Owner-only actions to defer:** decide intended repository visibility; enable branch protection/ruleset on `main` (PR required, required CI checks, no force push/deletion, admin bypass policy); decide merge strategy; define actual CODEOWNERS identities; verify GitHub native secret scanning, push protection, Dependabot alerts/security updates, and private vulnerability reporting. No identity/team was invented.
- PR #6 remains OPEN / DRAFT / UNMERGED. No settings, branch protection, ruleset, secret, or production resource was modified.


## Workerd SDK release parity — corrected 2026-12-18

- npm currently publishes `@opencode/sdk@2.6.3`; upstream tag `v2.6.4` declares package version 2.6.4, not yet published.
- Follow-up source comparison found the exact `packages/sdk/src/effect/workerd.ts` blob SHA `e6a1f786e50008111ce91bd06eb6be45e2914cc2` is identical in upstream v2.6.3 and v2.6.4. `packages/core/src/workspace/provider.ts` and `packages/sdk/src/internal/workerd.ts` are also identical. The published 2.6.3 SDK therefore already includes the needed Workerd/workspace-provider API.
- A contained SDK 2.6.3 qualification prototype is possible without waiting for a 2.6.4 npm release. Compatibility with the project's v2.6.4 server runtime is still unverified and must be tested. Exact 2.6.4 package parity would require a reviewed monorepo source build.
- No dependency or code was added; no deployment or external provider activation occurred.


## Upstream Workerd SDK source verification — 2026-12-18

- Audited official OpenCode upstream tag `v2.6.4` directly. The SDK package metadata declares `2.6.4`, MIT, and exports `./workerd/effect`. `OpenCodeWorkerd.create` accepts `workspaceProviders` and returns HTTP fetch, WebSocket lifecycle callbacks, and idle-workspace alarm handling.
- Workerd fetch serves OpenCode API/event routes behind password/CORS checks and handles machine-link WebSocket upgrades. This is source-level protocol evidence only; Android app pairing, stream, and reconnect remain unverified.
- Upstream WorkspaceProvider contract requires idempotent resource creation by stable workspace ID, connect, suspend, and destroy; EnvironmentDriver exposes remote process and filesystem operations. The host signer is a privileged capability and remains trusted code.
- Exact upstream source links and G0 package-artifact/SBOM/reproducibility gates are recorded in `EXECUTION_ISOLATION_DESIGN.md`.
- G0 source API review is PARTIAL/VERIFIED at source level; published npm artifact, dependency closure, immutable artifact integrity, SBOM, and reproducible build remain outstanding. No dependency was added and no runtime was built or deployed.


## Workerd qualification update — 2026-12-18

- Official Cloudflare documentation was rechecked. SQLite-backed Durable Objects are available on Workers Free: 100 classes/account, 5 GB total SQLite-backed storage/account, 100,000 DO requests/day, and 13,000 GB-s/day duration allowance. DO-specific CPU allowance is 30 seconds per incoming network event (reset by incoming HTTP/WebSocket messages); this differs from the general Workers Free HTTP Worker limit of 10 ms. The ingress Worker remains subject to the 10 ms Free CPU limit.
- The DO limits page is inconsistent about per-object SQLite storage: summary table says 10 GB/object, FAQ says 1 GB/object on Free. Design conservatively budgets under 1 GB/object pending Cloudflare clarification; 5 GB/account cap is explicit.
- Design consequence: Workerd + SQLite DO is the preferred Cloudflare session/control-plane candidate for qualification, not production-adopted. It does not provide Linux shell execution; isolated remote WorkspaceProviders remain mandatory.
- Required validation: 30-second CPU/network-event behavior, DO hibernation/reconnect, active-WebSocket duration usage, daily request/duration budgets, storage-full behavior, runtime-update recovery, Android HTTP/WebSocket compatibility, and fail-closed remote workspace lifecycle.
- No Cloudflare resource or external provider was provisioned or modified.
- Previous report estimate remains provisional: GitHub ~80%, Cloudflare ~35%, combined ~65%; no percentage increase from documentation/research alone.

## Documentation CI verification — 2026-12-18

- The two documentation commits `022fe3e` and `b72e61b` are on `feat/remote-coordinator`.
- Exact-head push run `50300381258` and PR run `50300389056` both completed SUCCESS on `b72e61b099ee7e4561479be5895e4b96b213e6af`.
- PR #6 remains OPEN / DRAFT / UNMERGED. No merge or deployment was performed.


## Latest superseding checkpoint — 2026-12-18 (read-only audit)

- **Current branch head at audit start:** `72f00734731ce58181030f80ca4f1c22c1ea383a`; branch `feat/remote-coordinator`; PR #6 OPEN / DRAFT / UNMERGED, base `main`.
- **Exact-head CI:** push run `50297696585` and PR run `50297704287` both COMPLETED / SUCCESS on exact head `72f00734731ce58181030f80ca4f1c22c1ea383a`. PR description records 444/444 coordinator tests and native Linux x64 + ARM64 OpenCode v2.6.4 runtime smoke checks. These are CI/runner proofs, not live-host or Android proofs.
- **Cloudflare connector identity:** `elianssotero11@gmail.com`; selected target account is `Auxqent@gmail.com's Account` (ID `70b7e76c34c4b61ce0a861be747ddb43`). Account visibility/read access verified.
- **Cloudflare read-only inventory:** exactly 2 existing Workers (`auxqent-ai-office`, `auxqent-ai-studio`), 2 existing D1 databases (`auxqent-ai-office-preview-db`, `xuq-nexus-db`), 0 zones, 0 tunnels, 0 Durable Object namespaces, and 0 KV namespaces. Existing Workers and D1 databases remain protected and untouched. No Session-1 Cloudflare resources are provisioned.
- **Security/architecture blocker:** `EXECUTION_ISOLATION_DESIGN.md` remains research-only. The same-OS-identity exposure in the official OpenCode daemon's shell/tool execution remains a production blocker. Workerd/embedded SDK + remote WorkspaceProvider is a candidate, not adopted or implemented; Android compatibility and workspace-provider qualification remain unverified.
- **External-host reality:** Render Free remains prepared only and is not a persistent 24/7 host: its free service sleeps after 15 minutes without inbound traffic and local filesystem changes are lost on spin-down/restart/redeploy. No Render account/service was created.
- **Provisional engineering estimate (not a verified acceptance score):** GitHub implementation/readiness ~80%; Cloudflare integration/readiness ~35%; combined ~65%. This is a planning estimate only, not a claim of live integration or production readiness. Recalculate after the weighted checklist is reconciled and each item has evidence.
- **Remaining blockers:** isolated execution/workspace host; qualified persistent compute and independent peer; live D1 writer enrollment and concurrency verification; live Worker ingress and private origin configuration; live GitHub App credentials/installation/webhook; Android pairing/WebSocket/stream/reconnect; GitHub owner governance settings (branch protection, required reviews/checks, secret scanning/push protection, private vulnerability reporting, CODEOWNERS); independent security review; staging and production gates.
- **Approval boundary unchanged:** no merge, staging/production write, Cloudflare resource/database/settings/secret change, Worker deployment, tunnel/DNS activation, external-provider activation, paid service, or production operation was performed or authorized.


## Current superseding checkpoint — 2026-12-18

> This checkpoint supersedes every older test count, branch head, and completion statement below. Sections 1–10 are retained as historical implementation evidence; do not treat their earlier counts or "everything internal implemented" language as current.

- **Repository / PR:** `XuQ-Official-Organization/OpenCode`, branch `feat/remote-coordinator`, current head `b31011f9abba67ab7a50ae1e713b4f73c04f7da3`. PR #6 is **OPEN / DRAFT / UNMERGED**. Sessions 2 and 3 remain paused.
- **Exact-head CI:** push run `50297374413` and PR run `50297382768` both **SUCCESS** on head `b31011f9abba67ab7a50ae1e713b4f73c04f7da3`. Both jobs passed: coordinator suite **444 passed, 0 failed**, native x64 runtime smoke, and native ARM64 runtime smoke.
- **Runtime evidence:** official OpenCode v2.6.4 Linux x64 and ARM64 release archives are checksum-pinned. Native x64 and ARM64 runners download and start the actual upstream `opencode serve --service`, verify unauthenticated 401/authenticated 200, `/api/info`, private service registration, and graceful shutdown. This is native CI evidence, not a persistent external service.
- **Implementation evidence:** peer SQLite writer-authority watermark and checkpoint manifest are transactional; authenticated HTTP authority/manifest endpoints; stale-writer fencing across restarts and processes; checkpoint take/boot recheck D1 writer authority; ingress and Worker streaming/auth contracts; GitHub App broker/webhook code; free-only provider qualification and deployment-plan generation. These are repository/CI and loopback-local proofs, not live integrations.
- **Render:** `render.yaml` and `RENDER_FREE_DEPLOYMENT.md` prepare an unapplied Free web-service blueprint. Render is an origin-only candidate with ephemeral disk, idle spin-down, limited RAM/CPU, and no 24/7 SLA. Cloudflare Worker is the intended public endpoint. No Render account/service has been created.
- **Cloudflare live state (read-only):** target account `70b7e76c34c4b61ce0a861be747ddb43`; connector identity `elianssotero11@gmail.com` is an accepted member with 2FA and broad admin permissions, including Super Administrator, Workers Admin, D1 Admin, and Tunnel Admin. Permission is not authorization: no account/resource changes were made. Inventory remains exactly two protected Workers and two protected D1 databases, with zero Session-1 resources. AI Office preview D1 has 52 tables per D1 Studio and remains protected/untouched.
- **GitHub governance:** the draft branch proposes `SECURITY.md` for pre-production status, private disclosure expectations, credential rules, and release safety; it is not active on `main` unless the PR is approved and merged. Connector cannot read main-branch protection (403); rulesets list is empty; security-and-analysis settings are not exposed. Branch protection, required reviews/checks, secret scanning/push protection, private reporting, and CODEOWNERS owner/team remain UNKNOWN pending owner dashboard verification. No settings were changed.
- **Isolation candidate under research:** upstream v2.6.4 Effect SDK supports injected remote WorkspaceProviders and the Workerd entrypoint can run in a Durable Object. This may allow shell/file execution on isolated remote workspaces, but requires a custom embedded/Workerd host; the official CLI has no provider flag. Session creation may need a host-side workspace assignment shim; Android compatibility is unverified. Provider-driver code itself is trusted host-side control-plane code and holds a signing capability (not the raw seed). Research only; see `docs/implementation/EXECUTION_ISOLATION_DESIGN.md`. **Critical blockers:** persistent qualified compute and independent peer node; real Cloudflare D1 staging and initial writer enrollment; live GitHub App key/installation/webhook; same-UID isolation for OpenCode shell/tool execution (0600 credentials remain readable by same-UID processes); Android pairing/wake/reconnect; staging; independent security review; production approval/deploy/post-deploy checks.
- **Release status: NOT COMPLETE / NOT PRODUCTION READY.** No PR merge, staging write, Cloudflare resource/database/settings/secret write, Worker deployment, Render account/service creation, tunnel/DNS activation, paid service, external-provider activation, or production operation has occurred. Owner-only and external-provider steps remain deferred per the canonical charter.

**Generated:** 2026-12-16 · Branch: `feat/remote-coordinator` @ `ed5509b0` (local `2ce3bf0`) · PR #6 (open/draft/unmerged)
**Evidence level:** L2 local + CI-verified throughout; L3-local for composed stack/ingress/backup/peer transport.
**Nothing deployed, no account created, no secret injected.** Production/staging requires explicit user approval (G3→G6).

## 1. What was already completed before this execution (baseline `e7a9856`)

| Area | Summary | Evidence |
|---|---|---|
| PR #6 authority | Canonical implementation branch for Session 1 remote coordinator; PRs #1–#5 untouched drafts | matrix WS-15, CI success |
| Daemon auth | `OPENCODE_PASSWORD` dedicated injection, Basic readiness probe, fail-closed preflight | CI green (181→) |
| Peer backup | `backupToPeer`/`restoreFromPeer` + `createPeerNodeStore`, identity binding, read-back verify | CI green |
| Worker streaming | Bounded `TransformStream` streaming, crossing-chunk withheld, 413 abort | CI green |
| D1 parity | 10 side-by-side scenarios vs SQLite; 3 divergences fixed | CI green |
| Tests / CI | 181 tests pass; both `test` runs success; secret scan clean; zero deps | CI green |
| Cloudflare inventory | Exactly 2 protected Workers + 2 protected D1s (read-only), zero Session-1 resources | API-verified |

## 2. What was newly implemented in this execution

| # | Module | Tests | Evidence level | Gate |
|---|---|---|---|---|
| A | `src/checkpoint.mjs` — fail-closed boot/take (keep-local / restore-verified / quarantine-corrupt / partial-refuses) | 11 | L2 local | none (local module) |
| B | `src/adapters/peer-node-server.mjs` — loopback-only peer /objects receiver + `createHttpPeerTransport` | 13 (loopback HTTP) | L3-local transport | G3 to run on qualified node |
| C | `bin/remote-coordinator.mjs` — `peer-node` subcommand; `serve` auto-checkpoint (SIGINT/SIGTERM + interval, serialized, 10s-bound, never-throws, all-or-nothing flag group pre-spawn) | included in B | L2/L3-local | none |
| D | `render.yaml` serve checkpoint flags @300s interval; CI path filters cover `render.yaml` | — | L2 code | G3 to apply |
| E | `src/adapters/github-webhook.mjs` — HMAC-SHA256 verify-before-parse, 1MiB bound, delivery replay dedup (recorded only post-handler-success), ping | 11 | L2 + loopback HTTP | G3 to register |
| F | `src/adapters/github-webhook-router.mjs` — webhook→ledger: branch pushes + same-repo PR-opens only, idempotent task per delivery | 8 | L2 (real Ledger) | G3 to register |
| G | `src/adapters/github-app-broker.mjs` — discovery reads `listInstallations`/`getInstallation`/`listInstallationRepositories` + PR/commit inspection `getPullRequest`/`listPullRequests`/`getCommit`: pre-network validation, safe owner/repo segments, capped projections (no PR body/commit message body), bounded reads, redacted errors | 18 | L2 (injected fetch doubles) | G3 for live App key/API |

**Total suite: 371 tests, 371 pass, 0 fail** (local Node v24, `node:sqlite`); both CI `test` runs completed/success on every head; secret scan clean (78 tracked files); `git diff --check` clean.

## 3. Exact GitHub commit and PR status

- **PR #6:** open, draft, unmerged; head `ed5509b0df8beb57f3dd350c2a4e38210bbeb724` (local `2ce3bf0`) on `feat/remote-coordinator`; base `cd26849907670521ec74a25874d1d40e0fd9cfe9`; PRs #1–#5 open/draft/untouched. Not merged.
- **CI (`test`):** completed/success on heads `8bf43e6`, `61049e2`, `351d70e`, `da7f310`, `82b4195`, `ea8ff57`, `ed5509b0` (2 runs each). Local `npm test` 371/371 per head.
- **Local tree == remote tree** after every publish (verified `HEAD^{tree}` vs `FETCH_HEAD^{tree}`).
- **Working tree clean** at every publish point.

## 4. Cloudflare resources inspected (read-only, no writes)

| Resource | Count | Names | Status |
|---|---|---|---|
| Account | 1 | `70b7e76c34c4b61ce0a861be747ddb43` ("Auxqent@gmail.com's Account", login `elianssotero11@gmail.com`) | Membership verified, read-only |
| Workers | 2 | `auxqent-ai-office`, `auxqent-ai-studio` | Protected — untouched |
| D1 databases | 2 | `auxqent-ai-office-preview-db`, `xuq-nexus-db` | Protected — untouched |
| Zones / tunnels / KV / DO | 0 | — | No Session-1 resources exist |

**Ingress/tunnel/D1 for Session 1 must be created at G3 with explicit approval** (the account has none yet).

## 5. Database and migration status

- `SCHEMA_STATEMENTS` (canonical, in `src/ledger.mjs`) + `migrations/d1/0001_init.sql` regenerated from it — never hand-edited.
- `D1Ledger` parity vs SQLite `Ledger` across 10 scenarios (identical returns/task rows/audit trails).
- FK-equivalent `EXISTS` guard on `incrementEpoch`; atomic `batch()` with `changes()`-guarded audits; fail-closed CAS/approval/lease semantics.
- Real-D1 L3 verification pending G3 staging (primary sessions, batch atomicity on real D1).

## 6. Security results

- Secret redaction: cycle-free `src/redact.mjs` (Bearer/Basic/JWT/SigV4/key=value/URL-userinfo/AWS-key-id/private-key shapes), wired into adapter errors + retained causes + supervisor surfaces + CLI `out()` on success AND failure; CLI scanner clean (77 files).
- GitHub token handling: App-scoped, short-lived JWT (expiry 1–600s integer, finite now, positive-int appId, fail-closed), atomic approval consume-before-exchange, server-derived permissions (caller may only narrow), self-approval denied, replay denied.
- Webhook: HMAC-SHA256 constant-time verify before JSON parsing, 1MiB bounded reads (declared-length + counting drain), replay dedup recorded only post-handler-success (redelivery retries failures), stable reason codes only.
- Worker: Bearer/Basic constant-time auth, 1MiB cap + true bounded streaming on both ingresses, `/livez` liveness-only, `/healthz` probes upstream, ALLOWED_HOSTS policy, EDGE_RATE_LIMITER binding plan (caller-supplied namespaceId, no hardcoded defaults).
- Tunnel: targets ingress `:8080`, refuses daemon `:4096` (auth-bypass guard); loopback-only binds everywhere.
- Peer: constant-time Bearer auth, key-traversal refusal, bounded atomic PUT temp+rename, ciphertext-only storage.

## 7. Documentation updated

- `RENDER_FREE_DEPLOYMENT.md` — boot sequence, first-deploy bootstrap step, accepted limits, rollback, gates.
- `OPERATIONS_RUNBOOK.md` — §2 checkpoint section, peer receiver command, webhook section.
- `IMPLEMENTATION_GAP_MATRIX.md` — all WS rows current, counts 371, WS-10/WS-04 updated.
- `NO_R2_STORAGE_AND_BACKUP.md` — concrete peer receiver added; R2 still excluded.
- `CLOUDFLARE_READINESS.md` — NEW: per-resource readiness spec (exact resource, config, permissions, expected result, rollback, security impact) for D1 `oc-ledger-staging`, Worker `opencode-ingress-staging`, vars/secrets, D1 binding `DB`, (optional/disabled) R2 `BACKUPS`, `EDGE_RATE_LIMITER` ratelimit binding + zone ruleset, cloudflared tunnel + DNS CNAME, OpenTunnel relay, observability; all writes G3/G6-gated, target-account pinned, protected names refused.
- `coordinator-tests.yml` — CI hardened: syntax-check loop extended to `test/*.mjs` + `test/helpers/*.mjs`; named migration-validation step runs `test/migration.test.mjs`.
- `GITHUB_CLOUDFLARE_COMPLETION_REPORT.md` — this report.

## 8. Remaining approval-gated operations (all G3–G6)

| # | Action | Why gated | Impact if not done |
|---|---|---|---|
| 1 | Create Session-1 D1 DB (`oc-ledger-staging`) on target account | Cloudflare settings/DB write | No real-D1 ledger; SQLite only |
| 2 | Bind D1 + (optional) R2 + ratelimits in wrangler.toml & deploy Worker | Cloudflare settings/secrets + protected-resource rule | Worker stays unapplied |
| 3 | Inject GitHub App private key into secret store | Privileged GitHub App credentials | No real App token exchange (JWT code L2 only) |
| 4 | Register webhook on the real GitHub App | External service write / approval | No live event ingestion |
| 5 | Provision qualified G2 Linux node + pinned OpenCode 2.5.1 daemon | Compute provisioning / live traffic | No real 24/7 server runtime |
| 6 | Create tunnel + DNS route + public endpoint decision (A/B/C) | DNS/tunnel/public-endpoint activation | No remote ingress |
| 7 | Android device + app build (AN-01) | External verification | No Android validation |
| 8 | External compute sign-up (user's own action) | Account creation on user's behalf | No Session-3 hosting applied |

**Production deployment (merge PR #6 / deploy) requires explicit user approval — not authorized here.**

## 9. External integrations now the only remaining engineering phase

Everything internal is implemented, unit/integration-tested, and CI-verified. The only items left require external services and/or explicit user approval:

- Real D1 database + Worker deployment on `70b7e76c34c4b61ce0a861be747ddb43`
- GitHub App private key → secret store → real installation-token exchange
- Webhook registration on the user's GitHub App
- Qualified G2 node running the pinned OpenCode Linux daemon (Android ARM64 binary is unsuitable as server)
- Tunnel + stable hostname + public endpoint decision (Render Free blueprint `render.yaml` is prepared-and-unapplied; user performs sign-up themselves)
- Android device + official app build validation

No provider should be assumed best; research all suitable providers (ordinary free sign-up, no card, no billing) before external integration per the master prompt §8.

## 10. Evidence-backed completion checklist

| Item | Status | Evidence |
|---|---|---|
| Repository-side requirements implemented | ✅ (up to gated live calls) | 371 tests pass; matrix WS-3 |
| Cloudflare-side code/config implemented | ✅ (prepared, unapplied) | Worker source + wrangler.toml + consistency guards |
| No internal task silently omitted | ✅ | 30-workstream matrix all addressed |
| Migrations prepared & validated | ✅ L2 | D1 parity vs SQLite; migration test |
| Security controls implemented | ✅ L2 | redaction, authz, fail-closed, replay dedup |
| Automated tests pass | ✅ | 371/371 local; CI success on all heads |
| CI checks successful | ✅ | PR #6 both runs success per head |
| Documentation reflects implementation | ✅ | runbook/matrix/blueprint/report updated |
| Deployment & rollback artifacts prepared | ✅ L2 | `buildDeploymentPlan` (gated, pure generator) |
| Cross-platform compatibility verified | N/A | no real nodes yet (G2) |
| External dependencies isolated | ✅ | R2 excluded; Render blueprint unapplied; App key not injected |
| Approval-gated operations identified | ✅ | table in §8 above |
| Matrix contains evidence for every claim | ✅ | L2/L3-local ceiling stated; no L4/L5/L6 claimed |

## 11. Limitations (no genuine production-complete claim)

- No real daemon launch (G2 node required; Android binary unsuitable).
- No real D1/Worker deployment, no live tunnel/DNS, no public endpoint.
- No GitHub App key ever seen/injected; no live token exchange; no webhook registered.
- No Android device validation (AN-01).
- Render Free blueprint `render.yaml` is **unapplied** — user must sign up themselves and confirm no card is demanded before any provisioning.
- Evidence ceiling remains L2 local + L3-local + CI; no V4 (staging) or V5 (production) verification has occurred.

**Do not merge PR #6 or deploy production without explicit user approval.**

## 7. Verification addendum — 2026-12-17

- Current tested code head: `5a91e4a1d1ffee2a75e18f0d9d56f686dba49319`. Workflow run `49862011414` completed SUCCESS; syntax, zero-dependency, secret scan, D1 migration validation, and complete coordinator test step passed. A prior PR-only run on `efbcb439` exposed a nondeterministic test certificate DER integer encoding issue; the fixture was corrected and the subsequent complete workflow is green.
- Cloudflare read-only inventory reverified: authenticated connector profile `elianssotero11@gmail.com`, selected account record "Auxqent@gmail.com's Account"; two protected Workers and two protected D1 databases only; no Session-1 resources. No Cloudflare writes or deployments performed.
- Important remaining blocker: federation still uses synchronous ledger expectations while the Cloudflare D1 adapter is asynchronous; provider ID vs enrolled worker ID mapping also needs correction. Automated failover/checkpoint recovery is not production-safe until proof-gated durability and restore verification are enforced.
- This addendum supersedes the report's older baseline timestamps/counts where they conflict; see the canonical execution log for latest evidence. No merge, staging write, production write, or deployment.

## 12. Verification addendum — 2026-12-18 (transitive Workerd import audit)

- Exact branch head: `d18b8ba44d88a64951778a955f2192e1b6241c95`.
- Push workflow `50302190246` and PR workflow `50302197304` both completed SUCCESS on the exact head.
- Push test job `155158763727`: **445 passed, 0 failed**. Both workflows also passed the ARM64 OpenCode v2.6.4 runtime smoke. The push workflow additionally passed its x64 runtime smoke.
- The new recursive static import-graph test validates the D1 Ledger's transitive source dependency closure, rejects Node built-ins / Node SQLite inclusion, and requires the runtime-neutral schema module. This strengthens static Workerd compatibility evidence only; it does not establish an actual Workerd bundle, deployed Durable Object, or live D1 integration.
- PR #6 remains open, draft, and unmerged. No Cloudflare resource/database/settings/secret writes, staging writes, Worker deployment, external-provider activation, or production operation occurred.
- **Progress metric policy:** completion percentage means fully verified completion only. Planned, drafted, implemented-but-untested, CI-pending, assumed, owner-dependent, staging-pending, and production-pending items remain incomplete. The 445-test CI result does not close G0–G6, real D1, Android, provider, security-review, or release gates and therefore does not by itself justify an overall percentage increase.


## 13. Import-audit parser coverage correction — 2026-12-18

A code review found that the first version of `workerd-import-graph.test.mjs` rejected computed dynamic imports but omitted plain-string dynamic import targets from traversal. It also matched bare built-ins but not all builtin subpaths. The test now explicitly traverses literal dynamic imports, fails closed on non-literal forms, recognizes builtin subpaths, and includes two parser regression tests. Its canonical path is `packages/remote-coordinator/test/workerd-import-graph.test.mjs`.

The earlier 445/445 CI result on `d18b8ba` and documentation head `a9b6ad8` proves only the original static import/export traversal. The corrected coverage must be reported as verified only if CI passes on the new code head. No Workerd bundle/runtime, real D1, staging, or deployment claim is implied.

## 14. Verification addendum — 2026-12-18 (corrected import audit + live account inventory)

- Exact code head: `8cc9a84238fa95b0c653c7b9f50cd3e50c8af6ae`. Push run `50302909350` and PR run `50302919370` both SUCCESS; each test job reports **447 passed, 0 failed** and each ARM64 runtime smoke passed.
- The corrected source import-graph test now follows literal dynamic imports, rejects unsupported computed/non-literal imports, and recognizes Node built-in subpaths. This is static dependency closure evidence only—not a Workerd bundle, DO runtime, D1 binding, or Android app verification.
- Read-only Cloudflare inventory rechecked: target Auxqent account still has only the two existing Workers (`auxqent-ai-office`, `auxqent-ai-studio`) and two existing D1 databases (`auxqent-ai-office-preview-db`, `xuq-nexus-db`); Tunnel count 0; Zone count 0. No Session-1 Worker, D1 database, tunnel, or zone has been created. No Cloudflare writes or settings/secrets changes were made.
- Cloudflare connector identity remains `elianssotero11@gmail.com`; this is member access and was not switched.
- PR #6 remains OPEN / DRAFT / UNMERGED. No staging write, merge, production deploy, external-provider activation, or paid service.
- **Verified-release percentage:** 0% of the end-to-end production release is fully verified. Repository tests and CI are verified, but the full acceptance scope remains blocked by real Workerd/Durable Object runtime, real D1, isolated external workspace providers, Android pairing/reconnect, staging/security review, owner approval, production deployment, and post-deployment verification. This percentage intentionally does not count partial implementation or local-only evidence as completed release scope.

## 15. Cloudflare Sandbox / Containers candidate — evaluated, excluded from $0 path

Cloudflare Sandboxes 1.0 is a technically relevant isolated Linux workspace candidate, with separate VM isolation between sandboxes. Processes within one sandbox share files, processes, and localhost networking, so one sandbox per workspace would be required for isolation.

It is not eligible for the current required release path: Cloudflare marks Sandboxes as Workers Paid-only; Containers have no CPU/memory/disk allowance on Workers Free. Workers Paid starts at $5/month and includes 375 vCPU-minutes, 25 GiB-hours memory, and 200 GB-hours disk monthly, with overage charges. A continuously running 30-day `lite` container (1/16 vCPU, 256 MiB, 2 GB) would use about 2,700 vCPU-minutes, 180 GiB-hours, and 1,440 GB-hours before network egress or other billing. Snapshot beta pricing is free, but does not remove the paid container requirement.

**Decision:** disqualify Cloudflare Sandboxes/Containers from the mandatory no-paid/no-card architecture. No paid plan was activated, no SDK dependency added, and no Container/DO created. Do not treat this candidate as satisfying the remote workspace requirement. The no-card external compute-provider qualification remains open.

References:
- https://developers.cloudflare.com/sandbox/
- https://developers.cloudflare.com/sandbox/concepts/security/
- https://developers.cloudflare.com/containers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/pricing/

## 16. D1 consistency / atomicity documentation review — 2026-12-18

Cloudflare's official D1 documentation confirms that batch() executes statements in order in a single SQLite transaction and rolls back all batch changes if any statement fails or the commit fails. D1 foreign-key enforcement is on by default for every query/transaction. It also confirms that, without Sessions API, queries continue to run on the primary database.

The current native D1 binding adapter uses direct prepare() / batch() and does not enable read replication or create D1 sessions. This preserves primary-only query routing for the present topology. If Sessions API or read replication is introduced later, fencing/authority reads must use withSession("first-primary") and preserve sequential consistency; never use unconstrained replica reads for fencing decisions.

**Open qualification item:** D1Ledger uses SQLite changes() within ordered batches to conditionally create audit records after guarded CAS updates. Official docs establish ordered transactional batches and SQLite compatibility but the reviewed docs do not explicitly guarantee the precise changes() behavior relied on by the implementation. The local SQLite double cannot close this gap. Verify it against a disposable, approved staging D1 database with CAS success/rejection, same-timestamp replay, rollback, and audit parity cases. Do not run these writes against either protected existing database. G3 remains open.

Official references:
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/d1/sql-api/sql-statements/
- https://developers.cloudflare.com/d1/sql-api/foreign-keys/
- https://developers.cloudflare.com/d1/worker-api/return-object/
- https://developers.cloudflare.com/d1/best-practices/read-replication/

## 17. Latest exact-head CI confirmation — 2026-12-18

- Exact branch / PR #6 head: `b6a96b3126f3ae1fb1d700af4100ff69b2a7024e`.
- Push workflow `50304345125`: SUCCESS. PR workflow `50304348801`: SUCCESS.
- Both workflows: test job **447 passed / 0 failed**; ARM64 OpenCode v2.6.4 runtime smoke SUCCESS.
- The commit contains documentation-only D1 qualification clarifications; the code under test is the same previously verified source tree. CI was nevertheless rerun and passed on this exact commit.
- PR #6 remains OPEN / DRAFT / UNMERGED.
- Strict percentage rule: end-to-end production release is **0% fully verified** until all release gates (real Workerd/DO, D1, isolated remote compute, Android, staging, security review, owner approval, production and post-deployment checks) pass. CI success is real repository evidence, not production completion.

## 18. Workerd SDK entrypoint and dependency-tree qualification — 2026-12-18

The v2.6.3 and v2.6.4 source audit shows that Promise entrypoint `@opencode/sdk/workerd` does not expose `workspaceProviders`. The Effect Workerd entrypoint `@opencode/sdk/workerd/effect` does, forwarding it to `EffectSdk.createWithHost`; this is the required API for the intended remote WorkspaceProvider integration.

The published `@opencode/sdk@2.6.3` is MIT-licensed and lists seven runtime dependencies (six `@opencode/*` packages plus `effect`). The v2.6.4 source manifest has the same runtime dependency shape. Upstream package verification builds a packed consumer Worker using `nodejs_compat` and Miniflare, so source-only import-graph checks do not qualify the packed artifact or runtime.

**Decision:** no SDK package or dependency was added to the zero-dependency coordinator. G0 remains PARTIAL pending exact tarball integrity, pinned dependency tree, license/advisory review, transitive closure, SBOM, reproducibility, bundle-size, nodejs_compat, and actual Workerd/DO runtime tests. If accepted later, isolate it in a separate host package rather than silently relaxing the coordinator's dependency gate.

Sources:
- https://www.npmjs.com/package/@opencode/sdk
- https://www.npmjs.com/package/@opencode/sdk?activeTab=dependencies
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/effect/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/script/verify-package.ts

## 19. Published Workerd SDK artifact integrity/provenance — 2026-12-18

For `@opencode/sdk@2.6.3`, npm registry metadata reports MIT license, 77 files, 97,597-byte unpacked size, and tarball integrity `sha512-g8hh2DDm5qoJfligg8erYaUBdYXPXebOYbX8Ywf1h743M/x5Oig6MwnjR0nI0jB2UQhC6JR42V/GSVJAeeiZfw==`. The SLSA provenance attestation subject digest was decoded and matched exactly against npm `dist.integrity`.

Provenance identifies source commit `8ab0a0bf705d6f956fe0c81061e9b3a2279f19f4` on upstream `dev`, workflow `.github/workflows/release.yml`, GitHub-hosted Actions runner, invocation run `50134825669`. Upstream tag `v2.6.3` (`af61279cc079a90a911258eea4d20790a4ad2ac7`) is one release commit after that source commit; the Effect Workerd source blob is unchanged. npm metadata also carries a Sigstore signature and SLSA provenance.

Published runtime dependency versions: `@opencode/client@2.6.3`, `@opencode/core@2.6.3`, `@opencode/plugin@2.6.3`, `@opencode/schema@2.6.3`, `@opencode/server@2.6.3`, `@opencode/util@2.6.3`, `effect@4.1.0`. Export `./workerd/effect` resolves to `dist/effect/workerd.js`.

This verifies registry integrity metadata and digest agreement with the SLSA subject; it does **not** mean the Sigstore bundle was independently cryptographically validated or that the build was reproduced. Transitive dependency closure, advisories/licenses, SBOM, Workerd bundle, nodejs_compat, and v2.6.4 runtime compatibility remain open. No dependency was installed or added.

## 20. Upstream SDK/runtime advisory screening — 2026-12-18

Screened public OpenCode advisories and exact dependency versions. The V2 advisory GHSA-6rrh-crf8-pfvx affects `@opencode/cli >=2.0.0 <2.2.6` and is patched in 2.2.6; pinned runtime v2.6.4 is above the patched version. Other reviewed advisories (GHSA-632h-h47v-g4x4, GHSA-c83v-7274-4vgp, GHSA-vxw4-wv6m-9hhh) apply to legacy v1 package/version ranges, not the V2 package versions being evaluated.

The SDK dependency manifest uses `cross-spawn@7.1.2` via `@opencode/util@2.6.3` (the public issue concerned older vulnerable 7.0.6, fixed in 7.1.1) and pins `@effect/platform-node-shared@4.1.0` in `@opencode/core@2.6.3` (the documented multiple-Effect runtime resolution fix). All seven direct dependency package metadata records show MIT license, signature, and provenance metadata. However, core alone has 38 direct dependencies and util has 12; full transitive audit is not complete.

No reviewed advisory version range directly disqualifies v2.6.4 / SDK 2.6.3, but the dependency tree is **not** security-cleared. Full transitive audit, Effect singleton packed-install verification, and actual Workerd bundle/runtime remain open. No SDK package was installed or added.

## 21. Workerd control-plane / remote compute separation — 2026-12-18

Upstream v2.6.4 ServerWorkerd explicitly disables local execution-plane features and uses a typed no-execution-plane process spawner for bare locations. It uses DO SQLite, zero keep-warm, and DO alarms for idle suspension. A Durable Object therefore hosts the session/control plane and WebSocket/API coordination; it is **not** the Linux shell/process/filesystem compute provider.

The Effect Workerd SDK accepts WorkspaceDriver providers; its adapter restricts host identity to public-key/sign operations and refuses seed access. Upstream Bun tests exercise Effect Workerd with an in-memory WorkspaceDriver, while the packed Miniflare/Wrangler package verifier exercises the Promise Workerd path. A packed Effect Workerd + WorkspaceProvider Miniflare test is still required.

Next qualification: isolated Workerd host test package (dependency-scoped, leaving coordinator zero-dependency), deterministic provider, Miniflare/Workerd + nodejs_compat, DO auth/API, workspace create/provision/connect, filesystem and spawn semantics, alarm suspension, and WebSocket lifecycle. Then integrate a real remote compute provider. No dependency or Cloudflare resource was added.


## 22. Pinned upstream Workerd qualification workflow prepared — 2026-12-18

- Added \`.github/workflows/workerd-sdk-qualification.yml\` at commit \`378e58fb81b0700ca6604c9af87df50c5abdeb87\`.
- The workflow pins upstream OpenCode v2.6.4 release commit \`a448ad5c1c124f63b3395a2099a9f19269282247\`, verifies the SHA, installs from upstream's frozen Bun lockfile, runs upstream Effect Workerd + WorkspaceDriver tests, then runs upstream packed SDK consumer verification using Wrangler/Miniflare and \`nodejs_compat\`.
- Coordinator dependency policy remains unchanged: zero dependencies; SDK dependencies are not added to this repository.
- GitHub reports the workflow as active, but no push or pull_request run was returned for this commit at verification time. Status is **PREPARED / NOT YET VERIFIED**.
- Coverage distinction: Effect Workerd + WorkspaceDriver is tested from upstream source under Bun; upstream packed consumer verification currently exercises the Promise Workerd path. Packed Effect Workerd + WorkspaceProvider runtime coverage remains open.
- Upstream v2.6.4 tag is an immutable GitHub release at the exact commit above. npm latest remains SDK 2.6.3 at this checkpoint; no npm SDK 2.6.4 artifact is claimed.
- No Cloudflare Worker/DO/D1 resource, settings, secret, route, DNS, staging write, paid service, external provider, merge, or deployment was changed or activated.


## 23. Workerd qualification workflow correction and rerun — 2026-12-18

- The standalone workflow file \`.github/workflows/workerd-sdk-qualification.yml\` has been removed to avoid a duplicate workflow. The qualification job is integrated into the existing \`.github/workflows/coordinator-tests.yml\`.
- First attempt failed as expected evidence: direct \`bun test packages/sdk/test/workerd.test.ts\` is rejected by upstream Bun test config (\`do-not-run-tests-from-root\`). This was a harness invocation error, not an SDK test failure.
- Corrected to upstream's official monorepo commands: \`bun turbo test --filter=@opencode/sdk\` and \`bun turbo verify:package --filter=@opencode/sdk\`.
- Corrected workflow commit: \`2175e192112d2d11d43c0f2be595baf11f7f77ae\`. Push run \`50308173170\` was in progress at the time of this note; PR run \`50308179436\` was pending. The qualification job had reached upstream SDK test execution after a successful pinned checkout and frozen dependency installation; final verdict not yet available.
- Do not count the qualification workstream complete until both push and PR runs pass, including the packed SDK/Miniflare verification step. The job is not yet evidence of packed Effect Workerd + WorkspaceProvider coverage.
- No Cloudflare writes, staging, paid services, external providers, merge or deployment.


## 24. Workerd SDK qualification — verified on push and PR — 2026-12-18

- Exact head \`8781736f4cac36ccc5ec2823aa74cd8bfd33c71f\`: push run \`50308382055\` SUCCESS; PR run \`50308386953\` SUCCESS.
- Both runs completed the exact upstream OpenCode v2.6.4 source checkout (\`a448ad5c1c124f63b3395a2099a9f19269282247\`), frozen Bun install, Effect Workerd + WorkspaceDriver contract tests, and packed SDK consumer / Miniflare Wrangler dry-run.
- Each upstream SDK-filtered test execution reported 21 passed / 0 failed (7 files) plus 40 passed / 0 failed (6 files). Packed consumer verification ended with \`packed SDK consumer OK\`; Wrangler 4.110.0 dry-run resolved the OpenCode Durable Object binding and did not deploy.
- Coordinator CI: 447/447 passed; zero-dependency gate and tracked-file secret scan passed; ARM64 runtime smoke passed. Same results on push and PR.
- Non-fatal package-verification warnings: \`@opentui/core\` declares Node >=26.4.0 while verifier ran on Node 24; npm also reported deprecated \`glob\` and \`node-domexception\`. Track these in transitive compatibility/security review.
- Coverage limitation: Effect Workerd tests are upstream source tests with fixtures; packed consumer verifier is Promise Workerd, not packed Effect Workerd + WorkspaceProvider. No live Cloudflare DO/D1, external Linux compute, process isolation, or Android end-to-end has been tested.
- PR #6 remains OPEN / DRAFT / UNMERGED. No production/staging writes or deployment.
- Verified-only progress remains **5.7% (2/35)**. This supporting qualification does not close a complete top-level checklist workstream.


## 24. Upstream Workerd qualification passed — 2026-12-18

- Exact branch/PR head: \`cfc28176fa973a80f9fff6452819986e00ebb101\`.
- Push run \`50310064856\`: SUCCESS; PR run \`50310073469\`: SUCCESS.
- Each run's upstream SDK test output: 21 pass / 0 fail and 40 pass / 0 fail; packed consumer reported \`packed SDK consumer OK\`.
- Wrangler 4.110.0 packed consumer Miniflare/Workerd dry-run passed; 20,922.37 KiB upload bundle (4,660.08 KiB gzip); SQLite Durable Object binding recognized. Dry-run only, no deploy.
- Coordinator test job and ARM64 runtime smoke job passed on both events.
- This validates upstream Effect Workerd + WorkspaceDriver source contract tests and the upstream packed Promise Workerd consumer path. It does not validate a packed Effect Workerd + WorkspaceProvider consumer or actual remote Linux compute.
- Strict whole-project verified-only progress remains **5.7% (2/35)**; this subtask is not a complete top-level workstream.
- PR #6 remains OPEN / DRAFT / UNMERGED. No Cloudflare writes, staging, secrets, production changes, paid services, or external providers.
