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