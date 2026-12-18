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

The SDK's Promise facade does not expose workspaceProviders in its public CreateOptions; the Effect SDK does. The current npm listing showed SDK version 2.6.3 while the upstream source tag is 2.6.4 (https://www.npmjs.com/package/@opencode/sdk), so package/version parity and the published dependency graph must be verified before pinning a build. A source build from the exact upstream tag is an alternative, but would require a reviewed build and supply-chain plan.

### Provider-driver trust boundary

The upstream WorkspaceProvider driver itself runs inside the OpenCode host and receives an Identity.Signer capability with publicKey and sign operations. The raw private seed is withheld, but the sign function is still a privileged signing oracle. Treat provider-driver code as trusted control-plane code: pin/review it, do not dynamically load untrusted drivers, scope and domain-separate signed handshake payloads, and ensure the remote workspace receives only the minimum handshake material—not a callable host signer. Adversarial tests must prove the remote workspace cannot call host signing operations or obtain unrelated identity material.

Source:
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/machine/identity.ts
- https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/workspace/driver.ts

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

## 6. Cloudflare Durable Objects — free-tier constraints to verify

Cloudflare documentation currently lists Durable Objects as available on Workers Free, with SQLite-backed storage, 100 Durable Object classes per account, 5 GB total SQLite-backed DO storage on Free, and a 30-second default CPU allowance per DO request (configurable up to 5 minutes subject to platform limits). Workers Free has a 100,000-request daily limit. Confirm the exact effective limits and account billing controls before adoption; no paid plan or automatic upgrade is allowed.

References:
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/

R2 is not part of this candidate and remains excluded.

## 7. Decision

Keep the current Render blueprint as **prepared but unapplied** until this candidate is compared against it. Do not pivot, add SDK dependencies, fork upstream, create Durable Objects, or provision workspace providers without a separate implementation decision and the applicable approvals.

The candidate may solve the same-UID shell isolation blocker while reducing dependence on a persistent Node daemon, but that outcome is unproven until G0–G5 pass.