# 24/7 External Development Host Strategy

**Status:** Decision recorded; provider selection and deployment are pending assessment and explicit approval.  
**Date:** 2026-12-16  
**Project:** Independent OpenCode Android App Remote Server  
**Repository:** `XuQ-Official-Organization/OpenCode`  
**Working branch:** `feat/remote-coordinator`

## 1. Decision and objective

The project will continue toward its complete planned scope across Session 1 and Session 2. The scope is not being reduced to an MVP, and the external host is not a replacement for the intended architecture.

The current local/Termux-hosted development arrangement is an availability bottleneck: when the phone or local server disconnects, long-running implementation and remote-server work can be interrupted. The project will therefore assess a **temporary external Linux host** so development and the OpenCode server can remain reachable independently of the Android device.

The temporary host is an execution and continuity environment. It does not change the long-term product requirements or make any feature complete by itself.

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
- Temporary external host: desired, not yet selected or provisioned.
- Provider/pricing research: preliminary; official verification pending.
- Purchase or paid activation: not approved.
- Cloudflare resource creation or staging writes: not approved.
- Next action: complete a provider comparison against the actual OpenCode runtime requirements and return a recommendation with verified official sources, total cost, risks, and a temporary shutdown plan.