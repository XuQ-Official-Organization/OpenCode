# Zero-Cost 24/7 OpenCode Infrastructure — Research & Implementation Plan

**Research date:** 2026-12-15  
**Repository:** `XuQ-Official-Organization/OpenCode`  
**Status:** Research + design complete through **Pass 24** (2026-12-15); no infrastructure provisioned, no paid service enabled, no existing Termux data changed, nothing deployed. See Passes 15-24 completion section and Pass 24 verdict at end of document.  
**Decision standard:** $0 recurring spend, no paid AI/API, persistent OpenCode server, Android remote access, GitHub personal + organization support, explicit human approval for sensitive actions.

## Scope lock — OpenCode App Server only

This research and its resulting architecture cover exclusively the remote OpenCode Server service for the official OpenCode Android App. The Android app is the client; the remote OpenCode Server is the runtime. All infrastructure, networking, persistence, security, task execution, GitHub access, backup, monitoring, and acceptance work in this document exists only to deliver that server.

Claude Fable 5.2 and Astra 6.3 are separate initiatives and are explicitly outside this research, architecture, implementation, and release scope. Their model capabilities, model/provider strategy, orchestration, benchmarks, code, repositories, credentials, infrastructure, and milestones must not be mixed into this server project. They are not dependencies or acceptance gates for the OpenCode App Server. Any older wording below that connects this server's completion to those separate initiatives is superseded by this scope lock.

The server may use provider configuration natively supported by OpenCode where required for normal OpenCode operation, but this does not authorize a separate model platform, capability-parity work, or paid inference. Strict-$0 and privacy controls continue to apply.

> **Executive conclusion:** A best-effort $0 architecture is feasible to prototype, but no combination of third-party free tiers can honestly guarantee uninterrupted 24/7 availability, unlimited compute, unlimited model inference, and permanent quota-free service. OCI Always Free Ampere A1 is a technically capable comparison candidate, but it is **not eligible for the user's strict no-card requirement** because signup requires a payment instrument and free capacity is subject to idle reclamation and regional availability. It must not be presented as the selected or recommended strict-$0 host. Cloudflare/GitHub free services can complement a persistent host for edge access, events, scheduling, and metadata, but cannot replace the long-running OpenCode process. No provider is currently qualified. If strict uninterrupted 24/7 is non-negotiable, the zero-cost requirement and the availability requirement conflict.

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


---

# Research Addendum — 2026-12-15 (Second Pass)

This addendum deepens the provider comparison, corrects several quota details against current official pages, and expands the public-project review. It supersedes conflicting quota figures in the first-pass matrix above.

## A. Corrected free-tier limits and provider fit

### Cloudflare

| Product | Verified free allowance / boundary | Correct interpretation |
|---|---|---|
| Workers Free | 100,000 requests/day; 10 ms CPU per invocation; 128 MB memory; 5 Cron Triggers/account | Suitable for lightweight webhooks, auth checks, event normalization and scheduled pings. Not suitable for compiling, running OpenCode or long-running agent loops. |
| Queues Free | 10,000 operations/day; 24-hour message retention (not configurable on Free); 128 KB max message; max 100 retries; 15-minute consumer wall time | Transport/retry layer only. Persist task state in a separate durable database before acknowledging a message. A queue message must never be the only copy of a task. |
| D1 Free | 5 million rows read/day; 100,000 rows written/day; 5 GB total storage/account; up to 10 databases | Good for compact task metadata, event IDs, approvals and audit indexes. Not for Git repositories, OpenCode session DB, or large logs. Daily quota exhaustion causes requests to fail rather than providing unlimited free capacity. |
| R2 Standard Free | 10 GB-month storage; 1 million Class A ops/month; 10 million Class B ops/month; free egress | Useful for bounded encrypted backup copies. The free tier applies to Standard storage, not Infrequent Access. Monitor storage and operation counts; never assume unlimited retention. |

Official references:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- Queues pricing: https://developers.cloudflare.com/queues/platform/pricing/
- D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- R2 pricing: https://developers.cloudflare.com/r2/pricing/

### GitHub Actions

For GitHub Free accounts, GitHub's current billing documentation lists 2,000 minutes/month for standard hosted runners, 500 MB artifact storage and 10 GB cache storage per repository. Public repositories using standard GitHub-hosted runners are free. Self-hosted runner usage is free from GitHub's billing perspective, but the machine hosting the runner still costs resources and is not magically supplied by GitHub.

A standard job has a 6-hour maximum execution time. This is not a persistent daemon guarantee. A self-hosted runner attached to the OCI VM could execute jobs, but that consumes the same VM capacity and adds a security boundary; do not let untrusted PR workflows run on a privileged persistent runner.

Official references:
- Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- Actions limits: https://docs.github.com/en/actions/reference/limits

### Google Cloud Free Tier — secondary candidate, not the main OpenCode host

Google documents one non-preemptible e2-micro VM per month, 30 GB-month standard persistent disk and 1 GB/month outbound transfer, but only in three US regions: Oregon (us-west1), Iowa (us-central1), and South Carolina (us-east1). The free usage is time-based and sufficient for one e2-micro VM to run for the month's hours.

Important restrictions:
- A Cloud Billing account is required even to access the Free Tier.
- A paid billing account can be charged for overages; a free-trial billing account has trial-credit coverage and can be suspended after the trial period if not upgraded.
- The e2-micro is a very small shared-core VM with approximately 1 GB RAM. It is suitable for a tiny proxy, health monitor, or lightweight webhook relay, not a comfortable multi-agent coding host.
- 1 GB/month outbound data is restrictive for mobile remote use, cloning repositories, and streaming agent output.
- The free VM is only available in the listed US regions, so latency from the Philippines will be higher than a nearby region.

Decision: **Do not choose GCP e2-micro as the primary OpenCode agent host.** It may be useful for a minimal health-check/proxy experiment only if billing is configured with a hard no-overage posture and the user accepts the billing-account requirement. Because the user's rule is strictly zero payment risk, do not create a GCP billing account or VM without explicit approval and a verified no-charge configuration.

Official references:
- Free Cloud features: https://docs.cloud.google.com/free/docs/free-cloud-features
- Billing account requirement: https://docs.cloud.google.com/billing/docs

### Oracle Cloud Always Free — strongest persistent compute candidate, but not guaranteed

Official Always Free resources currently include:
- A1 Ampere compute: 1,500 OCPU-hours and 9,000 GB-hours per month, equivalent to 2 OCPUs and 12 GB RAM total for an Always Free tenancy.
- Up to 200 GB Always Free block-volume storage, shared across eligible boot/block volumes.
- Compute must be provisioned in the tenancy's home region.
- A1 capacity can be unavailable in the home region; the console can return an out-of-host-capacity error.
- Idle compute can be reclaimed if the VM meets Oracle's stated CPU, network, and (for A1) memory utilization criteria for a 7-day period.
- Sign-up commonly requires a phone number and credit card. Oracle says the card is not charged unless the user upgrades, but the account setup still requires a payment instrument for most users.
- A $300 / 30-day trial credit is separate from Always Free. Never build the architecture on the temporary credit.

The idle-reclamation rule is a material reliability risk. Do not attempt to defeat it with artificial CPU/network load or misleading monitoring traffic. Use the host for genuine work only, keep encrypted backups, and assume it may be reclaimed. If the account requires an upgrade, payment, or non-free shape to obtain capacity, stop.

Decision: **Primary candidate for a free pilot, not a guaranteed 24/7 production host.**

Official references:
- Always Free resources and idle reclamation: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Free Tier and trial: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm

## B. OpenCode's current remote-server behavior and data preservation

Current official docs:
- Remote web/server: https://opencode.ai/docs/cli/web
- Configuration: https://opencode.ai/docs/config

Important current behavior:
- OpenCode's web UI is served from the same server as the TUI and is password-protected.
- The documented `opencode pair` flow creates a one-time link that expires after five minutes; paired sessions remain signed in until the server password changes.
- The documented remote-pair option uses OpenTunnel (`opencode pair --remote`) and explicitly warns that it exposes the server to the internet. It uses end-to-end encryption and requires the server password.
- A custom OpenTunnel relay can be configured. A separate Cloudflare Tunnel/reverse-proxy design is possible in principle, but Android app pairing, URL, WebSocket and auth compatibility must be tested before selecting it. Do not assume a generic HTTP tunnel automatically behaves exactly like OpenCode's pairing relay.
- Official Docker image: `ghcr.io/anomalyco/opencode:<version>`. Pin an exact version.
- The image entrypoint is `opencode`; use `serve` and bind to `0.0.0.0` inside the container.
- Mount `/root/.local/share/opencode` persistently; it contains the session database. Without this mount, sessions are lost when the container is removed.
- Mount `/root/.config/opencode` persistently to retain global configuration.
- Mount the workspace separately and preserve Git metadata/worktrees.
- Set a stable `OPENCODE_PASSWORD` through a secret mechanism. Do not allow a random generated password to change on every restart if paired clients must remain connected.
- Readiness check documented by OpenCode: authenticated `GET /api/info`.

**Migration inventory must include more than the repository clone.** Preserve and verify:
1. OpenCode data/session DB and attachments.
2. Global config, agents, commands, skills, plugins and MCP definitions.
3. Project-level `opencode.json(c)` and `.opencode/` folders.
4. Provider login state and credentials (encrypted; never print).
5. Git repositories, uncommitted changes, branches, tags, remotes, submodules and worktrees.
6. Bridge credential envelope, config, inventory, task store and audit state.
7. Existing OpenCode service definitions and environment settings.
8. Android pairing and server URL details (re-pair only after a verified cloud cutover).

Do not copy Termux absolute paths blindly: Linux paths, UID/GID, file permissions, symlinks and ARM64 compatibility must be mapped deliberately. A verified archive + checksum + restore test is mandatory before cutover.

## C. Expanded public repository review

### C.1 Cezar — strongest first candidate for orchestration evaluation

Repository: https://github.com/open-mercato/cezar  
License: MIT  
Observed repository activity: pushed 2026-12-15; README describes OpenCode, Codex, Claude Code, Pi and other coding agents, local or server deployment.

Why it is relevant:
- Responsive control cockpit intended for phone use.
- Supports multiple agent CLIs using existing CLI logins.
- Task queues and one Git worktree per task.
- Workflow YAML with agent steps, shell checks, retries and gates.
- Scheduled automations and GitHub issue/PR event triggers.
- Human approval nodes are documented in its workflow feature matrix.
- Tasks and configuration are stored as plain files in `.ai/cezar/`, rather than requiring a separate database.
- Child tasks, live task progress, diff review and draft PR workflow.

Risks and required review:
- It also offers an Autonomous mode that deliberately runs without pausing for user input. Keep it off and verify that approval gates cannot be bypassed through API, workflow nodes, or task configuration.
- It runs shell commands and agent CLIs. Treat it as code execution infrastructure; isolate worktrees and OS permissions.
- "Uses your own CLI login" does not make inference free or prove the login method is permitted for unattended server use. Verify provider terms and token refresh behavior.
- Its cloud sandbox/hosted options are not evidence of a permanently free VM.
- Review webhook signature validation, authentication, remote access, secrets, and update policy before deployment.

Decision: **Prototype in an isolated branch/container after the OpenCode server pilot; do not replace the official OpenCode server.** It may become the orchestration/UI layer if its approval behavior passes security tests.

### C.2 Wemux — strong worker/control-plane architecture reference

Repository: https://github.com/wemux-ai/wemux  
License: Apache-2.0 community edition.

Observed capabilities:
- Worker-first model: control plane plans/routes/reviews; code runs on worker machines.
- Isolated Git worktrees, worker daemons and multi-node mesh.
- BYOK via supported agent runtimes including OpenCode.
- Web/mobile clients and collaboration.
- The README explicitly separates community self-hosted code from hosted commercial services such as hosted model gateway, billing and hosted cloud-node pool.

Decision: **Use as architecture reference and possible later self-hosted worker layer.** Its larger control-plane/database/object-storage footprint is likely too heavy for the initial free pilot. Do not confuse open-source self-hosting with free hosted compute or free inference.

### C.3 Optio — workflow/orchestration candidate

Repository: https://github.com/jonwiggins/optio  
License: MIT.  
Observed metadata: active repository, OpenCode listed among supported agent harnesses.

Potential value:
- Event and schedule-triggered agent workflows.
- Persistent agents and worktree-oriented execution.
- Useful alternative to Cezar for orchestration experiments.

Decision: **Keep as second candidate.** Do not deploy alongside Cezar initially; choose one orchestration layer to avoid duplicate schedulers, queues and agent processes.

### C.4 Agent Deck — investigate as a Vibe Kanban successor

Repository: https://github.com/the-niresh/agent-deck  
The repository describes itself as a maintained, self-hosted fork of Vibe Kanban after upstream announced sunset. It restores the kanban board, includes community changes, supports agent workspaces, and emphasizes review before pushing.

Potential value:
- Self-hosted task board and isolated workspaces.
- Mobile-oriented review/control workflow.
- May be a lighter alternative if only task planning/review is needed.

Risks:
- It is a fork with independent maintenance; inspect recent commits, releases, security posture, license, and compatibility.
- Avoid running its task executor and Cezar simultaneously in the first deployment.
- Confirm no autonomous push/merge path is enabled.

Decision: **Evaluate as a UI/workspace alternative, not as the primary OpenCode server.**

### C.5 Vibe Kanban — upstream sunset; do not adopt new

Repository: https://github.com/BloopAI/vibe-kanban  
Its current README states that Vibe Kanban is sunsetting. It supports OpenCode among other coding agents, but upstream lifecycle risk makes it a poor foundation for a new long-lived deployment.

Decision: **Do not select upstream Vibe Kanban for the new system.** Prefer evaluating Agent Deck if its fork is demonstrably maintained.

### C.6 OpenWork — useful but not the primary remote OpenCode App server

Repository: https://github.com/different-ai/openwork  
The desktop application/core is MIT-licensed, and the repository includes an OpenCode-based server. However, the `ee/` tree (OpenWork Den organization control plane, MCP gateway and inference) uses a separate OpenWork EE License; the README describes subscription conditions for production use above the stated small-organization allowance.

Potential value:
- Skills and MCP sharing.
- OpenCode-powered desktop workflow.
- Self-hosted team control plane.
- Could be useful later if the user wants an organization capability layer.

Decision: **Do not use its EE control-plane features in a strict $0 plan without license/eligibility review.** Its desktop app is not a replacement for the official Android OpenCode client.

### C.7 icco/opencode-server — deployment reference only

Repository: https://github.com/icco/opencode-server  
README shows an amd64/arm64 container, OpenChamber UI, and a single persistent `/data` volume with a startup guard that refuses to run if the volume is not mounted. The README also keeps the OpenCode port internal to its Compose network.

Repository metadata did not identify a license during inspection.

Decision: **Use only as a conceptual reference until a license is clearly present. Do not copy code or images into a production build without license confirmation and security review.**

### C.8 Awesome Agent Clients — discovery index, not a vetted dependency list

Repository: https://github.com/arach/awesome-agent-clients  
The README reports a large categorized directory covering agent dashboards, mobile clients, orchestration, async task runners, sandboxes, policy/review gates and model routers.

Decision: Use it to discover candidates by category, then verify each project's source, license, activity, security and compatibility. Do not install the entire ecosystem or treat star counts as quality evidence.

## D. Revised technology selection

| Layer | First choice | Alternative | Reason |
|---|---|---|---|
| Persistent compute | OCI A1 Always Free pilot | No verified equivalent zero-cost persistent VM found for this workload | Best free RAM/CPU allowance; material idle reclaim and capacity risks |
| Lightweight secondary monitor | Cloudflare Worker | GitHub Actions scheduled workflow | Small request/event work only |
| Event queue | Cloudflare Queues | GitHub webhook + D1 inbox pattern | Queue is transport only; 24h free retention requires durable task record elsewhere |
| Durable metadata | D1 | SQLite on VM + encrypted backups | D1 useful for shared edge state; SQLite is simpler if only one host and durable disk |
| Backup object storage | R2 Standard within free quota | Encrypted GitHub Release artifact for tiny backups (not ideal for secrets) | R2 has predictable included allowance; keep backup encrypted |
| Private remote ingress | Official OpenCode pairing/OpenTunnel first | Cloudflare Tunnel + Access after Android compatibility test | Preserve supported app pairing and avoid public port exposure |
| OpenCode runtime | Official `ghcr.io/anomalyco/opencode:<pinned-version>` | Native pinned binary under systemd | Official image simplifies persistent mounts and ARM64 testing |
| Orchestration | Cezar isolated pilot | Optio or Agent Deck, one at a time | Cezar has OpenCode integration, workflows, schedules, worktrees and human-approval node |
| Agent worker isolation | Separate unprivileged Linux user + worktree/container | Wemux worker architecture later | Keep untrusted code away from control plane and credentials |
| Model inference | Free-only allowlist, quota pause | Local model on existing always-on hardware (none assumed) | Free APIs are rate-limited and privacy terms vary |
| Android control | Official OpenCode Android App | Cezar responsive UI as supplemental cockpit | Preserve requested OpenCode App experience |

## E. Strict $0 safeguards — implementation requirements

A $0 architecture must prevent accidental billing, not merely estimate that the bill will be zero.

1. **No paid account upgrade.** OCI account stays Free Tier. Do not upgrade to Pay As You Go to bypass capacity errors.
2. **No trial-credit dependency.** Trial credits are temporary and do not count as permanent free infrastructure.
3. **No paid fallback.** Model router must reject all model IDs not on the approved free allowlist.
4. **No auto top-up.** Disable prepaid credit purchase and automatic reload.
5. **No scale-up.** Do not resize to paid shapes or add paid block volumes, IPs, load balancers, databases or egress.
6. **Usage circuit breakers.** Alert at 70% and 90% of free allowance; pause nonessential work at 90%; fail closed at the hard cap.
7. **Billing state audit.** Before provisioning, capture the provider's resource cost/Always Free label and billing account status. After provisioning, inspect cost/usage dashboards regularly.
8. **No artificial idle-policy evasion.** Never run fake load to evade provider reclamation.
9. **No hidden commercial dependency.** Confirm hosted features, API gateways, managed inference and hosted worker pools are not silently required by open-source tooling.
10. **No sensitive inference on unsuitable free terms.** Private source, secrets, personal data and proprietary code remain local/private unless the user explicitly approves a provider's data-use terms.
11. **No auto-execution.** All external writes remain gated by an explicit, scoped approval.
12. **No single-copy backup.** At least one encrypted copy remains in Termux and one verified remote copy before cutover.

## F. Updated decision — what "24/7 free" can honestly mean

The realistic goal is:

- **24/7 endpoint attempt:** server process is intended to remain running on an eligible free VM.
- **Best-effort availability:** service may still be reclaimed, interrupted, quota-blocked, region-capacity constrained or provider-suspended.
- **Always-on automation only while host and model quota are available:** queued work resumes after recovery; no promise that the agent is continuously thinking.
- **No guarantee of unlimited model usage:** free APIs are capped; tasks may pause.
- **No guarantee of zero personal data trade-off:** some free AI tiers have weaker data protections.
- **No guarantee of free-tier permanence:** provider can change terms, eligibility, capacity or limits.

If the user means literal 100% uptime with no interruption and unlimited agent work, no current free-tier combination meets that requirement. The honest choices are: accept best-effort free hosting, use owned always-on hardware with electricity/network costs, or pay for a server/SLA. This plan prioritizes the user's strict $0 rule and preserves the current Termux environment.

## G. Additional implementation checklist

| ID | Work item | Acceptance evidence | State |
|---|---|---|---|
| INF-016 | Confirm OCI Free Tier eligibility | Console shows A1 Always Free eligibility and home-region availability; no upgrade | Not started |
| INF-017 | Evaluate GCP e2-micro only as a proxy | Billing-account and egress risks documented; no VM created without approval | Not started |
| INF-018 | Test OpenCode Android remote pairing | Android app connects via supported pairing flow over secure remote access | Not started |
| INF-019 | Cezar security/approval proof | Test API/workflow/autonomous bypass attempts; prove approval gate is mandatory | Not started |
| INF-020 | Compare Cezar vs Optio vs Agent Deck | Feature, resource, license, security, maintenance and mobile review matrix | Not started |
| INF-021 | Validate free-only inference policy | Exhaust quota in test; router pauses and never falls back to paid model | Not started |
| INF-022 | Verify no-billing posture | Resource tags/labels, account tier, usage guardrails and no paid fallback documented | Not started |
| INF-023 | Termux restore drill | Backup restored to separate target and all hashes/session/worktree checks pass | Not started |

## H. Updated source register

### Official provider and OpenCode documentation
- OCI Always Free: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- OCI Free Tier: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm
- Google Cloud Free Tier features and regions: https://docs.cloud.google.com/free/docs/free-cloud-features
- Google Cloud billing account requirement: https://docs.cloud.google.com/billing/docs
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- Cloudflare Queues pricing: https://developers.cloudflare.com/queues/platform/pricing/
- Cloudflare D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- GitHub Actions limits: https://docs.github.com/en/actions/reference/limits
- OpenCode remote server and pairing: https://opencode.ai/docs/cli/web
- OpenCode configuration: https://opencode.ai/docs/config
- OpenRouter free models and limits: https://openrouter.ai/collections/free-models/
- Gemini API rate limits and pricing: https://ai.google.dev/gemini-api/docs/rate-limits and https://ai.google.dev/gemini-api/docs/pricing

### Public repositories reviewed
- Cezar (MIT): https://github.com/open-mercato/cezar
- Optio (MIT): https://github.com/jonwiggins/optio
- Wemux (Apache-2.0): https://github.com/wemux-ai/wemux
- Agent Deck (self-hosted Vibe Kanban fork): https://github.com/the-niresh/agent-deck
- Vibe Kanban (sunsetting upstream): https://github.com/BloopAI/vibe-kanban
- OpenWork (MIT core; EE-licensed `ee/` subtree): https://github.com/different-ai/openwork
- OpenCode server container reference (license not identified in inspected metadata): https://github.com/icco/opencode-server
- Agent client ecosystem index: https://github.com/arach/awesome-agent-clients


---

# Research Addendum — Third Pass: Hosting Alternatives, Pairing, Storage and True Zero-Bill Boundaries

**Checked:** 2026-12-15  
**Purpose:** Identify overlooked always-on candidates, clarify storage and account risks, and refine the OpenCode Android connection design.  
**No accounts were created, no resources provisioned, and no billing settings changed.**

## 1. New candidate: Northflank Sandbox

Official pricing page: https://northflank.com/pricing

Northflank currently advertises a Free Sandbox with:
- Up to 2 services, 2 jobs and 1 database.
- Up to $20/month of resources on Northflank Cloud.
- Always-on workloads with no sleeping.
- One Bring Your Own Cloud (BYOC) cluster, but the underlying cloud provider still bills for that infrastructure.
- A valid payment method is required for signup.
- The free Sandbox says "No unexpected charges"; usage above the free Sandbox allowance is not the same thing as unlimited free compute.

### Why it deserves a pilot test

Unlike the common free app hosts that sleep or scale to zero, Northflank says Sandbox services stay on. A small OpenCode server may fit within its included resource allowance, depending on CPU/RAM sizing and the actual resource accounting.

### Why it is not yet approved as the primary server

1. **Card requirement:** it conflicts with a strict no-payment-instrument preference, even if the Sandbox advertises no unexpected charges.
2. **Finite allowance:** $20/month is a resource allowance, not unlimited compute. The exact billable behavior after the allowance must be verified in the account and terms.
3. **Persistent storage:** the pricing page lists persistent NVMe disk as a separately priced resource. The Sandbox comparison does not establish that a persistent disk for the OpenCode session database is included in the free allowance. This is a critical unresolved blocker.
4. **Database/storage fit:** a hosted database is not a substitute for OpenCode's own local session database and configuration directories unless the application explicitly supports that architecture.
5. **Platform dependency:** the app runs on a managed container platform, not a user-controlled always-on VM. Verify restart, filesystem and volume behavior.

**Decision:** Add Northflank as a conditional candidate for an isolated proof-of-concept only. Do not migrate the primary OpenCode server until a durable persistent volume is confirmed to be included at $0, the free cap is enforceable without charges, and backup/restore passes. If persistent storage costs extra, it fails the strict $0 requirement.

## 2. Re-check of Oracle Always Free: useful resources beyond compute

Official resource page: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm

The current official page states:
- 2 OCPUs and 12 GB RAM total for A1 Always Free compute.
- 200 GB combined boot and block volume storage, with a maximum of five volume backups at a time.
- Up to 10 TB/month outbound data transfer.
- 20 GB combined Object Storage after a Free Trial expires and the account is in Always Free-only state, plus 50,000 Object Storage API requests/month.
- A1 instances are subject to the published 7-day idle reclamation test.
- Compute must be created in the tenancy's home region.
- Out-of-host-capacity errors can occur in that home region.
- OCI Bastion is free, and monitoring/notification allowances are included.

### Important correction for the plan

The first-pass document described 10 GB Standard R2 storage as the backup target. That is Cloudflare R2's allowance, not Oracle Object Storage. Oracle's own Always Free-only post-trial object storage allowance is a separate 20 GB combined allowance. Do not add these provider quotas together as if they were one storage pool.

### Oracle account risks

Oracle's Free Tier FAQ says the card is used for identity verification and may receive a temporary authorization hold; Oracle says the card is not charged unless the user upgrades. It also warns that accounts left idle for 30 days or more may be eligible for suspension or termination.

The user requires absolutely no payment. Therefore, if account creation requires a card and the user does not want any payment instrument involved, OCI is a **no-go**, regardless of its Always Free compute value. Never upgrade to Pay As You Go to resolve capacity errors.

## 3. Northflank vs Oracle vs GCP — revised shortlist

| Criterion | OCI A1 Always Free | Northflank Sandbox | Google Cloud e2-micro |
|---|---|---|---|
| Advertised recurring free compute | Yes, 2 OCPU / 12 GB total | Yes, up to $20/month resources | Yes, one e2-micro in supported US regions |
| Always-on claim | VM runs until stopped/reclaimed; idle reclamation applies | Sandbox says always-on, no sleeping | VM can run continuously within monthly free hours |
| Payment method | Card commonly required for verification | Valid payment method required | Billing account required |
| Compute size | Best of these candidates for multi-agent OpenCode | Resource cap and exact CPU/RAM allocation must be tested | Very small, shared-core 1 GB RAM |
| Durable storage | 200 GB block volume allowance | Persistent disk appears separately priced; inclusion unproven | 30 GB standard persistent disk allowance |
| Network | 10 TB outbound/month in OCI Always Free resource page | Usage/egress limits and free allowance must be checked | 1 GB/month outbound transfer |
| Region | Home region; capacity can be scarce | Platform-supported regions; check account placement | Only Oregon, Iowa, South Carolina for e2-micro |
| Idle/sleep risk | Idle VM may be reclaimed after 7-day threshold | No sleeping stated for Sandbox | Not advertised as scale-to-zero |
| OpenCode primary-host verdict | **Best technical candidate, conditional** | **Potential second candidate, storage/billing gate unresolved** | **Reject for multi-agent primary host** |

No candidate currently meets all of these simultaneously: zero payment instrument, durable persistent storage, adequate compute, no sleep/reclamation, unlimited usage, and a 24/7 SLA.

## 4. OpenCode Android connection: native app support is feasible, but version matters

Official mobile documentation reviewed:
- https://www.getopencode.app/docs/getting-started/
- https://www.getopencode.app/docs/opencode-android-app/
- https://opencode-mobile.github.io/opencode-mobile-docs/connecting/
- https://www.getopencode.app/docs/faq/

The Android client is a remote control surface; the OpenCode server must run on the remote host. The phone does not need to remain awake or keep Termux running once the server is genuinely hosted elsewhere.

The current mobile documentation describes:
- OpenCode 2 native pairing and QR/pairing-code flows.
- Manual host + username + password connections.
- OpenCode 1.x manual server connections.
- Remote QR pairing using `opencode pair --remote`, with a one-time pairing code/link that expires after five minutes.
- A saved remote tunnel persists until remote access is disabled; sessions are described as lasting 30 days, with server password changes invalidating paired sessions.
- Multiple saved server connections are supported by the client.

### Version compatibility is a hard migration gate

The existing Termux environment has a specific server build and version. Do not assume it uses the same API generation as the current mobile documentation. Before provisioning:
1. Read the installed OpenCode version and server API version.
2. Read the exact Android app build/version from the device.
3. Confirm whether the current app expects API v1 or API v2.
4. Test a disposable server with the exact pinned target version.
5. Verify native pairing, reconnect after server restart, WebSocket streaming, project browsing, file edits, terminal and session history.
6. Only then choose remote ingress (native OpenCode remote pairing vs a separately tested VPN/tunnel).

**Security note:** `opencode pair --remote` intentionally exposes a remote service through OpenCode's tunnel mechanism. Do not assume that a generic reverse proxy or Cloudflare Tunnel can replace the native pairing flow without testing app compatibility, WebSocket behavior, authentication and origin handling. Do not expose port 4096 directly to the public internet.

## 5. Architecture decision: separate always-on control plane from on-demand workers

A 24/7 scheduler does not require a 24/7 agent process. This distinction can reduce resource use and make free quotas more viable.

Recommended model:
- A small always-on control process receives webhooks, scheduled triggers and manual tasks.
- It writes a durable task record before acknowledging events.
- It validates the GitHub installation, actor, repository and requested operation.
- It creates an `awaiting_approval` record for any write-capable task.
- Only after explicit approval does it dispatch a worker.
- The worker starts an isolated worktree, runs a bounded task, records output and exits.
- The control plane stores checkpoint/result metadata and releases the worker.
- When compute or free inference quota is unavailable, tasks remain queued and the user is notified.

This is preferable to leaving several AI agents running continuously. It also makes it easier to use GitHub Actions or Cloudflare for triggers without pretending those services are persistent coding-agent servers.

### Proposed state machine

```text
event/manual trigger
      |
      v
authenticate + deduplicate
      |
      v
persist task record
      |
      v
validate repository + actor + policy
      |
      +---- invalid ----> rejected + audit
      |
      v
read-only analysis / plan
      |
      v
awaiting human approval
      |
      +---- denied -----> cancelled + audit
      |
      v
approved scoped action
      |
      v
dispatch isolated worker
      |
      +---- quota unavailable ---> paused_quota
      |
      v
checkpoint + result + audit
      |
      v
worker exits; task awaits next approval if another write is requested
```

### Critical security property

Approval must be checked at the point of execution, not only when a task is first created. An approval must bind to the exact action, target repository/branch, environment, risk, actor, expiry and payload digest. If any of those change, approval becomes invalid and must be requested again.

## 6. Free AI inference: policy must be model- and account-specific

A "free model" label is not enough to route private repository content.

For every candidate provider/model, the implementation must record:
- Exact model ID and provider.
- Whether free access is permanent, promotional or trial-only.
- Requests/minute, requests/day, tokens/minute and tokens/day.
- Context length and output limits.
- Whether the provider requires a card or billing account.
- Whether provider terms permit commercial use and unattended automation.
- Data retention, training/use-of-inputs policy and opt-out availability.
- Whether the provider may change the model or quota without notice.
- Whether the model is available in the user's country/account.
- Whether the OpenCode provider adapter supports the required API features and tool calls.

### Required inference behavior

- Default to no model configured until the user explicitly selects an acceptable provider.
- Keep private repositories and credentials out of providers with unacceptable data-use terms.
- Apply per-model hard quotas below the published provider limit.
- Record usage locally without logging prompt bodies or secrets.
- Treat HTTP 429, quota errors, model retirement and provider outage as a pause, not as a reason to route to paid providers.
- Never auto-purchase credits or switch to a paid model.
- Allow read-only/local planning to continue without inference if possible; otherwise queue the task.

A free inference API can support occasional automation, but it cannot guarantee continuous autonomous agent operation.

## 7. Backup strategy revised for low-cost storage

The primary backup must not depend on one cloud provider.

### Minimum safe pattern

1. Keep the current Termux environment untouched.
2. Produce a consistent backup of OpenCode data/config, Bridge state/config, repositories and worktrees.
3. Encrypt before uploading; remote provider must never receive plaintext credential stores.
4. Keep a local encrypted copy in Termux.
5. Keep a remote encrypted copy in one verified free object-storage allowance (OCI Object Storage or Cloudflare R2, not both assumed free without checking).
6. Keep a SHA-256 manifest and backup metadata.
7. Test restore to a separate directory or disposable VM.
8. Verify session database opens, project/worktree paths resolve, config loads, MCP inventory matches, and Bridge credential envelope is present.
9. Never delete the original Termux copy after a successful cloud test.
10. If free remote storage is exhausted, pause backup upload and alert; do not enable paid storage.

### Backup retention policy candidate

- 1 daily backup for 7 days.
- 1 weekly backup for 4 weeks.
- 1 monthly backup for 3 months.
- Enforce total encrypted archive size under the actual free storage cap.
- Keep at least one pre-upgrade snapshot until the new server has passed the acceptance period.

This retention schedule is a target, not an instruction to provision storage. It must be adjusted to the actual backup size and quota.

## 8. New go/no-go gates

| Gate | Required proof | Stop condition |
|---|---|---|
| HOST-01 | Provider dashboard shows the resource is permanently free, not trial credit | Any paid upgrade, promotional-only credit or unclear billing |
| HOST-02 | Durable disk is included at $0 for the full expected workload | Persistent disk requires payment or is ephemeral |
| HOST-03 | Free allowance covers server CPU/RAM/storage/network | Resource allowance is exceeded or ambiguous |
| HOST-04 | Provider does not sleep/reclaim the host under expected legitimate use | Scale-to-zero, idle reclamation or no reliable recovery |
| HOST-05 | User accepts any card/payment verification requirement | User does not consent to supplying payment details |
| APP-01 | Exact Android app and server API versions interoperate | Pairing or essential features fail |
| DATA-01 | Backup is encrypted and restore test passes | Any session/config/Bridge state is missing |
| SEC-01 | No public unauthenticated server endpoint | Port is directly exposed or auth bypass exists |
| AI-01 | Model is $0 for this account and data policy is acceptable | Paid fallback, unclear quota or unacceptable privacy terms |
| OPS-01 | Host restart and worker recovery are verified | Tasks can be lost or replayed without idempotency |
| APPROVAL-01 | Every write is checked against scoped, unexpired approval | Any autonomous write path bypasses approval |

## 9. Revised conclusion after third pass

Northflank is a newly identified candidate because it advertises always-on free Sandbox workloads. However, its card requirement, finite $20 resource allowance and unresolved persistent-volume cost mean it cannot yet be called a strict zero-cost OpenCode host.

OCI A1 remains the best technical compute option in the research, but the card verification, home-region capacity and idle-reclamation risks are material. Google e2-micro remains too constrained for the primary multi-agent workload. Cloudflare and GitHub are supporting control-plane services, not substitutes for durable OpenCode compute.

**The research has not found a platform that guarantees all of the user's requirements simultaneously: $0 forever, no payment instrument, durable storage, adequate compute, no reclamation/sleep, unlimited free AI and 24/7 SLA.** The implementation must not hide this conflict.

The most promising next experiment is a no-write, disposable proof-of-concept comparison of OCI A1 and Northflank Sandbox, but only after the user explicitly approves account access/provisioning. Until then, preserve Termux as the only verified working host.

## 10. Source register — third pass

### Official hosting/provider sources
- Northflank pricing and Sandbox: https://northflank.com/pricing
- Oracle Always Free resources, volumes, backups, object storage and idle reclamation: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Oracle Free Tier, trial and account verification: https://www.oracle.com/cloud/free/
- Oracle Free Tier account details: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm
- Google Cloud Free Tier features: https://docs.cloud.google.com/free/docs/free-cloud-features
- Render free services: https://render.com/docs/free
- Koyeb scale-to-zero: https://www.koyeb.com/docs/run-and-scale/scale-to-zero
- Fly.io pricing: https://fly.io/pricing/

### Official OpenCode mobile/server sources
- OpenCode mobile setup: https://www.getopencode.app/docs/getting-started/
- OpenCode Android app: https://www.getopencode.app/docs/opencode-android-app/
- OpenCode Mobile remote connection: https://opencode-mobile.github.io/opencode-mobile-docs/connecting/
- OpenCode Mobile FAQ: https://www.getopencode.app/docs/faq/
- OpenCode server: https://opencode.ai/docs/cli/web

### Research sources (secondary; validate against official pages)
- Free-tier app host comparison checked 2026-12-11: https://freetiertracker.com/app-hosting/
- Free LLM API comparison updated 2026-12-15: https://llmlatency.dev/free-llm-api
- Free VPS comparison published 2026-09-18: https://vuncloud.com/en/blog/articles/2026-09-18-free-vps-ranking-always-free-cloud-host-specs-traffic-price-limits/2026-09-18-free-vps-ranking-always-free-cloud-host-specs-traffic-price-limits.html


---

# Research Addendum — Fourth Pass: Secure Remote Networking, GitHub Runners and Free Inference Guardrails

**Checked:** 2026-12-15  
**Scope:** Secure phone-to-server connectivity, GitHub runner economics, and exact free-model request caps.

## 1. Tailscale Personal — strong candidate for private phone-to-server access

Official sources:
- https://tailscale.com/pricing
- https://tailscale.com/docs/account/manage-plans/free-plans-discounts

Current Personal plan advertises:
- $0/month for personal, non-commercial use.
- Up to 6 users.
- Unlimited user devices.
- Up to 3 ACL groups.
- Up to 50 tagged resources to start.
- Secure peer-to-peer connectivity, subnet routers, exit nodes, split tunneling, MagicDNS and ACLs.
- Ephemeral resources have a 1,000-minute monthly allowance.
- The current pricing page says Personal is intended for personal/non-commercial use. Open-source projects with an OSI-approved license can apply for the separate Community on GitHub program.

### Why it fits this design

Tailscale can connect the Android phone and remote OpenCode host over a private tailnet without publishing OpenCode's port to the public internet. It can also connect Termux as a fallback device to the same private network. This makes it a strong candidate for private administration and a recovery route.

### Limitations and checks

- Personal plan eligibility is non-commercial; verify the intended usage fits the provider's current definition.
- The free plan's six-user limit and ACL-group limit are enough for a single-owner personal setup, but not necessarily a larger organization.
- Tagged resources and ephemeral-resource rules matter if the server is registered as a tagged machine or CI worker. Do not assume every server identity is unlimited.
- Tailscale is a network overlay, not a server host. It does not provide CPU, RAM, disk, persistent OpenCode sessions or AI inference.
- The tailnet control plane is an external dependency; loss of account access or policy changes can affect remote connectivity.

**Decision:** Preferred private-network candidate for the pilot if personal-use eligibility is confirmed. It is not a replacement for the OpenCode host.

## 2. Cloudflare Tunnel — useful alternative, but domain and app-auth integration must be checked

Official sources:
- https://developers.cloudflare.com/tunnel/get-started/
- https://developers.cloudflare.com/cloudflare-one/account-limits/
- https://developers.cloudflare.com/cloudflare-one/applications/configure-apps/

Cloudflare Tunnel uses an outbound connector (`cloudflared`) on the host to establish a route to Cloudflare, avoiding the need to open an inbound port on the VM. Current Cloudflare documentation requires a Cloudflare account, a server/VM with internet access and a domain on Cloudflare to publish applications by hostname.

### Benefits

- No direct inbound port on the VM is required.
- Tunnel connector can run beside OpenCode.
- Cloudflare Access can add an identity check before a browser-facing application.
- The current Cloudflare One account limits page lists up to 1,000 tunnels per account and up to 25 active `cloudflared` replicas per tunnel.

### Caveats

- A domain registration is a separate cost unless the user already owns a suitable domain. Cloudflare DNS hosting does not make domain registration itself free.
- Cloudflare Access browser authentication and the OpenCode Android app's native pairing/manual server authentication may not compose transparently. Test the exact Android client, API, WebSocket and auth headers before choosing this path.
- A Cloudflare Tunnel does not make the VM persistent or free.
- Never configure a public hostname that bypasses the authentication layer.
- Do not put a long-lived tunnel token in GitHub or a public configuration file.

**Decision:** Keep as a secondary ingress option if a domain is already available and the Android app compatibility test passes. If the user has no domain and does not want to pay for one, prefer a private overlay network such as Tailscale for the first pilot.

## 3. OpenCode native remote pairing vs Tailscale vs Cloudflare Tunnel

| Method | Public internet exposure | Domain required | Android support | Security / operational notes |
|---|---|---|---|---|
| OpenCode `pair --remote` | Remote tunnel is intentionally exposed through OpenCode's remote mechanism | No user-owned domain in the documented pairing flow | Native OpenCode 2 pairing | Easiest native flow; verify server version, pairing expiry, tunnel lifecycle and threat model |
| Tailscale | No public OpenCode listener; private tailnet path | No | Connect using tailnet IP/MagicDNS and supported host/password flow; verify client build | Strong private-network candidate; personal plan is non-commercial and has user/resource limits |
| Cloudflare Tunnel + Access | Published hostname reachable through Cloudflare; Access must protect it | Yes, for published hostname | Manual connection may work, but Access login / headers / WebSocket compatibility must be tested | Useful edge controls; extra domain and identity integration complexity |

**Recommendation:** First test the exact native OpenCode remote pairing supported by the installed Android client. In parallel, document Tailscale as the fallback/private admin path. Do not add Cloudflare Tunnel until a concrete need exists or native pairing/Tailscale fails.

## 4. GitHub Actions self-hosted runner — free control-plane execution, not free compute

Official sources:
- https://docs.github.com/en/actions/concepts/runners/self-hosted-runners
- https://docs.github.com/en/billing/concepts/product-billing/github-actions

GitHub says self-hosted runners are free from GitHub Actions compute billing, but the user supplies and maintains the machine. This is a useful way to trigger short jobs on an already-running VM without consuming GitHub-hosted runner minutes.

### Safe use cases

- Run repository tests and lint checks on the host.
- Execute a scheduled health-check that calls a local control-plane endpoint.
- Build a disposable artifact in a restricted workspace.
- Send a notification when a queued task needs human review.

### Dangerous use cases

- Do not attach a privileged persistent runner to workflows that execute arbitrary code from untrusted pull requests.
- Do not let fork PRs or untrusted branches access the OpenCode server password, GitHub App private key, cloud credentials or Bridge credential store.
- Do not run agent-generated shell commands under the runner account that owns production secrets.
- Do not use the runner as an always-on daemon. GitHub Actions dispatches jobs; it does not supervise the OpenCode server.

### Recommended separation

Use separate OS identities and workspaces:
- `opencode-server`: runs OpenCode only; no GitHub runner token.
- `github-runner`: handles trusted repository CI only; no access to OpenCode credentials or production secrets.
- `agent-worker`: executes a task in a fresh worktree/container only after approval; short-lived credentials and restricted filesystem access.
- `backup`: read-only access to selected data; encrypts before upload.

If only one low-resource VM is available, do not install all services at once. First run OpenCode and private networking, then add one isolated runner only if resource and security tests pass.

## 5. OpenRouter free inference: exact account threshold matters

Official references:
- https://openrouter.ai/docs/api-reference/limits
- https://openrouter.ai/collections/free-models/
- https://openrouter.ai/pricing/

Current official documentation states that free model variants ending in `:free` are subject to:
- 20 requests per minute.
- 50 requests per day when the account has purchased less than $10 in lifetime credits.
- 1,000 requests per day after the account has purchased at least $10 in lifetime credits (the documentation notes the higher cap begins one credit below the threshold to account for rounding/top-up fees).
- Failed attempts count toward the daily free-model request cap.

The higher 1,000-request allowance depends on purchasing credits and therefore is **not eligible** for this strict $0 plan. The correct hard cap for this plan is 50 requests/day, 20/minute, and it should be lower in application policy to leave room for retries and manual testing.

OpenRouter's `openrouter/free` auto-router can select a free model, but the chosen model/provider and availability can change. For reproducibility and privacy, the production router should use an explicit approved model allowlist rather than silently accepting any model selected by auto-routing.

### Inference policy

- Do not buy credits to raise limits.
- Set an internal maximum below 50 requests/day.
- Do not retry 429 responses in a tight loop.
- Failed calls still count, so pause on repeated quota errors.
- Use an explicit model ID and provider policy for private vs public tasks.
- Never rely on free inference for unattended long-running autonomous coding.
- If the free model is unavailable, task state becomes `paused_quota`; no paid fallback.

## 6. Updated network and runner checklist

| ID | Work item | Acceptance evidence | State |
|---|---|---|---|
| NET-001 | Tailscale Personal eligibility | Confirm personal/non-commercial use fits; verify free plan and device/resource limits | Not started |
| NET-002 | Android ↔ server private connectivity | Phone connects over tailnet without public OpenCode port | Not started |
| NET-003 | OpenCode native remote pairing | Pair, restart, reconnect and WebSocket tests pass on exact app/server versions | Not started |
| NET-004 | Cloudflare Tunnel alternative | Domain cost, Access login, WebSocket and Android app compatibility documented | Not started |
| RUN-001 | GitHub self-hosted runner isolation | Runner account cannot read OpenCode/Bridge/production secrets | Not started |
| RUN-002 | Untrusted workflow containment | Fork PR and untrusted branch tests cannot execute with privileged credentials | Not started |
| AI-003 | OpenRouter strict free quota | Application blocks above internal daily/minute cap; no credit purchase or paid fallback | Not started |
| AI-004 | Model identity and privacy registry | Each model's ID, provider, data terms, quota and API compatibility recorded | Not started |

## 7. Final networking recommendation

For the first cloud pilot, use the fewest moving parts:
1. OpenCode server on a verified persistent host.
2. Native OpenCode pairing if the installed app/server versions support it.
3. Tailscale Personal as the private fallback path if eligible.
4. No public OpenCode port.
5. Cloudflare Tunnel only if there is a demonstrated requirement and a domain is already available.
6. GitHub Actions only for short trusted CI/health jobs, never as the server process.

This reduces domain costs, public exposure, identity middleware complexity and the risk of breaking the Android app connection.

## 8. Source register — fourth pass

### Official networking and GitHub
- Tailscale Personal pricing and limits: https://tailscale.com/pricing
- Tailscale free plans: https://tailscale.com/docs/account/manage-plans/free-plans-discounts
- Cloudflare Tunnel setup: https://developers.cloudflare.com/tunnel/get-started/
- Cloudflare One account limits: https://developers.cloudflare.com/cloudflare-one/account-limits/
- Cloudflare Access applications: https://developers.cloudflare.com/cloudflare-one/applications/configure-apps/
- GitHub self-hosted runners: https://docs.github.com/en/actions/concepts/runners/self-hosted-runners
- GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions

### Official free inference
- OpenRouter rate limits: https://openrouter.ai/docs/api-reference/limits
- OpenRouter free models: https://openrouter.ai/collections/free-models/
- OpenRouter pricing: https://openrouter.ai/pricing/



# Fifth research pass — durable recovery, task state, monitoring, and project priority change

Research date: 2026-12-15

## 1. Explicit project priority decision: defer the Termux Bridge

**Decision:** The OpenCode Termux Bridge is formally deferred. It is not deleted, reset, migrated, or modified. Preserve its repository, branch, PR, local Termux files, credentials, sessions, and current working state as a fallback/recovery asset.

**Reason:** The immediate dependency is a dependable, persistent OpenCode Server that the OpenCode Android App can connect to consistently. Building advanced orchestration, agent workflows, and model-comparison capabilities on top of an unreliable or battery-/OS-suspended local server would create a fragile foundation. The Bridge is not the current critical path.

**New critical path:**
1. Select a genuinely $0 host that passes the no-payment-instrument and persistent-storage gates.
2. Verify the exact OpenCode server version against the installed Android app's supported connection/pairing protocol.
3. Establish private, authenticated connectivity from Android.
4. Prove persistent sessions/configuration across process restart and host restart.
5. Prove backup restore and task recovery after forced interruption.
6. Establish monitoring and a documented recovery runbook.
7. Complete the OpenCode App Server's own implementation, Android compatibility, security, persistence, and operational acceptance. Do not add unrelated model-capability work to this project.

## 2. Backup and restore technology assessment

| Tool | Useful role | Strengths | Constraints / decision |
|---|---|---|---|
| restic | Encrypted, deduplicated server backup | Mature snapshot/restore model; supports common local and object-storage backends; suitable for scheduled backups | Storage backend still has to be genuinely free. Test ARM64 binary/package availability and restore on target host. Candidate primary backup engine. |
| Kopia | Encrypted snapshot repository | Supports local, S3-compatible, cloud-drive and repository-server backends; content-addressed storage and snapshot history | Documentation explicitly says the storage provider must be provisioned and may cost money. Good alternative, not free storage by itself. |
| rclone | Transfer/copy/check between storage endpoints | Broad backend support; copy/check/cryptcheck; useful for offsite copy and migration | `sync` can delete destination files to mirror source. Prefer `copy` plus integrity checks for initial backup; never bidirectional-sync live databases or secrets. |
| Syncthing | Device-to-device file replication | Useful for non-database artifacts and versioned copies | Not a backup by itself; conflicts and simultaneous edits are possible; versioning only archives changes received from another device. Never use as live SQLite multi-writer replication. |
| Borg | Encrypted, deduplicated backup | Strong backup design and repository integrity model | Verify platform/ARM64 compatibility and remote repository operations; do not assume Android Termux support is operationally equivalent to Linux server. |
| GitHub releases/artifacts | Exported configuration, source, manifests, recovery bundles | Convenient distribution and audit trail | Not a private database or unlimited backup target; artifact retention/size/access policies apply. Never upload credentials, session DBs, private workspaces or raw secrets. |

**Recommended backup design:** use restic as the first candidate for encrypted point-in-time backups, with an independent second copy only after a free storage destination is verified. Keep Git as source control for code, not as the only backup for OpenCode sessions or task state. Keep a local server snapshot plus an offsite encrypted copy; if no genuinely free offsite backend passes the gates, label the design as having a single-copy risk rather than pretending it is resilient.

Backup scope must include OpenCode session/state data, global configuration and custom agents/commands/skills, project-level `.opencode/` configuration, repository working trees and Git metadata, orchestrator/task state, service definitions, and encrypted credential material where export is supported and safe. Exclude transient caches and rebuildable dependencies where practical. Secrets must be encrypted before leaving the host.

**Mandatory restore drill:** create a backup, verify repository integrity, restore into a clean isolated directory/host, verify checksums and file permissions, start a test server without exposing it publicly, confirm sessions/projects are readable, then record measured RPO/RTO. A successful backup job without a tested restore is not a verified backup.

## 3. Durable task queue and state architecture

Do not treat a transient queue message as the authoritative task record. Use a durable task ledger with an outbox/dispatch pattern:

- Persist task intent and immutable task ID before acknowledging an inbound webhook or user request.
- Store repository identity, owner/installation, branch/base SHA, actor, task class, risk, requested capabilities, approval state, payload digest, timestamps, retry count, lease owner, and audit events.
- Use explicit states: `received`, `validated`, `awaiting_approval`, `queued`, `leased`, `running`, `checkpointing`, `succeeded`, `failed`, `cancelled`, `expired`, `needs_reconciliation`.
- A worker obtains a time-limited lease. If it dies, lease expiry allows a recovery controller to requeue only after checking the last checkpoint and external side effects.
- Every action needs an idempotency key. Webhook delivery, queue retries, and worker restart must not duplicate commits, comments, deployments, or messages.
- Use a transactional outbox: write the task-state change and dispatch intent in one database transaction; a dispatcher publishes the outbox event and marks it delivered. This prevents the “database committed but queue publish lost” gap.
- Maintain a dead-letter/review state for exhausted retries. Never silently discard failed tasks.
- Approval must bind exact action, repository, branch, target environment, risk, actor, expiry, and payload digest. Revalidate immediately before execution; an approval for one payload cannot authorize a modified payload.
- Require human review before write-capable actions. No autonomous merge, deployment, production mutation, secret rotation, or paid-service activation.

### Storage/queue choices

**SQLite on the server:** best initial single-host task ledger if there is one active writer and durable local disk. WAL mode improves reader/writer concurrency but does not make SQLite a multi-host distributed database. Keep database files on local persistent disk, not a network filesystem. Use SQLite Online Backup API or a consistent application-level backup; do not copy only the main DB file while WAL writes are active.

**Cloudflare D1 + Queues:** possible serverless control-plane option, not a replacement for the OpenCode compute host. Queue Free currently documents 10,000 operations/day, 128 KB messages, 100 retries, 24-hour free retention, and 15-minute consumer wall time. Queue retention is too short to be the sole durable task ledger. Store task truth in D1 (or server DB), put only task IDs and minimal metadata in queue messages, and implement replay/reconciliation from the ledger. Keep an internal budget below provider limits and stop dispatch before any paid overage. Never put secrets or full repository content in queue messages.

**Cezar:** current upstream describes file-backed state under `.ai/cezar/`, worktree-per-task, queued tasks, workflow gates and human approval nodes. It is a promising orchestration candidate, but file-backed state requires its own backup/locking/recovery validation. Its documentation also identifies OpenCode backend as experimental and says it ignores `allowedTools`; OpenCode's own permission config applies. Therefore, do not assume Cezar's tool restrictions are a security boundary. Run only in a non-privileged sandbox and test approval bypasses before any real integration.

## 4. Worker execution and isolation

- One task = one dedicated Git worktree and isolated working directory.
- Separate OS users or containers for the OpenCode server, orchestration controller, task workers, backup agent, and CI runner.
- Never mount the server's credential directory into untrusted task workers.
- Workers receive only task-scoped repository credentials and only the permissions needed for the approved operation.
- Network egress should be denied by default or allowlisted where feasible; prevent access to cloud instance metadata, private control-plane endpoints, and other tenants' workspaces.
- Enforce CPU, memory, process, disk, execution-time and concurrency limits.
- Pin container images and agent versions; scan dependencies; keep immutable logs of tool invocations and approval decisions.
- A Docker container is process/filesystem isolation, not a complete hostile-code security boundary. Stronger sandboxing such as gVisor or microVMs may add complexity and resource cost; test availability and overhead on the chosen host before relying on them.
- Never run untrusted pull-request code on a privileged self-hosted GitHub Actions runner. Keep CI workers separate from the OpenCode host and its credentials.

## 5. Recovery, failover, and high availability

A single free VM is a single point of failure. It can provide persistent service, but it cannot honestly promise high availability. No verified $0 active-active architecture with durable storage, sufficient compute, no card, no overage risk, and an uptime SLA has been established.

**Recommended first release: single primary + cold recovery**
1. One primary server with persistent disk.
2. Automated encrypted snapshots to an independently verified destination.
3. Infrastructure and configuration documented as reproducible, version-pinned manifests.
4. A cold-standby restore procedure, not a permanently running second VM.
5. External uptime checks and alerting.
6. After restart, reconciliation scans all nonterminal tasks; stale leases are expired, incomplete tasks move to `needs_reconciliation`, and only safe/idempotent tasks are requeued.
7. Require manual confirmation for any task whose external side effects are uncertain.

Warm standby or active-active should be considered only if a second no-cost host and storage path are proven and split-brain prevention is designed. Do not replicate a live SQLite database by file sync. Use one authoritative writer or a database designed for multi-node coordination.

Define recovery objectives before claiming reliability:
- RPO target: maximum acceptable lost task/session data.
- RTO target: maximum acceptable time to restore service.
- Restore test frequency and measured duration.
- Backup age threshold that blocks new write tasks.
- Host/region loss procedure and owner notification path.

## 6. Monitoring and alerts — verified free candidates

**UptimeRobot Free:** current official page says 50 monitors, 5-minute checks, email and mobile-app push alerts, and one hosted status page; no credit card required. Suitable for external HTTP/port reachability checks. It does not prove the OpenCode app can authenticate, load a project, or resume a session. Add a separate authenticated synthetic check only if it can be implemented without exposing credentials.

**Better Stack Free:** current documentation/pricing says 10 monitors/heartbeats and a status page, with email/Slack alerts; the getting-started documentation says no credit card. Useful alternative, but its free plan is described for personal projects in pricing copy; confirm eligibility before business use.

**Internal health checks:** monitor process liveness, authenticated readiness, disk capacity, memory, CPU, queue age, oldest pending task, worker leases, backup age, backup verification, failed login rate, TLS expiry, and provider quota exhaustion. A 200 response from a public landing page is not proof that OpenCode is ready.

Alert policy:
- Critical: server unavailable, auth failure spike, disk nearly full, backup missing/invalid, database integrity failure, task queue stalled, restore test failed.
- Warning: high resource use, provider quota near limit, worker lease repeatedly expiring, task backlog age increasing.
- Notifications should use email/mobile push on free tiers; do not rely on SMS/voice credits or paid integrations.

## 7. OpenCode server and Android app compatibility gate

Current official OpenCode Web documentation describes password-protected server access, QR/code pairing, and `opencode serve` for shared/remote hosts. It currently documents default ports that differ by platform/version and a remote-pairing option that can expose the server through OpenTunnel. Do not hardcode port 4096 or assume the installed app's pairing protocol matches current documentation.

Before choosing the host:
- Record the exact OpenCode Android app version and server binary version.
- Pin the server version; do not use `latest` for production.
- Confirm app/server protocol compatibility and pairing behavior using a disposable test profile.
- Prefer private networking (Tailscale if eligible) or the official pairing mechanism after security review.
- Never expose a raw OpenCode port to the public internet.
- Verify password/session rotation behavior, CORS/origin policy, WebSocket/SSE streaming, reconnect behavior, and Android background/resume behavior.
- Validate a long-running session after app close/reopen and network change.
- Confirm that server restart preserves sessions and that a client reconnect does not create duplicate or orphaned tasks.

## 8. Updated architecture decision

The target architecture is now divided into layers:

1. **Mobile client:** OpenCode Android App; connection/pairing only, not the compute dependency.
2. **Private access layer:** Tailscale or compatible private tunnel, with authenticated OpenCode server pairing and no public raw port.
3. **Persistent OpenCode server:** pinned version, supervisor-managed, durable disk, readiness and resource checks.
4. **Orchestration/control plane:** Cezar remains a candidate, not yet selected; workflow approval gates and task queue.
5. **Task ledger:** SQLite single-host initial option or D1-backed control plane; queue is transport, not source of truth.
6. **Isolated workers:** per-task worktrees, least privilege, bounded execution, separate credentials.
7. **Model adapters:** explicit allowlist of genuinely free inference options, hard daily limits, no paid fallback.
8. **Backup/recovery:** restic candidate, independent encrypted copy, integrity verification and restore drills.
9. **Observability:** external uptime monitoring plus internal health/queue/backup metrics.
10. **Governance/security:** human approval, immutable audit trail, no self-approval for sensitive actions, no automatic merge/deploy/production writes.

## 9. Updated implementation checklist and gates

| Workstream | Required evidence | Status |
|---|---|---|
| Termux Bridge deferral | Decision documented; no destructive changes | Documented / deferred |
| Host eligibility | $0, no-card, persistent disk, no overage exposure, adequate ARM64/x86 compute | Research candidate only |
| Android pairing | Exact app/server compatibility and reconnect test | Not tested |
| Persistent server | Restart/host reboot/session survival test | Not provisioned |
| Durable task ledger | Schema, leases, idempotency, outbox, DLQ/reconciliation tests | Architecture specified |
| Orchestrator | Cezar security and OpenCode compatibility test | Candidate only |
| Worker isolation | Threat model and escape/credential-isolation tests | Architecture specified |
| Backup | Encrypted snapshot + integrity check + clean restore drill | Not implemented |
| Failover | Cold restore runbook and measured RPO/RTO | Not tested |
| Monitoring | External uptime + internal authenticated readiness and alerts | Candidate only |
| AI inference | Model/tool-call tests, privacy review, quotas, zero-paid-fallback test | Not tested |
| Production readiness | Security review, load/recovery tests, owner approval | Blocked by all above |

No service was provisioned, no payment instrument was added, no paid feature enabled, no credential or Termux data changed, and no PR merged or deployment performed during this research pass.

## 10. Source register — fifth pass

### Backup and storage
- Kopia repository backends and storage-provider responsibility: https://kopia.io/docs/repositories/
- Kopia architecture (encryption, deduplication, content-addressed snapshots): https://kopia.io/docs/advanced/architecture/
- rclone commands and sync/copy behavior: https://rclone.org/docs/
- Syncthing file versioning behavior: https://docs.syncthing.net/users/versioning.html

### Task durability and databases
- SQLite WAL behavior and checkpointing: https://www.sqlite.org/wal.html
- SQLite Online Backup API: https://sqlite.org/backup.html
- Cloudflare Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- Cloudflare Queues pricing and free operations/retention: https://developers.cloudflare.com/queues/platform/pricing/

### Orchestration and OpenCode
- Cezar repository and architecture: https://github.com/open-mercato/cezar
- Cezar workflow features and human approval: https://github.com/open-mercato/cezar/blob/main/docs/site/content/docs/03-features/workflows-and-skills/index.mdx
- Cezar agent backend reference and OpenCode security caveat: https://github.com/open-mercato/cezar/blob/main/docs/reference.md
- OpenCode remote server, pairing and serve documentation: https://opencode.ai/docs/cli/web

### Monitoring
- UptimeRobot Free plan and limits: https://uptimerobot.com/free-uptime-monitoring/
- UptimeRobot Free eligibility: https://help.uptimerobot.com/en/articles/11604710-who-should-use-uptimerobot-s-free-plan
- Better Stack free plan: https://betterstack.com/docs/uptime/monitoring-start/
- Better Stack pricing: https://betterstack.com/pricing


# Sixth research pass — strict no-card host discovery and final zero-cost feasibility

Research date: 2026-12-15

## 1. New discovery: Simafri Free VPS (no-card candidate, not yet qualified)

Official provider page: https://www.simafri.com/en/free-vps/

The provider currently advertises a free VPS with:
- No credit card and no invoice.
- No fixed expiry date, described as always-on/no sleep while required attribution remains on the project homepage.
- 0.5 vCPU, 512 MB RAM plus 1 GB swap.
- 5 GB mirrored NVMe storage.
- Root/SSH access and Docker/Docker Compose.
- Public IPv6; the provider's front end serves websites over IPv4/HTTP(S).
- One VPS per owned/verified domain; project must be presented and selected; waiting list applies.
- Required “Powered by Simafri VPS” and project-page links must remain on the homepage.
- Use limited to the described project; proxies, VPNs, traffic relays, scanning, spam and mining are prohibited.
- Server can be suspended if required attribution is removed or prohibited use is detected; after notice/deadline, data may eventually be deleted.

**Assessment:** This is the strongest newly discovered strict no-card VPS lead, but it is not qualified as the primary OpenCode host. 512 MB RAM and 0.5 vCPU are far below the preferred compute target for a persistent coding-agent server plus concurrent project workloads. Swap is not equivalent to RAM and can make interactive workloads very slow. The 5 GB disk also leaves little headroom for repositories, worktrees, session history, logs and backups. Public IPv6 connectivity and Android network compatibility must be tested. The required domain and public attribution are additional conditions; do not assume a domain is free or already available.

**Permitted next step:** evaluate the public terms and resource fit only. Do not apply, create an account, submit a project/domain, accept terms, or deploy unless the user explicitly approves. This lead may be useful as a low-resource status/health endpoint or emergency notification relay only if the provider confirms that use is within the submitted project's scope; do not use it as a proxy/tunnel because the terms prohibit proxies, VPNs and traffic relays.

## 2. Other strict no-card hosting candidates

**HelioHost:** community/nonprofit shared web hosting, not a verified root VPS. Its public overview describes shared full-stack web hosting and community support, but this does not establish permission or technical ability to run a persistent OpenCode daemon, Docker, custom system service, or long-running process. Treat as website hosting only unless current account-level documentation explicitly confirms daemon capability and policy.

**Generic “free VPS” lists:** third-party comparison pages are discovery aids, not proof. Do not treat a provider as eligible until its own terms establish no-card enrollment, persistent compute, durable storage, no forced sleep, background daemon permission, network access compatible with the Android app, and no hidden domain/attribution/payment requirement.

## 3. Revised host eligibility matrix

| Candidate | No-card claim | Always-on claim | Persistent storage | OpenCode suitability | Decision |
|---|---|---|---|---|---|
| OCI Always Free A1 | No: most signups require credit/debit card | VM can run continuously; idle reclamation applies | Yes, generous Always Free block storage | Strongest compute candidate | Excluded under strict no-card rule unless user explicitly changes that requirement |
| Google Cloud e2-micro | Billing account required | VM can run continuously within free limits | Yes, 30 GB standard PD | Weak 1 GB RAM/1 GB monthly egress | Excluded under no-billing-account rule |
| Northflank Sandbox | Valid payment method required | Advertises always-on sandbox | Persistent volume cost/allowance needs verification | Unqualified | Excluded under strict no-card rule |
| Simafri Free VPS | Provider says no card | Provider says no sleep/no expiry while attribution and conditions remain | 5 GB mirrored NVMe | Likely too constrained for primary agent server; requires protocol/network test | Conditional low-resource candidate; not qualified |
| HelioHost | Public overview does not establish card requirements | Not established for daemon processes | Shared hosting storage, not VPS disk | No root/systemd/Docker proof | Not a server candidate yet |
| Cloudflare Workers Free | No card for basic free plan generally | Event-driven serverless, not a persistent process | Managed state limits, not a VM disk | Cannot host the long-running OpenCode server process | Control-plane only |
| GitHub Actions | Depends on account/repo plan; public standard runner minutes are free | Jobs terminate; not an always-on daemon | Ephemeral runner storage | CI only | Not a server candidate |
| Render/Koyeb free | Varies by account | Free service sleeps/scales to zero | Persistent disk not free/available as needed | Not suitable | Excluded |

## 4. What “100% totally zero free” can and cannot mean

The design can enforce **zero user charges** through:
- no payment card/account billing requirement;
- no trial-credit dependency;
- no paid upgrades, add-ons, domains, storage, egress, AI APIs or alerting;
- provider hard quotas and internal usage ceilings;
- fail-closed behavior when limits are reached;
- no paid fallback model or automatic top-up.

However, zero monetary cost does not guarantee a 24/7 service-level agreement. A provider can suspend a free account, reclaim an idle instance, change its free offer, run out of capacity, or terminate a service. Therefore the project can target best-effort always-on operation and automated recovery, but cannot honestly promise guaranteed 100% uptime from free-tier infrastructure without a provider-backed SLA.

## 5. Recommended next technical qualification tests

For Simafri or any newly discovered no-card host, require a disposable test before considering production:
1. Confirm the service is available to a Philippines-based applicant and whether a custom domain is mandatory.
2. Confirm terms permit a private OpenCode API/server for the exact project and do not classify the connection as a prohibited proxy/VPN/relay.
3. Confirm inbound IPv6 TCP is reachable from the Android mobile network; test from both mobile data and Wi-Fi.
4. Install only a pinned OpenCode server build in an isolated test environment; do not import production credentials or private repositories.
5. Measure idle and active RAM, CPU, disk growth, restart time, and OOM behavior; verify whether 512 MB + swap is viable even for server-only use.
6. Test Android app authentication, WebSocket/SSE streaming, reconnect after network change, and session continuity after process restart.
7. Test persistent disk behavior across host maintenance/reboot and account suspension policy.
8. Verify backup/export is possible and that data can be restored elsewhere.
9. Confirm no billing, paid upgrade, domain purchase, or hidden charge is required to retain the server.
10. If any gate fails, reject it as primary hosting; do not try to evade provider limits or terms.

## 6. Revised decision

No candidate yet satisfies all strict requirements simultaneously:
- no card/payment instrument;
- no billing account;
- adequate compute for OpenCode and future agent workloads;
- persistent disk;
- always-on/no sleep;
- permitted remote app connectivity;
- stable capacity and recovery;
- no domain/attribution requirement that introduces an indirect cost;
- no paid dependency for inference or operations.

**Current best path:** keep searching for a legitimate no-card compute sponsor/community program with enough RAM and persistent disk, while retaining the architecture as provider-neutral. Simafri is added as a test-only lead, not selected. OCI remains the technical benchmark but is not eligible under the user's strict no-card constraint. Do not lower the target to a weak host merely to claim “server online”.

## 7. Source register — sixth pass

- Simafri Free VPS specifications, eligibility, attribution, project review, waiting list, suspension and prohibited uses: https://www.simafri.com/en/free-vps/
- HelioHost nonprofit/shared hosting overview: https://heliohost.org/
- Oracle Always Free resources, capacity and idle reclamation: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Oracle signup payment-card requirement: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm
- Google Cloud Compute free tier: https://cloud.google.com/products/compute
- Cloudflare Workers Free and Paid limits: https://developers.cloudflare.com/workers/platform/pricing/
- OpenCode standalone server and Android app connection documentation: https://www.getopencode.app/docs/getting-started/


# Seventh research pass — infrastructure sponsorship eligibility and OpenCode server compatibility

Research date: 2026-12-15

## 1. Highest-priority sponsorship candidate: Fondation Simafri VPS for Open Source

Official programme page: https://www.simafri.com/au/free-vps-for-open-source-projects/

The Foundation's current offer describes a managed server:
- 2 vCPU (Intel Xeon)
- 4 GB ECC RAM
- 50 GB mirrored NVMe
- Monitoring and system updates managed by provider
- Nightly encrypted off-server backups, seven nights retained
- HTTPS certificates for project addresses
- Linux distribution choice
- Free for the life of an eligible active project, subject to available stock
- No domain required by the programme page
- A single acknowledgement line in repository README and project website: `Hosting sponsored by Simafri (managed VPS)`

Eligibility is explicit:
1. Recognised open-source licence.
2. Active project with regular commits.
3. Real server requirement for a demo, documentation site, or forum.
4. Named maintainer and contact.
5. No commercial offer hosted on the server.
6. Code remains under project maintainer control.

After 12 months without a commit, the Foundation says it gives three months' notice before stopping the server. The Foundation says the VPS can be restored on request from its nightly backups; seven nights of encrypted copies are held outside the server.

**Critical scope limitation:** The public programme describes hosting for the project's demo, documentation, or forum. It does not explicitly promise to host a private personal coding-agent endpoint or arbitrary long-running development infrastructure. Do not apply by describing a private OpenCode App backend as a public demo if that is not the actual use. Before applying, obtain written confirmation from the Foundation that a password-protected OpenCode server used as the project's actual demo/development service is allowed, including persistent background process, API/WebSocket traffic, private repository access, and any AI provider calls. If they restrict it to public demo/docs/forum, this is not eligible for the intended personal OpenCode server.

**Current repository eligibility finding:** A read-only inspection of `XuQ-Official-Organization/OpenCode` on `main` returned a 10-byte README containing only `# OpenCode`, and the root listing showed only `README.md`. No recognised licence, substantial project implementation, project website, or active project history was established by this inspection. The research branch contains documentation work, but this alone does not establish the Foundation's active open-source project requirement. Therefore the repository is **not presently proven eligible**. Do not add a license solely to qualify for sponsorship unless the project owners have deliberately chosen the actual license for the code and verified all provenance/third-party rights.

**Decision:** Highest-priority lead to investigate, but **not yet eligible / not yet approved / not applied**. First obtain written scope clarification and establish legitimate project readiness without misrepresenting its purpose.

## 2. Secondary sponsor: is*hosting “Hosting for Good”

Official page: https://ishosting.com/en/for-good

The provider says it may offer a free VPS or dedicated server for 12 months, renewable annually while the project remains active. It accepts open-source projects with OSI-approved licenses or registered nonprofits, reviews applications on a rolling basis, and prioritizes active projects with visible community and clear infrastructure needs.

Unknowns from the public page:
- No explicit no-credit-card statement.
- No published CPU/RAM/disk allocation for the sponsored award.
- No guaranteed renewal or acceptance.
- No service-level guarantee for an individual application.

**Decision:** Apply only after asking whether the award is truly zero-payment/no-card and requesting exact resource/network/backup/renewal terms in writing. Do not count it as a no-card host until confirmed.

## 3. Free compute grants are not equivalent to an always-on server

Third-party offer indexes currently list an “Inference R&D” free compute programme for open-source AI projects, advertised up to $10,000 and no card. No authoritative provider terms, eligibility page, infrastructure type, expiration, region, quota, or billing behavior were verified in this pass.

Even if confirmed, finite compute credits are not a zero-cost permanent VPS. They may be useful later for model evaluation or experiments, but do not solve the always-on OpenCode server requirement. Do not provide payment details or activate credits until official terms are reviewed.

## 4. OpenCode official server behavior relevant to hosting

Official documentation: https://opencode.ai/docs/cli/web/

Confirmed design facts:
- `opencode serve` runs the server in the foreground and is suitable for a supervisor such as systemd or Docker.
- The default listener is localhost; remote use requires deliberate network configuration.
- The server supports password authentication. For `opencode serve`, set a stable `OPENCODE_PASSWORD`; otherwise a generated password may change on restart.
- Official pairing uses a short-lived one-time link/code; paired sessions persist until server password changes.
- `opencode pair --remote` uses the public OpenTunnel relay and explicitly exposes the server to the internet, although traffic is end-to-end encrypted and server-password protected. This is not automatically the preferred path; it needs threat-model and provider-terms review.
- The official Docker example mounts `/root/.local/share/opencode` for session database persistence and `/root/.config/opencode` for global configuration. Without the data volume, sessions are lost with the container.
- The official example recommends authenticated readiness check at `/api/info`.
- The documented Docker image is version-tagged; pin an exact release rather than using `latest`.

**Important distinction:** A hosted OpenCode server does not itself provide free AI inference. Model access still depends on the user's chosen provider/account and its current terms, quotas, privacy policy, and tool-calling support. The server-hosting plan and model-inference plan must be costed and qualified separately.

## 5. Updated host/sponsorship ranking

| Candidate | Resource level | No-card confirmed | Persistent/managed | Intended private OpenCode server permitted | Current decision |
|---|---|---|---|---|---|
| Fondation Simafri Open Source | 2 vCPU / 4 GB / 50 GB | Sponsorship described as free; application payment-card requirement not separately explicit | Managed, monitoring, updates, nightly encrypted backups | Not explicitly confirmed; public scope is demo/docs/forum | Best lead; obtain written scope + signup confirmation |
| Simafri ordinary Free VPS | 0.5 vCPU / 512 MB / 5 GB | Yes, official page says no card | Advertised always-on while conditions/credit remain | Project-specific use only; private OpenCode server not explicitly cleared | Too small for primary server; not selected |
| is*hosting Hosting for Good | Allocation unknown | Not stated | Free 12 months, renewable annually subject to review | Project-specific sponsorship, confirm use | Secondary application lead; no-card unknown |
| VPSFree.io | 1 vCPU at 30%, 192 MB RAM + 64 MB swap, 3 GB; 10-day renewal with sponsor step | Yes, page says email only | Expires after 10 days unless renewed via sponsor step; expired server later deleted | Not suitable | Reject for 24/7 server |
| Oracle A1 | Up to 2 OCPU / 12 GB | Card required | Persistent VM/disk; idle reclaim conditions | Technically suitable subject to limits | Excluded by strict no-card rule |
| GitHub Actions | Ephemeral CI runners | Account-plan dependent | No persistent daemon | No | CI only |

## 6. Updated gating decision and next steps

1. Do not apply to Simafri Foundation yet. First request written confirmation that the actual intended use — a private OpenCode Server endpoint for the official OpenCode Android App, serving the OpenCode project itself — is permitted under the demo/documentation scope, and that the application requires no payment card or paid service.
2. Inspect the repository's true code, license provenance, project activity and public project purpose. Current `main` root is not yet a demonstrated eligible open-source software project.
3. If and only if the project is genuinely open-source under an intentionally selected OSI-approved license, active, and has a real qualifying demo/docs/forum need, prepare a truthful application. Do not add a license or artificial commits merely to game eligibility.
4. If accepted, confirm access model, persistent volumes, port/network policy, backups, data ownership/export, support/restore process, and whether private authenticated app access is allowed.
5. Pin OpenCode server version, use stable password management, persist session/config volumes, test Android pairing and reconnect, and run a restore drill before any production cutover.
6. Keep Termux Bridge deferred and untouched until the remote server passes all acceptance tests.

## 7. Source register — seventh pass

- Fondation Simafri Open Source VPS programme, allocation, eligibility, backups, and lifecycle: https://www.simafri.com/au/free-vps-for-open-source-projects/
- Fondation Simafri programme (alternate locale, detailed FAQ): https://www.simafri.com/sg/free-vps-for-open-source-projects/
- Simafri ordinary no-card VPS conditions and prohibited proxy/VPN/relay use: https://www.simafri.com/en/free-vps/
- is*hosting Hosting for Good sponsorship: https://ishosting.com/en/for-good
- Official OpenCode server, pairing, password, Docker volumes and readiness: https://opencode.ai/docs/cli/web/
- Third-party free compute grant discovery index (not authoritative eligibility evidence): https://yesloot.com/best/open-source-programs


# Eighth research pass — community VPS, social-project infrastructure, and sponsorship reality check

Research date: 2026-12-15

## 1. FOSSVPS — community-donated VPS (new compute candidate)

Official site: https://fossvps.org/

The live programme currently lists:
- 2 vCPU
- 4 GiB RAM
- 64 GiB HDD
- Debian, Ubuntu, or Alpine
- NAT IPv4 plus IPv6 (/128 or /96 depending on location); public IPv4 is very limited
- Several donor-provided locations with stated end dates
- Free/open-source developers only; white-hat use; no commercial use; no excessive CPU, disk, or bandwidth
- Explicitly no SLA; community reputation in LowEndTalk/LowEndSpirit is part of trust and allocation.

As of the live page, listed location sponsorship end dates include Germany Frankfurt to 1 February 2028, Moldova Chisinau to 30 January 2027, and Los Angeles to 21 December 2026. Donor dates can change; they are not a guaranteed server lease.

**Assessment:** The advertised 2 vCPU/4 GiB/64 GiB allocation is close to the minimum practical target for a modest single-user OpenCode server, but disk is HDD rather than NVMe and network is NAT/IPv6 with limited IPv4. The programme is community-donated, not a provider-backed SLA. Its public page does not explicitly establish that signup requires no card, does not document a guaranteed allocation, and expects a trusted forum reputation. It is therefore a **conditional community lead**, not a production selection.

**Compatibility concern:** Do not assume NAT/IPv6 works with OpenCode Android connectivity. Test direct IPv6 reachability from the user's mobile and Wi-Fi networks, then evaluate a permitted private overlay only after reading FOSSVPS acceptable-use rules. Do not deploy a VPN, tunnel, proxy, or relay if donor terms prohibit it. If only IPv6 is available, confirm DNS AAAA, TLS, Android network path, and server app behavior.

**Decision:** Keep as an alternate candidate, subject to no-card confirmation, community admission, active donor capacity, acceptable-use permission, and measured connectivity. Do not attempt duplicate forum accounts or artificial reputation.

## 2. BlueServers Social Support Program — worldwide, but organization/team only

Official page: https://blueservers.com/free-dedicated-server

The provider currently says the programme supports universities, research groups, registered non-profits, and open-source projects worldwide. It is explicitly for organizations and teams, not personal websites or individual projects. It requires a non-commercial project, live project/audience evidence, clear technical justification, and public sponsor acknowledgment. Most approved projects receive a VPS starting at 1 vCPU / 1 GB RAM; dedicated hardware is considered only if a VPS is demonstrably insufficient. It is provided for one year and reviewed annually for renewal. The application asks for an organization-domain email, organization identity, maintainer profile, project URL, audience size and evidence, hosting gap, resource justification, and acknowledgment URL.

**Assessment:** Geographic availability includes worldwide applicants, which is positive for a Philippines-based project. However, it does not establish no-card enrollment, and the minimum advertised 1 GB RAM is below the preferred 4 GB baseline. More importantly, the organization/team and live-audience requirements are not proven for the current OpenCode repository. This is not an honest fit for a private personal server unless the actual project independently qualifies and the provider approves the intended server use.

**Decision:** Secondary lead only. Do not apply as a university, nonprofit, or team unless that status is true and can be verified. Do not fabricate audience numbers or organization email.

## 3. Fondation Simafri — clarified technical fit and scope

Official programme: https://www.simafri.com/uk/free-vps-for-open-source-projects/

The programme advertises 2 vCPU, 4 GB ECC RAM, 50 GB mirrored NVMe, Linux choice, monitoring, system updates, nightly encrypted off-server backups with seven-day history, HTTPS certificates, and DDoS filtering in front of the demo. It says the server is free while the project remains alive, subject to available stock. The stated use cases are an online demo, documentation, or forum. The programme requires a recognized open-source license, active commits, a named maintainer, a real server need, no commercial offer on the server, and a sponsor line in the README and project site.

After 12 months without a commit, it gives three months' notice. If the acknowledgment line is removed and not restored after notification, the server can stop within 30 days. The Foundation says it will restore one of seven nightly backups on request.

**Assessment:** Best documented managed-host candidate so far in terms of disk type, backup, and operational support. Still not an approved fit for a private OpenCode App endpoint: the stated server scope is project demo/docs/forum, not arbitrary private coding-agent compute. The Foundation must confirm in writing that the actual use is allowed and clarify whether OpenCode's interactive API/WebSocket endpoint is within the demo use. Do not disguise private use as a public demo.

## 4. Dataforest Cloud — sponsorship credits, not an unconditional free VM

Official page: https://cloud.dataforest.net/en/sponsoring

Dataforest says it supports actively maintained public open-source projects with a free license, NGOs/non-profits, indie developers, students and research. Applicants email project links, maintainers, purpose, status, resource sizes/location, and duration. What is granted is **token credit** for Dataforest products; scope and duration are agreed per project.

**Assessment:** Potentially useful if the sponsor explicitly grants enough credit to cover a defined service without requiring a payment method, and provides a no-overage hard stop. Credits are not cash and do not automatically mean a permanent zero-cost server. Ask whether an account can be created with no card and whether resources stop at zero balance without any billable fallback.

## 5. Vultr Open Source credits — useful only if the project qualifies and billing risk is contained

Official page: https://discover.vultr.com/open-source-credits

Vultr currently advertises $500/year Starter credits for repositories with 100+ stars, with possible exceptions based on adoption evidence. Eligibility requires a public repository, OSI-approved license, commits in the past 90 days, and adoption evidence. Credits last 12 months; renewal requires a new application. Credits apply to core cloud products but not GPU services. A Vultr logo/link attribution is requested.

**Assessment:** This is a finite credit grant, not a permanent free tier. The page does not establish no-card signup or automatic prevention of charges after credits expire. Do not count it as strict zero-cost hosting unless Vultr confirms in writing that account billing can be disabled/hard-capped and no card is required. Do not add a payment method or provision resources to test it.

## 6. Strict no-card ranking after eighth pass

| Candidate | Compute | Storage | Duration / support | No-card confirmed? | Intended OpenCode server use | Current status |
|---|---|---|---|---|---|---|
| Fondation Simafri Open Source | 2 vCPU / 4 GB | 50 GB mirrored NVMe | While project active; managed, monitoring, updates, 7-day offsite backup | Not separately stated on this programme page | Public demo/docs/forum only as written; private app endpoint needs written approval | Best managed-host lead; scope gate blocked |
| FOSSVPS | 2 vCPU / 4 GiB | 64 GiB HDD | Donor-supported, no SLA, location end dates | Not established | OSS developer use; network and server use need confirmation | Community alternate |
| BlueServers | Usually starts 1 vCPU / 1 GB; larger by justification | Not specified | One year, annual review | Not established | Non-commercial organization/team projects; audience evidence required | Secondary, eligibility gap |
| Dataforest Cloud | Allocation negotiated | Depends on product | Sponsorship credit scope/duration negotiated | Not established | OSS/indie projects may apply | Credit lead, not confirmed free VM |
| Vultr OSS | Flexible paid infrastructure | Product-dependent | $500/year Starter at 100+ stars; 12 months | Not established | Eligible public OSS with adoption evidence | Finite credit; excluded from strict $0 until no-bill guarantee |
| Simafri ordinary VPS | 0.5 vCPU / 512 MB | 5 GB NVMe | Conditions/attribution; no fixed expiry claim | Yes, no card advertised | Project-specific restrictions; not cleared | Too small for primary |
| is*hosting Hosting for Good | Unknown | Unknown | 12 months renewable annually | Not established | OSI OSS or registered nonprofit | Sponsor lead, details pending |

## 7. Critical project-readiness and truthfulness gate

A hosting grant is not a loophole for misrepresenting the project. Before any sponsorship application:
- Confirm the repository actually contains the software/project to be hosted.
- Choose an OSI-approved license only after project-owner decision and code/provenance review.
- Establish real project activity and a named maintainer.
- State the intended server use accurately: OpenCode server, private authenticated app endpoint, project demo/docs, or a combination.
- Do not claim university, nonprofit, NGO, team, users, traffic, audience, adoption, or public demo status unless verified.
- Obtain provider confirmation of allowed long-running processes, API/WebSocket traffic, private repository access, authentication, backups, data ownership, and account/payment requirements.
- Treat a sponsor's free allocation as revocable and build export/restore before relying on it.

Current repository baseline on `main` remains a minimal 10-byte README with no established license or implementation from the inspected root listing. This does not satisfy any of the above eligibility gates yet.

## 8. Revised server acceptance thresholds

For the first single-user OpenCode server, use these planning thresholds (not provider promises):
- **Preferred minimum:** 2 vCPU, 4 GB RAM, 40–50 GB persistent SSD/NVMe.
- **Hard floor for a controlled experiment only:** 1 vCPU, 2 GB RAM, 20 GB persistent SSD, with concurrency disabled and resource monitoring. This is not the target for a reliable multi-agent environment.
- **Storage:** persistent across reboot/redeploy, exportable, sufficient for repositories/worktrees/session DB/backups; avoid a provider where backup space consumes the only 5 GB disk.
- **Network:** stable outbound internet, secure inbound private access, Android reachability, TLS, WebSocket/SSE compatibility, no requirement for public raw port.
- **Operations:** process supervisor, restart policy, logs, disk alerts, backup/restore access, and documented support/escalation.
- **Billing:** no payment instrument, no billable fallback, no auto-upgrade, no overage, and a documented stop-at-zero policy.
- **Exit:** export all data and restore elsewhere without vendor lock-in.

## 9. Updated research conclusion

There are now several real sponsorship/community paths, but none has been proven to meet all strict constraints and allow the intended private OpenCode Server workload:
- Simafri Foundation is the best managed technical package, but its stated use scope is demo/docs/forum.
- FOSSVPS offers adequate advertised RAM/CPU/disk, but has no SLA, donor end dates, limited IPv4, and no explicit no-card confirmation.
- BlueServers accepts worldwide organizations/projects but requires a real team/project/audience and does not state no-card.
- Dataforest and Vultr offer negotiated or finite credits, not guaranteed zero-billing infrastructure.

**No host is selected.** The project remains in research/qualification. No applications, account creation, card entry, provisioning, DNS change, secrets, Termux, or Bridge state were modified.

## 10. Source register — eighth pass

- Fondation Simafri Open Source VPS: https://www.simafri.com/uk/free-vps-for-open-source-projects/
- BlueServers Social Support Program and conditions: https://blueservers.com/free-dedicated-server
- FOSSVPS community VPS specs, donor locations and no-SLA rule: https://fossvps.org/
- Dataforest sponsorship credit programme: https://cloud.dataforest.net/en/sponsoring
- Vultr Open Source Credits eligibility and expiry: https://discover.vultr.com/open-source-credits
- is*hosting Hosting for Good: https://ishosting.com/en/for-good


# Ninth research pass — additional sponsorship routes and Android protocol qualification

Research date: 2026-12-15

## 1. ASCS Cloud Community Compute Grants — deadline already passed

Official announcement: https://cloud.ascsonoway.com/blog/free-game-server-and-open-source-grants/

ASCS Cloud announced ten grants of CAD $600 each (CAD $6,000 total) for open-source projects, non-profits, community groups, and solo developers. The credit lasts 12 months, is non-transferable and non-cash, and is limited to Tier 1 best-effort capacity with no SLA and no backups. Applications closed on 4 December 2026; awards are scheduled for 18 December 2026. A separate free game-server offer exists, but paid add-ons are available.

**Assessment:** This is a finite cloud-credit grant, not a permanent no-cost VPS. The application deadline has passed as of this research date. Do not plan around receiving an award, and do not enable billing or paid add-ons. If an award is announced publicly, recheck the complete terms, card requirement, account billing behavior, resource specifications, workload permission, and hard-stop behavior before considering it.

## 2. Enzonic Project Grants — promising new sponsored-host lead, still unqualified

Official page: https://enzonic.com/grants

Enzonic says it sponsors servers for public projects in exchange for visible attribution. Eligible examples include actively developed public GitHub repositories, bots, and communities with a real and growing audience. Private projects are expressly excluded. Resources are set per project and are shown before accepting the grant. The page separately advertises a general free plan waitlist with no card, but that statement must not be assumed to apply to the sponsored grant's account flow or to guarantee an allocated server.

**Assessment:** This is a potentially relevant sponsorship lead if OpenCode itself becomes a genuine public, actively developed project and the server is genuinely used to serve that project. The current repository readiness and audience requirements remain unproven. The provider page does not establish exact sponsored CPU/RAM/disk, persistence, backup, renewal, no-card application, server process limits, or whether a private authenticated OpenCode coding endpoint is allowed.

**Gate:** Ask for written confirmation of all those terms before applying or accepting. Do not misrepresent a private personal server as public project hosting.

## 3. Servers Are Up — free workspace management is not free compute

Official page: https://serversareup.com/open-source

The open-source maintainer page offers a free workspace/management layer for one registered machine, but explicitly states that the cloud provider continues to bill for infrastructure and transfer. Any sponsorship fee or credit is confirmed separately in writing.

**Assessment:** Exclude as a compute host under the strict $0 requirement. It may be useful later as a management tool only if the actual compute is already available at no cost and the additional management/security trade-offs are acceptable. Do not mistake free management for a free VPS.

## 4. NLnet — grant funding route, not a hosting provider

Official funding page: https://nlnet.nl/funding/

NLnet advertises grants of EUR 5,000–50,000 for qualifying open-source/open-internet work. It accepts applications from individuals and organizations in principle, but each fund has its own scope. The Restack fund focuses on open internet infrastructure, user autonomy, security, and related technologies; its page says AI-related projects are generally out of scope except for a specific exception. Calls have deadlines on the 3rd of every odd month, and all funded software/hardware outcomes must be published under a recognized free/open-source license.

**Assessment:** This is a possible future funding path only if the project has a genuine open-internet infrastructure contribution that matches an active fund. It is not a free VM allocation, not guaranteed funding, and not an immediate answer to the no-card hosting problem. Do not reshape or misdescribe the project merely to fit a grant.

## 5. Updated strict-$0 interpretation

The following distinctions are now mandatory in the provider matrix:

- **Free compute allocation:** provider supplies a running VM/server with no payment instrument and no billable fallback.
- **Sponsored compute:** provider grants a server after project review; duration, renewal, and allowed workload may be conditional.
- **Cloud credits:** finite account balance; not permanent zero-cost compute and potentially unsafe if billing can continue after credits.
- **Free management plane:** software/workspace is free while the underlying VM remains billable.
- **Free trial:** temporary resource that expires; not a 24/7 production host.
- **Community-donated VPS:** may have no SLA, donor end dates, NAT/network constraints, and revocable capacity.

Only the first two categories can potentially qualify, and only after written confirmation of no-card signup, no overage, no paid fallback, persistent disk, allowed workload, and export/restore.

## 6. Android client/server compatibility — exact app identity is a release gate

The current OpenCode mobile connection documentation describes more than one client/server protocol generation. One client guide documents API v1 host/password connection and API v2 QR/pairing flows, with API v2 pairing requiring a sufficiently recent server. Another mobile guide describes local-network, VPN, tunnel, and manual host/password paths.

**Important limitation:** These guides do not, by themselves, prove compatibility with the exact Google Play Store app installed by the user. The exact Play Store package identity, app version, server version, and protocol must be captured before choosing a deployment command or pairing method. Do not assume that a similarly named third-party OpenCode Mobile client is the same app.

Before any production migration, test with a disposable server and non-sensitive repository:
1. Record the installed Android app's exact package name, version, and publisher.
2. Identify the OpenCode server major/minor version and supported API.
3. Verify host/password or pairing support using that exact app.
4. Verify TLS, WebSocket/SSE, CORS/origin, background/resume, and reconnect behavior over mobile data and Wi-Fi.
5. Restart/redeploy the server and confirm sessions, configuration, and paired access persist as expected.
6. Change the server password only in a controlled test and verify the documented session invalidation behavior.
7. Confirm that the app does not require the Android device or Termux to host the process.

Do not expose a public unauthenticated port or use a public relay until the threat model, provider terms, and exact app compatibility have passed review.

## 7. Corrected provider disposition

| Lead | What it actually supplies | Strict $0 permanent host? | Current decision |
|---|---|---|---|
| ASCS Cloud compute grant | CAD $600 credit for 12 months; no SLA/backups; deadline passed | No | Monitor award announcement only; not a current application path |
| Enzonic project grant | Sponsored server with project-specific resources; public project and attribution required | Not yet established | New conditional lead; ask written questions first |
| Servers Are Up | Free management workspace for a machine the user already owns; provider still bills compute | No | Exclude as compute host |
| NLnet | Research/open-source grant funding | No direct server | Long-term funding lead only |
| UFO.Hosting | Up to 3-month trial VPS | No | Temporary test only; exclude as permanent host |
| FreeVPS | Donor-funded NAT VPS; low-resource options and no SLA | Not production-qualified | Community fallback research only |

## 8. Research conclusion after ninth pass

No provider has yet been verified to meet all of the following simultaneously: no card, no payment, no overage, no paid fallback, persistent storage, sufficient compute, always-on permission, private authenticated OpenCode API/WebSocket use, Android compatibility, and recoverable backups.

Enzonic is the newest sponsorship lead worth a written policy check, but its public-project requirement and unspecified resource/backup terms prevent selection. ASCS Cloud is already past its grant deadline and provides finite credits, while Servers Are Up charges the underlying infrastructure account. NLnet is a potential grant path only for a qualifying open-internet contribution.

**No host is selected. No application or account was created. No card, billing, infrastructure, DNS, secret, production setting, Termux installation, or Bridge state was changed.**

## 9. Source register — ninth pass

- ASCS Cloud community compute grants, credit duration, no-SLA/no-backup terms, and closed application deadline: https://cloud.ascsonoway.com/blog/free-game-server-and-open-source-grants/
- Enzonic project grants, eligibility, private-project exclusion, per-project resource allocation, and free-plan waitlist: https://enzonic.com/grants
- Servers Are Up open-source sponsorship and explicit underlying provider billing: https://serversareup.com/open-source
- NLnet grants, amount, deadlines, licensing, and active fund scope: https://nlnet.nl/funding/
- OpenCode Mobile connection guide (protocol/client compatibility reference; not proof of the user's exact Play Store app): https://opencode-mobile.github.io/opencode-mobile-docs/connecting/
- OpenCode Mobile setup guide (protocol and remote-network paths; exact installed app still must be identified): https://www.getopencode.app/docs/getting-started/


# Tenth research pass — federated free-platform architecture (multi-provider, no single-host dependency)

Research date: 2026-12-15

## 1. Corrected objective: combine services instead of searching for one perfect VPS

The architecture must not depend on one provider supplying every capability. The objective is a **federated OpenCode operations system** assembled from multiple independent free or legitimately sponsored services. Each provider contributes only the workload it can safely and sustainably support.

The system has one logical control plane and task model, but may have multiple independent compute nodes, storage destinations, event sources, model endpoints, and monitoring services. A provider outage should reduce capacity rather than destroy the entire system. If all compute nodes are unavailable, tasks remain queued and the system reports degraded/offline status; it must not silently fall back to a paid service.

This is best-effort high availability, not a mathematical guarantee of uninterrupted 24/7 service. Free providers can change quotas, suspend resources, reclaim idle capacity, or terminate sponsorships. Federation improves resilience and capacity diversity; it cannot create an SLA that none of the providers offers.

## 2. Proposed federated topology

```text
                      OpenCode Android App
                                |
                      Stable authenticated URL
                                |
                  Access / Routing / API Gateway
                                |
               Cloudflare Workers (edge control plane)
                    |            |             |
                 D1 ledger    Durable Obj.   Queue events
              task metadata   coordination   dispatch/retry
                    |            |             |
           +--------+------------+-------------+--------+
           |                     |                      |
      Compute Pool A        Compute Pool B         Compute Pool C
      Sponsored VPS         Community VPS          GitHub hosted runner
      OpenCode worker       OpenCode worker        ephemeral CI/test job
      isolated workspace    isolated workspace     public-repo workflow
           |                     |                      |
           +---------- task results / artifacts -------+
                                |
                   Canonical task/result registry
                                |
                  Encrypted backup and artifact copies
                     R2 + independent free destination
                                |
                     Monitoring / heartbeat / alerts
                                |
                  Free inference endpoints (optional)
                  quota-aware, no paid fallback allowed
```

### Important separation: app-facing server vs distributed workers

The Android app needs a stable authenticated OpenCode server endpoint. The worker pool is not a transparent replacement for that server. The initial deployment should keep one designated app-facing OpenCode server instance (or one active instance at a time) and route independent tasks to separately managed worker instances through a task adapter/orchestrator.

OpenCode's official documentation states that `opencode serve` runs a foreground server process, can be supervised by systemd/Docker, and stores session database under `/root/.local/share/opencode` and global configuration under `/root/.config/opencode`. The documentation warns that session data is lost with the container if the data directory is not mounted. Therefore:
- Do not mount one live SQLite session database read-write across multiple active OpenCode servers.
- Do not claim that multiple OpenCode processes form a native active-active cluster.
- Each OpenCode server/worker gets its own data/config/workspace directories and identity.
- The task registry stores task IDs, owner, repository, branch, approval state, worker lease, checkpoint references, and result references—not a live shared session DB.
- If the app-facing server fails, recover it from a tested backup or promote a separately restored standby only after ensuring there is a single active writer for that session state.
- Worker tasks can continue independently if the app-facing server is temporarily unavailable, but user-facing interactive sessions may be unavailable until recovery.

Official behavior and persistence requirements: https://opencode.ai/docs/cli/web/

## 3. Role assignment across multiple free providers

| Layer | Candidate services | What they contribute | What they must not be treated as |
|---|---|---|---|
| Edge/API gateway | Cloudflare Workers Free | Authenticated routing, API facade, webhook verification, health aggregation, small request transforms | Persistent OpenCode daemon or unlimited CPU |
| Durable coordination | Cloudflare D1 + Durable Objects (where appropriate) | Task ledger, idempotency, leases, small coordination state | Shared live OpenCode SQLite database or unlimited storage |
| Event transport | Cloudflare Queues + GitHub webhooks | Dispatch, bounded retries, short-lived message transport | Canonical task history; free queue retention is 24 hours |
| Persistent interactive server | One qualified sponsored/community VPS | OpenCode app-facing server, interactive sessions, primary workspace | Guaranteed 24/7 unless an SLA explicitly exists |
| Additional compute | Additional independent donated/sponsored VPS nodes | Isolated worker jobs, tests, builds, indexing, scheduled work | Shared mutable workspace or shared live session DB |
| Ephemeral compute | GitHub-hosted public-repo Actions runners | CI, tests, lint, build, artifact generation, short bounded jobs | Permanent daemon, private secret-bearing autonomous agent without strict runner isolation |
| Private connectivity | Tailscale Personal (if use remains non-commercial and within plan rules) | Secure connectivity between personal devices and eligible nodes | Compute, storage, or a substitute for host qualification |
| Backup/artifact storage | Cloudflare R2 free allowance plus a second independently verified destination | Encrypted snapshots, immutable result bundles, source exports | Unlimited storage or sole copy of authoritative state |
| Monitoring | Independent HTTP monitors + worker heartbeats + provider status checks | Detect unreachable gateway, server, worker, queue lag, disk pressure | Proof that authenticated OpenCode sessions work merely because an HTTP ping succeeds |
| Inference | Multiple individually verified $0 model endpoints | Optional model diversity and quota-aware routing | Unlimited or guaranteed free AI |

## 4. What current free quotas make possible

### Cloudflare edge and coordination

Current official Workers limits list 100,000 requests/day on Free, 10 ms CPU per request, 128 MB memory, 100 Workers/account, and five Cron Triggers/account. HTTP request wall time can be unlimited while the client remains connected, but disconnected background work is not a reliable daemon: `waitUntil()` extends work only up to 30 seconds. Cron, Queue consumers, and Durable Object alarm handlers have 15-minute wall-clock limits. Long-lived Durable Object requests/WebSockets can remain active while the request/connection is in flight, but this does not make Workers a general-purpose VM.

Queues currently document 24-hour message retention on the Free plan, 128 KB messages, 100 retries, and a 15-minute consumer duration. Queue messages are transport, not the durable task ledger. Persist task state and idempotency before acknowledging events.

Official sources:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/queues/platform/limits/

### GitHub-hosted compute

GitHub states that standard GitHub-hosted runner usage is free and unlimited for public repositories. Current public Linux runner specifications include a 4-core / 16 GB RAM / 14 GB SSD VM for `ubuntu-latest`; `ubuntu-slim` is a 1-core / 5 GB RAM container on a shared VM. Each standard runner is a new VM (except the single-CPU container case). GitHub documents a six-hour maximum job execution time for GitHub-hosted runners and a 35-day workflow-run limit.

Use these runners for:
- CI and regression tests.
- Static analysis, dependency/license scanning, and build verification.
- Artifact packaging and checksum generation.
- Short, bounded, non-interactive tasks on public source code.

Do not use them as a permanent OpenCode server. Do not assume unlimited practical throughput: event queueing, concurrency, API rate limits, artifacts, and repository policy still apply. Keep private secrets away from untrusted pull-request code and never allow a public workflow to access production credentials.

Official sources:
- https://docs.github.com/en/actions/concepts/billing-and-usage
- https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- https://docs.github.com/en/actions/reference/limits

### Private network

Tailscale's current Personal plan is advertised as $0 for non-commercial personal use, up to six users, unlimited user devices, three ACL groups, and 50 tagged resources to start. It is a connectivity layer, not compute. Confirm that the actual project usage remains eligible as non-commercial personal use; a public project or commercial/organizational use may require a different plan. Do not assume all nodes can be tagged resources without checking the resource cap and account policy.

Official source: https://tailscale.com/pricing

### Object storage

Cloudflare R2's current Standard free allowance is 10 GB-month storage, 1 million Class A operations, and 10 million Class B operations per month, with internet egress free. It is useful for small encrypted snapshots and task artifacts, but 10 GB-month is not a complete backup strategy for many full repository worktrees. Keep backups incremental, prune only after validating a newer restore point, and maintain a second independent copy if a genuinely free destination is available.

Official source: https://developers.cloudflare.com/r2/pricing/

## 5. Federation protocol and task lifecycle

All compute nodes must implement the same small worker contract, regardless of provider:

1. **Register:** node announces a unique node ID, supported capabilities, architecture, capacity, software version, and heartbeat endpoint.
2. **Authenticate:** node receives a short-lived scoped credential. No long-lived GitHub or provider secret is embedded in a task message.
3. **Lease:** node claims a task using a compare-and-set/transactional lease. Only one worker may own a task lease at a time.
4. **Verify:** worker rechecks exact repository owner/name, repository authorization, installation identity, branch, commit, and requested capability.
5. **Approval:** sensitive writes require an approval bound to exact action, repository, branch, environment, risk, actor, expiry, and payload digest. Approval is not transferable to a different action.
6. **Execute:** task runs in a disposable worktree/container or separate OS user with least privilege, bounded CPU/RAM/disk/time, and controlled egress.
7. **Checkpoint:** worker stores progress, log references, artifact checksums, and a recovery checkpoint without copying secrets into task metadata.
8. **Complete:** worker writes result metadata and artifact references transactionally, then releases the lease.
9. **Recover:** heartbeat/lease expiry marks a task as uncertain. Only idempotent tasks may be safely requeued automatically. Tasks with possible external side effects require reconciliation or human review.
10. **Retire:** node drains active tasks, exports state, revokes its scoped credential, and unregisters.

Suggested task states:
`received`, `validated`, `awaiting_approval`, `approved`, `queued`, `leased`, `running`, `checkpointed`, `succeeded`, `failed`, `paused_quota`, `uncertain_side_effect`, `cancelled`.

## 6. Scheduling and failover policy

- Prefer capability-aware scheduling: ARM64 builds to ARM64 nodes; x64-only tools to x64; memory-heavy indexing to larger nodes; CI to GitHub runners.
- Track each provider's quotas, expiry date, donor end date, region, architecture, disk persistence, network reachability, and terms in a provider registry.
- Use weighted fair scheduling so one provider's free quota is not exhausted by a single job class.
- Maintain per-provider circuit breakers. When a provider is unhealthy, stop assigning new tasks and preserve its last known status.
- Use a primary/secondary app-facing server only if both instances can maintain separate state and promotion has a single-writer fence.
- Do not replicate a live SQLite file by file-sync or object-storage sync. Use a supported database backup/snapshot operation and restore to a stopped target.
- Never run duplicate write-capable workers for the same task. Fencing tokens and idempotency keys are required.
- On total compute outage, queue tasks and show degraded mode; do not route to a paid compute provider.
- On storage outage, pause state-changing tasks if durable checkpoints cannot be committed.
- On model quota exhaustion, pause or route only to another pre-approved $0 endpoint; never use paid fallback.

## 7. Security boundaries for federated nodes

Federation increases attack surface. Every node is a separate trust boundary:
- Separate control-plane credentials from worker credentials.
- Use per-node, per-task, short-lived credentials with narrow repository permissions.
- Do not share a global GitHub App private key with every worker. Prefer a broker that mints scoped installation tokens for the authorized repository and task.
- Do not allow arbitrary workers to request credentials for arbitrary repositories.
- Use repository allow/deny policy and verify organization installation authorization at dispatch and execution.
- Treat public GitHub Actions runners as ephemeral CI only; never place production secrets in workflows triggered by untrusted forks or pull requests.
- Keep untrusted repository code away from control-plane databases and long-lived secrets.
- Require explicit human approval for pushes, PR writes, merges, releases, deployments, production mutations, secret changes, paid AI, and external MCP execution.
- Audit all worker registrations, task leases, credential issuance, approvals, retries, and result publication.

## 8. Critical limitation: federation is not active-active OpenCode clustering

The official OpenCode server documentation describes standalone server processes, password authentication, pairing, and persistence directories. It does not document a native multi-node active-active session cluster or a shared replicated session database.

Therefore the correct design is:
- one app-facing OpenCode server per interactive session namespace;
- additional OpenCode server processes as independent workers or task sandboxes;
- external task coordination and result exchange;
- explicit recovery/promotion for the app-facing server;
- no claim that a Cloudflare Worker or a GitHub Actions runner can transparently host the full interactive server indefinitely.

Official source: https://opencode.ai/docs/cli/web/

## 9. Revised acceptance model: a federation must pass as a whole

A provider may contribute one layer without being independently production-qualified. The system as a whole must pass:

| Acceptance test | Required evidence |
|---|---|
| No-cost integrity | Every included service has no card/payment requirement for the chosen free tier or sponsorship, no overage, no automatic upgrade, no paid fallback |
| Multi-provider resilience | At least two independent compute providers for worker capacity; loss of one does not corrupt task state |
| Persistent app-facing server | Session/config/workspace persistence across restart; verified restore |
| Stable Android access | Exact installed app version connects through authenticated TLS/WSS and reconnects after mobile network changes |
| Task durability | Task state remains after worker restart; duplicate webhook and retry tests pass |
| Single-writer safety | Fencing prevents two workers from executing the same write-capable task |
| Backup recovery | Encrypted backup in at least two independent destinations where free quotas allow; clean restore drill passes |
| Security | Scoped credentials, isolation, approval enforcement, egress policy, audit logs |
| Quota resilience | Quota exhaustion pauses or reroutes only to another approved free service |
| Provider exit | Export/restore without provider lock-in; donor cancellation runbook tested |
| Availability transparency | Dashboard distinguishes gateway up, server ready, workers available, and inference available; no false single green "online" indicator |

## 10. Revised conclusion after tenth pass

The architecture direction is now **multi-provider federation**, not a search for a single free VPS. Cloudflare can supply a useful control plane and bounded event processing; GitHub public Actions can supply substantial ephemeral CI/build capacity; Tailscale Personal may supply private networking within non-commercial terms; R2 can hold bounded encrypted backup/artifacts; and multiple separately qualified sponsored/community VPS nodes can supply persistent OpenCode and worker compute.

However, no complete provider set has yet been proven to satisfy every requirement. In particular, persistent interactive OpenCode hosting still needs at least one qualified always-on node, and genuine resilience requires a second independent compute provider plus tested recovery. The exact Android Play Store client still needs identity/version/protocol verification before a production connection design is finalized.

**No single host is selected.** No infrastructure was provisioned, no provider account/payment method created, no DNS or secrets changed, no deployment or merge performed, and the existing Termux Bridge remains untouched as a fallback.

## 11. Source register — tenth pass

- Cloudflare Workers Free request, CPU, memory, Cron, and invocation limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Queues retention, message, retry, and consumer limits: https://developers.cloudflare.com/queues/platform/limits/
- GitHub Actions billing and free public repository runners: https://docs.github.com/en/actions/concepts/billing-and-usage
- GitHub-hosted public runner specifications: https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- GitHub Actions workflow/job limits: https://docs.github.com/en/actions/reference/limits
- Tailscale Personal plan users/devices/resources and non-commercial terms: https://tailscale.com/pricing
- Cloudflare R2 Standard free allowance: https://developers.cloudflare.com/r2/pricing/
- OpenCode official server, pairing, authentication, Docker, and persistence: https://opencode.ai/docs/cli/web/


# Eleventh research pass — orchestration, ephemeral compute, and new sponsored compute leads

Research date: 2026-12-15

## 1. Major finding: Cloudflare Workflows adds a useful durable orchestration layer

Cloudflare Workflows is available on Workers Free and Paid. The current official limits page (updated 8 December 2026) documents these Workers Free limits:
- 100,000 Workflow executions per day shared with the Workers daily request limit.
- 3,000 Workflow steps per day.
- 10 ms CPU time per step.
- Unlimited wall-clock duration per step while waiting on network I/O or other asynchronous operations.
- 100 MB maximum persisted state per Workflow instance.
- 1 MB maximum event payload and non-stream step result.
- 100 concurrent Workflow instances per account.
- 100 queued instances per second creation rate; up to 100,000 queued instances.
- 3-day retention for completed Workflow instance state and logs.
- Up to 365 days for `step.sleep`; waiting instances do not consume concurrency slots.
- A Workflow can continue indefinitely as long as each step and total step limits are respected.

The pricing page states that Workflows is included in Workers Free, but free limits are finite; usage above included CPU, requests, storage, and steps can be billed. The announced Workflows steps/storage billing began 10 August 2026, so this must not be treated as an unlimited free orchestration service. Enforce usage budgets and configure spending protections before any deployment. A spending limit is not assumed to cover every possible storage charge or service dimension; inspect the current billing controls.

**Best federation role:** durable task state machine, wait/retry timers, provider health wait states, human approval pauses, webhook/event continuation, and dispatch coordination. It should not execute OpenCode or arbitrary repository code. Keep the authoritative task ledger in a separately durable database/table and persist only compact workflow state/references.

Official sources:
- https://developers.cloudflare.com/workflows/reference/limits/
- https://developers.cloudflare.com/workflows/reference/pricing/

## 2. Cloudflare Containers: burst compute, not an always-on free worker pool

Cloudflare's current public pricing page lists a free Containers allowance of 25 GiB-hours of memory, 375 vCPU-minutes, 200 GB-hours of disk, and 1 TB of network egress for the listed North America/Europe category. Paid rates apply beyond included amounts.

The included CPU time is only 375 vCPU-minutes per month (about 12.5 vCPU-minutes per day averaged across a 30-day month). The 25 GiB-hours of memory is about 0.83 GiB-hours per day averaged across the month. These quantities are far below the continuous compute required for an always-on OpenCode server. They may be useful for short disposable tasks or controlled experiments, but not as a persistent daemon or meaningful 24/7 coding worker.

**Decision:** classify Containers as limited burst/experiment capacity only. Do not deploy persistent OpenCode there under a strict $0 policy unless the plan's current quotas and no-overage behavior are verified and a hard stop is enforced before any paid usage.

Official pricing: https://www.cloudflare.com/plans/

## 3. VPSDime — new sponsorship lead for an additional compute node

Official page: https://vpsdime.com/free-vps

VPSDime invites open-source projects and technical communities to apply for sponsored VPS infrastructure. The application is individually reviewed, with requested plan size and continuation dependent on project quality, public activity, and available sponsorship capacity. The page asks applicants to explain the project, beneficiaries, workload, and what sponsorship enables.

**Assessment:** this is a genuine additional sponsored-compute lead and worth retaining in the candidate pool. However, the public page does not promise approval, a specific CPU/RAM/disk allocation, a fixed duration, no-card account creation, persistent disk behavior, backup/restore, SLA, or permission for a private authenticated OpenCode coding endpoint. No host selection can be made from the public marketing page alone.

**Written confirmation gate:** ask whether a sponsored VPS can run a private, password-protected OpenCode server and isolated worker processes; whether there is any card/billing account requirement; whether there are overages or paid fallback; exact resources and region; disk persistence; backup responsibility; cancellation notice; and export/restore procedure. Do not submit an application or accept an offer without user approval.

## 4. VPSFree.io — no-card is real, but unsuitable as a persistent OpenCode node

Official pages:
- https://vpsfree.io/
- https://vpsfree.io/terms

The service advertises no credit card and no KYC, with an email-only free plan. The current free instance is an LXC container with 1 vCPU capped at 30%, 192 MB RAM plus 64 MB swap, 3 GB NVMe, 30 Mbit/s network, shared IPv4 with 20 assigned ports, and a 10-day lifetime. Renewal requires another sponsor/advertising step; the alternative extension is paid. Expired servers are stopped and later deleted. The terms say no backups, no uptime guarantee, no customer support, and allow provider resource limits. The terms also state that free servers may not be available in all countries and cannot be claimed/accessed using VPNs/proxies or similar masking tools.

**Assessment:** this is not a viable OpenCode server or reliable worker. 192 MB RAM is far below the planned 2–4 GB baseline; 10-day expiry, manual sponsor renewal, no backup, no SLA, and country/anti-masking restrictions conflict with persistent unattended 24/7 use. It is not suitable even as a critical fallback. It could be considered only for a disposable low-resource experiment if eligibility and use terms are confirmed, never for important data or secrets.

## 5. Updated role allocation matrix

| Service | Federated role | Free-tier limit / key caveat | Decision |
|---|---|---|---|
| Cloudflare Workers Free | API gateway, auth, routing, webhook ingress | 100k requests/day, 10 ms CPU per invocation, 128 MB memory | Core control plane candidate |
| Cloudflare Workflows Free | Durable orchestration, wait/retry/approval state machine | 3k steps/day, 10 ms CPU/step, 1 GB-month storage allowance, 3-day completed-state retention; overage may bill | Core orchestration candidate with strict budget |
| Cloudflare Queues Free | Event transport and dispatch | 10k operations/day; 24-hour message retention; 128 KB message; 15-minute consumer wall time | Transport only; never canonical ledger |
| Cloudflare D1 / SQLite-backed Durable Objects | Task ledger and coordination metadata | Free quotas; storage/reads/writes are bounded; no live OpenCode session DB sharing | Canonical control-plane metadata candidate |
| Cloudflare Containers | Disposable short-lived test/burst jobs | 375 vCPU-minutes and 25 GiB-hours memory/month in listed free allowance | Experiment/burst only |
| GitHub Actions public runners | CI, tests, build, static analysis | 4-core/16-GB/14-GB SSD standard Linux VM; ephemeral; public repo usage free; max job duration applies | Strong ephemeral compute |
| Simafri sponsored VPS | Persistent app-facing server or worker if approved | 2 vCPU/4 GB/50 GB, nightly backups advertised; eligibility/use scope still blocked | Strong conditional persistent node |
| VPSDime sponsored VPS | Additional independent worker or standby | Individual approval; exact resources and terms unspecified | New conditional compute lead |
| FOSSVPS | Additional community worker | 2 vCPU/4 GiB/64 GiB HDD; no SLA and donor expiry/availability | Community fallback, not guaranteed |
| VPSFree.io | Disposable sandbox only | 192 MB RAM, 10-day expiry, no backups/SLA | Exclude from production topology |
| R2 | Encrypted artifacts and snapshots | Free storage/operation allowances are finite; not the only backup copy | Secondary storage candidate |
| Tailscale Personal | Private node connectivity | $0 only within current Personal/non-commercial eligibility and resource limits | Conditional network layer |

## 6. A better task placement strategy

Use the cheapest suitable execution class, not a single universal worker:

- **Class A — control events:** Workers Free; validate webhook signatures, authenticate, check policy, write a task record, enqueue a small message.
- **Class B — durable waits:** Workflows Free; wait for approval, provider availability, scheduled retry, or a callback. Persist only compact identifiers and references.
- **Class C — short CI/build tasks:** GitHub Actions public runners; run tests, lint, typecheck, dependency audit, artifact build, checksum.
- **Class D — long coding tasks:** qualified persistent sponsored/community VPS nodes; use isolated worktrees/containers and strict resource/time limits.
- **Class E — burst tests:** Cloudflare Containers only while the free allowance remains and no billable overage can occur.
- **Class F — backup/export:** encrypted local-to-node snapshots and independent object-storage copies; verify clean restore.
- **Class G — inference:** quota-aware free endpoints, with per-provider budgets and hard stop at zero.

A task may move between execution classes only when its state is serializable and its side effects are known. Do not attempt to migrate a live interactive terminal, filesystem process, or OpenCode session between unrelated runners as if it were stateless. Checkpoint code, logs, patches, and task metadata; restart from a safe checkpoint on the next node.

## 7. Free-quota accounting and fail-closed design

Maintain a quota ledger per provider/service with:
- daily/monthly included quota and reset timezone;
- observed usage and conservative projected usage;
- remaining budget and alert thresholds;
- billing status and whether a payment method is attached;
- service-specific overage behavior;
- auto-upgrade and paid fallback state;
- provider status, donor expiry, and renewal date.

Rules:
1. Treat the provider's published included quota as a hard maximum, not a target.
2. Reserve headroom for recovery, health checks, and backup writes.
3. Stop new work before reaching the free limit.
4. Never rely solely on billing alerts; use application-level admission control.
5. If a service can bill beyond its free allocation and there is no enforceable hard stop, exclude it from the strict-$0 production path.
6. A user-visible "zero cost" status requires evidence from provider billing/usage records, not just a free-tier label.
7. If any provider requires a card, paid balance, minimum spend, or auto-renewing credit, mark it non-qualifying even if the current invoice is zero.

## 8. Updated conclusion after eleventh pass

The federated design becomes more practical when Cloudflare Workflows is added as a durable orchestration engine: it can wait for approvals and provider events without holding a compute VM awake, within a finite free quota. GitHub Actions can provide substantial ephemeral test/build compute. Cloudflare Containers adds a small burst allowance, but its published free CPU/memory totals are far too small for a 24/7 OpenCode daemon. VPSDime is a new conditional sponsored-VPS lead; VPSFree.io is explicitly unsuitable for persistent production due to tiny resources, 10-day expiry, no backups, and no SLA.

The system still requires at least one qualified persistent OpenCode server and ideally a second independent sponsored/community compute node. Those nodes must be confirmed for no-card/no-overage/private workload/persistence/backup/restore. No complete combination has yet been qualified.

**No host selected.** No application submitted, no account created, no payment method/billing enabled, no infrastructure provisioned, no DNS/secrets changed, no deployment/merge, and no Termux/Bridge changes.

## 9. Source register — eleventh pass

- Cloudflare Workflows Free limits and retention: https://developers.cloudflare.com/workflows/reference/limits/
- Cloudflare Workflows pricing, included quotas, and overage billing: https://developers.cloudflare.com/workflows/reference/pricing/
- Cloudflare Containers, Durable Objects, Workflows, and other free-tier pricing: https://www.cloudflare.com/plans/
- VPSDime open-source VPS sponsorship: https://vpsdime.com/free-vps
- VPSFree.io free-plan specifications: https://vpsfree.io/
- VPSFree.io terms: no card/KYC, sponsor renewal, 10-day expiry, no backups, no SLA, country and VPN/proxy restrictions: https://vpsfree.io/terms
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Queues limits: https://developers.cloudflare.com/queues/platform/limits/
- GitHub Actions public runner specifications: https://docs.github.com/en/actions/reference/runners/github-hosted-runners


# Twelfth research pass — federation integration and provider compatibility

Research date: 2026-12-15

## OpenCode session integration

The official OpenCode server/plugin documentation exposes session create/get/list (with pagination), agent/model switching, prompt/generation/command submission, interrupt, wait, remove, and compact operations. This is a viable API seam for a coordinator to dispatch work to multiple independent OpenCode servers through per-node adapters.

This does **not** establish native active-active clustering, shared sessions across servers, or transparent live-session migration. Each server remains an independent execution domain with its own local session database and workspace. A coordinator must store task ID, node ID, local session ID, repository/branch/commit, lease/fencing token, checkpoint digest, and result manifest in the external ledger. Failover creates a new session on another node from a verified patch/checkpoint; never copy or concurrently mount a live SQLite session database.

Proof plan: pin SDK/server version; validate TLS/auth/streaming and exact Android app compatibility; dispatch a harmless read-only task to node A; export patch/checkpoint; resume on node B in a new session; test duplicate delivery, stale leases, cancellation, and single-writer fencing.

Source: https://opencode.ai/docs/build/plugins/server/

## Private networking: NetBird

NetBird's official plan documentation (updated November 24, 2026) lists Cloud Free for up to 5 users and 100 machines, with encrypted peer connectivity, access control, routing, and private DNS. This may be enough for a small federated node pool, subject to eligibility and no-payment-method verification. Paid plans are billed by active users/machines and require payment information when starting/changing a subscription; do not start a paid trial or upgrade.

The self-hosted Community Edition is open source and free to run as software, but still requires a persistent host, storage, maintenance, and reachable control-plane services. It does not create free compute. Advanced HA/commercial features require a commercial license.

Decision: NetBird Cloud Free is a conditional mesh candidate; self-hosted NetBird is only a software-cost-free option after a qualifying host exists. Tailscale Personal remains an alternative; do not initially deploy both.

Sources:
- https://docs.netbird.io/manage/settings/plans-and-billing
- https://docs.netbird.io/selfhosted/enterprise
- https://docs.netbird.io/about-netbird/how-netbird-works

## Independent backups

Backblaze's official help material states that B2 includes 10 GB free storage and does not require a billing method to begin exploring. It is a promising independent destination beside R2, but onboarding documentation alone does not prove permanent no-card/no-overage production use. Before selection verify regional account eligibility, exact operation/egress limits, over-quota behavior, billing activation, versioning/deletion protection, S3-compatible upload/download, checksums, and clean restore.

Source: https://help.backblaze.com/hc/en-us/articles/360047425453-How-to-get-started-with-Backblaze-B2

Cloudflare R2 Standard documents 10 GB-month, 1 million Class A operations, 10 million Class B operations, and free internet egress monthly. Usage above included amounts is billable; Infrequent Access does not receive the same free tier. New subscriptions from January 1, 2027 use the announced $0.0185/GB-month Standard rate. Enforce an application-side hard quota ceiling and never enable paid fallback.

Source: https://developers.cloudflare.com/r2/pricing/

Storj advertises a 30-day no-card free trial followed by paid storage; classify as temporary evaluation, not permanent backup. GitHub Releases/artifacts may store small non-secret build outputs, but must not be the sole backup for private workspace data, secrets, or canonical state.

Source: https://www.storj.io/pricing/

## Durable orchestration alternatives

Inngest Free currently advertises $0/no card, 50,000 executions/month, 500,000 events/month, 5 concurrent steps, 100,000 queue depth, 256 KiB event size, 30-day maximum function run length including sleeps, 24-hour trace/log history, 3 workers, and 5 seats. Durable execution stores completed step results and resumes after failures/waits. Host runtime limits still apply; it should not replace the canonical task ledger.

Decision: Inngest Free is a viable optional alternative to Cloudflare Workflows. Choose one primary orchestrator; do not duplicate every workflow across two vendors.

Sources:
- https://www.inngest.com/pricing
- https://www.inngest.com/docs/durable-execution/limits
- https://www.inngest.com/docs/durable-execution

Trigger.dev Free advertises $5/month usage credits and 20 concurrent runs; its FAQ says tasks require an upgrade once credits are exhausted. Exclude from strict-$0 production because the allowance has a paid continuation path.

Source: https://trigger.dev/pricing/

## Free inference routing

OpenRouter free model variants are currently limited to 20 requests/minute and 50 requests/day on accounts that have not purchased credits. The higher 1,000/day ceiling is tied to buying at least $10 credits, which is disallowed. Failed attempts count toward the daily cap. The Free plan lists 25+ free models and 4 free providers, but there is no contractual SLA or guarantee that a specific model remains available.

Decision: optional quota-capped inference adapter only. Never buy credits to raise limits. Track model identity, context, tool-call support, privacy/data policy, provider availability, and rate-limit responses. Pause when free capacity is exhausted; do not silently route to paid models.

Sources:
- https://openrouter.ai/collections/free-models/
- https://openrouter.ai/api-reference/limits
- https://openrouter.ai/pricing/

Gemini API, Groq, Cerebras, and GitHub Models remain candidates for a separate provider-by-provider review. Do not assume equal data policies, free quotas, tool calling, or no-card terms.

## Provider-neutral adapter contract

Every provider adapter should expose capabilities, health/quota status, atomic reserve, authenticated dispatch, checkpoint export, result collection, cancellation/reconciliation, fenced lease release, and export/restore. The coordinator issues short-lived scoped credentials only after task-level authorization. No worker receives the global GitHub App private key or unrelated secrets. Verify exact repository owner/name, installation, branch, and commit on every task.

## Failure and recovery matrix

| Failure | Required behavior |
|---|---|
| VPS node offline | Stop new leases; fence stale worker; resume only safe work from checkpoint |
| App-facing server offline | Show degraded status; restore or promote standby only after single-writer fencing |
| Workers quota exhausted | Fail closed on protected routes; never bypass auth |
| Orchestrator unavailable | Keep task in canonical ledger; replay outbox event safely |
| Queue message expires | Reconcile against ledger; missing message does not mean task lost |
| Backup quota exhausted | Stop new backup-dependent mutations; retain other copy |
| Mesh unavailable | Pause private-node dispatch; do not expose worker ports as fallback |
| Inference rate-limited | Try another approved free endpoint only if policy allows; otherwise pause |
| Worker crashes mid-write | Mark uncertain; reconcile idempotency key and side-effect ledger |
| Duplicate/stale worker | Fencing token prevents stale worker commit |
| All providers unavailable | Preserve queued tasks; show degraded mode; no paid fallback |

## Candidate combination matrix

| Layer | Primary candidate | Alternative | Qualification gate |
|---|---|---|---|
| OpenCode endpoint | Qualified sponsored VPS | Independent sponsored VPS | Private workload, resources, persistence, Android compatibility, no-card/no-overage |
| Control plane | Workers Free | Export/recovery path | Hard quotas and fail-closed auth |
| Durable orchestration | Cloudflare Workflows | Inngest Free | No-card, quotas, retention, no paid continuation |
| Event transport | Queues | D1 outbox polling | Idempotency and ledger reconciliation |
| Task ledger | D1 + fenced leases | Signed exported snapshots | Transaction/restore tests |
| Mesh | NetBird Cloud Free | Tailscale Personal/WireGuard | Eligibility, user/device limits |
| CI | GitHub Actions public runners | Ephemeral sponsored runner | No secrets to untrusted public PRs |
| Long jobs | Sponsored VPS pool | Independent donor pool | Two independent qualified compute providers |
| Backup | R2 Standard | Backblaze B2 | Both no-card/no-overage and verified restore |
| Inference | Verified free provider | OpenRouter free variants | Rate limits, privacy, no payment, model compatibility |

## Acceptance tests before activation

1. Exact Android app version connects over TLS/WSS, authenticates, streams, reconnects after backgrounding/network changes.
2. Two independent nodes execute distinct read-only tasks with repo identity verification.
3. A's patch/checkpoint resumes on B in a new session without sharing SQLite.
4. Duplicate event produces one lease and one committed side effect.
5. Stale lease cannot commit after B receives a higher fencing token.
6. Provider outage retains tasks and reports degraded mode.
7. Encrypted backups restore from two independent destinations with matching checksums.
8. Simulated 429, quota exhaustion, missing card, and storage cap all stop safely.
9. Workers do not possess global credentials.
10. Sensitive actions retain explicit human approval.
11. Billing records prove zero charges, no payment instrument, no auto-upgrade, no paid fallback.
12. Provider exit/revocation/export/restore is tested.

## Updated conclusion

OpenCode provides useful session-level APIs for a multi-server coordinator, but not documented native clustering. NetBird Cloud Free may cover a small mesh (5 users/100 machines), subject to no-card verification. Backblaze B2 is a promising 10 GB independent backup destination, but production overage and restore terms need validation. Inngest Free is a credible orchestration alternative (50k executions/month, 500k events/month, 5 concurrent steps, no card). OpenRouter's strict-$0 free limit is 50 requests/day and 20/minute; purchasing credits is not allowed. Storj is only a 30-day trial; Trigger.dev's credits run out and require upgrade.

**No provider combination is qualified yet.** A persistent app-facing server and a second independent persistent compute/recovery node remain unverified. No free-tier SLA is promised.

No accounts, services, payment methods, infrastructure, DNS, secrets, deployments, merges, or Termux/Bridge components were changed.

## Source register — twelfth pass

- OpenCode session operations: https://opencode.ai/docs/build/plugins/server/
- NetBird plans/billing: https://docs.netbird.io/manage/settings/plans-and-billing
- NetBird self-hosted edition: https://docs.netbird.io/selfhosted/enterprise
- NetBird architecture: https://docs.netbird.io/about-netbird/how-netbird-works
- Backblaze B2 free onboarding: https://help.backblaze.com/hc/en-us/articles/360047425453-How-to-get-started-with-Backblaze-B2
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Storj pricing: https://www.storj.io/pricing/
- Inngest pricing and limits: https://www.inngest.com/pricing ; https://www.inngest.com/docs/durable-execution/limits
- Trigger.dev pricing: https://trigger.dev/pricing/
- OpenRouter free models and limits: https://openrouter.ai/collections/free-models/ ; https://openrouter.ai/api-reference/limits ; https://openrouter.ai/pricing/


# Thirteenth research pass — inference-provider qualification and independent storage candidates

Research date: 2026-12-15

## 1. Gemini API Free Tier — usable only for non-sensitive data under strict privacy rules

Google's current Gemini API documentation states that rate limits vary by model and are applied per project, not per API key. Limits include RPM, input TPM, RPD, and in some cases TPD; RPD resets at midnight Pacific. Experimental/preview models have more restrictive limits. The exact active limits must be read from the AI Studio project quota page and recorded at enrollment; do not hardcode a single global quota for all models.

The Gemini API Additional Terms effective March 23, 2026 distinguish Unpaid Services from Paid Services. On the unpaid/free quota, Google may use prompts and responses to improve/develop products and machine learning technologies, and human reviewers may read, annotate, and process them. Google explicitly warns not to submit sensitive, confidential, or personal information to Unpaid Services. The terms also require users to be at least 18 and restrict use to professional/business developer purposes and available regions.

**Decision:** Gemini Free is conditional for public/non-sensitive prompts, synthetic data, and tasks with no credentials, private source code, personal data, or confidential context. It is not an approved endpoint for private repository contents or secrets. Do not link a billing account to improve privacy; that violates the strict no-billing/no-payment policy and can make usage billable. Confirm the Philippines is an available region at account setup.

Official sources:
- https://ai.google.dev/gemini-api/docs/rate-limits
- https://ai.google.dev/gemini-api/terms

## 2. GroqCloud Free — strongest current candidate for privacy-conscious free inference, with low quotas

Groq's official rate-limit documentation exposes a Free Plan limits table and states that exact values can vary by organization/model. Current displayed free-plan examples include:
- `openai/gpt-oss-120b`: 10 RPM, 100 RPD, 8K TPM, 200K TPD.
- `openai/gpt-oss-20b`: 10 RPM, 100 RPD, 8K TPM, 200K TPD.
- `qwen/qwen3.8-27b`: 10 RPM, 100 RPD, 8K TPM, 200K TPD.
- `meta-llama/llama-prompt-guard-2-22m`: 10 RPM, 100 RPD, 15K TPM, 500K TPD.
Limits apply at organization level; use the Console Limits page and response headers as the runtime source of truth.

Groq's current data documentation says inference inputs/outputs are not retained by default. Usage metadata is retained; input/output may be temporarily retained for reliability/abuse monitoring (up to 30 days) unless Zero Data Retention is enabled. Batch and fine-tuning features retain their state and should be disabled/not used in the free path. Data is retained in US GCP buckets where retention applies. Groq's Services Agreement says customer inputs/outputs are not used to train or fine-tune models unless explicitly permitted/instructed.

The Free tier can be used without upgrading. Upgrading to Developer requires a valid payment method and activates usage-based billing. Spending-limit controls are documented as paid-plan-only, so the application must enforce its own zero-cost quota stop.

**Decision:** Groq Free is a conditional primary candidate for non-secret inference and may be considered for private-code inference only after reviewing current agreement, enabling ZDR if available on the account, and obtaining explicit approval for the data classification. Never use batch/fine-tuning; never upgrade; stop at free quota. The published low RPD/TPM makes it a fallback, not a continuous agent brain.

Official sources:
- https://console.groq.com/docs/rate-limits
- https://console.groq.com/docs/your-data
- https://console.groq.com/docs/legal/services-agreement
- https://console.groq.com/docs/billing-faqs
- https://console.groq.com/docs/spend-limits

## 3. Cerebras Inference — exclude from strict-$0, no-card path

Cerebras' official pricing page says the $5 promotional Developer credit is one-time and expires 30 days after activation. A valid payment method must be added to receive it. After the credit expires or is exhausted, API/Playground access pauses unless the user separately purchases PayGo credits. The documentation says this tier is for development/evaluation/experimentation, not production. The rate-limit FAQ explicitly says there is no permanently free tier that renews automatically.

**Decision:** exclude from strict-$0 architecture. It may be useful for a separate optional evaluation only if user explicitly changes the no-card/no-payment constraint; do not activate.

Official sources:
- https://www.cerebras.ai/pricing
- https://inference-docs.cerebras.ai/support/rate-limits

## 4. GitHub Models — retired, remove from active inference candidates

GitHub's official documentation confirms GitHub Models was fully retired on July 30, 2026. The playground, catalog, inference API, and BYOK are no longer available. It is separate from GitHub Copilot.

**Decision:** remove GitHub Models from all active provider routing lists. Do not confuse it with GitHub Actions or Copilot. Existing research references should be understood as historical only.

Official source:
- https://docs.github.com/en/github-models

## 5. Stored — new 5 GB no-card S3-compatible backup candidate, but not yet production-qualified

Stored's official getting-started guide advertises:
- S3-compatible endpoint at `https://s3.stored.cloud`;
- 5 GB free tier;
- no credit card;
- no API/request fees and no minimum storage duration;
- compatibility with rclone, restic, boto3, AWS CLI and similar S3 clients;
- TLS 1.2+ in transit;
- customer-managed encryption options (SSE-C or client-side encryption with restic/Kopia/rclone crypt).

The same guide states server-managed SSE-S3 is not yet enabled in production at the time of the page. It describes a Smart storage class that can move data idle for 14+ days to tape and return it within hours on read. That is not suitable for hot database files or low-latency live application data.

**Assessment:** promising independent encrypted backup/archive candidate, not a primary live storage or canonical database. Before relying on it, verify provider legal entity, service status/history, durability/replication, data residency, account deletion/retention, free quota enforcement, egress/restore fees, SLA, versioning/object lock, incident response, and whether free objects can be retained indefinitely without adding payment details. Run only disposable encrypted test data until all checks pass.

Official sources:
- https://docs.stored.cloud/getting-started
- https://docs.stored.cloud/faq
- https://stored.cloud/pricing

## 6. is*hosting Hosting for Good — additional conditional persistent-compute sponsor

The official program accepts open-source projects with an OSI-approved license or registered nonprofits. It offers free VPS or dedicated server hosting starting with a 12-month term, renewable annually while the project remains active. Applications are reviewed on a rolling basis, prioritizing active projects with clear infrastructure needs and visible community.

The public page does not state exact resource allocation, region, no-card/billing terms, overage behavior, private coding workload permission, backup/restore, or uptime SLA.

**Decision:** add as a conditional compute sponsorship lead alongside VPSDime and Simafri. Do not apply until repository licensing and public project eligibility are verified and user explicitly approves submission. Written confirmation is required for no card/no bill/no paid fallback and the intended private OpenCode workload.

Official source:
- https://ishosting.com/en/for-good

## 7. Updated inference eligibility matrix

| Provider | Current free path | Privacy/data treatment | Decision |
|---|---|---|---|
| Gemini API | Model/project-specific free quota; exact limits in AI Studio | Unpaid prompts/responses may be used to improve products and human-reviewed | Public/synthetic data only; exclude sensitive/private source |
| GroqCloud | Model-specific Free Plan; current examples 100 RPD, 10 RPM, 8K TPM for several models | No inference retention by default; limited reliability/abuse retention up to 30 days; ZDR control documented | Conditional inference candidate; never upgrade |
| Cerebras | One-time $5/30-day credit requiring payment method | Not a permanent free tier | Exclude |
| GitHub Models | Retired July 30, 2026 | No longer available | Remove |
| OpenRouter free variants | 50 requests/day, 20/minute without purchased credits | Provider/model-specific; inspect selected provider terms | Low-volume optional router only |
| Inngest/Cloudflare Workflows | Orchestration, not inference | Not model endpoints | Do not classify as inference |

## 8. Updated independent backup candidate matrix

| Destination | Advertised free allowance | No-card evidence | Key risk / gate |
|---|---|---|---|
| Cloudflare R2 Standard | 10 GB-month plus request allowances | Account/billing setup must be checked; overage billable | Hard quota and billing controls; no paid fallback |
| Backblaze B2 | 10 GB free | Help page says no billing method needed to start | Verify no-card production path, overage behavior, versioning, restore |
| Stored | 5 GB, no API/request fees | Official guide explicitly says no card | New/less-established service; verify durability, legal terms, restore and data location |
| GitHub Releases/artifacts | Limited CI/release artifact storage | Existing GitHub account | Not private backup, not canonical state; retention/size constraints |
| Storj | 30-day trial | No-card trial | Trial only; paid afterward |

All backups must be client-side encrypted before upload. Never place credentials, raw secrets, or unencrypted private repository archives in public GitHub artifacts. A second destination is useful only if its restore path has been tested.

## 9. Revised provider routing and privacy policy

Each inference request must carry a data classification:
- PUBLIC: public docs, public code, synthetic examples — Gemini Free and other approved providers may be eligible.
- INTERNAL: non-public architecture or work metadata — only providers with reviewed retention terms and explicit authorization.
- CONFIDENTIAL: private source, business data, personal data, secrets, credentials — do not send to unpaid Gemini; redact secrets always; use only a specifically approved provider with acceptable retention controls or a self-hosted model on a qualified node.
- SECRET: API keys, tokens, passwords, private keys — never send to any hosted inference provider; use secret broker locally/server-side and redact.

Routing must not automatically downgrade privacy classification to obtain a free endpoint. If no endpoint meets the data policy and quota, pause and request a decision.

## 10. Updated conclusion after thirteenth pass

The most viable free inference candidate identified in this pass is GroqCloud Free, with low and model-specific limits but a comparatively clear default non-retention position and a documented ZDR control. Gemini Free is usable only with public/synthetic non-sensitive inputs because Google's unpaid-services terms allow product improvement and human review. Cerebras is not permanently free and requires a payment method for the trial credit; exclude it. GitHub Models has been retired; remove it from the provider list.

Stored adds a promising 5 GB no-card S3-compatible backup destination, but its durability, legal, residency, restore, and long-term retention properties are not yet production-qualified. is*hosting adds another 12-month renewable OSS hosting sponsorship lead, pending eligibility and written no-card confirmation.

**No provider has been activated or selected.** This remains research, not an operational deployment. The architecture still needs two independent qualified persistent compute nodes, verified backup restore, and a strict privacy-aware model router.

## 11. Source register — thirteenth pass

- Gemini API rate limits: https://ai.google.dev/gemini-api/docs/rate-limits
- Gemini API Additional Terms: https://ai.google.dev/gemini-api/terms
- Groq Free Plan rate limits: https://console.groq.com/docs/rate-limits
- Groq data retention and ZDR: https://console.groq.com/docs/your-data
- Groq Services Agreement: https://console.groq.com/docs/legal/services-agreement
- Groq billing requirements: https://console.groq.com/docs/billing-faqs
- Groq spend-limit availability: https://console.groq.com/docs/spend-limits
- Cerebras pricing and payment requirement: https://www.cerebras.ai/pricing
- Cerebras rate-limit/free-tier FAQ: https://inference-docs.cerebras.ai/support/rate-limits
- GitHub Models retirement: https://docs.github.com/en/github-models
- Stored no-card S3-compatible free tier: https://docs.stored.cloud/getting-started
- Stored FAQ: https://docs.stored.cloud/faq
- is*hosting Hosting for Good: https://ishosting.com/en/for-good


# Fourteenth research pass — Cloudflare inference, Hugging Face correction, and credential federation

Research date: 2026-12-15

## 1. Cloudflare Workers AI Free — add as a first-party inference candidate

The official Workers AI pricing page, last updated December 9, 2026, states:
- Workers Free includes 10,000 Neurons per day at no charge.
- The daily allowance resets at 00:00 UTC.
- Requests beyond the allowance fail on Workers Free; they do not silently continue as free inference.
- Workers Paid usage above the allowance is priced at $0.011 per 1,000 Neurons.
- Certain high-demand models require a paid billing method or prepaid AI Gateway credits, and are excluded from the strict no-payment route.
- Cloudflare moved selected models behind the paid plan in July 2026; check the live model catalog and pricing page before allowing a model.

Decision: add Workers AI Free as a conditional first-party inference endpoint for supported free models. Use an explicit allowlist of models confirmed to work without a paid billing method; deny paid-only model IDs and never upgrade or buy AI Gateway credits. 10,000 Neurons/day is finite capacity, not a promise of continuous agent operation.

Sources:
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/

## 2. Hugging Face Inference Providers — correct prior assumptions and exclude from strict-$0 routing

The current Hugging Face Inference Providers pricing documentation says Free users receive no included monthly credits. Requests are pay-as-you-go; additional use requires purchasing credits. PRO includes $2 monthly credits but costs $9/month. Older/stale documentation and third-party directories may show $0.10 monthly credits, but the current main pricing documentation no longer lists those credits.

Decision: exclude Hugging Face routed Inference Providers from strict-$0 inference. Do not upgrade to PRO or purchase credits. Model pages/widgets or other distinct free interactions are not proof of a free production API quota. Recheck official pricing before reconsideration.

Sources:
- https://huggingface.co/docs/inference-providers/en/pricing
- https://huggingface.co/pricing

## 3. Credential federation — use a broker, not shared long-lived worker secrets

Cloudflare Worker service bindings allow one Worker to call another internal Worker without exposing the target through a public URL. Cloudflare documents that bindings can isolate internal services and share an authentication service across Workers. Worker bindings can also provide access to resources without embedding provider API keys in application code.

GitHub App installation access tokens:
- Can be restricted to selected repositories and selected permissions.
- Cannot exceed permissions granted to the GitHub App installation.
- Expire after one hour.
- Return expiry, permissions, and repository scope.
- Must be secured and cached only until expiration.

GitHub Actions OIDC can exchange a workflow identity token for a short-lived cloud-provider token without storing long-lived cloud credentials as GitHub secrets. The trust policy must restrict repository, owner, branch/ref, workflow, and environment claims. The id-token: write permission only permits requesting an OIDC token; it does not itself grant write access to cloud resources.

Proposed broker flow:
1. Worker registers using a unique node identity and revocable enrollment credential.
2. Node requests a task lease; coordinator validates actor, repository installation, branch, commit, action, risk, environment, approval, and lease.
3. Node requests a task-scoped credential for one repository and action.
4. Broker verifies the live lease and approval again, then mints a GitHub App installation token restricted to the exact repository and minimum permissions.
5. Token is delivered only to the assigned worker over an authenticated private channel and kept in memory where possible.
6. Token expires after one hour; worker discards it and requests a new token only if task authorization and lease remain valid.
7. Broker records issuance metadata, never the token value: task ID, node ID, installation ID, repository, permissions, expiry, actor, approval reference, and request digest.
8. Revoke or expire credentials when the lease ends, node is retired, approval is withdrawn, or compromise is suspected.

Never distribute the GitHub App private key to worker nodes. Keep it only in a tightly scoped broker secret store or dedicated signing service. The broker must not convert a task token into permission for unapproved pushes, merges, releases, deployments, production changes, or secret operations.

Sources:
- https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/
- https://developers.cloudflare.com/workers/runtime-apis/bindings/
- https://developers.cloudflare.com/workers/configuration/secrets/
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app-installation/generating-an-installation-access-token
- https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/best-practices-for-creating-a-github-app
- https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-cloud-providers

## 4. GitHub Actions artifacts are transport, not durable backup

GitHub Actions artifact/log retention defaults to 90 days. Public repository artifacts can be configured from 1 to 90 days; private repository retention can be configured up to 400 days, subject to organization policy. Retention applies to newly created artifacts and logs; it does not create an independent archival guarantee or a tested restore strategy.

Decision: use artifacts for temporary CI outputs, test evidence, and bounded handoff bundles. Do not treat Actions artifacts, caches, or workflow logs as the canonical task ledger or sole backup. Export durable encrypted snapshots to independent storage and test restores.

Sources:
- https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository
- https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization

## 5. Android and 24/7 separation — phone is a client, not a worker

The intended architecture separates:
- Android OpenCode app: interactive client, UI, notifications, and user-initiated reconnects.
- Stable app-facing OpenCode endpoint: persistent server on a qualified remote node.
- Coordinator/control plane: task ledger, authentication, approvals, routing, and health.
- Worker pool: independent remote compute nodes.
- CI runners: ephemeral build/test capacity.
- Backup and inference providers: separate bounded services.

The Android app does not need to keep Termux, a local daemon, or a local server running for remote infrastructure to continue operating. An interactive connection can still disconnect when Android suspends the app or changes networks. The remote server and task workers must continue independently; the app reconnects later and retrieves task/session state from the remote service. This must be verified against the exact installed Android app version and actual server protocol.

No claim of zero battery use is made: the app still uses normal device power while open or receiving notifications. The design goal is no continuous compute workload or always-on server process on the phone, not literally zero phone battery consumption.

## 6. Revised inference routing eligibility matrix

| Provider | Strict-$0 status | Quota / payment caveat | Data policy |
|---|---|---|---|
| Cloudflare Workers AI Free | Conditional candidate | 10,000 Neurons/day; paid-only models denied; free quota overrun fails | Apply Cloudflare account/product data terms; do not send secrets |
| GroqCloud Free | Conditional candidate | Model/org-specific quota; no Developer upgrade or payment method | Review retention/ZDR per provider and data class |
| Gemini API Free | Public/synthetic only | Project/model-specific quota | Unpaid prompts may be used for product improvement and human review |
| OpenRouter free variants | Optional low-volume | 50 RPD/20 RPM without purchased credits | Provider/model-specific terms |
| Hugging Face Inference Providers | Excluded | Current Free plan has no included credits; API is pay-as-you-go | Not eligible |
| Cerebras Developer trial | Excluded | Requires payment method; one-time expiring credit | Not eligible |
| GitHub Models | Retired | Service unavailable since July 30, 2026 | Remove from active configuration |

## 7. Updated security acceptance tests

1. Worker cannot access broker signing key or global GitHub App private key.
2. A worker token is restricted to the exact repository and minimum required permissions.
3. Expired token returns unauthorized; broker does not reuse it.
4. Token cannot be minted without a live task lease and matching approval.
5. A stale or retired node cannot obtain new credentials.
6. Public fork/untrusted GitHub Actions jobs cannot receive OIDC cloud credentials.
7. OIDC trust rejects wrong repository, branch, workflow, and environment.
8. Service binding target is unreachable through public ingress unless explicitly intended.
9. Credential logs never contain token values, private keys, authorization headers, or secret payloads.
10. Worker AI routing rejects paid-only Cloudflare model IDs and pauses at quota exhaustion.
11. Gemini route rejects INTERNAL, CONFIDENTIAL, and SECRET data classes.
12. Hugging Face inference route is disabled unless a future research pass verifies a no-charge quota.

## 8. Updated conclusion after fourteenth pass

Cloudflare Workers AI Free adds a first-party inference option with 10,000 Neurons/day; its Free plan fails requests beyond quota, but selected models require paid billing and must be excluded. Hugging Face's current pricing documentation shows no included free-user inference credits, correcting older references to a small monthly allowance; exclude it from strict-$0 routing.

Credential federation can use an internal Cloudflare Worker service binding and a central broker that issues short-lived, repository-scoped GitHub App installation tokens. Tokens expire after one hour. GitHub Actions OIDC can provide short-lived cloud identity without storing long-lived cloud credentials in Actions secrets. These patterns reduce blast radius but require strict claim validation and task-level authorization.

GitHub Actions artifacts expire according to configured retention and are not durable backups. Android remains only a client: remote services can continue when the phone is offline, but interactive reconnection and exact app compatibility still need proof.

No provider is activated or selected. No new account, payment method, paid tier, secret, infrastructure, deployment, merge, or Termux/Bridge change was made.

## 9. Source register — fourteenth pass

- Cloudflare Workers AI pricing and 10,000 Neurons/day: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare Workers AI paid-only model changes: https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/
- Hugging Face Inference Providers current pricing: https://huggingface.co/docs/inference-providers/en/pricing
- Hugging Face plans: https://huggingface.co/pricing
- Cloudflare Service bindings: https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/
- Cloudflare bindings: https://developers.cloudflare.com/workers/runtime-apis/bindings/
- Cloudflare Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- GitHub App installation token generation and repository/permission scope: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app-installation/generating-an-installation-access-token
- GitHub App security/token expiration: https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/best-practices-for-creating-a-github-app
- GitHub Actions OIDC federation: https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-cloud-providers
- GitHub Actions artifact retention: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository


# Permanent project direction — establish OpenCode as the always-available server before capability expansion

Decision recorded: 2026-12-15

## Mandatory project sequence

The first objective is to finish a permanent, remotely hosted OpenCode service that the official OpenCode App will use as its dependable server endpoint. This is not a temporary demo, disposable prototype, or phone-hosted setup. The intended experience is that the user opens the OpenCode App on Android and connects to the same stable, authenticated OpenCode service, while the server, sessions, task execution, and recovery continue remotely when the phone is offline or the app is closed.

Technical distinction to preserve: the Android OpenCode App is the client/interface; the actual persistent `opencode serve` process is the server runtime. Therefore, implement and operate the official OpenCode server component as the permanent remote backend for the app. Do not claim that the Android client itself is a 24/7 server unless the exact official app release demonstrably supports that mode. The user-facing product must remain the OpenCode App, backed by the permanent remote server.

### Phase A — permanent OpenCode service (must be completed first)

- Qualify and secure persistent remote compute under the strict $0/no-card/no-billing/no-paid-fallback policy.
- Deploy and pin the official OpenCode Server release as a persistent service, with durable session/config/workspace storage, restart recovery, health checks, encrypted backups, and tested restore.
- Provide one stable HTTPS/WSS endpoint with strong authentication and private origin access.
- Verify the exact installed Android OpenCode App version can connect, authenticate, reconnect after network/app suspension, and recover existing sessions through that endpoint.
- Ensure server operation and active tasks do not depend on the Android phone, Termux, local battery, or a local process.
- Complete security, credential isolation, task authorization, approval gates, quota enforcement, monitoring, failover/recovery, and operational documentation.
- Do not call this phase complete until the permanent endpoint is actually working from the Android app and the persistence/recovery acceptance tests pass.
- Preserve the existing Termux Bridge as an untouched fallback until the remote service is verified; no migration or removal without explicit approval.

### Explicit exclusion — separate model initiatives

Claude Fable 5.2 and Astra 6.3 are independent initiatives and are not part of Phase A, Phase B, or any other phase in this OpenCode App Server project. Do not implement, benchmark, integrate, or claim progress on those initiatives in this repository. They are not prerequisites for server completion.

### Release gate and ordering rule

The release order for this project is exclusively: **remote OpenCode Server implementation → official Android App connection and persistence verification → security/reliability acceptance → staging acceptance → separately approved production release.** Do not add unrelated model-capability milestones. Do not downgrade this goal to an MVP or frontend-only result. Do not activate paid services, attach payment methods, enable paid AI, deploy production infrastructure, change secrets, or modify the existing Bridge without the user's explicit approval.

---

# Passes 15–24 — Completion research (2026-12-15)

> Status discipline for everything below: **Research completed / Design completed only.**
> No code implemented, no tests passed, no staging verified, no production approved/deployed.
> No accounts created, no applications submitted, no payment methods attached, no DNS/secrets
> changed, no Termux Bridge files modified. Defaults applied (user did not override):
> strict no-card is absolute; sponsorship applications are NOT submitted in this phase;
> a minimal custom coordinator is preferred over adopting an autonomous orchestrator.

## Pass 15 — Official OpenCode Server & Android compatibility (primary sources re-verified)

**Research date:** 2026-12-15. **Exact release checked:** `v2.5.1` (published 2026-12-09, immutable)
via the GitHub Releases API — assets include `opencode-linux-arm64.tar.gz`, linux-x64/musl,
darwin and windows builds, and `SHA256SUMS`. Source: https://api.github.com/repos/anomalyco/opencode/releases/latest

Verified official behaviour (https://opencode.ai/docs/cli/web):

- `opencode serve` runs the same server in the foreground (hostname/port), designed for
  systemd/Docker/a supervisor on a shared, always-on, or remote host. Clients connect with
  `opencode --server <url>`. Standalone `serve` reads `OPENCODE_PASSWORD`; otherwise it
  **generates a new password on every start** — a stable secret is mandatory for a permanent service.
- Authentication for other HTTP clients is **Basic auth, username always `opencode`**,
  password is the only variable. Readiness probe (documented): authenticated `GET /api/info`.
- Docker: official image `ghcr.io/anomalyco/opencode:<version>` (pin exact version, never
  `:latest`); entrypoint is `opencode`, pass `serve --hostname 0.0.0.0 --port 4096`;
  **must** persistently mount `/root/.local/share/opencode` (session database — lost with the
  container otherwise) and `/root/.config/opencode` (global config), plus a workspace mount.
- Pairing: `opencode pair` links work **once and expire after 5 minutes**; scanning the QR code
  from the OpenCode app or pasting the link into the app's server-address field connects the
  app the same way. Paired sessions stay signed in until the server password changes
  (browser cookies expire after 400 days — do not treat the browser path as the app path).
- Remote pairing: `opencode pair --remote` uses **OpenTunnel**; traffic is end-to-end encrypted
  and requires the server password; first enablement prompts (or `--yes`). The public relay is
  `opentunnel.xyz`; a **self-hosted relay** is officially supported via `OPENTUNNEL_API`
  (both `opencode service set env` and the pairing shell must set it). A device keeps one tunnel
  on the relay that created it — moving relays requires deleting the old tunnel first.
- Server API (https://opencode.ai/docs/build/api): experimental HttpApi surface, **215 operations /
  617 schemas** (OpenAPI 3.1.0). Relevant groups for this design: Server (`/api/info`, `/api/pair`,
  `/auth/connect/{code}`), Session (create/list/get/prompt/interrupt/export/import/fork/revert),
  Project, Worktree, VCS, Permission (pending requests + replies — the approval surface),
  MCP, Credential, Config, Event (`GET /api/event`), PTY. **Experimental routes may change
  between minor versions** — pin the server version and treat `/api/*` as version-coupled to the app.

OpenTunnel primary facts (https://github.com/anomalyco/opentunnel, MIT):

- "Blind TLS tunnel": each client gets a unique `<id>.opentunnel.xyz` hostname and **terminates
  TLS locally, so the server never holds the certificate private key or sees HTTP plaintext**.
- A route URL is **not authentication** ("anyone you share it with can reach the service") —
  OpenCode password/Basic auth remains the authentication layer; never share route URLs as credentials.
- Self-hosting is documented (`OPENTUNNEL_API`, `docs/server.md`); the hosted relay runs on
  Fly.io + PlanetScale MySQL (upstream's infra, not ours — no cost/qualification claim transfers).

**Android compatibility decision (no on-device test performed — none is claimed):**

1. The documented, supported app-connection path is **pairing** (QR/link), locally or
   `--remote` via OpenTunnel. The app's server-address field accepts a pairing link.
2. A generic HTTPS/WSS endpoint (e.g. Cloudflare Tunnel + Access) in front of `opencode serve`
   is **plausible but UNVERIFIED** for the Android app: pairing-code redemption
   (`POST /api/pair` → `GET /auth/connect/{code}`), cookie behaviour, WebSocket event stream,
   CORS origins (`opencode service set cors …`), and TLS verification by the app must be tested
   against the **exact installed app version** before selection. Do not claim compatibility from docs alone.
3. Therefore the design has two ingress candidates, in order:
   (a) **OpenTunnel pairing (official path)** — public relay first for staging only;
       self-hosted relay (on the qualified compute node or a second node) for production,
       since it preserves the documented app flow and keeps TLS termination on our host;
   (b) **Cloudflare Tunnel + Access** — only if the on-device test matrix (Pass 24) passes.
4. The Android app is the client. Nothing in upstream docs makes the phone a server, gateway,
   relay, or worker. Remote tasks/sessions must continue with the phone off — this is a
   server-side property (foreground `serve` under a supervisor), verified in staging, not on the phone.

Outstanding (needs the device, staging phase only): exact app package/version, pairing with a
self-hosted relay, reconnection after app suspension/network change, session-list recovery,
push/device registration routes (`/api/experimental/push/*`) behaviour.

Sources: https://opencode.ai/docs/cli/web · https://opencode.ai/docs/build/api ·
https://api.github.com/repos/anomalyco/opencode/releases/latest · https://github.com/anomalyco/opencode/opentunnel (repo: anomalyco/opentunnel)

## Pass 16 — Compute provider requalification (21-field template, strict $0)

Method: a candidate is **Qualified** only if *every* field is verified from official terms:
(1) name/URL, (2) arch, (3) CPU, (4) RAM, (5) storage, (6) persistent volume, (7) bandwidth,
(8) public IP/NAT, (9) region, (10) idle suspension, (11) reclamation, (12) runtime limits,
(13) max process lifetime, (14) no-card, (15) billing-account requirement, (16) overage/auto-billing
risk, (17) private-workload terms, (18) backup/restore, (19) security, (20) renewal/termination,
(21) OpenCode-Server suitability. Categories: A permanently free · B free-with-quota ·
C sponsorship/grant w/ renewal · D trial/promo · E free-only-with-payment-method ·
F community-donated no-SLA · G paid. **Any unverifiable field ⇒ not Qualified.**

| Candidate | Verified facts (official, this pass unless noted Passes 1–14) | Category | Decision |
|---|---|---|---|
| OCI Always Free A1 (Arm) | 1,500 OCPU-h + 9,000 GB-h/mo (=2 OCPU/12 GB total), 200 GB block volume total, home-region only, 10 TB/mo outbound; **idle reclamation**: 7-day p95 CPU<20% AND network<20% AND (A1) memory<20%; "out of host capacity" is a documented common error, and Oracle suggests upgrading to PAYG — expressly forbidden here. Source: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm | B/E (Passes 1–2 recorded card/phone verification at signup; **not re-verified this pass** — no account created) | **Rejected for strict-$0 primary.** Conditional *experimental comparator only* if the user later explicitly approves a payment instrument. Never artificial-load against idle reclamation. |
| Fondation Simafri VPS for Open Source | Homepage fetched 2026-12-15 (https://www.simafri.com/fr/) shows managed paid VPS/products and open-source projects hosted "on our VPS"; **no free-grant terms, quotas, no-card, or renewal conditions found on the fetched page** | C (claimed) / unverified | **Conditional — unqualified.** Requires a written application/terms (not submitted). Do not present as free hosting until official grant terms are on record. |
| is*hosting "Hosting for Good", BlueServers Social, Enzonic, VPSDime, FOSSVPS, Dataforest, Vultr OSS credits | Per Passes 7–13: sponsorship/credit/community programmes, variously org-only, deadline-passed, credit-based, or no-SLA. None re-verified to the 21-field standard this pass; none applied to. | C/D/F | **Conditional/Experimental — all unqualified.** Each needs primary terms + a live allocation test (staging phase, with approval) before any Qualified label. |
| VPSFree.io | Pass 11: no-card real, but unsuitable persistent OpenCode node (constraints) | F | **Rejected as primary** (per Pass 11 evidence). |
| Render Free / Koyeb Free / Fly.io credit | Passes 1–2: spin-down/scale-to-zero/ephemeral FS; Fly = $5 credit ≠ permanent free | D/G | **Rejected** as persistent server. |
| GCP e2-micro free VM | Pass 2: billing account required, 1 GB RAM-class, 1 GB/mo egress, 3 US regions | E | **Rejected** for strict $0 (billing account + overage risk). |
| Cloudflare Workers / GitHub Actions | Not VMs; bounded runtime (Workers 10 ms CPU/invocation class limits; Actions 6 h job cap). See Pass 24 role table. | B | **Qualified only for their edge/CI roles — never the OpenCode daemon.** |
| University/research & foundation grants (e.g. NLnet-type) | Pass 9: funding routes, not hosting | C | **Experimental** — grant ≠ always-on server; multi-month cycles; renewal risk. |

**Pass 16 conclusion:** After re-checking the strongest candidates, **zero persistent-compute
providers meet all 21 fields under strict no-card/no-overage rules**. This is not a research
failure to hide — it is the central feasibility finding carried into Pass 24. The federation
design (Pass 21) therefore treats "a qualified always-on node" as an *external dependency to be
obtained later* (sponsorship grant, or user-approved change to the no-card rule), and designs
everything else so it can attach to that node without redesign.

Sources: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm · https://www.simafri.com/fr/ · (Passes 1–14 source registers for Render/Koyeb/Fly/GCP/sponsors)

## Pass 17 — Networking & secure remote access (verified this pass)

Requirement recap: phone = client only (never gateway/relay/always-on node); no publicly exposed
unauthenticated OpenCode port; server-to-server worker connectivity; WebSocket-capable; TLS.

| Option | Verified free terms (official pricing pages fetched 2026-12-15) | Fit / decision |
|---|---|---|
| **OpenTunnel (official OpenCode path)** | MIT, blind TLS tunnel, local TLS termination (relay never sees plaintext/holds key), self-hostable via `OPENTUNNEL_API`; route URL ≠ authentication. https://github.com/anomalyco/opentunnel | **Primary ingress candidate** because it is the documented app-pairing path. Staging may use `opentunnel.xyz`; production should self-host the relay (needs a qualified node — see Pass 16) or accept the public relay as an availability/privacy dependency, recorded as a risk. OpenCode password still required. |
| **Cloudflare Tunnel** | Outbound-only `cloudflared` connections; origin needs no public IP; traffic routed via Cloudflare network. https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/ | **Conditional fallback.** Excellent origin hardening, but Android-app pairing/cookie/WS compatibility through it is UNVERIFIED (Pass 15). Adopt only after the Pass 24 on-device matrix passes. No-card/plan limits to be re-checked at provisioning (not asserted here). |
| **Tailscale Personal** | $0 "free forever" for individuals: up to 6 users, unlimited user devices, 3 ACL groups, 50 tagged resources to start; extra tagged resources $1/mo each (paid add-on — must never be enabled). https://tailscale.com/pricing | **Conditional (worker-to-worker + admin access).** Strong for private mesh between coordinator/workers and for phone-as-client *reachability*, but does not by itself give the Android app an HTTPS pairing endpoint. Eligibility caveat: Personal is for personal (non-commercial) use — confirm the project qualifies; an organisation/public project may not. No-card status not asserted (pricing page advertises free signup). |
| **NetBird Free** | €0: up to 5 users, 100 machines; P2P + encryption, access controls, private DNS, network routes, NetBird SSH. https://netbird.io/pricing | **Conditional fallback** to Tailscale (100-machine ceiling is ample here). Same caveat: mesh ≠ app pairing endpoint. |
| **ZeroTier Personal** | Free: 10 devices, 1 network, 1 admin, "personal, non-commercial use"; additional devices paid on higher tiers. https://www.zerotier.com/pricing/ | **Experimental.** 10-device ceiling is workable but tight for phone+server+workers+laptops; keep as tertiary fallback only. |
| **Headscale** | Self-hosted open-source Tailscale control server; broad feature parity listed (MagicDNS, ACLs/grants, routes, DERP, OIDC registration, Android connect docs); Funnel/Serve/flow-logs still tracked as issues. https://headscale.net/stable/about/features/ | **Experimental.** Removes the SaaS control plane but **requires its own always-on host** — the very resource Pass 16 could not qualify. Revisit only after a node exists; then it can run *on* that node. |
| **WireGuard (bare)** | Protocol, no control plane/device management/ACL tooling of its own. | **Rejected as sole layer** (key distribution/rotation burden); acceptable as the transport under Tailscale/NetBird/Headscale. |

**Pass 17 design:** app ingress = OpenTunnel (official) [Cloudflare Tunnel only if on-device-verified];
worker/coordinator mesh = Tailscale Personal *or* NetBird Free (whichever passes eligibility +
Android-client reachability tests); every layer still requires OpenCode Basic auth + broker-issued
task credentials. Port 4096 is never published; `serve` binds loopback/private interface behind the tunnel.

## Pass 18 — Database, storage, backups & disaster recovery (verified this pass)

Separation enforced: (1) live OpenCode DB (on-node, per-instance SQLite — never shared),
(2) task ledger (external), (3) session storage (inside the OpenCode data dir),
(4) workspaces/worktrees (on-node), (5) backup archives (encrypted, off-node), (6) temp artifacts (expiring).

| Store | Verified terms | Role / decision |
|---|---|---|
| Cloudflare D1 (Free) | 5M rows read/day, 100K rows written/day, 5 GB total storage, 10 DBs; **on limit exceedance queries simply fail** (no silent billing on Free); no egress charges; "will always include the ability to prototype…for free". https://developers.cloudflare.com/d1/platform/pricing/ (modified 2026-10-30) | **Qualified for the task ledger** (metadata only: leases, approvals, audit refs). Daily fail-closed behaviour is acceptable *iff* the coordinator treats D1 errors as "pause writes, queue locally, alert" — never as licence to upgrade. |
| Cloudflare R2 (Free, per Passes 1–2/10) | 10 GB-month Standard, 1M Class-A + 10M Class-B ops/mo, free egress; overage bills *if billing enabled* — keep billing disabled/absent and monitor. https://developers.cloudflare.com/r2/pricing/ | **Qualified (bounded) for encrypted backups/artifacts**, within the 10 GB-month ceiling; prune only after a newer restore is verified in the *other* destination. |
| Backblaze B2 | **First 10 GB always free**; thereafter $6.95/TB/mo pay-as-you-go; egress free to 3× average stored, then $0.01/GB; payment by **credit card or invoice**. https://www.backblaze.com/cloud-storage/pricing | **Conditional/Experimental 2nd backup destination — within 10 GB only.** Counting on B2 beyond 10 GB violates strict $0 (Category E/G once a card is required for paid usage). Enforce a hard 10 GB client-side cap + alert at 80%; fail closed, never auto-pay. |
| Stored (Pass 13 candidate) | Pass 13: 5 GB no-card S3-compatible candidate, not production-qualified | **Experimental** until its official terms are re-fetched to the Pass 16 standard and a restore drill passes. |
| GitHub Actions artifacts | Pass 14: retention-bounded (default 90 d), transport only | **Rejected as backup**; allowed for CI evidence/handoff bundles only. |
| Termux local copy | Existing device storage (user-held key) | **Qualified as the third copy** during migration; phone-as-storage is fine — phone is forbidden only as *server/worker*. |

Backup protocol (design): stop-writes snapshot → archive data dir + config + workspace metadata +
ledger export → **client-side encryption with a user-held key** → SHA-256 manifest → upload to
R2 *and* (≤10 GB cap) B2 or local → restore drill to a clean volume → only then prune older gens.
**A backup that has never been restored is unverified** — restore success is the completion evidence.

## Pass 19 — AI inference (infrastructure only; nothing activated or benchmarked)

Re-verified this pass — Cloudflare Workers AI: **10,000 Neurons/day free on Workers Free; limits
reset 00:00 UTC; exceeding any limit fails the operation with an error** (no silent paid continuation
on Free); named models (Kimi K2.6/K2.7-code, GLM-5.2/5.3/5.3-flash, DeepSeek V4 variants, Inkling-2-small, …)
**require a paid billing method or prepaid AI Gateway credits and are excluded**; above-free usage on
Paid is $0.011/1,000 Neurons — forbidden here. https://developers.cloudflare.com/workers-ai/platform/pricing/ (modified 2026-12-14)

Carried forward from Passes 13–14 (dated, to be re-fetched before any activation):
GroqCloud Free = conditional, low quotas, privacy-review per data class · Gemini API Free =
public/synthetic data only (unpaid-tier improvement/human-review terms) · OpenRouter free variants =
optional low-volume (50 RPD/20 RPM class limits) · Cerebras = **excluded** (card + expiring promo credit) ·
Hugging Face Inference Providers = **excluded** (no free-plan credits) · GitHub Models = **retired** (2026-07-30).

Routing policy (unchanged, now normative): explicit allowlist of model IDs verified $0 for the
account *this month*; hard app-side ceilings below provider limits; **no paid fallback, no auto-top-up,
no upgrade**; quota exhaustion ⇒ `FREE_QUOTA_EXHAUSTED`, tasks pause; data-class gate
(PUBLIC/SYNTHETIC may use conditional tiers; INTERNAL/CONFIDENTIAL/SECRET never leave approved
private endpoints). No private repo code, secrets, or prompts to unapproved providers. Phase B
benchmarking remains blocked until Phase A is staging-verified.

## Pass 20 — Public repository/tool discovery (reuse decision)

Carried from Passes 1–2/C-series (re-audit checklist normative; licenses/activity to be re-fetched
to commit-pinned evidence before any adoption — this pass does not re-claim live status):

| Project | License | Reuse decision |
|---|---|---|
| open-mercato/cezar | MIT | **Selective reference / isolated pilot only, after the OpenCode server pilot.** Queue + worktree + workflow patterns are relevant; its autonomous mode must be provably disabled and approval nodes verified unbypassable (API/workflow/config paths) before any write-capable use. Its "uses your CLI login" property confers no free inference and no server-terms compliance. |
| jonwiggins/optio | MIT | Second-choice orchestration reference (schedules/triggers/persistent agents). Do not run alongside Cezar. |
| wemux-ai/wemux | Apache-2.0 (community) | Architecture reference for control-plane/worker separation; footprint (Postgres/object store) too heavy for first pilot; hosted commercial parts excluded. |
| the-niresh/agent-deck | check before use | Vibe-Kanban-successor candidate for task-board UX only; fork maintenance/security must be evidenced. |
| BloopAI/vibe-kanban | — | **Rejected** (upstream sunset, Pass 2). |
| different-ai/openwork | MIT core / EE licence for control plane | **Rejected for strict-$0 control-plane use** without licence review; not a replacement for the official Android app. |
| icco/opencode-server | none identified | **Reference only — copy no code** until a licence is confirmed. |
| arach/awesome-agent-clients | directory | Discovery index only; every entry independently vetted. |

Reuse rules (normative): pin commit + licence file; audit dependency tree and network exposure;
no unlicensed code; no autonomous-execution defaults; keep official OpenCode Server as the runtime
core (never replace it with a third-party server); prefer deleting features over adding dependencies.
Default build decision: **minimal custom coordinator** (ledger + lease + broker + worktree isolation),
borrowing Cezar/Wemux *patterns*, not their runtimes, unless a staging pilot proves otherwise.

## Pass 21 — Federated compute architecture (normative design)

**Core constraint (re-stated with Pass 15 evidence):** upstream documents standalone `serve`
processes with local data directories; there is **no native active-active clustering and no
shared/replicated session database**. One live SQLite session DB must never be mounted
read-write by two servers. File-sync replication of the DB is forbidden; recovery = supported
snapshot/backup → restore onto a stopped target → single-writer promotion with a fencing token.

```
Android OpenCode App ──pairing/TLS──▶ OpenTunnel relay (official path)
                                        │  (or Cloudflare Tunnel, only if on-device-verified)
                              App-facing OpenCode Server (ONE active writer)
                                own data/config/workspace dirs · pinned v2.5.1-class release
                                        │
        ┌───────────────────────────────┼───────────────────────────────┐
        │  Cloudflare Worker coordinator (edge, bounded): webhook verify,│
        │  auth checks, routing · D1 ledger · Queues = transport only    │
        └───────────────┬───────────────┬───────────────┬───────────────┘
              Worker A (sponsored/     Worker B (independent     GitHub Actions
              community node,           node, own dirs)           public-repo CI only
              isolated worktree)        isolated worktree         (ephemeral, no secrets)
                        └──── results/artifacts/checkpoints ────┘
        Credential broker (Worker service-binding, Pass 22) · UptimeRobot Free monitors (Pass 23)
        Encrypted backups → R2 + B2(≤10 GB cap) + local Termux copy · Free-only inference allowlist
```

Worker contract (every node, regardless of provider): register (node ID, arch, capacity, version,
capabilities) → authenticate with revocable per-node credential → claim task via compare-and-set
lease with **fencing token** (monotonically increasing; stale-token writes rejected) → re-verify
repo owner/name, installation, branch, commit SHA, capability, approval → execute in disposable
worktree/container or separate OS user with CPU/RAM/disk/time bounds and controlled egress →
checkpoint (progress, log refs, artifact SHA-256, session ref) → commit result transactionally →
release lease. Heartbeat required; lease expiry ⇒ task `uncertain_side_effect` unless the operation
is provably idempotent, in which case bounded requeue is allowed. Dead-letter after max attempts;
manual replay only.

Task ledger schema (D1; metadata only — never repo files, session DB, or secrets):
`task_id (PK) · idempotency_key (UNIQUE) · repo_owner · repo_name · installation_id · branch ·
commit_sha · operation · data_class · approval_ref · approval_actor · approval_expiry ·
worker_node_id · lease_token · lease_expires_at · fencing_token · checkpoint_ref · session_ref ·
status · result_ref · artifact_sha256 · created_at · updated_at` + append-only `audit_log`
(actor, action, target, timestamps, outcome, evidence ref; token *metadata* only, never values).
States: `received → validated → awaiting_approval → approved → queued → leased → running →
checkpointed → succeeded | failed | paused_quota | uncertain_side_effect | cancelled`.

Scheduling: capability-aware (ARM64→ARM64, large-RAM→indexing, CI→Actions), quota-aware
(per-provider/config ceilings + circuit breakers), region-aware; on total compute outage tasks
stay queued in `received/queued` and status reports degraded — **never** paid fallback.
App-facing server failover: restore latest verified backup to a standby node, increment fencing
epoch, promote exactly one writer, re-pair if the password/relay changed (documented runbook).

No native multi-server OpenCode exists ⇒ this coordinator is *our* orchestration layer, kept
deliberately small (ledger + lease + broker), with the official Permission API
(`/api/session/{id}/permission`, reply routes) as the in-server human-approval surface.

## Pass 22 — GitHub integration, credential federation & zero-trust security model

Identity model: GitHub App(s) installed per owner (personal + organisations); **dynamic**
installation/repository discovery (no hardcoded repository ID anywhere); per-task authorisation
re-validated at dispatch *and* at execution (owner, full name, installation, branch, commit).

Broker flow (Pass 14, made normative; sources: Cloudflare service bindings + GitHub App token docs):

1. Worker authenticates (per-node revocable credential) over the private mesh — never via public ingress.
2. Coordinator validates live lease + approval (action/target/env/risk/actor/expiry/payload-digest bound;
   non-transferable; no self-approval where Owner approval is required).
3. Broker (GitHub App private key lives **only** here, in a scoped secret store) mints a
   **≤1-hour installation token restricted to the exact repository + minimum permissions**
   (read-only unless the approved operation needs a write scope).
4. Token delivered only to the leased worker over its authenticated channel, held in memory where
   possible; broker logs issuance metadata only (task/node/installation/repo/permissions/expiry/actor/approval-ref).
5. Expired/revoked/lease-ended ⇒ token dead; renewal requires a *fresh* lease+approval check.
   Workers never receive the App private key, other repos' tokens, or provider master keys.

GitHub Actions OIDC (short-lived CI identity): trust policy pins repository, owner, ref/branch,
workflow, and environment claims; `id-token: write` alone grants nothing; untrusted fork/PR jobs
receive **no** cloud OIDC credentials and no privileged secrets; Actions is ephemeral CI/test
capacity, never the persistent server and never a backup store (Pass 18).

Zero-trust controls (all mandatory, centrally enforced — not UI-only):
authentication (OpenCode Basic + pairing; per-node credentials; broker tokens) · authorisation
(RBAC: owner/approver/operator/worker/service; least privilege) · network isolation (private mesh,
no public 4096, egress allowlist) · sandboxing (per-task worktree/user, resource bounds, untrusted
code never on the control plane) · supply chain (pinned images/versions, dependency scanning,
no `:latest`) · audit (append-only, secret-free) · rate limits & abuse caps · backup encryption
(client-side, user-held key) · node revocation (kill credential + fencing epoch bump) ·
incident response (revoke → fence → snapshot → restore → postmortem; runbook in Pass 24).

**Never automatic:** pushes, PR create/update, merges, releases, deployments, production DB/settings/
secret changes, paid-AI activation, external MCP execution. Existing approval requirements are not
weakened for orchestration convenience. Local hygiene note: a plaintext server password was observed
in a local Termux log file during this research — rotate that password and scrub the log
(separate approval; not performed here), and never print `serve` startup passwords into shared logs
(redact in service units/container logs).

## Pass 23 — Monitoring & 24/7 reliability design

Verified free monitor: **UptimeRobot Free — $0/month, no credit card required, 50 monitors,
5-minute intervals**, HTTP/port/ping/keyword/API/DNS/SSL/domain-expiry monitoring, heartbeat
monitoring, false-alert re-checks from multiple data centres, 3-month retention.
https://uptimerobot.com/pricing/ (fetched 2026-12-15). Five-minute granularity is backstop
detection only; primary detection is worker heartbeats + coordinator self-health.

Signal separation (a single green light is forbidden): `gateway_reachable` ≠ `server_ready`
(authenticated `GET /api/info`) ≠ `workers_available` (heartbeat + lease freshness) ≠
`inference_available` (quota headroom) ≠ `backup_fresh` (last *restored-verified* snapshot age).

Monitored: server/worker availability, CPU/RAM/disk, storage-quota burn (R2/B2/D1 vs caps),
network failures, API error rates, inference quota, queue depth/age, task duration, lease expiries,
backup + restore-drill success, certificate expiry (TLS + tunnel), auth-failure spikes, audit anomalies.
Recovery: supervisor restart → container/service recreate → single-writer standby promotion;
bounded exponential retries; dead-letter for poison tasks; quota circuit breakers
(warn ≥70% of any free allowance, pause non-essential work ≥90%, fail-closed at 100%).
Objectives are *measured* (e.g. "report monthly: % of 5-min probes with server_ready, longest
continuous outage, tasks paused by quota") — **no SLA is invented or implied**; free tiers offer none.

## Pass 24 — Implementation blueprint (A–S), acceptance matrix, risks & $0 verdict

### A–S blueprint (each row: no evidence ⇒ not complete)

| # | Work item | Approach · key files/config | Acceptance evidence · rollback |
|---|---|---|---|
| A | Repo/app prep | Worktrees: bridge checkout untouched; research + future infra branches separate. Pin OpenCode `v2.5.1`-class release + `SHA256SUMS` verification. | Pinned manifest committed; rollback = revert pin commit. |
| B | Server provisioning | *Blocked on Pass 16 external dependency*: obtain a qualified node (grant) or explicit user rule-change. No account/payment actions without approval. | Provider evidence of Always-Free/sponsored designation, no paid resources; rollback = release node, backups live off-node. |
| C | OpenCode Server deployment | Official Docker image, `serve --hostname 0.0.0.0 --port 4096` *inside* container/private net only; mounts: data, config, workspace; stable `OPENCODE_PASSWORD` via secret store; non-root where image allows; healthcheck = authenticated `/api/info`. Files: `compose.yaml`, `.env.example` (no secrets), service unit. | Container recreate preserves sessions/config; rollback = previous image tag + restored data snapshot. |
| D | Android connectivity | Pass 17 ingress (OpenTunnel official path first); pairing by QR/link; record exact app version. | On-device matrix T1–T8 below passes; rollback = Termux local server (unchanged). |
| E | Auth & TLS | Basic auth (`opencode` user) + pairing; TLS terminated locally (OpenTunnel) or at CF edge (Tunnel); password rotation signs out paired sessions — runbook step. | Invalid-credential rejection T3; cert-expiry alert fired in drill. |
| F | Persistent storage | Per-instance data/config/workspace volumes; ledger external (D1); no shared live SQLite. | Restart/recreate/restore tests T9–T10. |
| G | Task coordination | Worker coordinator (Pass 21): ledger schema, lease+fencing, idempotency, retries, dead-letter. Files: coordinator service, D1 migrations. | T10–T13, T16; rollback = pause dispatcher, ledger export retained. |
| H | Worker federation | Worker contract + capability/quota-aware scheduling; per-node credentials; isolated worktrees. | T12–T13, T18; rollback = revoke node, bump fencing epoch. |
| I | GitHub integration | Dynamic multi-installation discovery; per-task repo/branch/SHA validation. | T14; rollback = disable webhook/dispatch. |
| J | Credential broker | Pass 22 flow; private key only in broker; ≤1 h scoped tokens; metadata-only logging. | T15–T16 + Pass 22 tests 1–12; rollback = revoke broker signing path, tokens expire ≤1 h. |
| K | Database & backup | Pass 18 protocol; R2 + B2(≤10 GB hard cap) + local; client-side encryption; restore drills. | T19–T21 (restore *succeeds*); rollback = restore prior generation. |
| L | Networking | OpenTunnel (self-hosted relay when a node exists) + Tailscale/NetBird mesh; 4096 never public. | T24 external scan; rollback = Termux path. |
| M | Monitoring | UptimeRobot Free (50 monitors, no card) + heartbeats + signal separation (Pass 23). | T22–T23; rollback = n/a (read-only). |
| N | Security | Pass 22 zero-trust baseline; secret-scan CI; log redaction; dependency/image pinning + scanning. | T25 + security review sign-off; rollback = freeze writes. |
| O | Testing | Matrix below executed in staging; results recorded per-test with app/server versions. | Evidence pack; any fail ⇒ stay in staging. |
| P | Staging | Isolated node, GitHub writes + external MCP disabled, synthetic/public repos only. | 7-day observation (Pass 1 INF-014) with published interruptions. |
| Q | Recovery/DR tests | Reboot, recreate, node-loss, relay-loss, quota-exhaustion, expired-lease drills. | T11–T13, T18, T23 evidence. |
| R | Production readiness | Go/no-go (below) + explicit user cutover approval; Termux kept as standby. | Signed checklist; rollback = Termux primary again. |
| S | Deploy & verify | Cutover, re-pair app, watch signals 7 days, publish availability report honestly. | Post-deploy report; no "24/7 guaranteed" language, ever. |

### Acceptance test matrix (T1–T25 = Master Prompt §15; T26+ added by research)

T1 Android app connects to remote server (exact app version recorded) · T2 valid auth succeeds ·
T3 invalid credentials rejected · T4 TLS valid · T5 WebSocket/event stream works ·
T6 reconnect after network loss/app suspension · T7 phone off ⇒ remote tasks continue ·
T8 Termux closed ⇒ unaffected · T9 server restart preserves sessions · T10 task state survives
worker restart · T11 duplicate events ⇒ no duplicate writes (idempotency) · T12 lease expiry handled,
stale fencing token rejected · T13 failed worker replaced safely · T14 repo authorisation enforced
(wrong repo/installation/branch/SHA rejected) · T15 short-lived tokens expire & cannot be renewed
without fresh lease+approval · T16 unapproved writes blocked (push/PR/merge/deploy/secret/paid/MCP) ·
T17 paid-provider routing rejected by allowlist · T18 quota exhaustion pauses (70/90/100% breakers) ·
T19 backup completes (encrypted, manifest, checksums) · T20 backup restoration succeeds on clean volume ·
T21 storage-quota exhaustion fails closed, no paid spillover · T22 monitoring detects server failure ·
T23 recovery restores service (single-writer promotion) · T24 unauthenticated external access rejected
(no public 4096) · T25 logs/audit contain no secrets (scan evidence) ·
T26 self-hosted OpenTunnel relay pairing (or documented public-relay limitation) ·
T27 password rotation signs out old sessions and re-pairing works · T28 node revocation kills
credentials within one heartbeat interval · T29 Actions OIDC claim mismatch rejected ·
T30 data-class gate blocks CONFIDENTIAL/SECRET payloads to conditional inference tiers.

**Go only if:** qualified node obtained (B) · T1–T30 pass in staging · restore verified ·
no-card/no-overage posture evidenced · user explicitly approves cutover.
**No-go if:** only promo-credit/card-required compute exists · app pairing fails on the verified
ingress · restore fails · any tier would bill on overage.

### Unresolved-risk register

| # | Risk | Impact · mitigation |
|---|---|---|
| R1 | **No qualified persistent compute node exists under strict $0** (Pass 16) | Blocks B/C/D. Mitigation: sponsorship application (needs approval) or user-approved rule change; design attaches without redesign. |
| R2 | Android app ≠ generic-HTTPS-verified; pairing may require OpenTunnel relay availability | Public relay = third-party dependency (mitigate: self-host relay on the qualified node). |
| R3 | Sponsorships are revocable/no-SLA (Category C/F) | Federation + off-node backups + exit runbook; never sole-copy anything on a donated node. |
| R4 | Free-tier terms/quotas change without notice (precedents: HF credits removed, GitHub Models retired, CF paid-only models added) | Monthly re-verification job in the runbook; allowlist + fail-closed quotas. |
| R5 | Idle-reclamation (if OCI ever piloted) | Rejected for strict $0; never fake load. |
| R6 | Local plaintext server password observed in a Termux log | Rotate + scrub (approval-gated, not done here); redact `serve` password from all future logs. |
| R7 | Experimental `/api/*` surface couples app↔server versions | Pin both; upgrade only via staging matrix re-run. |
| R8 | Single app-facing server = single point of failure until a standby node exists | Honest status signalling; restore-based promotion; no HA claim. |
| R9 | Coordinator/broker bugs could mint over-broad tokens | Metadata-audited broker, repo-scoped ≤1 h tokens, T15/T16/T25 gates, freeze-writes rollback. |
| R10 | Phone-off ≠ zero battery/network reality; app suspension may delay notifications | Design goal is server independence, not zero device energy; user-visible status distinguishes server state from phone reachability. |

### Final $0 feasibility verdict (Pass 24)

1. **Guaranteed, uninterrupted 24/7 OpenCode hosting at strict $0 — with no card, no billing
   account, no overage, unlimited inference — is NOT achievable** from any provider combination
   verified in Passes 1–24. Stating otherwise would be fabrication.
2. **A best-effort, honestly-labelled $0 architecture IS design-complete:** official pinned
   `opencode serve` on a future qualified/sponsored node (or user-approved exception), OpenTunnel
   ingress, D1 ledger + R2/B2-capped encrypted backups, UptimeRobot Free monitoring, broker-issued
   GitHub tokens, free-only inference allowlist that pauses instead of paying.
3. **Implementation is blocked on exactly two external dependencies**, neither purchasable within
   the rules: (a) a qualified always-on compute node (sponsorship grant or rule change), and
   (b) on-device Android verification in staging. Everything else can be built and tested locally.
4. Phase A is therefore **Research: complete · Design: complete · Code: not implemented ·
   Tests: not run · Staging: not verified · Production: not approved/deployed.**
   Fable 5.2 and Astra 6.3 are explicitly outside this project's scope and are not blocked by, dependent on, or part of this server release.

Source register (Passes 15–24 primaries): https://opencode.ai/docs/cli/web ·
https://opencode.ai/docs/build/api · https://api.github.com/repos/anomalyco/opencode/releases/latest ·
https://github.com/anomalyco/opentunnel · https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/ ·
https://tailscale.com/pricing · https://netbird.io/pricing · https://www.zerotier.com/pricing/ ·
https://headscale.net/stable/about/features/ · https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm ·
https://developers.cloudflare.com/d1/platform/pricing/ · https://www.backblaze.com/cloud-storage/pricing ·
https://developers.cloudflare.com/workers-ai/platform/pricing/ · https://uptimerobot.com/pricing/ ·
https://www.simafri.com/fr/
