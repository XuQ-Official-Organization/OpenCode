# OpenCode Remote Server — Final Execution Plan & Acceptance Specification

**Status:** Ready for implementation planning; not approved for production.
**Scope:** Official OpenCode Android companion connected to a remotely hosted OpenCode Server. The Android device is a client, not the always-on host.
**Research baseline:** `docs/architecture/FREE_ZERO_COST_24X7_OPENCODE_RESEARCH.md` (Passes 1–24).
**Safety baseline:** Keep the existing Termux Bridge and its checkout unchanged. No paid services, billing accounts, card entry, production deployment, production secrets, external MCP execution, or production data changes without explicit user approval.

## 0. Scope lock — this plan is only for the OpenCode App Server

This plan covers only the remote service that runs the official OpenCode Server and connects to the official OpenCode Android App. The Android device is a client, not the host.

Claude Fable 5.2 and Astra 6.3 are separate initiatives. Their models, capabilities, orchestration, benchmarks, roadmaps, repositories, credentials, and infrastructure are explicitly excluded from this plan. They are not dependencies, acceptance criteria, or release gates for the OpenCode App Server. Do not combine their work with this repository's server implementation.

OpenCode's own supported provider configuration may be used only as a normal server capability, subject to the strict-$0, privacy, and approval rules. This is not permission to build or activate a separate model platform or paid inference.

## 1. Product outcome

Deliver a remotely hosted OpenCode Server that:
- Runs independently of the Android app and phone power state.
- Is reachable only through authenticated encrypted ingress; port 4096 is never exposed publicly.
- Persists OpenCode sessions, configuration, workspace data, task state, and encrypted backups across restarts.
- Supports only the official OpenCode Android app, and only after exact app/server compatibility is proven on a real device.
- Uses a single active OpenCode writer. Additional workers coordinate through a separate task ledger and leases; they do not share a live SQLite database.
- Uses only explicitly allowlisted free resources. Quota exhaustion must pause/fail closed, never spill into paid usage.
- Reports availability honestly. No 24/7 guarantee or SLA is claimed unless an actual provider contract and measured evidence support it.

## 2. Hard constraints and decision record

1. **Strict-$0:** no card, billing activation, paid fallback, credits that later bill, or overage. Any resource whose terms cannot guarantee this is excluded from the strict-$0 runtime.
2. **Compute is an external dependency:** research did not qualify a persistent always-on node. Do not pretend Cloudflare Workers, GitHub Actions, a tunnel, or a monitor is a VM.
3. **Conditional compute:** a donated/sponsored node may be evaluated only after written terms establish duration, resource limits, reclaim policy, data location, and no billing exposure. Applying for or activating it requires user approval.
4. **Android compatibility:** generic HTTPS/WSS compatibility is not assumed. Record the exact Play Store app version/build and verify pairing, auth, streaming, reconnect, and background behavior on-device.
5. **Secrets:** stable server password must be stored in an approved secret store, never committed or logged. A plaintext password was reportedly present in a local Termux log; rotation and log cleanup are a separate security gate and have not been performed.
6. **No unsafe automation:** Git pushes, PR writes, merges, releases, deployments, production database/settings/secrets changes, paid AI activation, and external MCP execution remain approval-gated.
7. **No destructive changes:** preserve the current Termux Bridge and existing user data. No reset, migration, or cleanup without a verified backup and explicit approval.

## 3. Target architecture

### Control and client path
Android OpenCode app → encrypted ingress (OpenTunnel or a separately validated private-network route) → authenticated OpenCode Server on a private network → persistent data/config/workspace volumes.

### Compute and coordination
- One active OpenCode Server instance is the app-facing writer.
- A coordinator/worker pool is optional for background task execution, not a substitute for the OpenCode server.
- External task ledger (e.g. D1 only if quota and consistency tests pass) records task ID, repository, branch, base SHA, owner, approval state, lease, fencing epoch, checkpoint, and result.
- Workers receive narrowly scoped, short-lived credentials from a broker. Private signing keys never reside on general workers.
- Lease expiry and fencing prevent stale workers from writing. Idempotency keys prevent duplicate task execution.
- No active-active OpenCode servers sharing SQLite. Failover is cold-standby/restore with fencing and reconciliation.

### Persistence and recovery
- Persist OpenCode data, config, and workspace separately.
- Encrypt backups client-side; include manifest, checksums, version metadata, and restore instructions.
- A backup is not accepted until restoration succeeds on a clean volume.
- Keep at least one independent off-node backup where a genuinely no-card/no-overage storage option is verified. B2 is capped at its free allowance only if account terms and billing posture support the user's rules; otherwise exclude it.
- Quota exhaustion pauses work and alerts; never enables paid overage.

### Monitoring
Track independent signals: gateway reachable, authenticated server ready (`GET /api/info`), worker heartbeat/lease freshness, inference quota, backup freshness and last successful restore. Monitoring green alone does not prove recovery or availability.

## 4. Execution phases and gates

### Phase 0 — Freeze scope and establish baseline
- Record repo, branch, commit, app version, OpenCode server version, and current Bridge dirty state.
- Keep research branch and Bridge checkout isolated.
- Convert this specification into issue-level work packages with owners, dependencies, and evidence links.
- Pin a tested OpenCode release and verify its official checksum/signature where provided.

**Exit:** baseline recorded; no Bridge changes; no unreviewed assumptions.

### Phase 1 — Build provider qualification and compute decision
- Re-check candidate node terms against a fixed rubric: persistent runtime, CPU/RAM/disk/architecture, inbound/outbound networking, idle reclaim, duration, sponsorship eligibility, data policy, card/billing requirement, overage behavior, and recovery/backup portability.
- Reject promo credits, card-required free trials, reclaimable instances, sleeping services, ephemeral CI, and tunnel-only products as the primary server.
- If no qualifying node exists, continue provider-neutral implementation and tests; do not claim staging or production readiness.

**Exit:** written evidence for one qualified node, or an explicit documented blocker. Any sponsorship application/account activation requires approval.

### Phase 2 — Server packaging and secure runtime
- Create reproducible container/service configuration pinned to an immutable OpenCode version.
- Run `opencode serve --hostname 0.0.0.0 --port 4096` only inside the private container/network boundary.
- Configure the documented Basic auth username `opencode` and stable `OPENCODE_PASSWORD` via secret injection.
- Persist data/config/workspace volumes; run as non-root where supported; set resource limits, restart policy, healthcheck, and log redaction.
- Verify authenticated `GET /api/info`; reject invalid credentials; verify no public listener on 4096.
- Do not expose secrets in sample files, logs, CI output, or documentation.

**Exit:** reproducible build, restart persistence, auth and network boundary tests pass.

### Phase 3 — Ingress and Android compatibility
- Validate the supported OpenCode pairing flow and selected ingress. Treat OpenTunnel as transport, not compute or authentication.
- Verify TLS, hostname stability, pairing expiry/reuse behavior, Basic auth, WebSocket/event streaming, reconnect after network loss, and app suspension.
- Record exact Android app package/version/build, Android OS version, server version, ingress mode, and test results.
- Test with phone screen off, app closed, and phone powered off; remote tasks must continue on the server.

**Exit:** T1–T8 pass on the actual device. If generic HTTPS is unsupported, do not force an unsupported endpoint; document the tested supported route.

### Phase 4 — Persistence, ledger, workers, and credential broker
- Implement external task ledger with schema migrations, ownership, approvals, idempotency, leases, fencing epochs, checkpoints, and dead-letter handling.
- Implement a single-writer dispatcher and worker contract; workers operate in isolated worktrees and validate repo/branch/base SHA on every task.
- Implement broker-issued short-lived, repository-scoped credentials. No long-lived GitHub PAT or private signing key on worker nodes.
- Enforce explicit approval for all write-capable operations; unapproved writes must be rejected server-side.
- Keep paid AI and external MCP execution disabled by default and enforce deny-by-default provider/tool allowlists.

**Exit:** T9–T18 and T28–T30 pass; security review approves the broker and authorization boundaries.

### Phase 5 — Backups, monitoring, and disaster recovery
- Implement encrypted snapshots, manifests, checksums, retention, quota alarms, and clean-volume restore procedure.
- Configure heartbeat and external monitoring within verified free limits.
- Drill server restart, container recreation, worker loss, relay loss, lease expiry, quota exhaustion, credential revocation, and restore.
- Prove recovery without two active writers and without paid spillover.

**Exit:** T19–T24 pass; restore and recovery evidence is attached; alerts are demonstrated.

### Phase 6 — Staging acceptance
- Use a qualified isolated staging node and synthetic/public repositories only.
- Keep production credentials, paid AI, external MCP, production data, and production deployments disabled.
- Run all T1–T30 tests and a seven-day observation period. Record every outage, restart, quota pause, restore, and failed test.
- Any failed test blocks progression; fix and rerun the affected regression suite.

**Exit:** all acceptance tests pass, seven-day evidence is reviewed, security review is signed off, and user approves production-readiness review.

### Phase 7 — Production approval and release
- Prepare a release packet: immutable image/version, commit SHAs, SBOM/dependency scan, secret scan, test report, security review, backup/restore evidence, monitoring dashboard, rollback plan, and cost/billing proof.
- Obtain explicit user approval immediately before production credential activation, production data changes, DNS changes, deployment, or cutover.
- Never merge or deploy based only on this plan or a green CI run.
- After approved cutover, verify app pairing, auth, server readiness, persistence, monitoring, backups, and rollback readiness. Observe for seven days and publish an honest availability report.

**Exit:** user-approved production deployment and post-deployment verification complete. Only then may Phase A be called released.

## 5. Acceptance test matrix

| ID | Acceptance criterion | Evidence required |
|---|---|---|
| T1 | Official Android app connects to remote server | Exact app build + screen/diagnostic evidence |
| T2 | Valid authentication succeeds | Redacted request/result |
| T3 | Invalid credentials are rejected | Negative test result |
| T4 | TLS certificate and hostname validate | TLS inspection |
| T5 | WebSocket/event stream functions | Session event trace |
| T6 | Reconnect works after network loss/app suspension | Repeatable device test |
| T7 | Remote work continues with phone powered off | Server-side task/result timestamps |
| T8 | Closing Termux has no effect on remote server | Device + server evidence |
| T9 | Server restart preserves sessions/config | Before/after IDs and checks |
| T10 | Task state survives worker restart | Ledger/checkpoint evidence |
| T11 | Duplicate events do not duplicate writes | Idempotency test |
| T12 | Expired lease and stale fencing token are rejected | Coordinator test |
| T13 | Failed worker is replaced safely | Recovery trace |
| T14 | Wrong repo/installation/branch/SHA is rejected | Authorization negative tests |
| T15 | Short-lived credentials expire and cannot self-renew | Token lifecycle tests |
| T16 | Unapproved push/PR/merge/deploy/secret/paid/MCP actions are blocked | Deny-path tests |
| T17 | Paid-provider routing is rejected | Provider allowlist test |
| T18 | Quota thresholds pause work and fail closed | 70/90/100% simulation |
| T19 | Encrypted backup and manifest complete | Backup artifact/checksum |
| T20 | Restore succeeds on a clean volume | Restore drill log |
| T21 | Storage exhaustion causes no paid spillover | Quota simulation + billing posture |
| T22 | Monitoring detects server failure | Alert delivery evidence |
| T23 | Recovery restores service safely | Recovery drill, single-writer proof |
| T24 | Unauthenticated external access is rejected; port 4096 is not public | External scan |
| T25 | Logs and audit trail contain no secrets | Secret scan + redaction review |
| T26 | Selected ingress pairing works, or limitation is documented | Pairing evidence |
| T27 | Password rotation invalidates old sessions and re-pair works | Rotation test |
| T28 | Node revocation disables credentials within one heartbeat interval | Revocation trace |
| T29 | GitHub Actions OIDC claim mismatch is rejected where used | Claim-validation tests |
| T30 | Confidential/secret data is blocked from conditional inference tiers | Data-class policy tests |

## 6. Definition of done

Phase A is complete only when:
- A qualified node is active under the approved cost policy.
- The OpenCode server is reproducibly deployed and persistent.
- The exact official Android app connects securely and passes T1–T8.
- All server, ledger, worker, credential, backup, monitoring, and recovery work is implemented and integrated.
- T1–T30 pass with inspectable evidence.
- Security review and seven-day staging observation pass.
- User explicitly approves production cutover.
- Post-deployment verification and rollback readiness are documented.

Research complete or design complete does not equal implementation complete. A working demo does not equal production release. A monitor reporting uptime does not establish a 24/7 SLA.

## 7. Current status at plan creation

| Workstream | Status |
|---|---|
| Research Passes 1–24 | Complete in research branch |
| Architecture / A–S blueprint | Designed |
| Final execution/acceptance specification | This document |
| Qualified strict-$0 compute | Not identified |
| Server implementation | Not started |
| Android device staging | Not run |
| Ledger / worker / broker implementation | Not started |
| Backup / monitoring / DR implementation | Not started |
| T1–T30 | Not run |
| Security review | Not run |
| Production approval / deployment | Not approved / not performed |

## 8. Immediate next work packages

1. **WP-01 — Repo and app baseline:** inspect current OpenCode repo tree, branch/PR state, package scripts, existing server/mobile integration references, and exact Android companion repository/version. Read-only.
2. **WP-02 — Server runtime package:** design and implement container/service files, healthcheck, persistence mounts, secret examples, and local automated tests on a dedicated implementation branch. No deployment.
3. **WP-03 — Android compatibility harness:** document the supported connection flow and create a test checklist; do not claim compatibility until actual-device testing.
4. **WP-04 — Security foundation:** threat model, secret/log policy, network exposure tests, dependency pinning, and deny-by-default approval gates.
5. **WP-05 — Compute qualification:** continue only targeted evidence gathering for persistent no-card/no-overage compute or approved sponsorship. No account/application/activation without approval.

Start with WP-01 and WP-02 in isolated branches. Keep the Termux Bridge untouched. Do not wait for a compute grant to implement provider-neutral packaging, tests, security controls, and documentation; do not label any of that as deployed or staged.
