# P12 — Workforce, Provider and Storage Capacity Model

**Status:** Measurement framework and scenario model; no production capacity claim.  
**Scope:** Session 2 — Independent OpenCode AI System.  
**Owner target:** 1,000+ logical agent profiles; one human owner; $0 mandatory spend; Android OpenCode client.  
**Governing rule:** Logical workforce scale is not concurrent execution capacity. Capacity values must be measured on the selected no-card topology and qualified provider accounts before setting operational caps.

## 1. Executive model

The system has four distinct capacity planes:

1. **Catalog capacity:** How many logical profiles, skills, policies and capability definitions can be stored and searched.
2. **Control-plane capacity:** How many tasks, sessions, approvals, queue records, leases, events and metadata operations can be safely handled.
3. **Worker capacity:** How many model/tool tasks can execute concurrently within host CPU/RAM/time/storage/network budgets.
4. **Provider capacity:** How many requests/tokens can be served within current model/account/region quotas and data eligibility rules.

The effective concurrency ceiling is the minimum of all applicable bottlenecks, not the sum of available resources:

`C_effective = min(C_host, C_memory, C_cpu, C_database, C_provider, C_tool, C_policy, C_owner_budget)`

Some limits are per model, provider, task, project or tool. Therefore the scheduler must compute an eligible concurrency value for each task class rather than assume one global number is sufficient.

**No 1,000-worker promise:** 1,000+ means logical profile definitions that can be searched, selected, versioned and instantiated on demand. It does not mean 1,000 simultaneous LLM calls, containers or autonomous loops.

## 2. Capacity vocabulary

| Term | Definition | Must not be confused with |
|---|---|---|
| Logical profile | Versioned role/agent definition with capabilities, policy, prompt and tool references | A running process or provider call |
| Worker instance | Ephemeral execution identity bound to one bounded task assignment | A permanent profile |
| Task node | One independently schedulable unit in a task DAG | A model token or chat message |
| Attempt | One execution attempt for a task node | A guaranteed successful completion |
| Provider request | One API request to one model endpoint | One task; a task may need multiple requests |
| Token budget | Maximum permitted input/output tokens for a task or window | Provider quota availability |
| Active concurrency | Number of currently executing units | Queue length or logical profile count |
| Queue backlog | Accepted work waiting for eligibility/resources | Running work |
| Throughput | Completed/accepted units per time interval | Raw request rate |
| Availability | Whether a capability is presently usable under policy and resource constraints | Provider marketing uptime |
| Degraded capacity | Reduced safe service when host/provider/quota/network is unavailable | Silent success or paid fallback |

## 3. Workforce capacity and admission formulas

### 3.1 Host and worker limits

For worker class (k), measure:
- (M_k): incremental peak resident memory per active worker, including runtime, prompt/context buffers, tool subprocess and response buffering.
- (CPU_k): CPU-seconds per task or measured sustained CPU demand.
- (T_k): wall-clock execution time distribution.
- (D_k): temporary disk/storage per active task.
- (N_k): network/egress demand.
- (M_{base}), (CPU_{base}), (D_{base}): control plane and database baseline.
- (M_{reserve}), (CPU_{reserve}), (D_{reserve}): safety reserve for OS/runtime bursts and recovery.

A memory-derived cap is:

`C_memory = floor((M_limit - M_base - M_reserve) / M_k)`

A disk-derived cap is:

`C_disk = floor((D_available - D_base - D_reserve) / D_k)`

CPU capacity must be derived from measured sustainable utilization and latency/error behavior, not nominal vCPU alone. For CPU-bound workers, estimate:

`C_cpu <= floor((CPU_sustainable_budget * measurement_window) / CPU_seconds_per_task_at_target_load)`

Then validate under mixed workloads; CPU and memory are not perfectly additive and may interact with runtime pauses, I/O waits and provider streaming.

### 3.2 Provider concurrency and token limits

For provider/model (p), track independent constraints:
- requests per minute (RPM);
- requests per day (RPD);
- tokens per minute (TPM);
- tokens per day (TPD);
- simultaneous in-flight requests if provider documents a cap;
- context window and output cap;
- model-specific capability and account/region entitlement;
- cooldown/reset semantics and transient 429/5xx behavior.

A rough sustainable request rate is bounded by:

`RPS_p <= min(RPM_p / 60, TPM_p / (60 * E[tokens_per_request]), RPD_p / 86400, TPD_p / (86400 * E[tokens_per_request]))`

This is a planning bound, not a guarantee: provider limits may be dynamic, shared, bursty or enforced with undocumented behavior. The quota ledger must reserve conservatively and reconcile actual usage where exposed.

Provider concurrency is also limited by response time and acceptable in-flight budget:

`C_provider_p <= sustainable_request_rate_p * measured_mean_service_time_p`

Use Little's Law only as an observed steady-state approximation; validate tail latency, retries, and quota behavior under real conditions.

### 3.3 End-to-end concurrency

For each task class (k):

`C_task_class_k = min(C_host_k, C_provider_eligible_k, C_tool_k, C_policy_k, C_owner_budget_k)`

Admission decision:
- If eligible capacity exists, reserve quota/resources atomically and acquire a fenced lease.
- If capacity is temporarily unavailable, queue or pause with an explicit reason and retry-after estimate only when evidence supports it.
- If policy/provider eligibility fails, block rather than queue indefinitely.
- If the provider is quota-exhausted, do not try another identity/account to evade the quota.
- If all free providers are unavailable, remain queued/degraded or use an independently qualified local path; never silently switch to paid inference.

## 4. Logical profile catalog sizing

Profile catalog size should be modest compared with runtime model inference, but the actual size depends on prompt/tool metadata and indexes.

Estimate catalog storage with:

`S_profiles = N_profiles * (S_profile_metadata + S_profile_version_history + S_capability_links + S_search_index_share)`

For planning only, a compact metadata envelope can be benchmarked at 5–25 KiB per current profile before full version history and index overhead. This is a sizing hypothesis to test, not a measured fact or guaranteed storage requirement.

At 1,000 current profiles, the arithmetic envelope is approximately 5–25 MiB for compact current-profile records, before version history, indexes, attachments, prompts stored separately, audit and database overhead. A catalog load test must include:
- 1,000, 5,000 and 10,000 logical profile definitions as test fixtures;
- listing/search/filter by capability and role;
- profile version pinning and retirement;
- permission/qualification metadata;
- concurrent read and limited owner updates;
- database/index growth and backup impact.

This test does not instantiate workers or contact model providers.

## 5. Task throughput and queue sizing

For measured mean task service time (W) seconds and active concurrency (C), theoretical completion throughput is:

`Throughput_tasks_per_hour ~= C * 3600 / W`

This is a steady-state estimate only. Real throughput is lower due to planning, verification, provider waits, retries, dependencies, approvals, rate limits, cold starts and task heterogeneity.

Queue sizing:
- Queue depth is a product decision and a storage/resource budget, not an unbounded buffer.
- Bound total accepted outstanding tasks, per-project backlog, task payload size, retained output, and maximum task age.
- Store large inputs/outputs as scoped blob references, not queue payload copies.
- Apply backpressure before storage or provider budget exhaustion.
- Separate interactive, background, maintenance and recovery queues to avoid starvation.
- Use aging/fairness and explicit owner priority without bypassing security or quota rules.
- A queued task must show queued, paused, blocked, expired or cancelled accurately; never label it running/completed.

For a queue with arrival rate (lambda) and sustainable completion rate (mu), stability requires (lambda < mu) over the relevant window. When arrivals exceed service capacity, the queue grows; enforce admission, expiry and owner-visible backpressure rather than assuming capacity.

## 6. Scenario matrix — test profiles, not promises

The following concurrency values are controlled test points, not proposed production caps.

| Scenario | Worker concurrency test points | Purpose | Required observation | Exit condition |
|---|---:|---|---|---|
| S0 — Catalog-only | 0 model workers; 1k/5k/10k profile records | Prove logical workforce scale independent of inference | Query latency, DB/index size, profile version correctness | No provider connection; catalog remains responsive |
| S1 — Minimal host | 1 active worker | Establish baseline memory/CPU/latency and failure behavior | Peak RSS, CPU, task latency, DB writes, egress | No OOM, data corruption or unbounded queue |
| S2 — Low concurrency | 2 active workers | Detect contention and lease correctness | Resource slope, DB contention, duplicate attempts | Stale/duplicate worker cannot commit |
| S3 — Moderate concurrency | 4 active workers | Observe saturation and backpressure | P50/P95/P99, CPU/RAM, queue age, provider 429s | Bounded resource use and truthful degraded state |
| S4 — Stress boundary | 8 active workers only if host supports it | Find safe saturation point | OOM/CPU throttling, event lag, storage and recovery | Stop at first safety threshold; no production extrapolation |
| S5 — Provider-limited | Host concurrency above provider quota, simulated | Validate quota-aware scheduler | Reservation races, cooldown, fallback eligibility | No quota overrun by scheduler and no paid route |
| S6 — Host-loss/restart | Any approved test concurrency, then terminate isolated test host | Prove recovery and lease fencing | In-flight state, duplicate attempts, checkpoint consistency | No false completion or stale commit |
| S7 — All-provider outage | Zero eligible providers | Prove graceful degradation | Queue/pause/block states, notifications and resume | No hidden paid fallback or infinite retry loop |

A test point is not automatically safe for production. The production cap is selected below the first observed saturation/failure boundary with an explicit safety margin and repeated evidence.

## 7. Provider qualification and quota model

Every provider/model/account combination must have its own record. A model name alone does not establish entitlement.

Required fields:
- provider, model, endpoint and adapter version;
- owner account and region eligibility status (no secret values);
- official terms, acceptable use, intended-use and data-use references;
- free entitlement classification: recurring free tier vs promotional credit vs trial vs paid;
- card/billing requirement and proof date;
- model capability, context/output limit and modality;
- RPM/RPD/TPM/TPD and whether limits are account/project/model shared;
- quota reset semantics and observed behavior;
- privacy/training/human-review/retention/residency/subprocessor policy;
- adapter conformance and task-specific benchmark evidence;
- last qualification, expiry and requalification triggers;
- allowed data classes and excluded task types;
- owner approval status and live-connection status.

Hard eligibility filters run before model quality ranking:
1. $0/no-card/no-billing and no paid fallback.
2. Legal/terms/region/intended-use eligibility.
3. Data classification and egress policy.
4. Required capability and context size.
5. Current quota/cooldown and reliability.
6. Adapter conformance and security qualification.
7. Only then rank by measured task quality/latency.

Previously researched candidates remain conditional, not approved. Current account/region terms and quota must be revalidated immediately before any owner-approved onboarding. No candidate may be routed live merely because a planning document lists it.

## 8. Storage capacity model

Separate storage budgets:
- relational primary data (sessions, messages metadata, tasks, approvals, leases, audit references);
- message and task content;
- attachments and derivatives;
- memory and knowledge originals;
- FTS indexes and optional vector indexes;
- audit/evidence artifacts;
- logs/metrics;
- backups and exports;
- temporary files and worker scratch space.

For domain (i):

`S_i = count_i * average_size_i * retained_versions_i * replication_factor_i * index_overhead_i`

Total required storage:

`S_total = sum(S_i) + migration_headroom + temporary_working_set + backup_generations`

This formula must avoid double-counting content referenced from multiple tables. Store large payloads once where possible and link by opaque reference/digest.

Measure growth rate:
`G_day = (S_end - S_start) / elapsed_days`

A naive time-to-full estimate is:
`Days_to_full = (S_available - S_reserved_headroom) / G_day`

Do not extrapolate from a short or atypical test without a confidence range. Set admission and retention policies before the store approaches capacity.

### Storage controls
- Enforce per-file, per-task, per-project and global quotas.
- Bound attachment types, extracted text size, tool output, message payload and log volume.
- Use lifecycle policies for scratch data, derivatives, indexes, audit and backups.
- FTS/vector indexes must be rebuildable and deletable with their source.
- Backup generations consume real storage and must be included in the $0 feasibility model.
- If a free storage plan requires a card, billing activation or paid overage, it is ineligible under current constraints.
- No object-storage service is selected until no-card and account-level verification is complete.

## 9. Network, latency and task budgets

Each task profile must define:
- max wall-clock time and queue age;
- max model calls and retries;
- max input/output tokens per call and total;
- max tool invocations, depth and runtime;
- max attachment bytes and extracted bytes;
- max provider egress bytes;
- max memory/CPU/disk scratch;
- cancellation deadline and verification budget;
- approval wait policy;
- checkpoint frequency and resume eligibility.

Streaming response buffers and SSE clients require bounded memory and slow-consumer handling. Mobile network interruption must not cause duplicate task admission or false completion.

Latency reporting:
- measure queue wait separately from execution time;
- report model/provider latency separately from control-plane latency;
- report verification and tool time separately;
- show P50/P95/P99 with sample count, workload and environment;
- distinguish cold-start from warm operation;
- do not present one average as a guarantee.

## 10. Reliability and service objectives

Do not set numeric SLO, RPO or RTO values until a candidate topology has passed measured drills.

Required indicators:
- OpenCode connection/pairing success and reconnect convergence;
- request admission success and duplicate submission rate;
- queue age and oldest accepted task;
- task completion/partial/failure/blocked/cancelled proportions;
- lease expiry and stale commit rejection;
- provider eligibility, quota exhaustion, 429/5xx and fallback rate;
- worker peak memory, CPU throttling, disk headroom and restarts;
- database integrity, transaction errors and migration duration;
- backup age, backup verification and restore success;
- deletion propagation completion and backup expiry status;
- emergency-stop activation and containment time;
- audit/evidence integrity and secret leakage scan results.

For each indicator, record measurement source, aggregation window, denominator, exclusions, alert threshold and owner response. SLOs must reflect free-tier sleep/quotas and must not imply 24/7 availability where it cannot be proven.

RPO/RTO:
- RPO measured by creating acknowledged test writes, simulating loss and measuring recoverable point.
- RTO measured from declared incident to verified service recovery, including data integrity and owner access.
- Repeat drills across host loss, database corruption simulation, provider outage and credential revocation.
- Publish measured distributions and limitations; no design-only RPO/RTO claim.

## 11. $0 economic and eligibility guardrails

The capacity model includes economic eligibility, not only compute.

A candidate is disqualified if it requires:
- payment card or billing activation;
- paid credits, subscription or paid trial;
- automatic paid upgrade or overage;
- paid storage/egress to meet baseline requirements;
- quota circumvention, account rotation or terms violations;
- mandatory paid observability, identity or key-management service.

Free-tier limits, sleep, throttling and daily caps are accepted only if the resulting degraded experience is explicit and safe. The system must fail closed if eligibility changes or a billing prompt appears.

## 12. Measurement and qualification procedure (future gated phase)

1. Freeze a non-production benchmark workload and data classification.
2. Select a candidate runtime only after no-card/account/region verification.
3. Build isolated, synthetic test fixtures; no personal or secret-bearing data.
4. Record exact host plan, CPU/RAM/storage, region, runtime version and terms snapshot.
5. Run catalog-only scale tests at 1k/5k/10k profiles.
6. Run worker concurrency points S1–S4, increasing only after safety checks.
7. Simulate provider quotas, 429/5xx, cooldown, network loss and all-provider outage.
8. Run storage growth, retention, backup and isolated restore tests.
9. Run emergency-stop, cancellation, lease-expiry and stale-worker tests.
10. Derive production caps below observed saturation with documented headroom.
11. Obtain separate owner approval before any external account connection, staging write or live inference.
12. Requalify when plan, terms, quota, region, version or workload materially changes.

No test in this document authorizes live external calls or writes.

## 13. Required capacity evidence artifacts

- CAP-001: 1k/5k/10k logical profile catalog benchmark.
- CAP-002: baseline host resource profile with zero workers.
- CAP-003: per-worker memory/CPU/disk/network profile by task class.
- CAP-004: concurrency sweep with P50/P95/P99 and saturation point.
- CAP-005: provider/model quota qualification and simulation.
- CAP-006: queue stability, backpressure and fairness report.
- CAP-007: storage growth, retention and backup footprint report.
- CAP-008: host restart/loss and lease-fencing report.
- CAP-009: provider outage/all-provider unavailable report.
- CAP-010: backup restore, RPO/RTO and deletion replay report.
- CAP-011: emergency-stop and cancellation containment report.
- CAP-012: no-card/$0 account/region eligibility dossier.
- CAP-013: measured production-cap recommendation with safety margin and reviewer sign-off.

## 14. Open parameters — intentionally not guessed

| Parameter | Current status | Required evidence |
|---|---|---|
| Selected hosting topology and plan | Unselected | P9 alternatives + account/region no-card proof |
| Host CPU/RAM/disk/network | Unknown | Actual plan allocation and measurement |
| Baseline process memory | Unknown | Runtime idle profile |
| Incremental worker memory by task class | Unknown | Isolated worker measurements |
| Safe active concurrency | Unknown | Concurrency sweep and failure boundary |
| Provider RPM/RPD/TPM/TPD | Account/model-specific; unapproved | Current official terms + account observation |
| Task token budgets | TBD | Task taxonomy, context size and quality/cost measurements |
| Queue maximum depth/age | TBD | Storage and user-wait requirements |
| Attachment size/type caps | TBD | Android client, host and provider constraints |
| Storage/backup capacity | Unknown | Selected eligible storage and restore test |
| Retention durations | Owner decision pending | Privacy/use/storage analysis |
| SLI/SLO thresholds | TBD | Actual topology measurements |
| RPO/RTO | Unmeasured | Repeated recovery drills |
| Production concurrency cap | Not set | CAP-001..CAP-013 evidence |

## 15. Exit criteria

- [ ] Catalog capacity is tested independently of inference.
- [ ] Every worker class has measured resource profile.
- [ ] Concurrency limits are derived from measured bottlenecks with headroom.
- [ ] Provider limits are model/account/region-specific and current.
- [ ] Scheduler enforces quota reservation, fairness, backpressure and no-paid fallback.
- [ ] Queue, storage, attachment, log and backup budgets are bounded.
- [ ] No-card/$0 eligibility is proven for selected services.
- [ ] Recovery, deletion, emergency-stop and degraded modes are tested.
- [ ] SLI/SLO/RPO/RTO are evidence-based and owner-reviewed.
- [ ] All capacity evidence is linked to P1 requirements, P4/P6/P9 contracts, P10 tests and P11 release gates.

**Current exit status: NOT MET.** No topology has been selected, no runtime has been measured and no production concurrency/availability claim is authorized.

## 16. Explicit non-actions

No source code, tests, migrations, database, original session, app, server, provider account, credentials, MCP, staging or production resource was changed. No live inference, PR merge or deployment occurred.
