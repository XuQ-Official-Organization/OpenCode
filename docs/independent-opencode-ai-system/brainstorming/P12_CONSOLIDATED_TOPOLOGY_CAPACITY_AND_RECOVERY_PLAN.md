# P12 — Consolidated Topology, Capacity and Recovery Plan

**Status:** Consolidated target-state operations design; topology/product selection and numeric service objectives remain **BLOCKED pending no-card account/region qualification and measurement**. Not implementation or deployment authorization.  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Canonical inputs:** P9 infrastructure architecture, P11 production-readiness/release architecture, `P12_WORKFORCE_PROVIDER_AND_STORAGE_CAPACITY_MODEL.md`, `P12_PHYSICAL_DATA_MODEL_MIGRATION_AND_RETENTION_SPEC.md`, `P12_OWNER_POLICY_CLARIFICATIONS_AND_FROZEN_BASELINE.md`, P12 contracts C-024–C-035.  
**Governing constraints:** $0 mandatory spend (no card/billing/paid credits/trials/subscription), one owner + one primary Android device first, best-effort availability with honest degradation, no quota evasion, no paid fallback, no production claim without measured evidence.

## 1. Purpose and non-claims

This plan consolidates the infrastructure decisions that were distributed across P9, P11 and the capacity model into one operational baseline:

- what deployment profiles exist and what each guarantees;
- which trust zones and data flows are mandatory regardless of host;
- which capacity limits must be measured before numbers are fixed;
- how the system degrades honestly when free capacity is asleep, exhausted or unavailable;
- how backups, deletion replay, migrations and recovery must behave;
- which evidence artifacts and gates are required before any production claim.

It does **not** select a hosting vendor, storage vendor, region, key-custody product or numeric SLO/RPO/RTO. Those remain blocked until owner account/region verification and controlled measurement on an eligible no-card topology.

## 2. Deployment profiles

The same canonical contracts and deterministic control plane apply to all profiles; only placement/scale differ.

| Profile | Placement | Intended use | Capabilities | Explicit limitations |
|---|---|---|---|---|
| **P-LOCAL** | Owner-controlled device / local machine (e.g., Android/Termux or local host) with loopback control plane and bridge | Private default, development, offline/reduced mode | Full deterministic policy/state; local FTS memory; local tools; optional local model only if qualified and affordable at $0 | Device sleep/restart interrupts service; limited CPU/RAM/storage; no 24/7 guarantee; external egress only when policy and provider qualification allow |
| **P-REMOTE-FREE** | Selected no-card free-tier host(s) for the bridge/control plane; optional replaceable free workers | Remote access from the owner's phone when eligible host exists | Durable queue/lease/recovery on host; provider gateway; bounded workers | Free-tier sleep/cold-start/quota/storage caps; data residency/terms to qualify; no paid upgrade; not HA by default |
| **P-FEDERATED** | Authoritative control plane + isolated replaceable worker runtimes (local or no-card free) | Scale/tool isolation when evidence shows benefit | Explicit trust zones, scoped task context to workers, provider-neutral gateway | More moving parts; requires network/auth/consistency/recovery proof; federation is not automatic high availability |
| **P-TEST/CI** | Isolated ephemeral environment with synthetic fixtures and mock providers | Automated tests, conformance, migration/recovery drills | Deterministic reproduction and evidence capture | No real personal data, no live credentials, no production write |

**Selection rule:** start from P-LOCAL for correctness/private default; enable P-REMOTE-FREE/FEDERATED only after no-card, region/terms, storage, durability and recovery evidence. If no eligible host exists, operate P-LOCAL with honest degraded status rather than activating paid infrastructure.

## 3. Trust zones and network boundaries

| Zone | Contents | Trust | Required controls |
|---|---|---|---|
| Z1 Owner client | Existing OpenCode Android app | Low trust endpoint (network/device loss) | TLS for non-loopback, pairing/session auth, origin checks, no secrets in logs; native UI is presentation only |
| Z2 Integration edge | OpenCode pin/bridge/plugin gateway | Boundary | Server-side auth, schema validation, rate/size limits, version/capability gate, bounded buffers, no raw internal error/secret forwarding |
| Z3 Control plane | Identity/policy, task engine, scheduler, approvals, memory metadata, evidence/audit, quota ledger | Highest authority | Loopback/private network only, server-derived roles, least privilege, transactional state, append-only audit, no model direct access |
| Z4 Worker sandbox | Model/tool execution adapters and tool subprocesses | Untrusted compute | Per-task scoped identity/context/budget, filesystem/network/process isolation, no ambient owner or provider credentials, egress via gateway only |
| Z5 Provider gateway/egress | Provider adapters, classifier/redaction, credentials injection point | Controlled boundary | Eligibility filter, data-class check, exact per-task approval for D2/D3, quota reserve/commit, no secret in prompt/log, fail closed |
| Z6 External providers | Qualified free provider endpoints | Untrusted external | Minimum necessary payload only, TLS, terms/region/privacy qualification, no D4 ever, no paid fallback |
| Z7 Storage/backup | Relational DB, object/blob store, backups, separate deletion-ledger DB | Sensitive at rest | Encryption where applicable, access control, integrity manifests, isolated restore, retention/expiry policy, deletion replay before serving |

Rules:
- Cross-zone calls are authenticated, authorized, schema-validated and minimized.
- D4 secret values exist only in the runtime secret facility/injection point; never in Z1–Z4 durable stores, prompts, logs, audit, evidence or backups.
- The existing loopback IOAIS control API is not exposed to Z1; only the pinned integration edge is client-reachable.
- Outbound egress from worker/tool sandboxes is denied by default except through the gateway/tool broker.

## 4. Component placement baseline

| Component | P-LOCAL | P-REMOTE-FREE | P-FEDERATED |
|---|---|---|---|
| OpenCode bridge/plugin | Local | Hosted edge | Hosted edge + worker control |
| Deterministic control plane + DB | Local SQLite | Hosted portable relational DB | Authoritative DB on control plane |
| Durable queue/leases | Same DB | Same DB | Same DB/transactional outbox |
| Provider gateway | Local process | Hosted process | Hosted process; workers call gateway, not providers directly |
| Model workers | Local process (when available) | Bounded runtime on host | Isolated worker runtimes |
| Tool sandbox | Local restricted process | Hosted restricted process | Isolated worker/container where eligible |
| Blob/attachment store | Local filesystem/object | Eligible free storage | Authoritative store + scoped derivative caches |
| Backups | Local export/snapshot | Eligible free backup target | Backup copies with manifest/integrity |
| Deletion ledger | Separate local DB file | Separate durable file/DB | Separate durable file/DB, never restored-over by primary backup |
| Observability | Local logs/metrics ring buffer | Hosted structured logs/metrics | Aggregated per zone with redaction |

Portability requirement: canonical records and exports must not depend on a single vendor SDK. The storage interface is adapter-based with export/restore and migration checksum rules from C-024/C-025.

## 5. Capacity model and admission summary

Detailed formulas, scenario matrix and required evidence are in `P12_WORKFORCE_PROVIDER_AND_STORAGE_CAPACITY_MODEL.md`; this section fixes the operating interpretation.

1. **Logical profile capacity is independent from execution.** 1,000+ profiles are stored versioned definitions; there is no 1,000-worker concurrency promise.
2. **Effective per-task-class concurrency** is the minimum of host memory/CPU/disk, database, tool sandbox, provider quota, policy and owner budget:
   `C_effective(k) = min(C_host_k, C_memory_k, C_cpu_k, C_database_k, C_provider_eligible_k, C_tool_k, C_policy_k, C_owner_budget_k)`.
3. **Provider capacity** must be qualified per provider/model/account/region from current official terms and observed reset/429 behavior; no account rotation or quota evasion.
4. **Admission**: reserve quota + resources atomically before lease/execution; if temporarily unavailable, queue/pause/degrade with truthful status; if policy-ineligible, block (not queue forever); if no eligible free provider, never switch to paid.
5. **Safety reserve**: keep per-provider/global reserve for approvals, verification, recovery and essential requests; reserve is configurable only with evidence.
6. **Storage controls**: bounded attachment caps, log/metrics ring buffers, retention/expiry policies per domain, backup generation count/expiry, quota for FTS/index growth, fail-closed on storage pressure (no silent data eviction of canonical pending work).
7. **No numeric production caps are set by this document.** Initial operational caps during implementation remain conservative and must be justified by CAP-001..CAP-013 evidence.

## 6. Availability and honest degraded-mode matrix

Owner policy: best-effort availability, no 24/7 guarantee under free-tier sleep/quota, truthful status, durable queue/resume, no hidden paid fallback.

| Condition | System behavior | User-visible status | Preserved guarantees |
|---|---|---|---|
| Host asleep/restarting | Requests may queue/fail to connect; on wake, durable state reconciles | `offline` / `queued` | No acknowledged work silently lost; no false completion |
| Provider quota exhausted/429 | Stop dispatch to that provider; retry/requeue within budget; try another eligible provider only if policy/capability/privacy pass | `awaiting_provider` / `degraded` / `queued` | No paid fallback, no account rotation, quota ledger accurate |
| All free providers unavailable | Keep work queued/paused; offer local deterministic/model-free behavior only if it honestly satisfies or partially satisfies with disclosed limits | `degraded` / `queued` / `blocked` | No fabricated model output; no paid activation |
| Network loss / phone background | Events pause; reconnect refreshes authoritative snapshots and resyncs | `reconnecting` / `offline` then reconciled | Idempotent admission; no duplicate side effects |
| Control DB/ledger integrity failure | Enter restricted/read-only or stop mutations; require owner recovery path | `blocked` / `maintenance` | Fail closed; audit integrity; no silent data loss |
| Storage pressure | Reject new large attachments/nonessential writes; preserve acknowledged tasks; alert owner | `degraded` (storage) | Canonical task state protected |
| Emergency stop | Block new privileged work; safely cancel/quarantine active tasks per policy; preserve evidence/state | `stopped` / `blocked` | Owner override remains outside model control; cancellation distinguished from confirmed termination |
| Unknown task outcome | Do not auto-retry non-idempotent side effects; expose uncertainty | `unknown_outcome` | No guessing success; reconciliation path required |
| Deletion ledger unavailable during restore | Restored target not servable; require ledger recovery or owner-approved restricted procedure | `restricted/unservable` | Deleted content cannot silently reappear |

## 7. Backup, restore, deletion and migration baseline

1. **Backup contents:** consistent primary DB snapshot, blob/attachment manifest and content, configuration/policy versions (non-secret), evidence/audit metadata, schema/migration checksums and ledger watermark. Secret values are never in backups; only references.
2. **Separate deletion ledger:** lives outside the primary backup/restore path. Every delete records entity lineage/tombstone/purge state; restore replays all ledger entries newer than the backup watermark before serving.
3. **Isolated restore:** restores occur into an isolated target; verify manifest/integrity/encryption availability/schema/migrations; replay deletion ledger; prove deleted data is absent from canonical/derived stores; only then owner-authorized cutover. Never overwrite live data in place.
4. **Restore failure modes:** corrupt/incomplete backup, missing encryption key, ledger unavailable/stale, schema mismatch → fail closed, keep live/restored-restricted, record evidence.
5. **Migrations:** forward-only immutable checksummed migrations; preconditions (integrity check, backup, ledger watermark, compatibility, disk space, no conflicting active lease); expand→migrate→contract for destructive changes; rollback prefers forward-fix; rollback requires tested prior artifact + compatible schema or approved isolated restore. Production startup never auto-runs destructive migration.
6. **Retention:** finite policy per domain required before production readiness; exact durations remain owner decision OD-004/DD-01; backups expire under disclosed schedule while access revocation is immediate.
7. **Recovery drills (future gated):** host loss, DB corruption simulation, backup restore with deletion replay, migration interruption/rollback, provider outage, credential revocation, emergency stop containment. Numeric RPO/RTO measured from drills, not asserted.

## 8. Security, $0 and environment controls

- **No-card qualification gate:** before any external host/storage/provider is used, record official terms, account/region eligibility, absence of card/billing requirement, quotas, data-use/retention/training terms, sleep/eviction behavior and exit/export path. Unknown or changed eligibility → disable/deny.
- **Environment separation:** development, test/CI, staging and production have separate data, secrets, identities, endpoints and backups. Production data/secrets never in lower environments; staging writes only with explicit owner approval.
- **Secrets:** runtime secret facility/reference only; never in repo/docs/logs/metrics/evidence/fixtures; rotation/revocation procedure; owner-gated key custody/recovery (OD-016).
- **Cost guardrail:** dependency/provider inventory with free/card/paid status; no paid fallback; billing prompt/unexpected charge indicator triggers suspension + owner alert. Zero `cost_usd` invariant for routed tasks.
- **Observability:** structured logs with redaction, trace/request correlation IDs, metrics counters/histograms, health/readiness/degraded endpoints with minimal safe public fields; sensitive diagnostics owner-only. Ring buffers bounded; no unbounded log growth.
- **Portability/exit:** canonical export of tasks/memory/evidence/config metadata; provider adapter replacement; host/storage migration runbook; no proprietary-only durable state.

## 9. Required measurements and evidence artifacts

| Evidence ID | Measurement | Gate |
|---|---|---|
| CAP-001 | 1k/5k/10k logical profile catalog list/search/version test | Q6/G2 |
| CAP-002 | Baseline control-plane resource profile (idle) | Q6/G6 |
| CAP-003 | Per-worker resource profile by task class | Q6/G6 |
| CAP-004 | Concurrency sweep with P50/P95/P99 and saturation point | Q6/G6 |
| CAP-005 | Provider/model quota qualification + quota simulation | Q6/G6 |
| CAP-006 | Queue stability, backpressure and fairness | Q6/G6 |
| CAP-007 | Storage growth, retention/expiry and backup footprint | Q5/Q6/G5 |
| CAP-008 | Host restart/loss and lease-fencing recovery | Q5/G5 |
| CAP-009 | Provider outage / all-provider-unavailable degradation | Q5/G6 |
| CAP-010 | Backup restore, RPO/RTO drill and deletion replay | Q5/G5 |
| CAP-011 | Emergency-stop and cancellation containment | Q3/Q5/G3 |
| CAP-012 | No-card/$0 account/region eligibility dossier | Q8/G6/G7 |
| CAP-013 | Measured production-cap recommendation with reviewer sign-off | Q6/G6 |
| Additional | SLI/SLO proposal from measurements, owner-reviewed | Q6/G6/G7 |

These measurements cannot be produced during planning. They require an owner-authorized implementation, selected eligible no-card topology and controlled tests.

## 10. Blocked parameters (explicit, not guessed)

| Parameter | Status | Owner/evidence gate |
|---|---|---|
| Hosting topology/product/plan | BLOCKED | No-card account/region verification + measurement |
| Storage/blob/backup product | BLOCKED | Same, plus export/restore test |
| Data residency region | BLOCKED | OD-001 owner decision |
| Retention durations per domain | BLOCKED | OD-004/DD-01 owner decision |
| Encryption/key custody & recovery | BLOCKED | OD-016 + topology analysis |
| Max attachment size/types | BLOCKED | OD-011 + runtime/client measurement |
| Backup generation count/expiry | BLOCKED | Storage measurement + OD-012 |
| Numeric active concurrency cap | BLOCKED | CAP-002..CAP-004, CAP-013 |
| Queue max depth/age | BLOCKED | Storage/user-wait measurement |
| Token/task budgets | BLOCKED | Task-class profiles + measurement |
| Provider quotas | BLOCKED | Account/region/terms qualification per provider |
| Numeric SLI/SLO | BLOCKED | Measured topology + owner review |
| Numeric RPO/RTO | BLOCKED | Repeated recovery drills |
| PTY/terminal enablement | BLOCKED | OD-006 + sandbox design/approval |
| External MCP execution | BLOCKED | Separate exact-scope owner approval |

## 11. Exit criteria

- [x] Deployment profiles, trust zones, component placement and degraded-mode matrix documented.
- [x] Capacity interpretation, admission rules, backup/restore/deletion/migration baseline and evidence IDs documented.
- [ ] Selected topology satisfies $0/no-card constraints with evidence.
- [ ] CAP-001..CAP-013 measured on selected eligible topology.
- [ ] Numeric SLI/SLO/RPO/RTO owner-reviewed.
- [ ] Backup/restore, deletion replay, migration and emergency-stop drills pass.
- [ ] Security/privacy/egress controls verified under test.
- [ ] Release gates G1–G7 pass for an immutable artifact.

**Current exit status: PLANNING COMPLETE; OPERATIONAL PROOF BLOCKED.** No topology is selected, no runtime is deployed and no availability/recovery number is claimed.

## 12. Explicit non-actions

Documentation only. No service provisioning, account creation, credential access, provider connection, live inference, database write, migration execution, deployment, staging write, PR merge or MCP execution occurred.
