# Execution Isolation Design — OpenCode v2.6.4

**Status:** research candidate only. Not adopted, not implemented, and not deployed.
**Purpose:** resolve the verified same-OS-identity exposure between the OpenCode server, its managed-service credential, and shell/tool execution without disabling the shell tool.

## 1. Verified problem

The official OpenCode v2.6.4 source establishes these facts:

- The managed-service registration record includes the server Basic-auth password and is written with owner-only mode 0600.
- The local shell execution path starts child processes under the server's OS identity by default; it does not assign a separate UID in that local spawn path.
- The env-secret plugin can add project/global secrets to the shell invocation environment.

Consequently, a shell command running under the daemon's UID can access same-UID files, including the managed-service registration record. Mode 0600 prevents access by other OS users, not by child processes with the same UID. This is a production security blocker.

Pinned upstream source:
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/cli/src/services/service-registration.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/shell.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/tool/plugin/env-secret.ts

## 2. Candidate: embedded OpenCode host with remote workspace execution

OpenCode v2.6.4 has a first-party workspace execution abstraction in its SDK:

- The Effect SDK's OpenCode.create options include workspaceProviders.
- A WorkspaceDriver provider implements create, connect, suspendForIdle, and destroy.
- A connected workspace supplies an EnvironmentDriver whose process and file operations run in the remote target environment.
- Workspace providers receive a restricted host-identity capability (public key + signing operation); the raw private seed is not exposed to the provider.
- The SDK's Workerd entrypoint also accepts workspaceProviders and is designed to run inside a Cloudflare Durable Object, with Durable Object storage and WebSocket hibernation lifecycle.

Relevant upstream v2.6.4 source:
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/effect/opencode.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/internal/host.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/effect/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/provider.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/driver.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/environment/driver.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/environment/index.ts

### Important limitation

The ordinary official CLI command (opencode serve --service) does not expose a CLI flag or environment variable to inject a custom WorkspaceProvider. Its default workspace provider registry is empty. Therefore this is **not** a configuration-only fix. It requires a custom embedded host/runtime that wires the provider registry, or a separately built Workerd host. Do not claim the current official CLI binary is isolated.

The SDK's Promise facade does not expose workspaceProviders in its public CreateOptions; the Effect SDK does. The npm registry currently lists SDK 2.6.3 while upstream source tag v2.6.4 declares 2.6.4. The required Workerd Effect entrypoint and WorkspaceProvider files were later confirmed byte-identical across those tags, so 2.6.3 is suitable for a contained API prototype. Runtime compatibility and the published dependency graph still require verification before adoption.

### Provider-driver trust boundary

The upstream WorkspaceProvider driver itself runs inside the OpenCode host and receives an Identity.Signer capability with publicKey and sign operations. The raw private seed is withheld, but the sign function is still a privileged signing oracle. Treat provider-driver code as trusted control-plane code: pin/review it, do not dynamically load untrusted drivers, scope and domain-separate signed handshake payloads, and ensure the remote workspace receives only the minimum handshake material—not a callable host signer. Adversarial tests must prove the remote workspace cannot call host signing operations or obtain unrelated identity material.

Source:
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/machine/identity.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/driver.ts

### 2.1 Exact upstream SDK API audit — verified against tag v2.6.4 (2026-12-18)

The upstream GitHub source at tag `v2.6.4` was inspected directly:

- `packages/sdk/package.json` declares version `2.6.4` and exports both `./workerd` and `./workerd/effect`; package license is MIT.
- `packages/sdk/src/effect/workerd.ts` exports `OpenCodeWorkerd.create`. Its `CreateOptions` explicitly accepts `workspaceProviders`, plugins, instances, and Workerd profile options. Its returned interface exposes the OpenCode SDK plus `fetch(request)`, WebSocket message/close/error handlers, and an `alarm` effect for suspending idle workspaces.
- The Workerd fetch handler serves `/api/*` and `/api/event` behind the configured password and cross-site/CORS checks, and handles machine-link WebSocket upgrades. This is strong source-level compatibility evidence for the standard HTTP/event/WebSocket protocol, but it is not proof that the official Android app pairs and reconnects correctly; G4 remains mandatory.
- `packages/core/src/workspace/provider.ts` defines the provider contract: idempotent create by stable `workspaceID`, connect, suspendForIdle, and destroy. Its contract explicitly requires adopting an existing resource after crashes/races rather than duplicating it.
- `packages/core/src/environment/driver.ts` defines remote process spawning and filesystem primitives (read/write/stat/list/remove/move/mkdir/append), allowing the shell and file operations to run in a remote target environment.
- `packages/core/src/workspace/driver.ts` adapts drivers to providers and intentionally withholds the raw identity seed. It still exposes a signing capability; the signer remains trusted host-side code and must never be forwarded to an untrusted workspace.
- `packages/sdk/src/internal/workerd.ts` confirms the Workerd profile wraps `ServerWorkerd` routes and handler, and the SDK's Workerd entrypoint is not simply the ordinary CLI `opencode serve --service` process.

Pinned upstream files:
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/package.json
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/effect/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/effect/opencode.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/provider.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/driver.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/environment/driver.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/internal/workerd.ts

**G0 status:** npm currently publishes `@opencode/sdk@2.6.3`; upstream tag `v2.6.4` declares package version `2.6.4`, which is not yet listed as a published npm release. Important correction: the required Workerd API is already present in the published `2.6.3` source. The exact Git blob for `packages/sdk/src/effect/workerd.ts` is identical across upstream tags `v2.6.3` and `v2.6.4` (SHA `e6a1f786e50008111ce91bd06eb6be45e2914cc2`); `packages/core/src/workspace/provider.ts` and `packages/sdk/src/internal/workerd.ts` are also identical across those tags. Thus a published 2.6.3 SDK can be used for an isolated Workerd API qualification prototype without first building the 2.6.4 source. However, compatibility between SDK 2.6.3 and the project's v2.6.4 runtime is **not yet verified**; test both together and separately against the exact Android app protocol before adoption. If strict 2.6.4 package parity is required, build from the exact upstream monorepo tag because the source package declares `workspace:*` dependencies. Registry artifact integrity, transitive dependency closure, license/SBOM, reproducible build, and runtime bundle compatibility remain outstanding.

## 3. Candidate topology

```text
Android OpenCode App
        |
        | OpenCode HTTP + WebSocket protocol
        v
Cloudflare Worker / Durable Object host (candidate)
        |
        | OpenCodeWorkerd host + workspaceProviders
        v
Session/workspace coordinator
        |
        +--> isolated workspace provider A
        +--> isolated workspace provider B
        +--> isolated workspace provider C
                 |
                 v
       remote shell + filesystem execution
```

The Cloudflare Durable Object would host the OpenCode request/session runtime and durable DO-backed state. Each session's shell/file environment would be connected to a separately isolated remote workspace. Provider selection and recovery would be handled by the existing coordinator/federation logic, with an independently fenced durable workspace binding. The server's service credentials would remain in the host runtime and would not be mounted into the workspace.

This is a candidate topology, not a verified implementation. Cloudflare Workers/DO limits, model-provider network access, WebSocket behavior, workspace provisioning, storage durability, and Android compatibility all require tests.

### Session-to-workspace binding caveat

The v2.6.4 Session schema's Location.Ref accepts an optional workspaceID, and the HTTP session.create handler forwards the supplied location. However, workspace create/attach/provision are exposed by the in-process SDK; this review did not find a standard HTTP workspace-management route. The embedded host may therefore need to provision/attach the workspace internally and inject its workspaceID into session creation. Whether the Android app's normal flow sends or preserves workspaceID is **unverified** and is an explicit G4 compatibility test.

Sources:
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/schema/src/location.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/schema/src/session.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/server/src/handlers/session.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/internal/effect.ts

## 4. Required security properties

1. Shell commands execute on a remote workspace identity distinct from the OpenCode host identity.
2. The workspace cannot read the host filesystem, managed-service registration, host environment, peer credentials, D1 credentials, or unrelated workspace data.
3. Only explicit, task-scoped secrets are delivered to a workspace; no coordinator or host credentials are forwarded.
4. The default workspace path is remote. If provisioning or connection fails, the system refuses execution; it must never silently fall back to local host execution.
5. Workspace create/adopt is idempotent by stable workspace ID across crashes and concurrent requests.
6. Bindings are authenticated, encrypted at rest where supported, revocable, and scoped to the correct account/session.
7. Destroy/suspend lifecycle is idempotent; failed cleanup is observable and retried safely.
8. Provider health, quota, eligibility, and failure-domain independence remain separate state dimensions.
9. Workspace failover preserves session data and never allows two writers to own one mutable workspace simultaneously.
10. The Android client continues to use the standard OpenCode HTTP/WebSocket contract and server Basic authentication.

## 5. Qualification gates before adoption

- **G0 — source/package:** pin exact v2.6.4 SDK/core/server packages or build from the v2.6.4 source tag; verify package exports, dependency graph, licenses, SBOM, artifact hashes, and reproducible build.
- **G1 — local contract:** implement a fake WorkspaceDriver and prove create/provision/connect/suspend/destroy, path and file operations, restart recovery, and fail-closed behavior.
- **G2 — isolation:** run adversarial shell tests proving the remote workspace cannot read the host registration file, host environment, process memory, peer credentials, or D1 credentials. Verify no local fallback on any remote failure.
- **G3 — real provider:** qualify at least two genuinely independent free/no-card workspace providers, including architecture, persistence, quotas, idle behavior, network, privacy, and failure-domain evidence.
- **G4 — app protocol:** verify Android OpenCode App HTTP, WebSocket upgrade, auth, streaming, reconnect, and long-running tool behavior against the embedded host.
- **G5 — recovery:** test provider outage, workspace recreation, fencing, concurrent requests, DO restart/hibernate, snapshot restore, and cross-provider failover.
- **G6 — staging/security:** independent security review, staging approval, rollback and recovery rehearsal, then explicit owner production approval.

## 6. Cloudflare Durable Objects — current free-tier qualification (official docs checked 2026-12-18)

**Finding:** SQLite-backed Durable Objects remain a viable *candidate* for the stateful OpenCode session/control-plane host, but not for Linux shell execution. The remote WorkspaceProvider is still mandatory for shell, filesystem, native tools, and workspace isolation.

### 6.1 Limits that matter

- SQLite-backed Durable Objects are available on Workers Free; Free does not support creating new key-value-backed DO namespaces.
- Free allowance: 100 Durable Object classes/account; 5 GB total SQLite-backed DO storage/account.
- Free DO allowance: 100,000 DO requests/day and 13,000 GB-s/day of duration. Requests include HTTP, RPC sessions, WebSocket messages, and alarms; incoming WebSocket messages use a 20:1 billing ratio for request billing (not for analytics).
- DO-specific limits page says 30 seconds CPU per incoming request/WebSocket message, with the available CPU window reset by each new incoming network request/message. It warns that more than 30 seconds of CPU between incoming network events increases eviction/reset risk. This DO-specific limit is distinct from the general Workers Free HTTP Worker limit of 10 ms CPU/invocation; do not apply the general Worker figure to the DO runtime itself.
- General Workers Free limits still matter for the public ingress Worker: 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 subrequests/request, and 6 simultaneous outgoing connections/request.
- DOs are single-threaded per object. The documented soft limit is 1,000 requests/second per object; a busy single object can overload even if the account allowance remains.
- The DO limits page contains a per-object SQLite storage inconsistency: its summary table says 10 GB/object, while its FAQ text says the Free per-object limit is 1 GB. The 5 GB/account cap is explicit. Until Cloudflare clarifies the per-object discrepancy, design and tests must conservatively cap any individual object below 1 GB and must not rely on the 10 GB figure.
- HTTP-triggered Worker/DO request wall time can remain open while the client stays connected, but runtime updates, disconnects, crashes, and resource pressure can interrupt it. Durable task state must be checkpointed; do not use an open socket as the only task durability mechanism.
- DOs with active, non-hibernatable WebSockets accrue duration usage. Use the WebSocket Hibernation API where compatible, and persist all essential state outside in-memory objects so hibernation/restarts are safe.

### 6.2 Design consequences

1. Put lightweight routing, host validation, and private-origin authentication in the ingress Worker; keep this code within the 10 ms Free CPU budget.
2. Evaluate OpenCode's Workerd SDK entrypoint inside a SQLite-backed Durable Object for session protocol/state, bounded orchestration, and WebSocket lifecycle.
3. Run shell/file/native execution only through an isolated remote workspace provider. A DO is not a Linux VM and does not remove the need for an independent compute provider.
4. Use durable DO storage for compact session/control metadata only. Large workspace files, model artifacts, and backups belong on independently qualified persistent workspace/storage providers (R2 remains excluded).
5. Budget and enforce daily DO request/duration and storage quotas. On exhaustion, fail closed with a clear retry/recovery state; never auto-upgrade or silently activate paid billing.
6. Test reconnect, hibernation, runtime update, DO eviction, storage-full behavior, WebSocket streaming, and workspace fencing before adoption.

### 6.3 Current decision

**Keep Workerd + SQLite Durable Objects as the preferred Cloudflare session-host candidate for qualification, not as an adopted production architecture.** It is a better fit than using a Free Worker as a long-lived CPU-heavy daemon because DO has its own stateful storage, WebSocket lifecycle, and 30-second per-network-event CPU window. It still cannot provide shell execution, durable general-purpose Linux disk, guaranteed uptime, or unlimited free usage.

Render Free remains a comparison/test-only option, not a permanent host. No Cloudflare namespace, Worker, D1 database, or external workspace has been created or changed.

Official references (reviewed 2026-12-18):
- DO limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers/DO pricing and free allowances: https://developers.cloudflare.com/workers/platform/pricing/
- DO storage/product selection: https://developers.cloudflare.com/workers/platform/storage-options/

R2 remains excluded by the user's no-card constraint.

## 7. Decision

Keep the current Render blueprint as **prepared but unapplied** until this candidate is compared against it. Do not pivot, add SDK dependencies, fork upstream, create Durable Objects, or provision workspace providers without a separate implementation decision and the applicable approvals.

The candidate may solve the same-UID shell isolation blocker while reducing dependence on a persistent Node daemon, but that outcome is unproven until G0–G5 pass.

### 2.2 Published SDK 2.6.3 Workerd API parity correction — 2026-12-18

A follow-up comparison of upstream tags `v2.6.3` and `v2.6.4` found that the exact Git blob for `packages/sdk/src/effect/workerd.ts` is identical in both tags (SHA `e6a1f786e50008111ce91bd06eb6be45e2914cc2`). The `packages/core/src/workspace/provider.ts` and `packages/sdk/src/internal/workerd.ts` blobs are also identical. Therefore the currently published `@opencode/sdk@2.6.3` already contains the required `OpenCodeWorkerd.create`, `workspaceProviders`, Durable Object fetch/WebSocket/hibernation API, and provider contract. A 2.6.3 package can be used for a contained qualification prototype; do not assume compatibility with the 2.6.4 server runtime until explicitly tested. The version mismatch is a runtime/package-parity test gate, not a blocker to starting API qualification.


### 2.3 Workerd import-graph correction — 2026-12-18

A static import audit found that `D1Ledger` imported `SCHEMA_STATEMENTS` and `SENSITIVE_OPERATIONS` from `ledger.mjs`, which statically imports Node's `node:sqlite`. That would unnecessarily pull a Node-only module into a Workerd bundle. The dependency was corrected by extracting the schema and shared operation policy into runtime-neutral `ledger-schema.mjs`; the Node SQLite ledger imports/re-exports those constants, while D1Ledger imports the neutral module directly. Added `workerd-import-graph.test.mjs` to guard this dependency boundary. This is a source-level correction, not proof of a successful Workerd bundle or deployment; the full SDK/runtime bundle and runtime integration remain qualification gates.

### 2.4 Recursive Workerd source import-graph audit — CI verified (2026-12-18)

The coordinator repository now includes `test/workerd-import-graph.test.mjs`, which recursively follows relative static ESM imports and re-exports from the Worker-facing D1 Ledger entry and checks the transitive source closure. It fails closed on Node built-ins (including `node:` imports), computed dynamic imports, and unresolved external packages; it also asserts that `ledger-schema.mjs` is included and the Node SQLite `ledger.mjs` is excluded.

Verification: exact branch head `d18b8ba44d88a64951778a955f2192e1b6241c95`; push run `50302190246` and PR run `50302197304` both SUCCESS; push test job reported 445 passed / 0 failed. This is a static source-graph regression check. It is **not** a Workerd bundle execution, Durable Object deployment, real D1 binding test, or proof of full runtime compatibility. G0/G1/G3/G4 and staging gates remain open as applicable.


### 2.5 Import-audit parser coverage correction — 2026-12-18

A follow-up review of the audit test itself found that its initial implementation rejected computed dynamic imports but did not actually add literal `import("...")` targets to the traversal, despite the earlier comment. The parser has now been corrected to traverse plain-string dynamic imports, fail closed on unsupported dynamic-import argument syntax, and recognize bare Node built-in subpaths such as `assert/strict` and `timers/promises`. Two focused regression tests cover those parser behaviors. The canonical test path is `packages/remote-coordinator/test/workerd-import-graph.test.mjs`.

This correction narrows the earlier claim: the prior successful CI verified recursive static imports/exports only. Literal dynamic-import closure and builtin-subpath coverage become verified only after the new head's CI passes. Even after that, this remains a source-level dependency audit, not a Workerd bundle or runtime test.

### 2.6 Cloudflare Sandbox / Containers evaluation — technically relevant, cost-disqualified

Cloudflare's current Sandboxes 1.0 runs isolated Linux containers controlled by a Durable Object. The security documentation describes VM isolation between sandboxes, while all processes within one sandbox share its filesystem, process visibility, and localhost network. If ever adopted, the isolation unit must be one sandbox per workspace—not multiple mutually untrusted workspaces inside one sandbox.

**Cost gate:** Cloudflare documents Sandboxes as available on the Workers Paid plan. Containers list no CPU, memory, or disk allowance on Workers Free; the Workers Paid plan starts at $5/month and includes 375 vCPU-minutes, 25 GiB-hours of memory, and 200 GB-hours of disk per month, with additional usage billed. The smallest listed `lite` container (1/16 vCPU, 256 MiB RAM, 2 GB disk) running continuously for a 30-day month would use approximately 2,700 vCPU-minutes, 180 GiB-hours, and 1,440 GB-hours. This is far above the included resource allotments and excludes network egress and other product usage. Free-beta snapshots do not make container execution free.

**Decision:** Cloudflare Sandboxes are a technically relevant isolation candidate, but are **disqualified from the required zero-cost/no-card release path**. Do not enable Workers Paid, add the Sandbox SDK, create a Container/DO, or incur charges. Revisit only if the owner explicitly changes the no-paid constraint. The current architecture still needs independently qualified no-card remote compute providers for shell/filesystem execution; Workers/SQLite Durable Objects remain a session/control-plane candidate, not a Linux compute substitute.

References (checked 2026-12-18):
- https://developers.cloudflare.com/sandbox/
- https://developers.cloudflare.com/sandbox/concepts/security/
- https://developers.cloudflare.com/containers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/pricing/

### 2.7 D1 consistency and atomicity review — official API contract (2026-12-18)

The Cloudflare D1 documentation confirms:

- D1Database.batch() executes prepared statements in order in one SQLite transaction; if any statement fails or commit fails, all changes in that batch are rolled back.
- D1 enforces foreign keys by default, equivalent to SQLite PRAGMA foreign_keys=ON for every transaction. The explicit EXISTS guard in D1 writer promotion remains useful defense-in-depth and preserves fail-closed behavior.
- Without the D1 Sessions API, queries continue to execute on the primary database. The current native binding adapter intentionally uses binding.prepare() and binding.batch() directly and does not enable Sessions/read replication; this avoids stale replica reads for fencing/authority checks under the current topology.
- If read replication or withSession() is ever introduced, fencing-sensitive read flows must start with withSession("first-primary") and preserve session consistency/bookmarks as appropriate. Do not switch to unconstrained replica reads for authority decisions.

**Remaining D1 qualification risk:** D1Ledger uses SQLite's changes() SQL function in several batch follow-up statements to make audit rows conditional on the immediately preceding CAS. Cloudflare's published docs confirm ordered transactional batch execution and SQLite SQL compatibility, but the documentation review did not find an explicit guarantee for the exact connection-local changes() behavior relied upon here. The local SQLite transport double cannot prove the Cloudflare implementation. Keep this item unverified until a dedicated, disposable, approved staging D1 test exercises successful CAS, zero-row CAS, same-timestamp replay, rollback-on-failure, and audit parity. Do not use either protected existing account database for this test.

Official references reviewed 2026-12-18:
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/d1/sql-api/sql-statements/
- https://developers.cloudflare.com/d1/sql-api/foreign-keys/
- https://developers.cloudflare.com/d1/worker-api/return-object/
- https://developers.cloudflare.com/d1/best-practices/read-replication/

### 2.8 SDK entrypoint distinction and dependency review — 2026-12-18

A direct comparison of upstream v2.6.3 and v2.6.4 source confirms an important API distinction:

- Promise entrypoint `@opencode/sdk/workerd` exposes Workerd host fetch/WebSocket/alarm support, but its `CreateOptions` does **not** include `workspaceProviders`.
- Effect entrypoint `@opencode/sdk/workerd/effect` does include `workspaceProviders` and forwards it to `EffectSdk.createWithHost`. This is the entrypoint required for the intended remote WorkspaceProvider architecture.
- The published `@opencode/sdk@2.6.3` is MIT-licensed and lists seven runtime dependencies: six `@opencode/*` packages plus `effect`. The upstream v2.6.4 source package manifest has the same six workspace-package dependencies and Effect dependency.
- The SDK's upstream package build externalizes packages; its package verification script builds a packed consumer Worker with `nodejs_compat` and Miniflare. This makes exact packed-artifact and Workerd-runtime verification mandatory; source-level API presence is insufficient.

**Decision:** Do not import the Promise entrypoint as the remote-workspace solution. Do not add the SDK or its dependency tree to the strict-zero-dependency coordinator yet. A separate, isolated Workerd host package may be evaluated only after reviewing exact npm tarball integrity, all seven runtime dependency versions/licenses/advisories, transitive dependency closure, SBOM, bundle size, nodejs_compat requirements, and reproducible build. Keep the coordinator's existing dependency gate intact. No SDK dependency has been installed or added.

Sources reviewed 2026-12-18:
- https://www.npmjs.com/package/@opencode/sdk
- https://www.npmjs.com/package/@opencode/sdk?activeTab=dependencies
- https://github.com/anomalyco/opencode/blob/v2.6.3/packages/sdk/src/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.3/packages/sdk/src/effect/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/src/effect/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/script/verify-package.ts

### 2.9 Published SDK 2.6.3 artifact integrity and provenance — metadata verified (2026-12-18)

The exact npm registry metadata and npm attestations were inspected for `@opencode/sdk@2.6.3`:

- Package: MIT; 77 files; unpacked size 97,597 bytes.
- Tarball: `https://registry.npmjs.org/@opencode/sdk/-/sdk-2.6.3.tgz`.
- npm `dist.integrity`: `sha512-g8hh2DDm5qoJfligg8erYaUBdYXPXebOYbX8Ywf1h743M/x5Oig6MwnjR0nI0jB2UQhC6JR42V/GSVJAeeiZfw==`.
- The SLSA provenance attestation's subject SHA-512 was decoded and compared to the npm `dist.integrity`; the values match exactly.
- The provenance identifies source repository `anomalyco/opencode`, source commit `8ab0a0bf705d6f956fe0c81061e9b3a2279f19f4` on `refs/heads/dev`, workflow `.github/workflows/release.yml`, and GitHub-hosted Actions runner (run `50134825669`). The upstream `v2.6.3` tag commit `af61279cc079a90a911258eea4d20790a4ad2ac7` is one release commit after that source commit; the relevant Effect Workerd source blob is identical. npm metadata also includes a Sigstore signature and SLSA provenance.
- Exact runtime dependencies in the published manifest: `@opencode/client@2.6.3`, `@opencode/core@2.6.3`, `@opencode/plugin@2.6.3`, `@opencode/schema@2.6.3`, `@opencode/server@2.6.3`, `@opencode/util@2.6.3`, and `effect@4.1.0`. The `./workerd/effect` export resolves to `dist/effect/workerd.js`.

**What this verifies:** registry artifact identity metadata and that the SLSA subject digest matches the npm tarball integrity; provenance metadata ties the package to the upstream GitHub release workflow/source commit.

**What remains open:** this review did not independently cryptographically validate the Sigstore bundle or reproduce the tarball build; transitive dependency closure, advisory/license scan, SBOM, packed Worker build, nodejs_compat, and runtime compatibility with the project's OpenCode v2.6.4 remain unverified. No SDK dependency was installed or added. Keep the package isolated from the strict-zero-dependency coordinator until those checks pass.

Sources:
- https://registry.npmjs.org/@opencode%2Fsdk/2.6.3
- https://registry.npmjs.org/-/npm/v1/attestations/%40opencode%2Fsdk@2.6.3
- https://github.com/anomalyco/opencode/commit/8ab0a0bf705d6f956fe0c81061e9b3a2279f19f4
- https://github.com/anomalyco/opencode/commit/af61279cc079a90a911258eea4d20790a4ad2ac7

### 2.10 Upstream OpenCode advisory and dependency-version screening — 2026-12-18

A bounded public-advisory review was performed for the upstream OpenCode V2 runtime and direct SDK package versions:

- GHSA-6rrh-crf8-pfvx (High) affects `@opencode/cli >=2.0.0 <2.2.6`, patched in 2.2.6. The pinned OpenCode runtime v2.6.4 is above the fixed version. This is a version-range screen, not a substitute for testing the exact affected code path.
- GHSA-632h-h47v-g4x4 applies to legacy `opencode-ai` v1 package versions and is patched in 1.18.22; it is not the package/version family used by this V2 SDK integration.
- GHSA-c83v-7274-4vgp applies to legacy `opencode` versions below 1.1.10; GHSA-vxw4-wv6m-9hhh applies to legacy `opencode-ai` versions below 1.0.216. These ranges do not include the V2 package versions under evaluation.
- The published SDK dependency manifest pins `cross-spawn@7.1.2` through `@opencode/util@2.6.3`; the public upstream issue concerning `cross-spawn@7.0.6` described a vulnerable older pin fixed in 7.1.1. The SDK's `@opencode/core@2.6.3` manifest also pins `@effect/platform-node-shared@4.1.0`, addressing the documented multiple-Effect-runtime resolution issue in the current published manifest.

All seven direct npm dependency manifests are MIT-licensed and registry metadata reports signatures and provenance for each. However, `@opencode/core@2.6.3` alone declares 38 direct dependencies, including native/Node-oriented packages; `@opencode/util@2.6.3` declares 12. Workerd tree-shaking/replacement may exclude some paths, but this has not been independently established.

**Decision:** no known advisory in the reviewed version ranges directly disqualifies the pinned V2.6.4 runtime or SDK 2.6.3. Do not call the dependency tree fully security-cleared: complete transitive advisory/license analysis, packed consumer installation, Effect singleton check, and Workerd bundle/runtime verification remain mandatory before dependency adoption.

Advisories/issues reviewed:
- https://github.com/anomalyco/opencode/security/advisories/GHSA-6rrh-crf8-pfvx
- https://github.com/anomalyco/opencode/security/advisories/GHSA-632h-h47v-g4x4
- https://github.com/anomalyco/opencode/security/advisories/GHSA-c83v-7274-4vgp
- https://github.com/anomalyco/opencode/security/advisories/GHSA-vxw4-wv6m-9hhh
- https://github.com/anomalyco/opencode/issues/67251

### 2.11 Workerd Durable Object is control-plane, not the remote execution plane — 2026-12-18

The upstream v2.6.4 Workerd profile explicitly replaces or disables local execution services: bare locations use a typed no-execution-plane spawner; NPM installs are unsupported; local filesystem, PTY, VCS, worktree and process features route through Environment/EnvironmentHost and degrade or fail when no remote workspace is attached. The Workerd profile uses Durable Object SQLite, disables background idle polling, sets workspace keep-warm to zero, and schedules suspension through Durable Object alarms.

Therefore Cloudflare Durable Objects can host the OpenCode session/control plane, durable state, API/WebSocket ingress and coordination, but **cannot replace the remote Linux workspace compute provider**. Production shell/process/filesystem operations must be backed by an independently qualified remote WorkspaceDriver.

The Effect Workerd SDK accepts `workspaceProviders: Record<string, WorkspaceDriver.Interface>`. `WorkspaceDriver.toProvider` narrows host identity to public key + signing capability; the seed accessor explicitly fails, so the private identity seed is not handed to a workspace provider. Upstream `packages/sdk/test/workerd.test.ts` exercises Effect Workerd with a WorkspaceDriver provider using an in-memory file driver, but that test runs in Bun with a Durable Object storage fixture. Upstream `verify-package.ts` runs a packed Worker through Miniflare/Wrangler for the Promise entrypoint; it does not instantiate the Effect Workerd entrypoint with a WorkspaceProvider in the packed Miniflare consumer.

**Required next qualification:** create an isolated, dependency-scoped Workerd host test (keep the coordinator package zero-dependency) using `@opencode/sdk/workerd/effect`, `WorkspaceDriver.make`, and a deterministic test provider. Run the packed Worker in Miniflare/Workerd with `nodejs_compat`; verify DO initialization, authenticated API, workspace create/provision/connect, filesystem operations, process-spawn fail-closed behavior for the memory test driver, alarm-driven suspension, and WebSocket lifecycle. Then replace the test driver with the real remote compute adapter and qualify it against an approved staging provider. No SDK dependency or Cloudflare resource has been added/created yet.

Upstream source references:
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/server/src/workerd.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/driver.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/provider.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/test/workerd.test.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/script/verify-package.ts


### 2.12 Pinned upstream Workerd qualification workflow prepared — 2026-12-18

A dedicated, isolated CI workflow was added at \`.github/workflows/workerd-sdk-qualification.yml\`. It keeps all SDK dependencies outside \`packages/remote-coordinator\` and does not add or install any dependency into this project. It checks out upstream OpenCode v2.6.4 at exact immutable release commit \`a448ad5c1c124f63b3395a2099a9f19269282247\`, verifies the checked-out SHA, installs using the upstream frozen Bun lockfile, runs upstream \`packages/sdk/test/workerd.test.ts\` (including Effect Workerd + WorkspaceDriver create/provision/attach/destroy, auth/CORS and WebSocket contract coverage), and runs upstream \`@opencode/sdk\` packed-package verification (Wrangler/Miniflare consumer with \`nodejs_compat\`).

**Important scope boundary:** upstream's current packed consumer verifier tests the Promise Workerd entrypoint; the Effect Workerd + WorkspaceDriver contract tests execute from upstream source under Bun. This workflow does not yet prove a *packed Effect Workerd + WorkspaceProvider* bundle in Miniflare. It also does not yet prove real Linux shell execution, filesystem isolation, a production Durable Object, or a real external compute provider. Those remain open qualification items.

The workflow was registered as active by GitHub, but no run was returned for commit \`378e58fb81b0700ca6604c9af87df50c5abdeb87\` at the time of this note. Therefore it is **PREPARED / NOT YET CI-VERIFIED**; do not mark it complete until push and PR runs on the exact head succeed and their job logs confirm both upstream test commands passed.

Release-source correction: upstream GitHub tag \`v2.6.4\` resolves to immutable release commit \`a448ad5c1c124f63b3395a2099a9f19269282247\` (published 2026-12-18). The npm registry still lists \`@opencode/sdk@2.6.3\` as latest at this checkpoint; do not claim a published SDK 2.6.4 artifact. The source qualification uses the exact upstream monorepo release tag, not the npm 2.6.3 tarball.

Sources:
- https://github.com/anomalyco/opencode/commit/a448ad5c1c124f63b3395a2099a9f19269282247
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/test/workerd.test.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/sdk/script/verify-package.ts
- https://www.npmjs.com/package/@opencode/sdk?activeTab=versions


### 2.13 Qualification workflow integration correction — 2026-12-18

The standalone \`.github/workflows/workerd-sdk-qualification.yml\` file mentioned in §2.12 was removed after GitHub did not schedule its first branch-only workflow as expected and it would have duplicated work. The qualification job is now integrated into the existing \`.github/workflows/coordinator-tests.yml\`, which is already active on the repository's default branch. This is the canonical workflow location; do not recreate the standalone file.

The first integration attempt used direct \`bun test packages/sdk/test/workerd.test.ts\`, which failed because the upstream monorepo's Bun test configuration intentionally blocks direct root test invocation (\`do-not-run-tests-from-root\`). The job was corrected to use the upstream repository's own official Turbo entrypoints: \`bun turbo test --filter=@opencode/sdk\` and \`bun turbo verify:package --filter=@opencode/sdk\`. The corrected commands are now running in GitHub Actions; mark qualification complete only after both exact-head push and PR jobs pass.


### 2.14 Workerd SDK qualification — both CI events green — 2026-12-18

The corrected qualification job passed on both events for exact branch head \`8781736f4cac36ccc5ec2823aa74cd8bfd33c71f\`:
- Push run \`50308382055\`: SUCCESS.
- Pull-request run \`50308386953\`: SUCCESS.
- Both completed the pinned upstream v2.6.4 checkout, frozen Bun dependency install, upstream Effect Workerd + WorkspaceDriver tests, and packed SDK consumer/Miniflare dry-run verification.
- Each upstream SDK-filtered test run reported two groups: 21 passed / 0 failed across 7 files, and 40 passed / 0 failed across 6 files. The packed consumer printed \`packed SDK consumer OK\`; Wrangler 4.110.0 dry-run resolved the OpenCode Durable Object binding and exited without deploying.
- The repository coordinator test job passed 447/447, secret scan and zero-dependency gate passed, and Linux ARM64 runtime smoke passed on both push and PR runs.

**Qualification limits remain:** the upstream Effect Workerd + WorkspaceDriver tests run under Bun with test fixtures; the packed consumer verifier currently exercises the Promise Workerd entrypoint, not the packed Effect Workerd + WorkspaceProvider entrypoint. Wrangler was run with \`--dry-run\`; no Cloudflare account resource was provisioned or changed. This does not validate a live Cloudflare Durable Object, real D1 behavior, real filesystem/process execution, a real Linux WorkspaceDriver provider, or end-to-end Android pairing.

CI also emitted non-fatal npm engine/deprecation warnings during packed consumer setup (including \`@opentui/core\` requiring Node >=26.4.0 while the package verifier used Node 24, plus deprecated \`glob\` and \`node-domexception\`). These warnings are recorded for dependency compatibility review; they did not fail the Workerd package verification. Do not treat the transitive dependency tree as security-cleared.

The branch remains PR #6 OPEN / DRAFT / UNMERGED. Strict verified-only project progress remains **5.7% (2/35)** because this qualification is supporting evidence, not completion of a full top-level workstream.


### 2.14 Upstream Workerd qualification passed on exact PR head — 2026-12-18

The integrated qualification job passed on exact PR head \`cfc28176fa973a80f9fff6452819986e00ebb101\` in both GitHub Actions events:
- Push run \`50310064856\`: SUCCESS.
- Pull request run \`50310073469\`: SUCCESS.
- In each qualification job, the upstream SDK test command reported test groups of 21 pass / 0 fail and 40 pass / 0 fail; packed consumer verification completed with \`packed SDK consumer OK\`.
- Wrangler 4.110.0 Miniflare/Workerd packed consumer dry-run completed; observed bundle size 20,922.37 KiB (gzip 4,660.08 KiB), with SQLite Durable Object binding recognized. This was a local CI dry-run only; no deployment.
- Both existing coordinator test jobs and both ARM64 runtime smoke jobs also passed on that exact head.

This closes the *upstream source-contract + existing packed Promise consumer qualification task* only. It does **not** establish a packed Effect Workerd + WorkspaceProvider consumer, actual Linux shell execution, remote compute provisioning, real Cloudflare Durable Object deployment, D1 production semantics, or provider SLA. Those remain open. Strict whole-project verified-only progress remains **5.7% (2/35)** because no complete top-level workstream has yet met all acceptance criteria; do not promote a subtask result into a full workstream completion.
