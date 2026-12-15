# Zero-Cost 24/7 OpenCode Infrastructure — Research & Implementation Plan

**Research date:** 2026-12-15  
**Repository:** `XuQ-Official-Organization/OpenCode`  
**Status:** Research baseline; no infrastructure provisioned, no paid service enabled, no existing Termux data changed.  
**Decision standard:** $0 recurring spend, no paid AI/API, persistent OpenCode server, Android remote access, GitHub personal + organization support, explicit human approval for sensitive actions.

> **Executive conclusion:** A best-effort $0 architecture is feasible to prototype, but no combination of third-party free tiers can honestly guarantee uninterrupted 24/7 availability, unlimited compute, unlimited model inference, and permanent quota-free service. The strongest candidate is an OCI Always Free Ampere A1 VM for the persistent OpenCode process, with Cloudflare/GitHub free services handling edge access, events, scheduling, and small metadata—not as a replacement for the long-running OpenCode host. OCI's published idle-reclamation policy and regional capacity mean this remains best-effort, not an SLA. If strict uninterrupted 24/7 is non-negotiable, the zero-cost requirement and the availability requirement conflict.

## 1. User requirements and non-negotiable constraints

### Functional target

- Run the **actual OpenCode Server** remotely; the Android OpenCode App is a client/control surface.
- Keep the server available while the Android phone is off or Termux is closed.
- Persist OpenCode sessions, database, global configuration, credentials, project workspaces, Git worktrees, logs, and task state across restarts/redeployments.
- Support repositories accessible through both personal GitHub identity and GitHub App installations for organizations.
- Support scheduled and event-driven automation with bounded retries and durable task state.
- Keep a human approval gate before any external write, push, PR creation/update, merge, deployment, production mutation, secret change, paid AI activation, or MCP execution.
- Keep current Termux installation intact as a recovery/secondary environment.
- Enforce a hard $0 policy: no paid plan, no billing upgrade, no pay-as-you-go fallback, no automatic spending, no paid AI/API.

### Operational constraints

- Android-only administration must be possible for routine operation.
- No local terminal should be required for routine use; initial provisioning may need a provider dashboard or a guided one-time setup.
- Never expose the OpenCode server port publicly without authenticated, encrypted access.
- Never put provider credentials, GitHub tokens, server passwords, or private keys in GitHub docs, repository variables, logs, task payloads, or chat.
- A free quota exhaustion event must fail closed, queue work, and notify the owner. It must not silently switch to a paid model or paid resource.

## 2. Architecture recommendation

### Proposed best-effort $0 topology

```text
                     GitHub (personal + organizations)
                                  |
                         webhooks / issue events
                                  |
                       Cloudflare Worker (edge)
                                  |
                 D1 metadata / Queue / durable event ID
                                  |
                    authenticated outbound pull
                                  |
Android OpenCode App <---- HTTPS / WSS ---- Cloudflare Tunnel
                                  |
                       OCI Always Free VM (candidate)
                       Linux ARM64 / Docker Compose
                                  |
                       OpenCode Server (pinned)
                         |       |        |
                    persistent  |     task runner
                    block volume |        |
                         |       |    approval gate
                  sessions/db   |        |
                  config/secrets|   isolated Git worktrees
                  workspace     |        |
                                |   GitHub API / Bridge
                                |
                  free-tier inference adapters
                  (only while quota is available)
```

### Responsibility split

| Component | Recommended responsibility | Must not be used for |
|---|---|---|
| OCI Always Free A1 VM | Persistent OpenCode server, agent processes, workspace, Docker/systemd supervision | Guaranteed SLA or unlimited capacity |
| Cloudflare Tunnel | Private inbound path to the VM; no direct public OpenCode port | Running the OpenCode process |
| Cloudflare Worker | Webhook verification, event normalization, small routing logic | Long-running coding sessions |
| Cloudflare Queues | Short-lived event dispatch/retry; free retention is limited | Sole source of truth for long-lived task history |
| Cloudflare D1 | Small task metadata, deduplication keys, audit references, scheduler state | Large repository files or session database |
| Cloudflare R2 | Encrypted backups/artifacts within free allowance | Unlimited backup retention |
| GitHub Actions | Repository CI, scheduled wake-up/poll requests, maintenance checks | Persistent OpenCode daemon |
| GitHub repository | Source, versioned non-secret configuration, docs, workflow definitions | Secret storage or runtime database |
| Termux | Preserved fallback, recovery client, emergency maintenance | Primary 24/7 host |
| AI providers | Model inference only within verified free quota | Guaranteed unlimited inference |

**Why this split:** OpenCode is a persistent server application with a database and configuration directories. Cloudflare Workers and GitHub Actions are request/job execution platforms with bounded runtime/quotas; they complement rather than replace the server host.

## 3. Free-tier feasibility matrix

The following is a point-in-time assessment, not a promise that providers will keep the same terms. Recheck each provider's official pricing and terms immediately before provisioning.

| Provider / product | Potential $0 use | Material constraints | Decision |
|---|---|---|---|
| Oracle Cloud Infrastructure Always Free | A1 Ampere compute allowance up to 2 OCPUs / 12 GB RAM total; 200 GB block volume allowance, subject to shape/boot-volume allocation | Home-region capacity can be unavailable; signup commonly requires phone and card verification; idle compute may be reclaimed under Oracle's published 7-day CPU/network/memory criteria; no production SLA implied | **Primary candidate**, only after account eligibility and region capacity are confirmed |
| Cloudflare Workers Free | Edge API/webhook handler; 100,000 requests/day; 10 ms CPU per invocation; 5 Cron Triggers/account | CPU and request limits; not a VM; no arbitrary long-running process | **Use for edge orchestration** |
| Cloudflare Queues Free | Event handoff and retry | Free-plan message retention is 24 hours; consumers have bounded execution; not durable long-term task history | **Use as transport, persist task state elsewhere** |
| Cloudflare D1 Free | Up to 10 DBs; 500 MB per DB; 5 GB total account storage; 5M rows read/day; 100K rows written/day; 7-day Time Travel | Queries fail after daily free limits; not suitable for large blobs/session DB | **Use for metadata only** |
| Cloudflare R2 Free | 10 GB-month Standard storage; 1M Class A and 10M Class B operations/month; no egress fee | Exceeding included usage can incur charges if billing is enabled; keep billing disabled and monitor usage | **Use for bounded encrypted backups/artifacts** |
| GitHub Actions Free | Public-repo standard runner usage is free; Free private repositories have included monthly minutes | Private repo minutes/storage are capped; runners are ephemeral and time-limited; not a daemon | **Use for CI and short scheduled triggers** |
| Render Free | Free web service for tests | Spins down after 15 minutes idle; ephemeral filesystem; no persistent disk; free Postgres expires after 30 days; monthly hours capped | **Reject for OpenCode primary server** |
| Koyeb Free Instance | Small free service for prototypes | Automatically scales to zero after 1 hour idle; cannot disable scale-to-zero on free instance | **Reject for always-on primary server** |
| Fly.io | Small free offer currently includes $5 usage credit | Credit is not equivalent to a permanent unlimited free VM; usage can become billable; volumes and egress have prices | **Do not treat as zero-cost permanent host** |
| OpenRouter free models | Some models have $0 token price | Free variants are rate-limited; current docs specify 20 RPM and 50 requests/day for accounts below the lifetime-credit threshold; upstream capacity varies | **Optional fallback, not a reliable primary inference service** |
| Gemini API free tier | Some models may be free of charge | Per-project quotas are dynamic/not guaranteed and shown in AI Studio; unpaid-tier data terms are materially less private and may allow use to improve products | **Do not send private/proprietary repository content without explicit privacy acceptance** |
| Groq / Cerebras developer access | Model/API access may be available for experimentation | Model-specific rates/availability change; current Cerebras developer pricing describes a promotional credit requiring a payment method and expiring, not a permanent free production allowance | **Re-verify per model; no production dependency assumed** |

### Key official evidence

- Oracle Always Free resources and idle compute reclamation: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Oracle Free Tier and signup / trial details: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- Cloudflare D1 limits: https://developers.cloudflare.com/d1/platform/limits/
- Cloudflare D1 pricing and free-tier enforcement: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- GitHub plans and included Actions minutes: https://github.com/pricing
- GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- Render free service limitations: https://render.com/docs/free
- Koyeb scale-to-zero behavior: https://www.koyeb.com/docs/run-and-scale/scale-to-zero
- Fly.io current pricing: https://fly.io/pricing/
- OpenRouter free-model limits: https://openrouter.ai/docs/api-reference/limits
- OpenRouter current free model catalog: https://openrouter.ai/collections/free-models/
- Gemini API rate limits: https://ai.google.dev/gemini-api/docs/rate-limits
- Gemini API pricing: https://ai.google.dev/gemini-api/docs/pricing
- Cerebras current developer tier: https://www.cerebras.ai/pricing
- Groq model/rate information: https://console.groq.com/docs/models

## 4. Public repositories and tools worth reusing

These projects were inspected as public repositories/docs on 2026-12-15. They are candidates for selective reuse or design reference—not approved dependencies. Before copying code, pin a commit, inspect its license and dependency tree, run security review, and test compatibility with the exact OpenCode version.

| Project | License / observed focus | Potential value | Risks / recommendation |
|---|---|---|---|
| [open-mercato/cezar](https://github.com/open-mercato/cezar) | MIT; OpenCode and other coding-agent orchestration; queue, Git worktrees, workflow YAML, schedules, GitHub issue workflows, mobile-responsive UI; self-hostable | Strongest candidate for task orchestration concepts, workflow DSL, worktree isolation, task queue UX, schedules and mobile control | Supports autonomous mode that can run without asking; **must remain disabled or be replaced with approval gates**. Uses existing agent CLI logins; that does not mean inference is free. Audit OAuth/account terms, secrets handling, network exposure, and current release before adopting. Prefer selective evaluation, not blind installation. |
| [jonwiggins/optio](https://github.com/jonwiggins/optio) | MIT; workflow orchestration for coding-agent swarms; OpenCode listed as supported; schedules, event triggers, persistent agents, worktrees and mobile app | Good reference for event/schedule-driven workflows and persistent agent inbox patterns | Appears to assume user-owned compute and model credentials; it is not a free hosting provider. Audit deployment footprint, dependencies, and security before adoption. |
| [wemux-ai/wemux](https://github.com/wemux-ai/wemux) | Apache-2.0; worker-first agent collaboration; OpenCode runtime; isolated worktrees; human review; multi-node workers; BYOK | Strong reference for separating control plane from worker execution and keeping code execution on explicitly paired workers | Larger platform footprint (server, Postgres, object storage, worker, web/mobile clients). README distinguishes community self-hosted features from separate commercial hosted services. Avoid importing hosted-only assumptions. |
| [icco/opencode-server](https://github.com/icco/opencode-server) | No license identified in inspected repository metadata; Docker wrapper for OpenCode/OpenChamber; amd64/arm64; persistent /data volume | Useful deployment reference for Docker Compose, volume layout, UID/GID and backup/restore requirements | **Do not copy code** until a license is added/confirmed. Review password handling and exposed UI before using. |
| [arach/awesome-agent-clients](https://github.com/arach/awesome-agent-clients) | Curated ecosystem directory | Discovery index for additional dashboards, orchestrators, remotes, and agent tools | Directory entries are leads, not endorsements. Validate each project's maintenance, license, security, and compatibility independently. |

### Reuse strategy

1. **Do not replace OpenCode itself.** Keep the official OpenCode server and client protocol as the core runtime.
2. Evaluate Cezar for workflow scheduling, task queue/worktree patterns, and mobile review UX.
3. Evaluate Optio for event triggers and persistent-agent scheduling patterns.
4. Borrow Wemux's control-plane/worker separation and isolated worker model if the existing Bridge needs multi-node expansion.
5. Use the official OpenCode Docker image or a minimal reviewed Docker Compose definition; do not depend on an unlicensed wrapper.
6. Reuse no third-party autonomous execution defaults. Every write-capable capability must route through our approval service.

## 5. OpenCode server deployment requirements

Official OpenCode remote server documentation: https://opencode.ai/docs/cli/web

The official documentation describes `opencode serve`, remote client connections, password authentication, Docker usage, and persistent volumes. The Docker example mounts:

- `/root/.local/share/opencode` — contains the session database and must persist.
- `/root/.config/opencode` — global configuration and must persist.
- A workspace directory — source repositories and worktrees.
- A stable `OPENCODE_PASSWORD` supplied through a secret manager/environment, not a checked-in file.

### Required deployment controls

- Pin an exact OpenCode release/image tag; do not use `:latest` in production.
- Run as a non-root user where practical.
- Persist data/config/workspace on durable block storage.
- Run under Docker restart policy and/or systemd.
- Add health checks against the authenticated OpenCode API.
- Keep OpenCode bound to loopback/private container network; publish only through Cloudflare Tunnel or another authenticated private access layer.
- Require strong server authentication; rotate credentials only through an approved process.
- Restrict outbound network access to required GitHub/provider endpoints where practical.
- Separate untrusted repository execution from the control plane using per-task worktrees and least-privilege worker users.
- Back up the entire OpenCode data directory, configuration, workspace metadata, Bridge state, and task database; encrypt backups before upload.
- Test restore, not just backup creation.

### Remote access

Use Cloudflare Tunnel as the first candidate for a private inbound path, with an authenticated access policy in front of OpenCode. Do not expose port 4096 directly to the public internet. Verify Android OpenCode App support for the resulting HTTPS/WSS endpoint and pairing/auth method before migration. If app pairing requires a particular origin or auth flow, validate it in a staging-only test.

## 6. AI inference: the hidden cost and privacy blocker

A free server does not make model inference free. Free API models are subject to quotas, provider capacity, account eligibility, model changes, and data-use terms.

### Proposed routing policy

1. Maintain an allowlist of providers/models explicitly verified as $0 for the account and current month.
2. Set hard usage ceilings at the application layer, below the provider's published limit.
3. Disable billing and paid fallback paths. Never auto-upgrade, auto-top-up, or route to a paid model.
4. On quota exhaustion, return a clear `FREE_QUOTA_EXHAUSTED` state and pause/queue tasks.
5. Permit only non-sensitive/public repository tasks on providers whose unpaid-tier terms allow submitted content to be used for service improvement.
6. Keep private source code, secrets, customer data, and proprietary prompts out of free tiers whose data-use terms are unacceptable.
7. Prefer local inference only if a separate always-on machine with adequate RAM/compute already exists at no incremental cost. The Android phone is not the always-on inference host.

### Important provider cautions

- OpenRouter's free model variants are rate-limited; current documentation states 20 requests/minute and 50 requests/day for accounts below the lifetime-credit threshold. A $10 credit purchase raises the daily cap, but that option is expressly outside this $0 plan.
- Gemini API free-tier quota figures are project-specific and may not be guaranteed. Google AI Studio/unpaid Gemini API terms state that submitted content and generated responses may be used to provide, improve, and develop Google products and machine-learning technologies. Do not route private repository data there without explicit acceptance of that trade-off.
- Cerebras currently describes its developer tier as exploration-oriented and its $5 starting credit as a one-time promotion requiring a valid payment method and expiring after 30 days. Do not count promotional credits as a permanent free tier.
- Provider quotas and terms can change without notice. The implementation must read current provider configuration and enforce a no-paid fallback policy.

## 7. Reliability design for best-effort 24/7

The service must recover safely from host restart, provider outage, quota exhaustion, webhook duplication, and network interruption.

### Required controls

- Durable task state with states: `received`, `validated`, `awaiting_approval`, `approved`, `running`, `paused_quota`, `succeeded`, `failed`, `cancelled`.
- Idempotency key for every GitHub event and scheduled trigger.
- At-least-once event delivery with deduplication; never assume exactly-once delivery.
- Retry with exponential backoff and bounded maximum attempts.
- Dead-letter state for poison tasks; manual replay only.
- Lease/heartbeat for agent workers; expired leases return tasks to pending review, not auto-execution.
- Checkpoint task progress and preserve agent/session IDs before restarting.
- Separate task metadata from large logs/artifacts.
- Daily encrypted backup plus pre-upgrade snapshot; retain multiple generations within free storage quotas.
- Periodic restore drill and checksum verification.
- Monitoring for host reachability, disk space, RAM, process restarts, queue age, API quota, and backup freshness.
- Alert when free quota approaches the internal ceiling; do not invoke paid fallback.

### Availability statement

This is a best-effort design. OCI's documented idle reclamation policy means an Always Free VM is not a contractual 24/7 host. Cloudflare/GitHub free services have quotas and execution boundaries. A single VM also remains a single point of failure. Do not advertise the system as high availability or SLA-backed.

## 8. Security and approval model

The following must be enforced centrally, not merely documented in the UI:

- GitHub App installation and actor identity verified per repository.
- Dynamic inventory across all authorized personal/organization installations; no single repository ID hardcoded globally.
- Per-task repository ID + owner + full-name verification.
- Least-privilege GitHub App permissions; metadata read-only where possible.
- Encrypted credential storage; no credentials in task bodies, logs, backups without encryption, or source control.
- Separate read-only discovery from write-capable execution.
- All external writes require explicit approval bound to action, target, environment, risk, actor, and expiry.
- No self-approval for actions requiring independent Owner approval.
- No automatic PR merge, production deployment, production DB mutation, secret modification, paid AI activation, or external MCP execution.
- Agent code runs in isolated worktrees and constrained worker context.
- Audit log records requester, approver, action, target, timestamps, outcome, and evidence.
- Remote server accessible only through authenticated encrypted ingress.
- No port-forwarding or public exposure without explicit security review.

## 9. Migration plan — preserve Termux

**Migration is not authorized by this document.** This is the proposed sequence after a separate explicit approval.

### Phase 0 — inventory (read-only)

Record exact OpenCode version, server service configuration, database path, data directory, global/project config, MCP inventory, provider IDs (not secrets), workspace paths, repository origins, Git status, Bridge version/config/state, and current task counts. Do not print secrets.

### Phase 1 — verified backup

- Stop writes cleanly before snapshot.
- Copy the complete OpenCode data directory, config directory, workspace and worktrees, Bridge state/config, and relevant service definitions.
- Encrypt archive using a user-held key.
- Produce SHA-256 manifest and file counts.
- Store one copy locally in Termux and one encrypted remote copy within verified free storage.
- Verify archive readability and checksums.
- Do not delete or overwrite any original files.

### Phase 2 — free-host eligibility gate

Before provisioning, confirm:
- OCI account is eligible for Always Free after trial.
- Home-region A1 capacity is available.
- Selected shape, boot volume, and block volume are within Always Free limits.
- No paid resource is accidentally selected.
- Billing alerts/guardrails are configured where available; do not attach a paid fallback.
- The user understands card/phone verification requirements and idle-reclamation caveat.

If any gate fails, stop. Do not create paid resources.

### Phase 3 — isolated staging host

- Provision only explicitly designated Always Free resources.
- Install pinned OpenCode server in a persistent Docker/systemd setup.
- Configure private ingress and authentication.
- Restore a copy of the backup, not the only backup.
- Keep GitHub writes and external MCP execution disabled.
- Verify sessions, workspaces, provider config, MCP configuration, and Android connection.

### Phase 4 — acceptance tests

- Reboot host; verify server and data recover.
- Restart/recreate container; verify sessions/database/workspace persist.
- Restore backup to a clean test volume.
- Verify Android app connects from mobile network.
- Verify GitHub personal and organization repo discovery independently.
- Verify task queue idempotency and approval binding.
- Verify no paid provider is reachable through routing/fallback.
- Verify quota exhaustion pauses tasks instead of switching provider.
- Verify no external writes occur without approval.
- Verify backup age, checksum, and alerting.

### Phase 5 — cutover decision

Only after all acceptance tests pass and the user explicitly approves:
- designate cloud server as primary;
- retain Termux unchanged as standby for a defined period;
- do not delete local credentials or workspaces;
- document rollback steps and the last known-good backup;
- no PR merge, production deployment, or production data change is implied by server migration approval.

## 10. Implementation backlog

| ID | Work item | Acceptance evidence | State |
|---|---|---|---|
| INF-001 | Read-only Termux/OpenCode inventory | Version, data paths, service, MCP, workspace, Bridge state report; secrets redacted | Not started |
| INF-002 | OCI Always Free account/region feasibility | Screenshot or provider evidence for account status, A1 availability and free designation | Not started |
| INF-003 | Free-tier cost guardrail | Documented no-billing/no-paid-fallback policy and provider account state | Not started |
| INF-004 | Backup and restore tooling | Encrypted backup, checksum manifest, successful restore drill | Not started |
| INF-005 | Docker/systemd OpenCode host definition | Pinned image/version, health check, non-root execution, persistent mounts | Not started |
| INF-006 | Private ingress | Cloudflare Tunnel + Access policy tested; no public server port | Not started |
| INF-007 | Persistent task orchestration | Durable states, idempotency, retry, dead-letter, checkpoint recovery | Not started |
| INF-008 | GitHub event adapter | Signature validation, repo/installation identity, deduplication, audit | Not started |
| INF-009 | Free-only model router | Provider allowlist, hard caps, no paid fallback, quota pause | Not started |
| INF-010 | Human approval service | Action/target/environment/risk/actor/expiry binding and audit trail | Not started |
| INF-011 | Android remote connection | OpenCode Android App connects securely to cloud host | Not started |
| INF-012 | Restore/reboot/recreate acceptance | Reboot and container recreation preserve all required state | Not started |
| INF-013 | Security review | Threat model, network exposure, secrets, worker isolation, dependency audit | Not started |
| INF-014 | 7-day reliability observation | Availability, restarts, quota, queue lag, backup evidence; disclose interruptions | Not started |
| INF-015 | User cutover approval | Explicit user approval after evidence review | Not started |

## 11. Go / no-go criteria

### Go for a $0 pilot only if

- OCI Always Free resources are actually available and visibly marked Always Free.
- No paid billing route is enabled or required for the chosen configuration.
- The user accepts best-effort availability and idle-reclamation risk.
- Persistent volume and restore test succeed.
- Android remote access works securely.
- No secrets or private data are sent to unsuitable free AI tiers.
- All sensitive actions remain approval-gated.

### No-go if

- The only available compute is a time-limited promotional credit or paid trial.
- The platform sleeps/scales to zero or has ephemeral filesystem that cannot be replaced with durable free storage.
- The account requires an upgrade or paid resource to continue.
- Free model limits cannot sustain the workload and there is no acceptable local model host.
- Backup/restore cannot be verified.
- Public exposure cannot be secured.
- A tool requires autonomous write/merge/deploy behavior that cannot be disabled.

## 12. Final recommendation

Proceed with a **free-tier feasibility pilot**, not an immediate migration.

1. Keep Termux as-is.
2. Verify OCI Always Free eligibility and A1 capacity before creating anything.
3. Use Cloudflare and GitHub only for event routing, scheduling, metadata, and bounded backup storage.
4. Use OpenCode's official server/container approach with persistent mounts.
5. Evaluate Cezar first for orchestration/workflow patterns, Optio second for schedules/triggers, and Wemux for worker/control-plane separation. Do not adopt all three; avoid duplicate orchestration layers.
6. Use free model APIs only for explicitly approved low-sensitivity workloads, with strict quotas and no paid fallback.
7. Treat continuous 24/7 uptime as unproven until measured; do not promise it from a free tier.
8. If the user later requires a real availability guarantee, explain that a paid VPS or owned always-on hardware is necessary.

**No provisioning, billing change, credential migration, repository push, PR merge, or production deployment is authorized by this research document.**

---

## Source register

All vendor policy and pricing links below should be rechecked at implementation time.

### Official platform documentation

- OpenCode remote server and Docker: https://opencode.ai/docs/cli/web
- OpenCode configuration: https://opencode.ai/docs/config
- Oracle Always Free resources: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Oracle Free Tier: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- Cloudflare D1 limits: https://developers.cloudflare.com/d1/platform/limits/
- Cloudflare D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- GitHub Free plan: https://github.com/pricing
- GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- Render Free services: https://render.com/docs/free
- Koyeb scale-to-zero: https://www.koyeb.com/docs/run-and-scale/scale-to-zero
- Fly.io pricing: https://fly.io/pricing/
- OpenRouter limits: https://openrouter.ai/docs/api-reference/limits
- OpenRouter free models: https://openrouter.ai/collections/free-models/
- Gemini API pricing: https://ai.google.dev/gemini-api/docs/pricing
- Gemini API rate limits: https://ai.google.dev/gemini-api/docs/rate-limits
- Cerebras pricing: https://www.cerebras.ai/pricing
- Groq models: https://console.groq.com/docs/models

### Public repositories

- Cezar (MIT): https://github.com/open-mercato/cezar
- Optio (MIT): https://github.com/jonwiggins/optio
- Wemux (Apache-2.0): https://github.com/wemux-ai/wemux
- OpenCode server container reference (license not identified in inspected metadata): https://github.com/icco/opencode-server
- Agent client ecosystem index: https://github.com/arach/awesome-agent-clients
