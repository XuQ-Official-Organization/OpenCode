# Session 1 — Runtime Federation Integration Plan

Status: source-audited design / implementation not yet wired into the production CLI runtime.
Branch: `fix/session1-recovery-security` (PR #8; draft, unmerged).
Scope: Session 1 only. This document reconciles the existing architecture and gap-matrix requirements; it does not authorize provider signup, staging writes, deployment, or production changes.

## 1. Verified source findings

At the audited branch head, `packages/remote-coordinator/src/federation.mjs` exports `createFederation()`. It requires a durable ledger implementing `getEpoch()` and `incrementEpoch()`, and optionally accepts a monitor, scheduler placement function, event sink, and a trusted `promotionProof` callback.

The federation implementation already contains:
- provider registration with registry validation and evidence-based node qualification;
- health, circuit, quota, workload, and role state;
- one in-memory writer identity;
- fenced promotion using durable epoch CAS, provider-to-enrolled-worker identity resolution, independent failure-domain evidence, fresh promotion proof, snapshot lineage, encryption/read-back/restore evidence, and ingress cutover proof;
- fail-closed promotion when the trusted proof callback is absent;
- post-promotion replication to recovery-role providers;
- standby replenishment from eligible workers.

The role model is dynamic in part: a promoted standby becomes the writer and the previous writer is re-roled to worker. Standby replenishment is also implemented. However, this does not yet demonstrate the full provider-neutral runtime lifecycle, provider discovery, or operational role reassignment across actual provider APIs.

**Critical wiring gap:** `packages/remote-coordinator/bin/remote-coordinator.mjs` does not import or instantiate `createFederation()`. Its `serve` path currently starts the pinned OpenCode daemon, starts a local health monitor for `daemon-local`, and binds authenticated ingress. The monitor is not connected to a live federation event sink. The CLI does not register provider adapters, reconcile roles, route worker workloads through federation, or expose federation state.

Existing `wiring-integration.test.mjs` explicitly describes itself as L3-local and uses injected ledger, monitor, adapter doubles, and a test promotion-proof fixture. It verifies composition logic only; it is not evidence of the actual CLI runtime or external provider control.

The existing README and implementation gap matrix already state that concrete compute/tunnel adapters and qualified G2 nodes are missing, and that external provider / Android verification has not passed. Do not duplicate or reinterpret those historical claims as current live evidence.

## 2. Runtime integration acceptance contract

The implementation must not add an in-memory or process-local epoch authority and then imply safe failover. Before the runtime may enable writer promotion, it must have:
1. a configured durable authority ledger with verified CAS semantics;
2. exact provider-ID to enrolled-worker-ID resolution, with the authoritative writer included in the live monitor set;
3. measured provider/node qualification (architecture, daemon permission, resource limits, persistent storage, sleep policy, quota, region/account/host/failure-domain identities);
4. live health and quota evidence with freshness limits;
5. independently verified failure domains;
6. a trusted promotion-proof adapter that can prove old-writer lease expiry/revocation and inability to write, candidate restore and epoch claim, and authenticated ingress cutover;
7. current snapshot lineage, encryption, byte-for-byte read-back, and restore-integrity evidence.

If any requirement is absent, stale, ambiguous, or unavailable, the runtime must remain read-only/unavailable for authoritative writes. No automatic promotion may be simulated by a test callback or a boolean supplied by a provider.

## 3. Planned implementation sequence

### RFI-01 — Runtime composition boundary
Create a dedicated runtime composition module instead of embedding federation construction into the CLI's argument parser. It should accept explicit dependencies (durable ledger, monitor, provider adapter registry, qualification evidence, promotion-proof provider, scheduler, ingress controller, clock/event sink) and return a lifecycle with start, snapshot/status, drain, and stop. No hidden network calls or implicit account mutations.

### RFI-02 — Authority and writer initialization
Use the selected durable authority implementation only after its CAS and identity-resolution behavior are verified. Startup must reconcile the ledger's writer epoch/worker identity against exactly one registered provider. If zero or multiple matches exist, or authority cannot be read, do not start an authoritative writer. Never infer the writer from catalog order or a permanent provider preference.

### RFI-03 — Provider enrollment and adapter contracts
Keep catalog research separate from actual provider adapters. A catalog record is only a candidate. Every adapter must expose explicit, bounded operations and declare unsupported operations; no adapter may claim persistent storage, no-sleep, restart survival, or host fencing from plan text alone. Add provider-specific API clients behind the existing adapter boundary, initially read-only discovery/health/quota. Write operations remain gated until staging approval.

### RFI-04 — Monitor-to-federation event bridge
Connect provider health and quota transitions to federation events using a bounded, observable event queue. Preserve health and quota as independent dimensions. Handle stale/out-of-order probes, duplicate events, provider restarts, quota exhaustion, and monitor shutdown. Event-delivery failure must not silently mark a provider healthy.

### RFI-05 — Workload placement and single-writer ingress
Route server-authoritative workloads only to the ledger-confirmed writer at the current epoch. Worker workloads may be distributed only to qualified, healthy, quota-eligible providers with declared workload capability. Each request must be fenced against the current writer epoch. A stale writer must be unable to continue accepting authoritative writes after promotion. Keep Android's stable logical endpoint separate from provider-specific origins.

### RFI-06 — Promotion, recovery, and dynamic role reassignment
Integrate the existing proof-gated promotion state machine only after a real promotion-proof adapter exists. Exercise failure before CAS, CAS conflict, proof timeout, proof stale, restore failure, ingress cutover failure, rollback success, rollback failure, and post-promotion replication failure. Test dynamic writer/worker/standby/recovery role changes without a fixed provider ID. No test-only proof fixture may be enabled in runtime configuration.

### RFI-07 — Observability and operator controls
Expose redacted federation status: provider identity, assigned roles, qualification, health, circuit, quota, last evidence timestamp, writer ID/epoch, failover state, recovery replication status, and reason for every exclusion. Provide explicit safe drain/disable/re-enroll controls with audit events. Never expose tokens, keys, or private endpoint credentials.

### RFI-08 — Tests and evidence levels
Add CLI-level tests that execute the actual `serve` composition with injected deterministic dependencies and verify startup/shutdown, event flow, placement, fail-closed authority, and absence of promotion without proof. Keep unit/injected tests labelled L2/L3-local. Only live provider tests can raise provider adapter evidence; only staging can raise L4; Android pairing/streaming/reconnect acceptance remains a separate device gate.

## 4. Provider catalog correction — Deplexo

Deplexo Free is a candidate, not a qualified node. Current official pages describe one free app, 0.25 shared CPU, 128 MB RAM, 250 MB disk, 100 build minutes/month, 100 GB monthly transfer, and no sleep timer. Its platform description states one persistent `/data` volume and one EU region. The current plans page also states **new purchases are paused**. Therefore it must not be treated as currently enrollable or a staging dependency. The memory limit is likely a severe constraint for the pinned OpenCode server and must be measured before any runtime claim.

- Official free-hosting page: https://deplexo.com/free-hosting
- Official plans page: https://deplexo.com/plans
- Official platform overview: https://deplexo.com/

Catalog status should remain `UNVERIFIED` and availability should be marked paused until signup is actually possible. Persistent `/data` on a single worker is not independent recovery, replication, or cross-region failover.

## 5. Approval and safety gates

- Development-branch source changes, tests, and documentation may proceed.
- No provider account creation, service/volume creation, staging write, Render Blueprint apply, Railway resource creation, Deplexo deployment, or secret provisioning is authorized by this plan.
- No production database/settings/secrets/deployments may be changed.
- No PR merge or readiness promotion is authorized.
- User approval is required before any staging resource creation/write. Approval must name the exact provider, resource, expected free-tier usage, secret/config scope, and rollback path.
- Keep PR #8 draft and unmerged until code review, CI, real provider qualification, staging acceptance, security review, and release gates pass.

## 6. Current status at this document revision

- Federation library: implemented, source-audited; not connected to CLI `serve`.
- Local composition tests: present; test-double/L3-local only.
- Actual provider compute adapters: not complete/qualified.
- Durable cross-provider authority and promotion proof: not live-qualified.
- Live external provider resources: none created for this Session 1 test path.
- Android app connection: not yet tested against a qualified endpoint.
- Latest CI must be read from GitHub Actions for the exact branch head; prior successful jobs on earlier commits do not qualify a newer commit.


## 7. Initial external-provider validation scope — exactly three

User decision (2026-12-20): begin with **exactly three external providers** for the first end-to-end multi-provider validation. Do not expand the provider set until the complete Session 1 flow is demonstrated working. Additional providers may be evaluated only after that acceptance gate.

Initial test set:

| Provider | Initial purpose | Qualification boundary |
|---|---|---|
| InstaBox | Existing temporary OpenCode endpoint; baseline for real OpenCode Android app connectivity and reconnect behavior | Existing endpoint only. Do not use artificial keepalive or bypass platform idle/cooldown rules. Its current endpoint status does not prove it can act as an independent standby or durable authority. |
| Render | Temporary free-tier compute / HTTP wake-on-request adapter test | Temporary/reusable test candidate only. Sleeping and ephemeral storage disqualify it from sole writer, standby, authority, or recovery-storage roles unless separately proven otherwise. |
| Railway | Temporary compute and persistent-volume adapter test | Candidate only; verify current free limits, sleep behavior, volume semantics, and actual API permissions before qualification. No resource is created by this scope decision. |

Deplexo is **not** in the initial three: new purchases are paused and its free memory limit is restrictive. It remains catalog research only. Do not add Zeabur, Koyeb, or other providers during the initial validation cycle.

### Three-provider acceptance gates

1. **Adapter contract:** each selected provider can be discovered/read and reports truthful capability/availability data; unsupported actions fail explicitly.
2. **Runtime registration:** exactly the three selected providers can be registered through the actual runtime composition path; no catalog-only or mock registration is counted.
3. **Health and quota:** live, timestamped health/quota evidence reaches the monitor-to-federation bridge; stale or missing evidence fails closed.
4. **Placement:** worker tasks are placed only on currently qualified providers; the authoritative OpenCode server remains on exactly one ledger-confirmed writer.
5. **Fencing and failover:** demonstrate old-writer exclusion, durable epoch CAS, candidate restore, proof-backed ingress cutover, and safe rollback. A simulated test-proof callback is not live-provider evidence.
6. **Recovery:** verify encrypted checkpoint/snapshot lineage, read-back, restore, and recovery role behavior using actual permitted provider operations.
7. **Android:** connect the OpenCode Android app through one stable logical endpoint; verify authentication, streaming/SSE or WebSocket behavior as applicable, reconnect after a provider transition, and session continuity.
8. **Evidence report:** classify each result by evidence level and explicitly list failed/unavailable capabilities. Do not call multi-provider support complete if only health probes or simulated failover pass.

### Approval boundary

This scope decision authorizes planning, source changes, tests, and read-only inspection only. It does **not** authorize creation of Render/Railway resources, InstaBox configuration changes, staging writes, secrets, or deployments. Before any such action, request approval for the exact provider and operation. Keep all three providers temporary test candidates until the complete Session 1 acceptance gates pass; only then consider adding providers or assigning durable production roles.

### Signup, billing, and setup eligibility rule

The three-provider list is a candidate test scope, not a promise that all three qualify. A provider may enter the live test only when its setup is limited to:

- ordinary account sign-up/sign-in (or reuse of an account/endpoint that already exists);
- a small, documented configuration step such as setting an app start command, health path, environment variable names, or an endpoint URL;
- user-controlled creation of credentials where strictly necessary, stored only in the provider's secret manager and never pasted into chat or committed to Git.

Exclude a provider from this initial cycle if it requires a payment card, paid subscription, paid trial, billing activation, mandatory paid credits, paid identity verification, or a commitment that can incur charges. Free-tier limits and suspension/sleep behavior must be documented before use. No artificial keepalive, activity spoofing, or bypass of provider idle/cooldown policies is allowed.

Provider-specific application:

- **InstaBox:** reuse the user's existing temporary endpoint only if it remains accessible under its normal platform rules. Do not create another account or attempt to defeat inactivity, runtime, or cooldown limits. Treat it as the real-client connectivity/reconnect baseline; it is not automatically a provider-control adapter, independent failure domain, durable authority, or failover target.
- **Render:** retain the existing unapplied reusable Blueprint plan. A user-approved account sign-in and minimal dashboard configuration may be needed later; no Blueprint sync, service creation, secrets entry, or deploy occurs without separate explicit approval. Free-tier temporary compute only.
- **Railway:** retain the existing empty project/environment. Sign-in and minimal project configuration may be acceptable, but creating a service/volume, attaching a repository, staging changes, setting variables, or deploying is a separate resource write and requires explicit approval. Verify current Free plan eligibility and billing/card requirements at the time of setup; exclude it if the no-card/no-paid-commitment condition is not met.

Before requesting any user action, provide one short provider-specific checklist containing the exact signup/configuration steps, required non-secret values, secret names (not values), free-tier constraints, and rollback/removal path. Ask only for the action that cannot be completed through existing read-only integrations. The user should not have to repeat prior account setup or research already recorded here.

Qualification decision: keep the initial set capped at these three. If one fails the signup/billing rule or cannot satisfy its assigned technical acceptance gates, mark it NOT QUALIFIED and continue testing the remaining eligible members; do not silently substitute a fourth provider. Reconsider expansion only after the Session 1 end-to-end acceptance report is complete.

### Runtime bridge implementation status (2026-12-20)

A first isolated runtime bridge now exists at `packages/remote-coordinator/src/monitor-federation-bridge.mjs`. It maps monitor circuit transitions to federation health events (OPEN → unavailable, HALF_OPEN → degraded, CLOSED → healthy), ignores unrelated or malformed alerts, tracks asynchronous forwarding, and emits secret-safe diagnostics if federation event handling fails. Focused tests cover all three mappings, ignored inputs, draining, and error containment.

This is an implementation component only. It is **not yet imported by the CLI `serve` lifecycle**, does not register external provider adapters, does not sample/forward quota measurements, and does not create a durable federation runtime. The existing `serve` path still starts a local monitor for `daemon-local` and authenticated ingress without composing `createFederation()`. Therefore no actual CLI federation, provider failover, or external-provider qualification is claimed.

Next source work remains: (1) define an explicit dependency-injected runtime composition boundary requiring durable authority and real promotion proof; (2) extend monitor observation delivery so quota samples—not just quota-state transitions—can be forwarded accurately; (3) wire the bridge into the real CLI lifecycle with teardown and fail-closed startup; (4) add CLI-level tests proving the composed path. Never use an in-memory test ledger or synthetic promotion proof in the production composition.

### Monitor observation bridge follow-through (2026-12-20)

The monitor now supports an optional `onObservation` callback, invoked once per provider on every completed tick with timestamped health, quota, circuit, and derived-state evidence. This is intentionally separate from transition alerts: unchanged quota states still produce fresh measurements, and missing quota is explicitly forwarded as unmeasurable so federation moves quota to UNAVAILABLE rather than retaining stale assignability.

`createMonitorFederationBridge` now forwards both circuit transitions and quota observations. It rejects malformed/out-of-order observations, tolerates same-millisecond observations, drains in-flight asynchronous updates, and emits sanitized diagnostics on consumer failure. Focused tests cover the bridge contract and monitor observation delivery. The wiring integration test now uses this bridge directly for monitor → federation health/failover and quota propagation instead of manually calling federation methods from the test.

Evidence remains L2/L3-local only: the integration fixture uses an in-memory SQLite ledger and a synthetic promotion-proof callback. This proves software composition behavior under the test fixture, **not** durable cross-provider authority, actual provider API operations, or real failover. The CLI `serve` path is still not wired to `createFederation()`; that must wait for a verified durable runtime ledger, real provider adapters, and a genuine promotion-proof implementation. Do not use the in-memory ledger or test proof in runtime.

### Durable writer identity guard (2026-12-20)

A failover audit found that `promoteStandby()` previously accepted a missing `writer_epoch.writer_worker_id` when the old provider still resolved to an enrolled worker. That state is not authoritative: an enrolled worker is not proof that it currently owns the durable writer epoch. The promotion precondition now requires the durable epoch's writer ID to match the exact enrolled worker resolved for the current primary, and requires a well-formed positive lease-expiry field, before any epoch CAS is attempted. A null or mismatched writer identity fails closed with `old-writer-not-enrolled-or-stale`.

Regression coverage verifies that a null writer identity prevents the epoch CAS and leaves in-memory ownership unchanged. Existing failover fixtures now declare their authoritative writer identity explicitly. This is a correctness guard on the federation core; it does not establish a live D1 consistency qualification or a production promotion-proof adapter.

### Test-authority fixture correction (2026-12-20)

The strict writer-identity/lease validation exposed legacy positive-path test fixtures that returned a null writer identity and null lease. Those fixtures did not model a valid starting authority state. Positive failover fixtures now declare an exact enrolled initial writer and a valid future lease; the workload-placement case names its actual initial writer. SQLite wiring fixtures seed the writer epoch only after enrolling the corresponding workers. The CAS-failure fixture now supplies valid preconditions so it reaches and tests the CAS failure branch rather than failing earlier at authority validation.

These are test-fixture corrections only. Production fail-closed checks remain unchanged. The branch has not yet produced a verified CI run for these latest fixture commits; do not count the tests as passing until the full required workflow completes. PR #8 remains draft/unmerged.


### Durable runtime lifecycle boundary (2026-12-20)

Added `createFederationRuntime()` as a dependency-injected lifecycle boundary. It accepts an already-built federation, monitor, bridge, and durable ledger; it does not construct provider adapters, enroll workers, mutate the ledger, or perform failover. Before starting monitoring it verifies a live writer lease, resolves the exact writer worker to exactly one registered provider, checks that the federation writer agrees with the durable ledger, and rejects monitor IDs absent from the federation registry. Shutdown stops monitoring and drains bridge work. The helper is intentionally not wired into CLI `serve` yet.

Focused tests cover valid authority, missing/expired/unavailable authority, ambiguous worker mappings, writer mismatch, unregistered monitor providers, startup failure, stop/drain, and restart. These are deterministic injected-dependency tests only (L2/L3-local); they do not qualify any provider API, D1 consistency under distributed contention, promotion proof, or live failover. The helper does not enroll a host or create an initial writer epoch: those remain separate authority-provisioning operations. CLI integration remains blocked until real provider adapters, safe enrollment/reconciliation, and a genuine promotion-proof boundary are available.


### Startup authority recheck and D1-ledger contract test (2026-12-20)

The runtime lifecycle verifier now performs a second durable `getEpoch()` read after asynchronous provider-to-worker resolution. Startup is refused if the epoch, writer identity, or lease timestamp changed during verification, or if the lease expired before the second read. This prevents startup from accepting a mixed-time authority snapshot. A regression test changes the durable epoch between the two reads and asserts that the monitor never starts.

A further integration test uses the actual `D1Ledger` class with the repository's local SQLite-backed D1 transport contract double. It verifies startup against enrolled provider/worker records and refusal after the writer worker is revoked. This is L2/local SQL-contract evidence only. It is not a live Cloudflare D1 consistency/concurrency test and does not qualify distributed writer contention. Workflow runs for intermediate commits may be cancelled when newer commits supersede them; only a completed green run attached to the exact final HEAD counts as CI acceptance.


### Stronger durable writer-authority read (2026-12-20)

The lifecycle verifier now prefers `D1Ledger.getWriterAuthority(now)` when that method is available. This read checks the writer epoch, lease expiry, matching worker enrollment, and revocation status together; a missing/expired/revoked writer is rejected before provider mapping. The verifier still re-reads authority after asynchronous provider-to-worker resolution and compares epoch, writer identity, and lease timestamp to reject mixed-time startup state. Generic ledger fixtures without the stronger method retain the `getEpoch()` + active-provider-resolution fallback.

The D1Ledger integration test now asserts that a revoked worker is rejected by the stronger authority query. The transport remains a local SQLite-backed D1 contract double (L2/local evidence), not a live Cloudflare D1 or distributed contention test. This lifecycle helper is still not wired into CLI `serve`.

### Monitor shutdown quiescence before federation bridge drain (2026-12-20)

A shutdown race was identified in the lifecycle boundary: monitor.stop() clears the interval but does not wait for a probe tick that was already in flight. That tick can still deliver observations to the federation bridge after bridge.drain() has returned, leaving asynchronous federation work unaccounted for during shutdown.

The monitor now exposes stopAndWait(). It first stops future interval scheduling, then awaits the currently active tick (if any). createFederationRuntime.stop() uses this stronger method when available and only drains the bridge after the monitor has become quiescent. A compatibility fallback retains stop() for injected monitor implementations without stopAndWait().

Regression coverage holds a probe open while shutdown begins and verifies that stopAndWait() does not resolve until the final observation has been delivered. This closes the local monitor/bridge ordering race; it does not establish provider-level shutdown, remote process fencing, or live failover. The change remains L2/local test evidence until the full CI workflow passes on the exact final HEAD.

### Runtime startup exception containment and partial-start cleanup (2026-12-20)

An additional lifecycle audit found that createFederationRuntime.start() entered STARTING and awaited authority verification before its exception boundary. Although expected ledger failures are converted to fail-closed results, an unexpected exception from an injected federation/monitor accessor could reject start() and strand the runtime in STARTING. Authority verification is now contained at the lifecycle boundary and unexpected failures return a sanitized refusal reason while restoring STOPPED.

If monitor startup throws after it has begun scheduling work, startup cleanup now waits for monitor quiescence and drains bridge work before returning refusal. Regression tests cover an unexpected provider-registry accessor exception and verify the order monitor-quiescent → bridge-drained on partial startup failure.

This is lifecycle-library hardening only. The helper remains dependency-injected and is not wired into CLI serve; it does not establish provider API qualification, live D1 contention safety, or real failover.

### Fail-closed stop confirmation and retryable lifecycle shutdown (2026-12-20)

A further shutdown review found that treating monitor-stop or bridge-drain errors as best-effort could mark the runtime STOPPED while observations were still arriving or queued. The lifecycle now requires a monitor with stopAndWait() before startup. Stop does not drain the bridge or report STOPPED if monitor quiescence cannot be confirmed; it also refuses STOPPED when bridge drain is incomplete or fails. The runtime remains STOPPING in those cases, blocks restart, and permits a later stop() retry. Concurrent stop calls share one in-flight stop operation.

Regression tests cover unsupported monitor quiescence, monitor-stop failure, incomplete bridge drain, and successful retry after a transient stop failure. These are local lifecycle-contract tests; they do not prove remote worker termination, provider fencing, or cross-provider authority.

### Unified quiescence-and-drain gate for all lifecycle exits (2026-12-20)

The startup-refusal and partial-start cleanup paths now use the same quiesce-and-drain gate as normal shutdown. A runtime may enter STOPPED only after stopAndWait() confirms the monitor is quiescent and bridge.drain() confirms zero pending work. A nonzero pending count, drain exception, or monitor quiescence failure leaves the lifecycle in STOPPING and blocks restart; a later stop() call can retry. Concurrent stop calls share the active stop promise.

A regression test verifies that a monitor startup exception followed by a bridge drain reporting pending work does not falsely produce STOPPED. This is local lifecycle correctness evidence only, not remote process termination or provider-level failover evidence.

### CLI serve monitor quiescence and partial-ingress rollback (2026-12-20)

The existing single-daemon CLI serve path now uses monitor.stopAndWait() during normal shutdown before closing ingress or stopping the daemon. This prevents a health probe already in flight from continuing against resources that shutdown has closed. If startup fails after the ingress listener has been created or bound (including monitor startup failure), rollback now quiesces the monitor, closes the partially-created ingress server, and then stops the supervised daemon.

This change hardens the existing local daemon serving path only. It does not connect CLI serve to createFederationRuntime, add external provider adapters, or qualify cross-provider failover. If monitor quiescence cannot be confirmed during shutdown, the CLI emits a sanitized diagnostic and continues closing ingress and stopping the daemon; the monitor has no authority-writing capability in this local-only path.
