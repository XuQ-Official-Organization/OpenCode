# OpenCode App Remote Server — Final Reference Architecture

**Status:** Architecture decision baseline (ADR set consolidated); implementation and operational qualification remain pending.  
**Date:** 2026-12-15  
**Repository:** `XuQ-Official-Organization/OpenCode`  
**Companion execution specification:** `docs/architecture/FINAL_REMOTE_SERVER_EXECUTION_PLAN.md`  
**Research basis:** `docs/architecture/FREE_ZERO_COST_24X7_OPENCODE_RESEARCH.md`, Passes 1–24.

## 0. Strict project boundary — OpenCode App Server only

This repository's architecture and implementation scope is exclusively the **remote server service for the official OpenCode Android App** and the infrastructure required to operate that service. The Android app is the client; the OpenCode Server is the remote runtime.

**Explicitly out of scope:** Claude Fable 5.2, Astra 6.3, their model capabilities, model-building or model-training work, benchmark parity, separate agent products, and any roadmap or dependency for those initiatives. They are independent projects and must not be bundled into this server architecture, implementation plan, acceptance criteria, release gates, or completion claims.

The only model-related functionality in scope is the configuration and secure use of providers already supported by OpenCode itself, when required for ordinary OpenCode operation and permitted by the user's strict cost/privacy policy. This does not authorize building a separate model platform, enabling paid inference, or implementing Fable/Astra-related features.

No Fable/Astra milestone is a prerequisite for this server. No server milestone is a claim that either separate initiative has been implemented. Keep their repositories, code, credentials, infrastructure, and documentation separate.

> This document defines the target system to build. It does not claim that a compute provider has been qualified, that Android compatibility has been device-tested, or that any server is deployed. Strict $0 and guaranteed uninterrupted 24/7 are not simultaneously proven by the available provider evidence.

## 1. Architecture decisions

| ID | Decision | Rationale / consequence |
|---|---|---|
| ADR-001 | Official OpenCode Server is the runtime; official Android app is a remote client. | Phone is never the primary host and can be powered off without stopping remote work. |
| ADR-002 | One active OpenCode server is the sole session/database writer. | Avoid SQLite multi-writer corruption and split-brain. |
| ADR-003 | Server listens only on a private container/network interface; no public port 4096. | All external access passes through encrypted ingress and authentication. |
| ADR-004 | Separate control plane, task ledger, execution workers, and credential broker. | Durable orchestration and least privilege without modifying OpenCode's internal session DB. |
| ADR-005 | Workers use isolated worktrees and task-scoped credentials. | Prevent cross-task filesystem collisions and broad credential exposure. |
| ADR-006 | All external writes require server-side approval enforcement. | UI-only approval is insufficient; deny by default at execution boundary. |
| ADR-007 | Durable data and backups are independent of container lifecycle. | Rebuild/restart must not erase sessions, config, workspace, or task records. |
| ADR-008 | Cold-standby recovery only; no active-active shared SQLite. | Recovery uses fencing, restore, and reconciliation before traffic resumes. |
| ADR-009 | Free quotas fail closed; no paid fallback, billing spillover, or automatic upgrade. | A quota outage pauses work instead of incurring cost. |
| ADR-010 | Provider-neutral packaging precedes provider selection. | Implementation/testing can proceed without pretending an unqualified free host exists. |
| ADR-011 | Existing Termux Bridge is preserved and isolated. | This project does not overwrite, migrate, or silently reconfigure the current bridge. |
| ADR-012 | Android compatibility is a release gate, not an assumption. | Exact app build, auth, streaming, reconnect, and pairing must pass on a physical device. |

## 2. System context

The system has four distinct execution domains:

1. **Client domain:** Android OpenCode app; UI, user input, display, and client-side connection state only.
2. **Ingress domain:** TLS endpoint, access policy, reverse proxy/tunnel. It transports requests and does not execute coding tasks.
3. **Server/control domain:** OpenCode Server, session storage, API adapter, task coordinator, approval service, audit log, and credential broker.
4. **Execution/data domain:** isolated worker sandboxes, Git worktrees, durable task metadata, model adapters, and encrypted backup storage.

No component is allowed to silently assume another domain's responsibilities. A tunnel is not compute; a worker is not the session server; GitHub Actions is not a persistent daemon; monitoring is not failover.

## 3. Logical architecture

```text
+---------------------------- CLIENT DOMAIN ----------------------------+
| Android OpenCode App                                                   |
| - chat/session UI   - connection profile   - user interaction          |
| - no server process  - no always-on Termux  - no persistent credentials|
+-------------------------------+---------------------------------------+
                                | HTTPS / WSS (TLS)
                                v
+-------------------------- INGRESS / TRUST EDGE -----------------------+
| Stable DNS -> TLS edge / private tunnel -> Access policy / rate limits |
| - identity gate   - request limits   - origin isolation                |
| - no direct public :4096 listener                                      |
+-------------------------------+---------------------------------------+
                                | private authenticated upstream
                                v
+------------------------- SERVER / CONTROL PLANE -----------------------+
| OpenCode Server (single active instance; pinned release)               |
|  - HTTP API / streaming                                                 |
|  - sessions + provider configuration                                    |
|  - workspace selection                                                   |
|          |                                                               |
|          v                                                               |
| API adapter / task coordinator                                           |
|  - task lifecycle   - idempotency   - policy checks                      |
|  - dispatch / leases - checkpoints   - cancellation                      |
|          |                         |                                     |
|          v                         v                                     |
| Approval service             Credential broker                          |
|  - pending/approved/denied   - short-lived scoped credentials           |
|  - actor + target + risk     - revocation + expiry                       |
|  - approval consumption      - no worker-held signing key                |
|          |                         |                                     |
|          +------------+------------+                                     |
|                       v                                                  |
| Audit/event outbox + durable task ledger                                 |
+-----------------------+--------------------------------------------------+
                        | task claim / heartbeat / result
                        v
+-------------------------- EXECUTION DOMAIN ----------------------------+
| Worker supervisor / bounded worker pool                                 |
|   +------------------+  +------------------+  +------------------+      |
|   | isolated worker A|  | isolated worker B|  | isolated worker N|      |
|   | worktree A       |  | worktree B       |  | worktree N       |      |
|   | task-scoped creds|  | task-scoped creds|  | task-scoped creds|      |
|   +------------------+  +------------------+  +------------------+      |
| - no shared writable checkout   - resource/time limits                  |
| - no broad PATs/private keys    - network allowlist                      |
| - result returned for review    - writes blocked absent approval         |
+-----------------------+--------------------------------------------------+
                        |
          +-------------+------------------+
          |                                |
          v                                v
+---------------------+         +---------------------------+
| GitHub API / Apps   |         | Model adapter / providers  |
| personal + org repos|         | explicitly free allowlist   |
| repo/branch/SHA ACL |         | quotas; no paid fallback   |
+---------------------+         +---------------------------+

+--------------------------- DATA / OPERATIONS --------------------------+
| Persistent volumes: OpenCode data | config | workspace/worktrees       |
| Durable metadata DB: tasks, leases, approvals, audit references         |
| Encrypted backup store: snapshots + manifests + checksums               |
| Monitoring: ingress, /api/info, heartbeat, quota, disk, backup, alerts  |
| Recovery: fence old writer -> restore -> reconcile -> promote one node  |
+-------------------------------------------------------------------------+
```

## 4. Physical deployment topology

### 4.1 Primary node

A single persistent Linux host (architecture x86_64 or ARM64 only after image compatibility test) runs the pinned OpenCode release and the control-plane services. The host must have a persistent disk, a restart supervisor, outbound network access, and a documented recovery path.

The host is **not selected yet**. Candidate qualification must prove:
- persistent compute that does not sleep or get reclaimed under the intended workload;
- no card, billing activation, paid credits, automatic overage, or paid fallback;
- enough memory, CPU, disk, and network for OpenCode plus the chosen worker concurrency;
- permitted container/process execution and stable outbound connectivity;
- acceptable data location, retention, account recovery, and provider terms.

If no provider meets every strict-$0 requirement, the architecture remains buildable and testable but cannot be called deployed or 24/7.

### 4.2 Container/service boundaries

Initial packaging should use separate services or equivalent OS-level isolation:

| Service | Responsibility | Persistence | Network exposure |
|---|---|---|---|
| `opencode` | Official OpenCode server and session API | `/data/opencode`, `/config/opencode`, workspace mount | Private network only |
| `control-api` | Task API, lifecycle, policy, approvals | Stateless; ledger is external | Private network only |
| `coordinator` | Lease assignment, fencing, retries, reconciliation | Durable ledger | Internal only |
| `worker` | Executes one assigned task in isolated worktree | Per-task scratch/worktree; artifacts returned | Egress allowlist; no inbound public port |
| `credential-broker` | Issues scoped, expiring credentials | Encrypted secret material / provider integration | Internal only |
| `backup-agent` | Snapshot, encrypt, checksum, upload, verify | Backup manifest and retention metadata | Outbound only |
| `monitor-agent` | Health, quota, disk, heartbeat, alert signals | Minimal metrics/logs | Outbound only |

A single-node deployment may co-locate services initially, but process identities, filesystem permissions, network policy, and credentials remain separated. Worker concurrency defaults to one until resource and isolation tests justify increasing it.

### 4.3 Network rules

- Android client connects only to the stable TLS ingress hostname.
- Ingress forwards only to the private OpenCode upstream.
- OpenCode port 4096 is never bound to a public interface.
- Control API, ledger, broker, and worker control ports are private.
- Workers cannot accept inbound public connections.
- Worker egress is restricted to the minimum required endpoints (GitHub, approved model endpoint, artifact/backup destination).
- Admin access uses a separate identity-protected route; it is not exposed through the app-facing OpenCode endpoint.
- If the selected Android app requires a different origin or pairing route, validate it in staging before changing ingress policy.

## 5. Request and execution flows

### 5.1 Interactive OpenCode session

1. User opens the Android app and selects the configured remote server.
2. TLS ingress validates the access policy and forwards the request privately.
3. OpenCode Server authenticates the request and loads the session from its persistent data volume.
4. The server streams events/responses to the client over the supported transport.
5. If the app disconnects, the server-side session remains durable; reconnect behavior is verified against the exact app build.
6. If the phone is powered off, the server process continues independently, subject to host availability.

### 5.2 Repository task with external writes

1. Client or approved integration submits a task with repository owner/name, installation identity, branch, base SHA, task ID, and requested capabilities.
2. Coordinator validates repository access and creates a durable task record.
3. Policy engine classifies operations (read, local edit, commit, push, PR, merge, deploy, secrets, paid inference, MCP).
4. Read-only/local work may run within the granted task scope. Any external write-capable operation is blocked until the exact approval is granted.
5. Approval is bound to actor, action, target repository/resource, branch/base SHA, risk, environment, expiry, and one-time consumption. A different target or changed base SHA requires new approval.
6. Coordinator issues a lease with monotonically increasing fencing epoch and idempotency key.
7. Broker issues a short-lived, repo-scoped credential with only required permissions.
8. Worker claims the lease, verifies repository identity and base SHA, creates an isolated worktree, and executes within resource/time limits.
9. Worker returns patch, test evidence, logs (redacted), and proposed actions. It cannot self-approve.
10. Coordinator validates lease/fencing epoch and records results. External writes are performed only by an approval-aware executor after rechecking approval immediately before the action.
11. Audit record captures who requested, approved, executed, and what changed.

### 5.3 Quota exhaustion

1. Usage meter reaches configured threshold.
2. Provider adapter refuses new requests and records `FREE_QUOTA_EXHAUSTED`.
3. Tasks remain queued or pause at a safe checkpoint.
4. User receives a clear status and reset/retry estimate only when provider data supports it.
5. No paid provider, paid plan, credit card, or alternate billing route is activated automatically.

### 5.4 Worker loss / duplicate delivery

- Worker heartbeat expires; coordinator marks lease suspect, then expires it according to policy.
- Fencing epoch increments before a replacement worker can claim the task.
- Stale worker result/write requests with an old epoch are rejected.
- Idempotency key prevents duplicate side effects.
- A task with uncertain external side effects enters reconciliation/manual review; it is never blindly replayed.

## 6. Data architecture and ownership

| Data class | System of record | Required behavior |
|---|---|---|
| OpenCode sessions and conversation state | OpenCode persistent data directory | Back up consistently; never write from two active servers |
| Global OpenCode config | Dedicated config volume | Version non-secret config; inject secrets at runtime |
| Repository source and worktrees | Persistent workspace volume + Git remote | Worktrees isolated per task; verify branch and base SHA |
| Task state and leases | Durable external metadata DB | Transactional state transitions, unique task/idempotency IDs |
| Approvals | Approval store / policy service | Immutable decision history; exact-target binding; expiry and one-time consumption |
| Credentials | Secret store / credential broker | Encrypted at rest; short-lived; never included in task payload/logs |
| Audit events | Append-only event stream/table | Actor, action, target, decision, time, result, correlation ID |
| Backups | Independent encrypted object storage | Manifest, checksums, retention, restore drill |
| Metrics | Monitoring backend | No secrets or source-code payloads |

OpenCode's internal SQLite/session store is not repurposed as the distributed task ledger. The ledger may use a free-tier database only after consistency, quota, retention, backup, and billing-posture tests. If a selected free service cannot provide required transactional behavior, use a local durable database on the primary node with encrypted off-node backups rather than weakening correctness.

## 7. Task ledger state machine

Canonical states:

`created -> validated -> awaiting_approval -> approved -> queued -> leased -> running -> checkpointed -> result_ready -> completed`

Terminal or exception states:

`denied`, `cancelled`, `failed_retryable`, `failed_terminal`, `quota_paused`, `lease_expired`, `reconciliation_required`.

Required fields:
- immutable `task_id`, `idempotency_key`, `requester_id`, creation timestamp;
- repository owner/name and verified GitHub installation/account identity;
- branch, base SHA, permitted path/capability scope;
- requested action set and risk/environment classification;
- approval ID, approver identity, approval scope, expiry, consumption record;
- worker ID, lease expiry, fencing epoch, heartbeat, retry count;
- checkpoint pointer, result/artifact digest, test evidence;
- final status, error code, timestamps, correlation/audit IDs.

Every state transition is validated server-side and committed transactionally. Workers cannot directly edit task ownership, approvals, or audit records.

## 8. Security architecture

### Identity and authentication
- Separate user identity from GitHub repository installation identity.
- Require TLS for every client/control connection.
- Use OpenCode's supported authentication mechanism and a strong stable secret injected at runtime.
- Store no reusable server password in source, issue body, app logs, or worker environment longer than necessary.
- Admin and worker service identities are separate and least-privileged.

### Authorization
- Deny by default.
- Check organization, repository, GitHub App installation, branch, base SHA, and operation scope on every task.
- Treat user-provided repository names, URLs, webhook payloads, and task text as untrusted input.
- Approval must be checked at the executor immediately before each sensitive side effect, not only at task creation.
- No self-approval for actions that require independent approval.
- Explicitly block merge, deploy, production mutation, secret mutation, paid AI activation, and external MCP execution unless the user has separately approved that exact action.

### Worker isolation
- One task per worktree and execution identity.
- Never mount host secrets or Docker socket into untrusted task containers.
- Apply CPU, memory, disk, process, and execution-time limits.
- Restrict outbound network; prevent metadata-service access and local-network pivoting.
- Sanitize repository-controlled scripts/config before execution; treat install hooks and tests as untrusted code.
- Workers return patches/evidence; they do not possess unrestricted control-plane credentials.

### Secret and audit policy
- Inject secrets at runtime from a secret manager or protected host environment.
- Redact Authorization headers, cookies, tokens, passwords, private keys, and provider credentials from logs.
- Rotate credentials after suspected exposure; revoke old credentials and test re-pair.
- Audit approval creation, decision, consumption, credential issuance, worker claim, external write, revocation, and recovery.
- Backups are encrypted before leaving the host; restore keys are stored separately from backup objects.

## 9. Persistence, backup, and disaster recovery

### Persistent layout (logical)

```text
/srv/opencode/
  data/             # OpenCode sessions/database
  config/           # non-secret OpenCode configuration
  workspace/        # repositories and managed worktrees
  tasks/            # only if local ledger fallback is selected
  artifacts/        # bounded task outputs
  logs/             # rotated, redacted logs
  staging/          # temporary restore/test area
```

Secrets are not stored under a Git-tracked directory. Backup encryption keys are not stored beside the encrypted backups.

### Backup contract
- Quiesce or use a documented consistent-snapshot method for SQLite and related files.
- Snapshot OpenCode data, config (excluding runtime secrets), workspace metadata, task ledger, approvals, and required audit records.
- Create a manifest containing versions, timestamps, file sizes, checksums, schema versions, and encryption metadata.
- Encrypt client-side before upload.
- Enforce retention and quota caps; delete only according to the approved retention policy.
- Verify object checksum after upload.
- Perform restore on a clean isolated volume; run database integrity checks and session/workspace reconciliation.
- A backup is not "verified" until restore succeeds.

### Recovery sequence
1. Detect node failure and stop dispatch.
2. Fence/revoke the old node and its credentials.
3. Confirm the old writer cannot resume or reach external write endpoints.
4. Provision a replacement only from an already qualified/approved provider.
5. Restore latest verified backup to a clean volume.
6. Validate OpenCode database, task ledger, approvals, audit sequence, and workspace SHA state.
7. Reconcile in-flight tasks and uncertain side effects manually.
8. Start exactly one OpenCode writer and one coordinator leader.
9. Verify health/auth/Android connection and resume dispatch gradually.
10. Record RTO/RPO from actual drills; do not publish targets until measured.

## 10. Observability and operational controls

| Signal | Probe | Alert condition |
|---|---|---|
| Ingress | HTTPS/TLS probe | DNS/TLS/origin failure |
| OpenCode readiness | Authenticated `GET /api/info` | Unhealthy or auth regression |
| Streaming | Synthetic session/event test | Stream stalls or reconnect fails |
| Coordinator | Leader heartbeat | Missing/duplicate leader |
| Worker pool | Heartbeat + lease age | Stale lease or capacity exhausted |
| Storage | Volume usage/inode checks | Threshold or read-only filesystem |
| Database | Integrity/latency/backup age | Integrity failure or stale backup |
| Quota | Provider usage and hard cap | Threshold reached; pause before limit |
| Security | Auth failures, policy denials, secret scan | Brute force, unexpected access, secret exposure |
| Recovery | Last restore drill | Restore overdue or failed |

Monitoring is evidence of detected conditions, not a substitute for redundancy, repair, or an SLA. External monitoring should use a genuinely free plan and must not trigger paid auto-remediation.

## 11. Availability model and strict-$0 boundary

The architecture is designed for independent remote operation, not guaranteed 24/7 availability. A single free host has a single point of failure. Tunnels, Workers, queues, free inference tiers, and monitors do not remove that dependency.

The operating policy is:
- no qualified compute means no server deployment;
- no card/billing/paid credits/overage;
- quota exhaustion pauses work;
- provider reclaim, sleep, suspension, or account review is treated as an outage;
- no automatic migration to a paid host;
- recovery is cold restore after fencing;
- publish observed availability only after measurement.

A true availability SLA requires a provider commitment or redundant capacity with tested failover. If both must remain exactly $0 and no provider offers durable compute without reclaim, the correct status is **best-effort, not guaranteed 24/7**.

## 12. Implementation sequence and dependency graph

```text
WP-01 Repository + app compatibility baseline
       |
       +--> WP-02 Pinned OpenCode runtime package + persistence tests
       |          |
       |          +--> WP-03 Private ingress + Android device compatibility
       |
       +--> WP-04 Threat model + auth + approval enforcement
       |          |
       |          +--> WP-05 Task ledger + coordinator + credential broker
       |                         |
       |                         +--> WP-06 Isolated workers + GitHub integration
       |
       +--> WP-07 Compute qualification (parallel; approval required for signup)
                  |
                  v
       WP-08 Deploy isolated staging (only after explicit approval)
                  |
       WP-09 Backup/restore + monitoring + failure drills
                  |
       WP-10 T1-T30 acceptance + security review + observation
                  |
       WP-11 Production release packet + explicit user approval
```

Implementation may proceed provider-neutral in a dedicated branch. Staging provisioning, external account activation, secrets, production changes, and deployment remain separate approval gates.

## 13. Release gates

- **Design complete:** this architecture reviewed and accepted as the implementation baseline.
- **Implementation complete:** all services, schemas, policies, tests, and operational runbooks exist and pass CI.
- **Staging accepted:** isolated staging tests T1–T30 pass, Android device compatibility passes, restore and failure drills pass, security review complete, observation period documented.
- **Production approved:** user explicitly authorizes exact provider, cost posture, secrets, DNS, deployment, and cutover.
- **Production released:** deployment and post-deployment checks complete; rollback path verified.

These states must never be collapsed into one "done" checkbox.

## 14. Traceability to acceptance tests

| Architecture area | Acceptance tests |
|---|---|
| Client, ingress, auth, streaming | T1–T8, T24, T26–T27 |
| OpenCode persistence and task lifecycle | T9–T13 |
| GitHub identity, repo scope, credential broker | T14–T15, T28–T29 |
| Approval and policy enforcement | T16 |
| Model allowlist and quota controls | T17–T18, T30 |
| Backup, restore, storage, monitoring, recovery | T19–T23, T21 |
| Logging and secret hygiene | T25 |

## 15. Open decisions (must be resolved with evidence, not assumptions)

1. Exact official Android app package/version/build and supported remote connection/pairing mode.
2. Exact OpenCode server release and container digest to pin.
3. Qualified persistent compute host under strict no-card/no-billing/no-overage policy.
4. Selected ingress provider and Android compatibility.
5. Ledger technology after transactional, quota, retention, and backup tests.
6. Credential broker implementation and supported GitHub App/user authorization flow.
7. Backup destination and encryption-key custody.
8. Worker isolation technology and safe resource limits for the qualified host.
9. Free inference providers/models, privacy suitability, quotas, and hard-disable mechanism.
10. Measured recovery time and recovery point objectives after drills.

No unresolved item is to be silently filled with a paid service, a new account, a production secret, or an untested compatibility assumption.

## 16. Current implementation status

| Area | Status |
|---|---|
| Architecture decisions and target topology | Documented here |
| Research and feasibility analysis | Passes 1–24 documented |
| Exact Android build compatibility | Not tested |
| Qualified strict-$0 compute | Not identified |
| Server container/service implementation | Not started |
| Ingress deployment | Not started |
| Ledger/coordinator/broker/workers | Not started |
| Backup/monitoring/DR implementation | Not started |
| T1–T30 evidence | Not run |
| Staging / security review / production | Not started / not approved |

**Final architecture decision:** build the official OpenCode server as a single-writer remote service behind private authenticated TLS ingress; keep durable state and task orchestration separate; execute repository work in isolated workers with brokered scoped credentials and server-side approvals; encrypt and restore-test backups; fail closed on every quota/security boundary. The Android app is a client only. Strict-$0 hosting remains a provider qualification blocker, not an architectural reason to move the server back onto the phone.
