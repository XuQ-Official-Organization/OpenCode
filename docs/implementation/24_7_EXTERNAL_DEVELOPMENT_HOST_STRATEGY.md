# 24/7 External Development Host Strategy

**Status:** Oracle OCI Always Free A1 selected as a temporary qualification candidate only; provisioning and deployment remain unapproved and pending explicit approval.  
**Date:** 2026-12-16  
**Project:** Independent OpenCode Android App Remote Server  
**Repository:** `XuQ-Official-Organization/OpenCode`  
**Working branch:** `feat/remote-coordinator`

## 1. Decision and objective

The project will continue toward its complete planned scope across Session 1 and Session 2. The scope is not being reduced to an MVP, and the external host is not a replacement for the intended architecture.

The current local/Termux-hosted development arrangement is an availability bottleneck: when the phone or local server disconnects, long-running implementation and remote-server work can be interrupted. The project will therefore assess a **temporary external Linux host** so development and the OpenCode server can remain reachable independently of the Android device.

The Oracle OCI host is explicitly **temporary only**: it is intended to help complete and validate all of Session 1 and Session 2 without depending on a Termux Local Server or on the Android phone acting as the server host. It is a development/qualification bridge, not the permanent hosting decision, not the final production topology, and not a new architectural dependency. It does not change the long-term product requirements or make any feature complete by itself.

## 2. Intended operating model

- Android remains the user's control and client device.
- A remote Linux host runs the qualified OpenCode server runtime and persistent development services.
- GitHub remains the source of truth for code, branches, commits, CI, and Draft PRs.
- Tasks must persist state, logs, checkpoints, and recovery information so Android disconnection does not destroy progress.
- The server must support authenticated HTTPS access, controlled process supervision, restart recovery, durable workspace storage, and observable health.
- Cloudflare may be used only for explicitly approved, isolated project resources. Existing unrelated/protected resources remain untouched.

A 24/7 host alone does **not** prove 24/7 autonomous implementation. Persistent task execution, safe resumption, process supervision, and recovery must be implemented and tested separately.

## 3. Workstream sequencing

### Track A — Temporary host assessment and connection
1. Confirm the actual Linux OpenCode V2 runtime requirements, including CPU architecture, memory, disk, network, and process model.
2. Compare suitable temporary external Linux hosting options.
3. Verify region latency, public ingress, persistent disk, restart behavior, backup/export, account eligibility, and total cost.
4. Identify billing traps, free-tier reclaim/sleep rules, bandwidth limits, and shutdown/deletion behavior.
5. Produce a provider recommendation and a cost ceiling for user approval.
6. Only after explicit approval, provision an isolated host and configure secure access.
7. Connect the Android OpenCode App and verify authenticated end-to-end operation.

### Track B — Session 1 completion
Continue the complete Remote Server implementation: runtime compatibility, authentication, persistent sessions, coordinator, task execution, storage, secure ingress, observability, recovery, backups, and all required integration and security tests. Do not mark components complete without evidence.

### Track C — Session 2 continuation
Continue the planned subsequent system work on the same persistent development foundation. Maintain the full agreed project scope; do not silently defer or omit planned capabilities.

### Track D — production hardening and release
Complete failure/recovery testing, Android compatibility testing, security review, staging verification, production readiness evidence, and post-release verification. Production deployment remains separately approval-gated.

## 4. Preliminary external-host research (2026-12-16)

Earlier discussion did not record a selected hosting provider or an approved price. The current quick research is a **shortlist input only**, not a final vendor decision. Third-party comparison pages can become stale; all prices, eligibility, regional availability, architecture, and terms must be rechecked against official provider documentation before selection.

| Option | Preliminary fit | Main concerns to verify |
|---|---|---|
| Oracle Cloud Always Free VM | Potentially the strongest no-monthly-cost Linux VM candidate if account eligibility and capacity permit; ARM capacity may be sufficient for some workloads. | ARM64 compatibility with the exact OpenCode runtime and dependencies; account/card verification; home-region capacity; idle-instance reclamation; network egress and public IP terms. |
| Google Cloud free e2-micro | Possible lightweight always-on test host. | Very limited memory/CPU and outbound allowance; public IPv4 charges; supported region restrictions. Likely too constrained unless measurements prove otherwise. |
| Render Free | Useful for lightweight web-service experiments, not assumed suitable as the persistent OpenCode host. | Free services may sleep; local filesystem is not durable; resource and bandwidth limits. |
| Railway Free | Useful for a short deployment experiment, not assumed suitable for an always-on server. | Small allowance, service sleep/usage limits, volume constraints, and possible upgrade requirements. |
| Low-cost paid Linux VPS (provider not selected) | Most predictable route to a continuously running, general-purpose Linux host for a temporary period. | Must compare actual monthly price, billing minimum, payment method, region latency to the Philippines, RAM/CPU/disk, bandwidth, backups, and cancellation terms. No purchase is authorized. |

Initial secondary-source reading:
- https://freevpslab.com/posts/free-vps-compared-2026/
- https://fastero.com/blog/free-vps
- https://www.cloudspress.com/9-best-free-linux-vps-services-in-2026-permanent-tiers-trials-and-credits/

These are discovery sources only. Before recommending a provider, validate current details from its official pricing, free-tier, compute, network, and acceptable-use documentation. Do not assume a free app-hosting tier is equivalent to a persistent Linux VPS.


### 4.1 Oracle Cloud Always Free — focused assessment (researched 2026-12-16)

**Preliminary result: technically promising, but not yet approved or guaranteed suitable for uninterrupted 24/7 use.**

Official Oracle documentation currently lists the following Always Free Ampere A1 allowance in the tenancy's home region:

- Up to **2 OCPUs and 12 GB RAM total** on Arm-based `VM.Standard.A1.Flex`. These can be assigned to one VM or split across two.
- **200 GB total block-volume capacity** shared across boot and attached volumes; a default boot volume is approximately 50 GB, so the remaining capacity is limited.
- Up to **10 TB/month outbound transfer** is listed in Oracle's Always Free resources.
- Always Free resources do not expire merely because the 30-day promotional trial ends, provided the resources stay within Always Free limits.
- The $300 promotional credit is separate, time-limited (up to 30 days), and must not be treated as a continuing free compute allowance.

Official references:
- Always Free resources and compute limits: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Free Tier terms and trial: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm
- Oracle Free Tier FAQ: https://www.oracle.com/cloud/free/faq/
- Oracle regions: https://www.oracle.com/cloud/public-cloud-regions/
- Signup requirements and home-region rule: https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm

**Architecture compatibility:** OpenCode's official documentation states Linux ARM64 support, so an Ampere A1 ARM64 VM is a plausible runtime target. This does not yet prove that this project's exact pinned OpenCode V2 build, native dependencies, Node/Bun tooling, or all coordinator components work on A1. A clean ARM64 installation and integration test are mandatory before adoption.
- Official OpenCode docs: https://opencode.ai/docs/
- Official OpenCode repository: https://github.com/anomalyco/opencode

**Region choice is a critical, irreversible signup decision.** Oracle says Always Free compute must be provisioned in the tenancy's home region, and the home region cannot be changed after signup. Oracle's currently published Asia-Pacific commercial region list includes Singapore and Malaysia (Kulai), but does not list a Philippines region. For a user in the Philippines, Singapore is a sensible first latency candidate and Malaysia a secondary candidate; actual latency and whether Ampere A1 Always Free capacity is available must be measured/confirmed. Do not create an account or select a home region until the user has reviewed this choice.
- Oracle region list: https://www.oracle.com/cloud/public-cloud-regions/
- Oracle signup/home-region guidance: https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm

**Important availability risk:** Oracle reserves the right to reclaim Always Free compute instances it classifies as idle. The current documented test is whether, over a 7-day period, CPU utilization at the 95th percentile is below 20%, network utilization is below 20%, and (for A1) memory utilization is below 20%. Therefore Always Free must not be represented as guaranteed uptime or as a contractual 24/7 production service. Do not try to evade reclamation by generating artificial load. The system must tolerate host loss, keep durable backups/checkpoints outside the VM, and support recovery or migration.
- Oracle idle reclamation policy: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm

**Signup and support risks:**
- Oracle says most users need a mobile number and a credit card for account verification. It may place a small temporary authorization hold; Oracle says the card is not charged unless the account is upgraded. Some debit cards with major credit-card network logos and no PIN requirement may work, but acceptance is not guaranteed.
- Free Tier availability and compute capacity are subject to regional and account eligibility. An `out of host capacity` error can prevent VM creation even when the allowance exists.
- Free Tier has no SLA; Always Free-only users are not eligible for Oracle Support service requests.
- Oracle permits one Free Trial/Always Free account per person. Do not attempt duplicate accounts or workaround signup checks.

**Recommendation:** Keep Oracle as the leading **free-first candidate**, with Singapore as the initial region to investigate, but do not call it the final 24/7 host yet. Before provisioning, verify the selected home region, A1 capacity, account eligibility, public ingress/IP costs, current terms, and ARM64 compatibility. If Oracle's idle reclamation or no-SLA risk is unacceptable, compare a small paid VPS with a hard user-approved spending cap and explicit cancellation date. No account creation, resource provisioning, upgrade, or payment is authorized by this assessment.

## 5. Non-negotiable constraints

- No purchase, subscription, paid resource activation, or billing commitment without the user's explicit approval.
- Prefer a genuinely suitable free option if it meets runtime, persistence, security, and availability requirements; do not select a free tier merely because it is free if it sleeps, loses data, or cannot run the workload.
- Any temporary paid option must have a user-approved maximum spend, billing period, and cancellation/decommission plan.
- No R2 dependency.
- Keep Hermes removed; do not reintroduce it.
- Do not reuse or modify unrelated/protected Cloudflare Workers or D1 databases.
- Do not write to staging or production, create Cloudflare resources, alter account settings/secrets, merge PRs, or deploy production without explicit approval.
- Keep external MCP execution disabled unless separately approved.
- Continue using the existing feature branch and Draft PR workflow; do not merge PR #6.
- Do not require the user to keep the Android app open or keep a local Termux process alive for remote work once the external host has been safely provisioned and verified.

## 6. Acceptance criteria for the temporary host

The host is not considered ready until evidence demonstrates:

1. The exact Linux OpenCode server runtime starts successfully on the selected architecture.
2. Authenticated HTTPS access works from the OpenCode Android App.
3. The server and workspace persist across Android disconnect/reconnect.
4. A controlled host/process restart recovers service and task state without silent loss.
5. Long-running task execution produces durable logs and checkpoints and can resume safely.
6. Storage capacity, backup/export, restore, and retention are documented and tested.
7. Monitoring detects unavailable service, unhealthy runtime, and exhausted storage.
8. Resource use and expected monthly cost are measured under representative workload.
9. Security review covers credentials, network exposure, updates, least privilege, and isolation.
10. The user receives the provider, exact price/limits, and lifecycle plan before any paid or external resource is activated.

## 7. Current status

- Strategy decision: recorded.
- Full Session 1 + Session 2 scope: retained.
- Temporary external host candidate: Oracle OCI Always Free Ampere A1 selected for qualification only; not provisioned.
- Provider/pricing research: preliminary; official verification and runtime qualification pending.
- Purchase or paid activation: not approved.
- Cloudflare resource creation or staging writes: not approved.
- Next action: complete Oracle's pre-provisioning checks and runtime qualification plan; obtain explicit approval before signup/provisioning. Maintain a documented migration and decommission plan so the temporary host can be replaced or shut down without losing project state.

## 8. Deep provider qualification and corrected recommendation (2026-12-16)

### 8.1 Project policy discovered in source

The provider recommendation must follow the repository's actual node-qualification policy, not a generic paid-VPS comparison:

- `packages/remote-coordinator/src/compute.mjs` requires a Linux binary, architecture in the allowed set (arm64 or x64), persistent disk of at least 20 GB, daemon permission, no idle sleep/suspend, and measured identity/failure-domain data.
- `packages/remote-coordinator/src/registry.mjs` defines free-service classes A-I and explicitly forbids E/G/H/I under strict zero-paid-service policy. A node outside the allowed free classes cannot qualify.
- The x64 path additionally requires measured SSE4.2, popcnt, AVX, and AVX2 flags. The arm64 path does not use that x64 flag list.
- `packages/remote-coordinator/README.md` specifies Node.js >=24 and built-in `node:sqlite`.
- The pinned OpenCode runtime in `src/supervisor.mjs` is 2.5.1.
- `docs/implementation/NO_R2_STORAGE_AND_BACKUP.md` makes R2 optional/disabled and requires encrypted local snapshots plus encrypted copies on independently qualified nodes.

Therefore, the earlier DigitalOcean $48 compute / $57.60 with weekly backup recommendation is **superseded** for the current strict-$0 architecture. It remains a paid alternative only if the user explicitly changes the zero-paid-service constraint and approves a budget.

### 8.2 Official-source comparison

| Provider / tier | Verified official facts | Qualification result for this project |
|---|---|---|
| Oracle Cloud Always Free Ampere A1 | Up to 2 OCPUs + 12 GB RAM total; 200 GB combined boot/block storage and five volume backups; Linux Arm images; home-region-only. Oracle documents idle reclamation when the 7-day CPU p95, network, and (A1) memory conditions are all below 20%. Home-region capacity can be unavailable. | **Best zero-compute-cost candidate to test**, conditional on region/account/A1 capacity and exact runtime qualification. Not a dependable sole 24/7 host because of idle reclamation and no Always Free support SLA. |
| Google Cloud Free Tier e2-micro | One non-preemptible e2-micro in selected US regions only; 30 GB-month standard persistent disk; 1 GB/month outbound transfer. Free trial credits end after 90 days and trial resources are stopped if not upgraded. | Not suitable as primary host: 1 GB RAM and US-only free-tier regions are poor fit for this workload and Philippines latency. Could only be considered for a narrowly scoped low-resource experiment after cost/network checks. |
| AWS EC2 Free Tier | Current Free Tier page describes $100 signup credit plus up to $100 more, for up to six months; eligibility is limited to listed instance types and free-tier limits. | Time-limited trial/credits, not a persistent always-free server commitment. Not selected. |
| Fly.io Free | Current pricing lists $5/month included usage, requires a credit card, and switches to pay-as-you-go when the allowance is used. Persistent volumes are billed separately; volumes are local to one host and not automatically replicated. | Not a strict-$0 unlimited VM. Not suitable as the required no-billing primary or independent recovery peer without explicit spend approval. |
| DigitalOcean Basic Singapore | Official price table lists 8 GiB RAM / 4 vCPU / 160 GiB SSD at $48/month and 5,000 GiB transfer. Weekly backups add 20% of Droplet cost ($9.60), or $57.60/month before taxes/other add-ons. Its 99.99% SLA applies to infrastructure-level Droplet availability and excludes application/configuration failures. | Technically credible paid fallback, but disallowed by the current strict-$0 policy unless the user explicitly approves changing that policy and a spend cap. |
| Hetzner CCX13 Singapore | Official page lists 2 dedicated AMD vCPU, 8 GB RAM, 80 GB storage; official June 2026 price table lists $63.49/month excluding IPv4. Singapore Cloud advertises 99.9% uptime and 0.5 TB included outbound traffic for the relevant entry range. | Strong dedicated-CPU paid fallback, but disallowed by strict-$0. SLA is lower than DigitalOcean's published Droplet SLA; storage and backup/IPv4 costs need inclusion in a final quote. |

Official references (checked 2026-12-16):
- Oracle Always Free limits and idle reclamation: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Oracle Free Tier eligibility, payment verification, support and account conditions: https://www.oracle.com/apac/cloud/free/faq/
- Google Cloud Free Tier limits and supported e2-micro regions: https://docs.cloud.google.com/free/docs/free-cloud-features
- Google Free Trial closure after 90 days / credits exhausted: https://docs.cloud.google.com/free/docs/free-cloud-features
- AWS current Free Tier duration and limits: https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html
- Fly.io pricing and $5 allowance: https://fly.io/pricing/
- Fly Volumes persistence and non-replication: https://fly.io/volumes/
- DigitalOcean Basic plan pricing: https://www.digitalocean.com/pricing/droplets
- DigitalOcean backup pricing: https://docs.digitalocean.com/products/backups/details/pricing/
- DigitalOcean Droplet SLA and exclusions: https://www.digitalocean.com/sla/cpu-droplets
- Hetzner Singapore Cloud features and SLA: https://www.hetzner.com/cloud-singapore/
- Hetzner Singapore price adjustment: https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/
- Node.js Linux arm64 platform support: https://github.com/nodejs/node/blob/main/BUILDING.md
- OpenCode v2.5.1 release and Linux ARM64 artifact: https://github.com/anomalyco/opencode/releases
- OpenCode remote server pairing/password behavior: https://opencode.ai/docs/cli/web/

### 8.3 Runtime compatibility assessment

Oracle A1 is technically plausible:
- The official OpenCode v2.5.1 release lists a Linux ARM64 (aarch64, glibc) artifact.
- Node.js lists GNU/Linux arm64 as Tier 1, subject to supported kernel/glibc baselines.
- Oracle A1 supports Ubuntu and Oracle Linux images.
- The project permits arm64 and Node.js >=24, so there is no architecture-level blocker identified from the reviewed sources.

This is **documentary compatibility only**, not a passing installation test. The exact pinned OpenCode binary, Node 24 runtime, SQLite module, coordinator tests, supervisor lifecycle, and Android pairing must be tested on a real A1 node before qualification can be upgraded.

### 8.4 Important topology limitation

One Oracle A1 VM can provide up to 2 OCPUs and 12 GB RAM and is the best candidate for a zero-compute-cost primary development host. However, splitting the allowance into two VMs in the same tenancy does not satisfy the repository's strict independence test: the VMs share account and control-plane failure domains. The registry requires separate account, region, host, network path, storage system, control plane, and disjoint upstream dependencies before two nodes count as independent.

Google's free e2-micro is in US regions and has only 1 GB RAM; its current free-tier egress allowance is 1 GB/month. It is not yet a verified full OpenCode standby. Consequently, a genuinely independent primary/standby recovery topology has **not** been demonstrated under strict-$0 constraints.

### 8.5 Corrected decision

**Zero-cost candidate ranking:**
1. Oracle Cloud Always Free Ampere A1 — strongest technical candidate for a single temporary development host; conditional and reclaimable.
2. Google Cloud e2-micro — free but too constrained and geographically poor for primary/standby OpenCode use.
3. AWS EC2 Free Tier — time-limited credits/free-tier window, not a long-term always-free host.
4. Fly.io Free allowance — usage-credit model with card requirement and separately billed persistent storage; not a strict-$0 VM guarantee.

**Reliability conclusion:** No reviewed provider currently proves both (a) strict $0 ongoing cost and (b) reliable, non-reclaimable 24/7 Linux VM service with a fully independent recovery peer. Therefore do not label any option “verified 24/7 reliable” or “production-ready.”

**Practical recommendation:** Oracle A1 is the top candidate for a controlled, temporary qualification experiment only, if the user accepts its documented reclamation/no-SLA risk. It must not become the sole durable copy of sessions or task state. If uninterrupted availability and independent failover are mandatory, the project must either obtain another genuinely independent zero-cost node that passes qualification, or the user must explicitly authorize a paid-host exception with a hard cap and cancellation date. No such exception is currently authorized.

### 8.6 Remaining verification gates

Before Oracle A1 can be marked CONDITIONALLY QUALIFIED or provisioned:
1. Confirm the exact Oracle home-region selection, account eligibility, current terms, and A1 availability without upgrading or creating resources.
2. Verify no unexpected paid network/IP/backup charges can arise under the chosen configuration; configure budget/quota guardrails where available.
3. Test ARM64 Ubuntu image, Node.js 24, OpenCode 2.5.1, SQLite, coordinator tests, and the supervisor.
4. Measure memory/CPU/disk/network under representative Session 1 workload.
5. Verify authenticated remote pairing and secure ingress; keep daemon loopback-bound behind the approved ingress.
6. Verify encrypted snapshot, restore, and off-host copy. Do not claim HA until the independent peer satisfies every failure-domain field.
7. Provide a host-loss recovery procedure and test it.
8. Obtain explicit user approval before account signup if not already present, VM provisioning, paid upgrade, or any chargeable resource.

No account, VM, paid service, production resource, staging resource, or secret was created or changed during this research.

## 9. Follow-up verification: ARM64 release caveat and Oracle storage/region constraints (2026-12-16)

A follow-up review of the current official OpenCode releases narrows the earlier ARM64 conclusion:

- The OpenCode v2.5.1 release page lists Linux ARM64 assets. However, the subsequent `opencode-native 0.1.0-preview.6` release notes explicitly say that the Linux ARM64 file was built the same way but had **not been tested by upstream** for that preview. This is a caution about the native preview client, not proof that the separate pinned Linux server binary fails on ARM64. It means documentary artifact availability must not be promoted to tested compatibility. Qualify the exact pinned server binary and project runtime on an actual A1 VM before marking ARM64 as verified.
- Node.js current platform documentation lists GNU/Linux arm64 as Tier 1 when the kernel is at least 5.14 and glibc at least 2.34. The Node.js v24 migration notes state that prebuilt Linux arm64 binaries continue to be available. The selected Oracle image/kernel/glibc combination must still be checked.
- Oracle's current Always Free documentation specifies a 47 GB minimum boot volume (and 50 GB default), 200 GB total combined boot + block volume capacity, and five total volume backups. A single 50 GB boot volume leaves at most 150 GB for attached block volumes before other volumes/backups and operational needs. This is adequate for a measured test but not evidence that the full workspace will fit.
- Oracle's current commercial region table lists Singapore (`ap-singapore-1`) with one availability domain, and Singapore West (`ap-singapore-2`) with one availability domain. Region availability does not prove A1 capacity in that region. A single-AD region cannot provide same-region multi-AD failover.
- The current official Always Free documentation still documents reclaimable idle compute, 2 OCPU/12 GB total A1 allowance, and 10 TB/month outbound data. These figures should be checked again at account/region selection because Oracle can revise Free Tier limits and availability.

Official references:
- OpenCode release notes/assets: https://github.com/anomalyco/opencode/releases
- Node.js supported platforms: https://github.com/nodejs/node/blob/main/BUILDING.md
- Node.js 24 migration/platform notes: https://nodejs.org/en/blog/migrations/v22-to-v24
- Oracle Always Free compute, volumes, backups, idle policy, and outbound transfer: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Oracle regions and availability domains: https://docs.oracle.com/en-us/iaas/Content/General/Concepts/regions.htm

### 9.1 Updated status

- Oracle A1 remains the first **zero-compute-cost candidate for a controlled qualification test**.
- ARM64 compatibility is now explicitly **DOCUMENTARY / UNTESTED**, not verified.
- Oracle home-region A1 capacity remains **UNVERIFIED** until the account's actual region limits/shape availability are inspected.
- Singapore's published region topology is one availability domain; no same-region multi-AD standby claim is permitted.
- Storage fit is **UNVERIFIED** until the real repository/workspace size and growth rate are measured.
- No region selection, account signup, VM provisioning, paid upgrade, or resource creation is authorized by this research.


## 10. Explicit temporary-host boundary — Oracle OCI (2026-12-16)

### 10.1 Purpose and duration

Oracle Cloud Infrastructure Always Free Ampere A1 is selected **only as a temporary external server candidate** to support the completion, integration, and verification of the full Session 1 and Session 2 work. Its purpose is to remove the current dependency on a Termux Local Server and on the Android phone remaining online as the server host, allowing the Android device to act as a client/control device instead.

This selection is not a decision to make Oracle the permanent infrastructure provider. It is not a commitment to use Oracle in production, and it does not authorize account signup, VM creation, resource activation, or any potentially chargeable action. The temporary period lasts only as long as needed to complete the agreed Session 1 and Session 2 objectives and safely transition to the next approved hosting arrangement.

### 10.2 Independence from Termux Local Server

The completed Session 1 and Session 2 system must not require a Termux Local Server to be running on the user's Android device for its core server, coordinator, persistent task execution, workspace, recovery, or remote access functions.

Acceptance evidence must demonstrate that:
- The external server can start, supervise, and recover the required services independently of Termux.
- The Android app can connect as a remote client while Termux is stopped or unavailable.
- Android disconnection, app closure, device restart, or loss of the phone's network does not terminate server-side tasks or erase durable task/session state.
- Reconnection from Android can inspect and continue eligible work using persisted state, logs, and checkpoints.
- No hidden runtime, authentication, routing, storage, or orchestration dependency silently routes core work back through the local Termux server.

Termux may remain an optional development/debugging tool if useful, but it must not be a required runtime component or single point of failure for Session 1 or Session 2.

### 10.3 No scope reduction or architecture lock-in

Using Oracle temporarily must not reduce, postpone indefinitely, or redefine any planned Session 1 or Session 2 capability. All existing implementation, integration, security, testing, recovery, and acceptance requirements remain in force. Provider-specific configuration must be isolated behind portable deployment/configuration boundaries so the project can migrate to another compliant host without rewriting core coordinator or task-engine behavior.

The temporary Oracle environment must not become the only location holding source code, task state, credentials, logs, backups, or recovery material. GitHub remains the source of truth for code; durable state must have tested export/backup and restore procedures independent of the temporary VM. Do not claim independent disaster recovery until an actually independent recovery destination has passed the repository's failure-domain and restore tests.

### 10.4 Exit, migration, and decommission gates

Oracle's temporary role ends only after all of the following are evidenced:
1. Session 1 and Session 2 implementation and integration acceptance criteria have been completed and verified; no required capability is silently omitted.
2. The selected successor hosting arrangement has been explicitly approved and passes the applicable runtime, security, persistence, availability, and cost gates. If no successor is approved, retain the temporary host only with renewed explicit user approval; do not silently convert it into permanent infrastructure.
3. All required repositories, configuration, non-secret operational state, task/session records, logs, and encrypted backups have been exported or migrated and restore-verified.
4. Credentials and secrets have been rotated or re-provisioned safely for the successor; temporary credentials are revoked after cutover.
5. Android connectivity, server supervision, task continuity, recovery, monitoring, and backup/restore have been verified on the successor.
6. The user has approved the cutover and the exact Oracle shutdown/deletion action.

After cutover approval, decommission only the project-specific temporary Oracle resources. Confirm no required data remains solely on the VM, preserve the agreed evidence/backup records, stop/delete the temporary resources, verify billing is not accruing, and record the final resource inventory. Do not delete unrelated resources or change other Cloudflare/GitHub infrastructure.

### 10.5 Current decision status

- Provider candidate: **Oracle OCI Always Free Ampere A1 (ARM64)**.
- Role: **temporary qualification/development server only**.
- Intended benefit: complete Session 1 and Session 2 without dependence on Termux Local Server or the Android phone as server host.
- Permanent hosting decision: **not made**.
- Production suitability: **not established**.
- ARM64 runtime compatibility and regional capacity: **unverified**.
- Provisioning, signup, paid upgrade, and resource creation: **not authorized**.
- Session 1 and Session 2 scope: **full scope retained; no MVP reduction**.


## 11. Railway — temporary Session 1 / Session 2 continuity option (researched 2026-12-16)

### 11.1 Decision

Railway may be used **temporarily and conditionally** as a short-lived external Linux environment to keep Session 1 and Session 2 development moving when the primary temporary-host qualification path is unavailable. Railway is not selected as permanent infrastructure, not a production hosting decision, and not a substitute for the complete Session 1/Session 2 architecture.

The currently connected Railway account was inspected read-only:
- Account: the user's connected Railway identity.
- Workspace: personal workspace, with zero projects and zero existing services.
- Account plan reported by Railway: Trial.
- Trial credit balance: **US$5.00**; current usage and current bill at inspection: **US$0.00**.
- Railway reports that the workspace has no paid plan and no invoices; usage counts against its trial/free allowance.
- The account billing response reports no configured hard usage cap. Therefore the $5 credit must not be interpreted as a guaranteed hard spending ceiling or permission to incur charges.

### 11.2 Permitted temporary use

The preferred Railway route for a strictly no-card/no-upgrade experiment is Railway's documented temporary VM experience (advertised as up to 2 vCPU, 2 GB RAM, and 60 minutes, subject to current availability and terms). Treat this as an **ephemeral work session**, not a persistent host.

Permitted use, only after the user explicitly authorizes starting it:
- Run a bounded Linux compatibility/build/test or short coding session for Session 1 or Session 2.
- Work from the existing GitHub feature branch and preserve all source changes through reviewed commits/branches; GitHub remains the source of truth.
- Export/checkpoint any generated state, logs, and task progress to approved durable storage before the temporary VM expires.
- Shut down/end the temporary environment when the bounded task is complete.

Do not assume the 60-minute VM preserves its filesystem or processes after expiry. Verify current storage, network ingress, SSH/browser access, and exact lifecycle behavior before relying on it. A temporary VM is useful only if the user can access it through the intended Android-friendly workflow without requiring Termux Local Server.

### 11.3 Hard limits and non-qualification

Railway is **not qualified as the persistent Session 1/Session 2 server** on current evidence:
- The temporary VM is time-limited and must be treated as disposable.
- 2 GB RAM may be insufficient for the full OpenCode runtime, coordinator, build/test workload, and concurrent services; measure actual peak memory before claiming compatibility.
- The Railway Free Plan's ordinary service allowance is materially smaller (up to 1 vCPU and 0.5 GB RAM per service under the currently reviewed terms) and services can sleep or stop when allowance is exhausted. It is not a substitute for a persistent general-purpose development VM.
- Railway's connected Trial account has $5 credit, but the inspected billing record showed no hard usage cap. Do not create a normal service, volume, database, cloud agent, or deployment under that account on the assumption that the credit guarantees a zero bill.
- Do not upgrade, add a payment method, activate paid resources, or continue after free allowance/credit is exhausted.

Official references to re-check immediately before any use:
- Railway Free Plan: https://docs.railway.com/pricing/free-plan
- Railway temporary VM: https://railway.com/free-vm
- Railway pricing: https://railway.com/pricing

### 11.4 Authorization and safety gates

No Railway project, service, volume, database, deployment, automation, or cloud-agent task was created or started during this inspection. No source code or account settings were changed by the Railway inspection.

Before starting even a temporary VM, confirm the exact access method, current free eligibility, expiry, data persistence/export behavior, and that the selected route cannot trigger a charge. If Railway requires use of the connected Trial workspace or any resource with billable usage and no enforceable hard cap, do not proceed under the strict-$0 policy; ask the user to explicitly approve a bounded exception first.

Never store long-lived credentials in an ephemeral VM. Use least-privilege, short-lived credentials where possible; do not expose the OpenCode daemon publicly without authenticated secure ingress. Keep external MCP execution disabled unless separately approved.

### 11.5 Exit condition

Railway's temporary role ends when the bounded Session 1/Session 2 work session finishes, the VM expires, or a safer qualified host becomes available—whichever occurs first. Export and verify all required work before expiry. Do not leave Railway resources running, and do not treat a successful short session as proof of persistent availability, disaster recovery, production readiness, or completion of either session.

### 11.6 Updated provider status

- Oracle OCI Always Free A1: remains the previously documented temporary qualification candidate; not provisioned and not runtime-qualified.
- Railway: **approved in principle as a temporary-only candidate for bounded work**, subject to explicit start authorization and strict no-charge checks; not provisioned.
- Railway connected account: Trial, $5 credit remaining, $0 usage at inspection, no hard usage cap reported.
- Permanent provider: not selected.
- Session 1 and Session 2: full scope retained; no MVP reduction and no feature omissions authorized.


## 12. Authoritative session numbering correction

The authoritative session definitions are in [Project Separation Charter](../PROJECT_SEPARATION_AND_SESSION_CHARTER.md). This section supersedes any earlier session numbering or wording in this host-strategy document.

- **Session 1** is the permanent 24/7 Customized OpenCode App Server. It is the long-term product and must satisfy the full server architecture, security, persistence, recovery, Android validation, staging and production acceptance requirements.
- **Session 2** is the separate OpenCode AI System intended to surpass the capability and performance targets of Fable 5.2 and Astra 6.3. It is not the Session 1 server.
- **Session 3** is this temporary-server research and enablement workstream: find, qualify and, only after explicit approval, use a temporary external OpenCode/Linux server so Session 1 and Session 2 can continue without continual dependence on Termux Local Server.

Accordingly, this document belongs to **Session 3**, not Session 1. Its Oracle, Railway and other provider assessments are temporary-host candidates only. No temporary VM, free trial, ephemeral box or short-lived allowance may be described as the permanent Session 1 server or as proof of Session 1 production readiness.

Session 3 must preserve separate Session 1 and Session 2 workspaces, source-of-truth documents, branches, secrets, task records and acceptance evidence. It may provide shared approved compute, but it does not merge the two product scopes.

All earlier references in this document to “Session 1 and Session 2” as the work supported by the temporary host should now be read as **Session 1 and Session 2 supported by Session 3**. Where the document's Track A describes temporary-host assessment, that is Session 3. Where it describes permanent server implementation, that is Session 1. Where it describes the advanced AI system, that is Session 2.

No approval to create an account, provision a VM, attach a payment method, activate paid resources, deploy production, or modify secrets is implied by this numbering correction.

## 13. Qualification update (2026-12-16) — Oracle A1 disqualified under the no-card rule

Method: read-only verification against official Oracle documentation
(docs.oracle.com). No account was created, no payment method attached, and
nothing was provisioned. Corroborates PR #2 research (Passes 15–24).

Findings:

- **Payment card required at signup (disqualifying).** Oracle's official
  signup procedure ("Sign Up for the Free Oracle Cloud Promotion") requires
  step 4 "Add payment verification method → Credit Card" (PIN-less debit
  cards with a major card logo accepted; a temporary verification hold may
  be placed; Oracle states the card is not charged unless the account is
  upgraded). The card's *requirement* violates the Session 1 no-card rule
  even though no charge is expected. **Verdict: Oracle OCI Always Free is
  NOT qualified under current constraints.** It could only proceed if the
  user explicitly grants a card-verification exception (verification hold
  only; no upgrade/paid activation authorized by that exception alone).
- **Verified free allowances (for the record):** VM.Standard.A1.Flex —
  first 1,500 OCPU-hours + 9,000 GB-hours/month free (≈2 OCPU / 12 GB),
  home region only (immutable after signup); 200 GB Always Free block
  volume in home region (boot volume minimum 47–50 GB); 10 TB/month
  outbound data; "out of host capacity" errors possible in the home region.
- **Idle reclamation (material risk even if the card exception were
  granted):** Oracle may reclaim idle Always Free instances deemed idle
  over a 7-day window (CPU 95th percentile <20%, network <20%, and memory
  <20% for A1 shapes). A mostly-idle OpenCode daemon is exactly the
  profile at risk. Artificial load to defeat reclamation is not an
  accepted mitigation.
- **Railway conflict:** §11.6 above records Railway as "approved in
  principle" on trial credit. The current Session 1 prompt explicitly
  excludes Railway trial credits and any resource depending on an
  unapproved payment method. For execution, the stricter rule governs:
  **Railway trial resources will not be used** unless the user re-confirms
  that exception knowingly.

Result: **no compliant free persistent-Linux candidate is qualified at
this time.** Options requiring a user decision: (1) explicit
card-verification exception for Oracle (hold-only, upgrade still
unauthorized, reclamation/capacity risks accepted); (2) continue Session 3
research for other candidates under the same rules; (3) user-provided
always-on Linux hardware as the G2 node (no card, user-controlled).
Provisioning remains gated in all cases. Evidence level: L0/L1
documentation research only.

## 13.1 Addendum (2026-12-16) — signup-first candidate screen

Method: read-only fetch of official pricing/docs pages (no account created,
nothing provisioned). Screening rule per current Session 1 direction:
ordinary free sign-up/sign-in suffices; no payment card; free-tier limits
(sleep, idle, quotas, ephemeral storage) are accepted and engineered
around, not automatic disqualifiers.

- **Render Free web services — CANDIDATE (signup-only, limits accepted).**
  Official free-tier docs describe creating Free instances after ordinary
  sign-up; exceeding included bandwidth/build minutes without a payment
  method suspends services rather than billing. Limits: 0.1 CPU / 512 MB
  RAM; spins down after 15 minutes without inbound HTTP/WebSocket traffic
  (wake takes ~1 minute); ephemeral filesystem — local files including
  SQLite are lost on restart, spin-down, or redeploy; no persistent disk
  and no SSH/shell on Free; 750 free instance-hours/month; Free Postgres
  expires 30 days after creation. Fit: viable only if durable state lives
  outside the instance (external ledger, e.g. D1) with checkpoint +
  peer/backup recovery on wake, and the daemon tolerates spin-down.
- **Northflank Sandbox — DISQUALIFIED.** Official pricing states a valid
  payment method is required even for the free Sandbox tier.
- **Koyeb — NOT QUALIFIED (unverified).** Pricing page describes
  pay-per-use billing after included monthly free credit; no permanent
  free compute tier and no explicit no-payment-method statement found.
  Requires signup-flow proof of no card + a hard $0 cap before candidacy.
- **alwaysdata Free — DISQUALIFIED (capacity, not cost).** Signup-only
  €0-for-life plan, but 256 MB RAM / ¼ CPU / 1 GB disk is below a viable
  OpenCode daemon + Node footprint.

Interim direction (still gated — account creation and provisioning need
explicit authorization): Render Free compute + external durable ledger
(D1, already in this architecture) + checkpoint/peer backup; accept
spin-down with ~1-minute wake and recovery from checkpoint. Continuity
is best-effort within documented free limits; no 24/7 guarantee is
claimed. Sources: render.com/docs/free, northflank.com/pricing,
koyeb.com/pricing, alwaysdata.com/en/pricing (fetched 2026-12-16).


## 14. Session 3 outcome — Instabox.gg temporary server in use (2026-12-19)

### 14.1 User-reported result

The user reports that the OpenCode Android App has been successfully switched from the prior Termux Local Server workflow to an Instabox.gg-hosted server and is currently using it.

**Status: SUCCESSFUL — temporary access objective achieved, based on the user's direct report.**

### 14.2 Scope and evidence boundary

- Provider currently in use: **Instabox.gg**.
- Workstream: **Session 3 — temporary OpenCode server access**.
- Role: **TEMPORARY ONLY**; this is not a permanent infrastructure selection.
- Evidence level: **USER-REPORTED**. No independent inspection has yet verified account configuration, server endpoint, uptime, CPU/RAM, persistence, restart behavior, security, quotas, expiry, or billing/card terms.
- This success means the user can currently use the OpenCode App through the temporary Instabox.gg server. It does not prove guaranteed 24/7 availability or production suitability.
- The prior Render/Oracle/Railway research remains historical research; it must not override the user's current report that Instabox.gg is the active temporary server.

### 14.3 Relationship to Session 1 and Session 2

- Session 1 remains the permanent 24/7 Customized OpenCode App Server project and the active engineering priority. Its complete architecture, implementation, security, persistence, recovery, staging, production approval, deployment, and post-deployment verification requirements remain unchanged.
- Session 3's immediate temporary-access objective is achieved. Do not continue provider hunting as though no temporary server is available; perform further Session 3 work only when needed for safe verification, troubleshooting, or migration.
- Session 2 remains separate and paused unless the user explicitly reactivates it.
- Do not count Instabox.gg availability as Session 1 implementation progress or as proof that Session 1 is production-ready.

### 14.4 Follow-up verification (read-only first)

If/when verification is needed, inspect and document:
1. Exact provider product/instance type and the endpoint configured in the OpenCode Android App (do not publish credentials or secrets).
2. Runtime/architecture compatibility and actual resource limits.
3. Uptime, sleep/idle behavior, restart/reclamation, and service supervision.
4. Filesystem and database persistence across restart/redeploy; backup/export and restore path.
5. HTTPS/WSS ingress, authentication, access controls, and credential handling.
6. Free-tier eligibility, card requirements, quotas, expiry, overage, billing exposure, and cancellation.
7. A safe migration/exit procedure that preserves all work in GitHub and approved durable storage.

No account changes, provisioning, paid activation, payment-method changes, staging writes, production changes, or destructive actions are authorized by this status update.


## 15. Render Free — reusable temporary OpenCode App Server (2026-12-20)

### 15.1 User decision and role

The user has decided to retain and use Render Free rather than discard the
free-tier offer. Its authoritative classification is:

**Render Free = reusable temporary OpenCode App Server.**

It may be reused for bounded temporary server access, short-term continuity,
integration/connection checks, recovery exercises, and (after all applicable
security and recovery gates pass) temporary live/production-support use.
It is **not** the permanent Session 1 production host and does not satisfy
the permanent 24/7 production requirement. Temporary production-support
use must not be confused with final production release or an authoritative
stateful deployment.

### 15.2 Render resource state

A Render Blueprint was created in the connected Render workspace:

- Blueprint name: `OpenCode App Server - Temporary Free`
- Blueprint ID: `exs-dcjt1556e07s73e4hch0`
- Planned sync ID: `exe-dcjt15d6e07s73e4hd50`
- Repository: `XuQ-Official-Organization/OpenCode`
- Branch / source commit: `feat/remote-coordinator` /
  `849421a8f3a7b5e58c660b6fe0b715ad2b8e5079`
- Blueprint path: `render.yaml`
- Plan: Render Free web service
- Auto-sync: disabled
- Existing resources: create new (no existing Render resource adopted)

The first sync plan succeeded and proposes one Free web service. **The
sync has not been approved or applied; no Render service or deployment
exists yet.** The plan is intentionally held before deployment while
critical recovery/security findings and the required external authority,
peer, and secret configuration are unresolved. The Blueprint is retained
as the reusable deployment definition; do not create duplicate services
for repeated temporary use.

### 15.3 Operating constraints

- Free tier only. No paid upgrade, card/payment-method addition, or billing
  commitment is authorized.
- Render Free web services spin down after 15 minutes without inbound
  traffic and typically take about one minute to wake.
- The service filesystem is ephemeral. Local SQLite and other local files
  must be treated as disposable; never make Render the sole or authoritative
  copy of task/session state, credentials, logs, checkpoints, or backups.
- Required durable state must live on independently qualified storage and
  have a tested export/restore path. A successful Render restart alone is
  not evidence of recovery.
- Keep the service behind the authenticated ingress design in
  `RENDER_FREE_DEPLOYMENT.md`; do not expose the OpenCode daemon directly.
- The free service may be temporarily used as a live endpoint only after
  boot authority, peer recovery, ingress authentication, secrets, and
  rollback have passed their qualification gates. It remains temporary
  and replaceable even during such use.
- Do not represent it as always-on, guaranteed 24/7, or final production
  infrastructure.

### 15.4 Current status and next gate

- Render workspace: connected.
- Reusable Blueprint: created; plan successful.
- Render service/deployment: not created; sync not approved.
- Temporary classification: user-approved and authoritative.
- Paid use: prohibited.
- Next gate: resolve and verify the critical boot-recovery, independent
  failover, checkpoint evidence, snapshot filesystem safety, and timeout
  cancellation findings; qualify D1/peer authority and secret configuration;
  then review and explicitly apply the Free sync when the deployment is safe.
- The existing Instabox.gg endpoint remains the user's current temporary
  OpenCode server until a later cutover is deliberately completed and
  verified. Creating this Blueprint does not change that connection.
