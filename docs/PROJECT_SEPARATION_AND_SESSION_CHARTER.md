## Session 1 execution leadership and continuity protocol (2026-12-17)

### Active session and leadership

- **Session 1 — Permanent 24/7 Customized OpenCode App Server — is the only active project session.**
- ChatGPT is the current technical lead and execution coordinator for Session 1, responsible for architecture decisions, repository inspection, implementation planning, code changes, test evidence, provider research, documentation reconciliation, and release-readiness tracking.
- The user remains the project owner and final approval authority for gated actions.
- **Session 2 remains PAUSED. Session 3 has achieved its temporary-access outcome:** the user reports that the OpenCode Android App is now successfully using an Instabox.gg-hosted server. Treat Session 3 as operationally successful for the immediate temporary access objective, with ongoing work limited to documenting/maintaining that temporary arrangement and any user-requested troubleshooting. Do not mistake this for Session 1 completion or a permanent hosting decision. Do not resume Session 2 unless the user explicitly reactivates it.
- Keep all work isolated to Session 1's designated branch and artifacts. Do not modify the Session 2 branch/PR or Session 3-only temporary infrastructure as part of Session 1.

### Response-to-document continuity requirement

To prevent decisions, requirements, progress, blockers, and next steps from being lost between conversations:

1. At the end of **every substantive ChatGPT response/work cycle** about Session 1, update the canonical Session 1 execution log/checkpoint in the repository with the decision, work performed, evidence, current status, blockers/approvals, and exact next action.
2. Keep the log concise and append-only where practical; correct factual errors transparently rather than silently rewriting history.
3. Each entry must distinguish VERIFIED, IMPLEMENTED-BUT-UNVERIFIED, BLOCKED, and APPROVAL-REQUIRED. Never turn a plan, code presence, or unrun test into a verified completion claim.
4. Update the implementation gap matrix whenever implementation status or evidence changes. Keep detailed technical design in its existing canonical document; do not duplicate entire plans into the log.
5. If a response is purely conversational and makes no project decision or progress claim, do not create a meaningless documentation commit. The continuity requirement is for every substantive Session 1 response/work cycle, not empty/no-op chatter.
6. If repository writes are temporarily unavailable, state that the checkpoint was not persisted and carry forward the exact pending entry for the next work cycle. Never claim documentation was updated unless the commit is confirmed.

### Approval and safety boundaries remain unchanged

ChatGPT's technical-lead role does not grant authority to merge PRs, deploy production, modify production databases/settings/secrets, perform staging writes, activate external MCP execution, enable paid AI/services, create external accounts, accept terms, or perform destructive/irreversible operations. Obtain the user's explicit approval before any such action. Continue safe read-only research, coding on the authorized Session 1 branch, documentation, and non-production tests without repeatedly asking for approval.

# Project Separation Charter — Sessions 1, 2, and 3

**Status:** Authoritative project-boundary document  
**Date:** 2026-12-16  
**Repository context:** `XuQ-Official-Organization/OpenCode`  
**Working branch:** `feat/remote-coordinator`

> **This document is the source of truth for the meaning and separation of Session 1, Session 2, and Session 3.** If another document, issue, prompt, task, or conversation uses conflicting numbering, follow this charter and correct the conflicting reference without discarding valid technical requirements.

## 1. The three sessions — definitive definitions

### Session 1 — Permanent 24/7 Customized OpenCode App Server

**Purpose:** Build the complete, permanent, production-grade customized remote server infrastructure for the official OpenCode Android App.

This is the original server project and the primary scope of this repository.

The target is a persistent, secure, observable, recoverable server platform that allows the official OpenCode Android App to connect remotely. The Android phone is the client/control device, not the permanent server host.

The word **permanent** describes the intended product and architecture, not a claim that any particular free hosting provider guarantees uptime. The 24/7 objective must be supported by qualified infrastructure, persistence, monitoring, recovery, security, and measured operational evidence.

Session 1 includes the complete agreed architecture and implementation scope, including:
- Official OpenCode V2 runtime and pinned release management.
- Persistent server process, supervision, restart and recovery.
- Secure Android pairing, authentication, HTTPS/WSS ingress and revocation.
- Persistent sessions, configuration, workspaces and server state.
- Coordinator, task engine, scheduler, workers and provider adapters.
- Durable task ledger, idempotency, leases, approvals, audit and fencing.
- Single-writer protection, split-brain prevention and controlled failover.
- Encrypted backup, restore, retention and disaster recovery.
- GitHub App integration and credential broker.
- Monitoring, quota enforcement, security controls and operational runbooks.
- Real Linux, real database, real network, Android-device, staging and production verification.

**Completion rule:** Session 1 is not complete merely because a daemon starts, local tests pass, a temporary host exists, or the Android app pairs once. It must pass the complete approved acceptance matrix, security review, staging verification, production approval, deployment and post-deployment verification.

### Session 2 — OpenCode AI System to Surpass Fable 5.2 and Astra 6.3

**Purpose:** Independently design and build the advanced OpenCode AI System intended to surpass the capabilities and performance targets associated with Fable 5.2 and Astra 6.3.

This is a separate AI-system initiative. It is not the customized permanent server project and must not be conflated with Session 1.

Its requirements, architecture, model/provider research, agent intelligence, planning, coding performance, evaluation benchmarks, safety, orchestration and release criteria must be maintained in its own authoritative project documentation and implementation workspace.

The competitive objective is an engineering target, not a pre-verified performance claim. Superiority must be demonstrated with reproducible benchmarks, representative tasks, cost/latency measurements, reliability tests and documented comparisons. Do not claim that Session 2 surpasses either system until the evidence supports that conclusion.

**Boundary:** Session 2 may use Session 1's completed server capabilities and Session 3's temporary development infrastructure where appropriate, but it retains its own product scope, source-of-truth documents, implementation plan, acceptance criteria and progress tracking.

### Session 3 — Find and Qualify a Temporary OpenCode Server

**Purpose:** Research, compare, select and (only after explicit approval) establish a temporary external OpenCode/Linux server so development and execution of Session 1 and Session 2 can continue without continually depending on the Termux Local Server on the Android phone.

Session 3 is an infrastructure-enablement workstream, not the permanent product and not the AI system.

Its responsibilities are:
- Research suitable temporary remote Linux/OpenCode hosting options.
- Verify actual access method from the user's Android device without requiring Termux or Codespaces.
- Check CPU architecture, RAM, disk, persistence, runtime compatibility, networking and ingress.
- Verify account eligibility, payment-card requirements, free-tier limits, expiry, reclamation, billing, overage and cancellation terms.
- Evaluate data durability, checkpoints, export, backup and migration.
- Recommend the best option with explicit limitations and evidence.
- Obtain the user's approval before signup, provisioning, account changes, paid activation or any potentially billable operation.
- Configure secure remote access and use the host as a temporary development/execution environment only after approval.
- Preserve all work in GitHub and approved durable storage before an ephemeral host expires.
- Decommission or migrate the temporary environment safely when its purpose ends.

**Core outcome:** Session 1 and Session 2 must be able to continue their approved development work when the Android phone is offline and Termux Local Server is stopped. The temporary host must not become the sole copy of code, credentials, task state, sessions, logs or backups.

**Not the permanent server:** A temporary VM, free trial, ephemeral box, or short-lived hosting allowance cannot be labelled the Session 1 permanent 24/7 server. It does not satisfy Session 1 production acceptance by itself.

## 2. Relationship between the sessions

| Dimension | Session 1 | Session 2 | Session 3 |
|---|---|---|---|
| Identity | Permanent customized OpenCode App Server | Advanced OpenCode AI System | Temporary server research and enablement |
| Primary goal | Secure, persistent, production-grade remote server | Surpass Fable 5.2 and Astra 6.3 capability targets | Remove ongoing Termux Local Server dependency during development |
| Duration | Long-term product | Independent long-term AI initiative | Temporary, until approved successor/exit criteria |
| Main deliverable | Complete server platform | Complete AI system | Qualified temporary host and safe operating workflow |
| Acceptance | Full server, security, device, staging and production evidence | Reproducible capability and performance benchmarks | Verified access, runtime fit, cost limits, persistence/export and safe exit |
| Must not be confused with | Temporary VM or AI model | Server infrastructure or temporary host | Permanent production server or either product |

Session 3 supports Session 1 and Session 2. It does not own, replace, redefine, or reduce their requirements.

Session 1 and Session 2 may share approved temporary infrastructure, but they must keep separate:
- Repositories or clearly isolated repository/workspace boundaries.
- Branches, commits, task IDs and project plans.
- Configuration and secrets.
- Workspaces, logs, artifacts and data ownership.
- Acceptance matrices and completion status.
- External integrations and approval records.

Shared infrastructure must enforce isolation and least privilege.

## 3. Repository and documentation ownership

This repository, `XuQ-Official-Organization/OpenCode`, is the implementation repository for the OpenCode remote-server work associated with Session 1 and the Session 3 temporary-host enablement work.

Session 2 is a separate initiative. Mentioning it in this repository is for dependency coordination and scope separation only; it does not authorize importing Session 2's implementation into this repository or treating Session 2 as part of Session 1's deliverables.

The Session 1 architecture and implementation documents remain authoritative for technical design and implementation details. This charter is authoritative only for session identity, boundaries, dependencies and naming.

The temporary-host strategy document is subordinate to this charter and must use **Session 3** when referring to temporary-server research/provisioning. Any older references that describe the temporary server as “Session 1” are historical numbering and must be corrected or explicitly marked superseded.

## 4. Global execution and approval rules

- Preserve the full intended scope of all three sessions. Do not silently downgrade any session to an MVP or frontend-only deliverable.
- Do not repeat completed work. Verify the current repository, branches, code, tests and evidence before assigning work.
- Keep separate implementation matrices and progress reports for Session 1, Session 2 and Session 3.
- A shared temporary host does not make the three workstreams one project.
- No local Termux server or Codespaces dependency may be required for the intended Session 3 outcome.
- Prefer Android-accessible workflows; do not require the user to run local CLI commands.
- No payment card, paid service, paid upgrade, billing commitment, automatic overage, production deployment, production data change, secret change, PR merge, or external MCP execution without the user's explicit approval.
- Staging writes and external resource provisioning also require explicit approval.
- Never put secrets or private keys in chat, repository files, issues, logs or generated prompts.
- A test double, local mock, design document, or successful CI run must not be presented as real-provider or production evidence.
- Keep all status claims evidence-based and identify blocked work and the exact approval or external dependency required.

## 5. Required reporting format

Every project update must identify the session explicitly:

**Session 1 — Permanent 24/7 Customized OpenCode App Server**
- Completed work and evidence level.
- Remaining implementation.
- Integration/device/security/release blockers.
- Next safe action.

**Session 2 — OpenCode AI System**
- Completed work and benchmark evidence.
- Remaining AI-system capabilities.
- Evaluation and comparison status.
- Next safe action.

**Session 3 — Temporary OpenCode Server**
- Provider research and qualification status.
- Android access method.
- Cost/card/expiry/reclamation risks.
- Approval status.
- Host setup, persistence/export and exit status.

Never use an unqualified phrase such as “the server session” when it is unclear whether it means Session 1 or Session 3.

## 6. Current known state at charter creation

This is a point-in-time repository checkpoint, not a claim of completion:

- Session 1 implementation repository: `XuQ-Official-Organization/OpenCode`.
- Working branch: `feat/remote-coordinator`.
- Known branch head: `bace6bb60f5a85226e7bba8182201d23746fc003`.
- PR #6: open, draft, unmerged at the last verified checkpoint.
- Latest user-provided implementation report: 181 tests passed, 0 failed; two CI runs successful.
- Real Linux daemon qualification, real D1/Worker staging, GitHub App exchange, Android device validation and production release remain separately gated.
- Session 3 temporary-host research exists in `docs/implementation/24_7_EXTERNAL_DEVELOPMENT_HOST_STRATEGY.md`. Oracle OCI A1 was a candidate for qualification only; no provisioning was authorized. Railway anonymous VM was considered only for bounded ephemeral work, not a persistent host.
- Session 2 is a separate initiative and must not be treated as implemented or complete based on Session 1 repository evidence.

Re-verify all branch, PR, test, provider and account facts before relying on this checkpoint in a future execution.

## 7. Governing instruction

**Session 1 = permanent customized OpenCode App Server.**  
**Session 2 = OpenCode AI System intended to surpass Fable 5.2 and Astra 6.3.**  
**Session 3 = find and qualify a temporary OpenCode server to continue Sessions 1 and 2 without continual dependence on Termux Local Server.**

These definitions are final unless the user explicitly changes them. Keep the three sessions separate in all documentation, prompts, implementation plans, issue labels, reports and execution decisions.

## 8. User's standing priority and autonomous execution direction for Session 1

The user's primary requirement is straightforward: **complete the permanent 24/7 customized OpenCode server for the official OpenCode Android App using the best viable free external services, accepting documented free-tier limits where necessary.**

The user does not want to be responsible for technical architecture decisions, infrastructure comparisons, implementation sequencing, or deciding whether each routine engineering step should be approved. The implementation agent is expected to understand the existing plan, use its engineering judgment, and carry out the work.

### 8.1 Primary objective

- Deliver the actual customized OpenCode remote server, not merely a plan, audit, prototype, ordinary daemon, or frontend.
- Make the server remotely accessible to the official OpenCode Android App without requiring the Android phone or Termux Local Server to remain online as the server host.
- Prefer a combination of genuinely free external services that best satisfies compute, persistence, networking, database, backup, monitoring, and security requirements.
- Accept free-tier limits when they are transparent and the resulting design remains useful, secure, and operationally responsible.
- Research alternatives and combine services where appropriate instead of stopping at the first provider or assuming one provider must supply everything.
- Preserve the complete planned Session 1 scope. Do not downgrade the project to an MVP or silently omit capabilities.

### 8.2 Free-service and cost policy

Free external services are the preferred infrastructure strategy. A free-tier limit is not, by itself, a reason to abandon a provider; assess whether the limit can be handled through scheduling, workload placement, caching, backups, recovery, service composition, or documented availability expectations.

However:
- Never describe a limited, sleeping, reclaimable, ephemeral, or quota-bound service as guaranteed 24/7.
- Do not assume that a provider's “free” label means no card, no billing exposure, or no automatic overage.
- No payment card, paid plan, paid upgrade, paid AI, paid infrastructure, chargeable resource, or surprise billing is permitted without the user's explicit approval.
- Do not silently consume trial credits or use an account with no enforceable cost ceiling where a charge could occur.
- If a candidate cannot meet a requirement within the free limits, document the exact limitation and investigate other free-service combinations and recovery designs.
- If a requirement genuinely cannot be met under the no-cost constraints, explain the trade-off plainly and present the safest technically viable alternatives. Do not conceal the limitation or claim a guarantee that the evidence does not support.

### 8.3 Autonomous execution for routine work

The user expects the implementation agent to continue from the existing plan and verified progress without repeatedly asking the user to make technical decisions.

Proceed independently with safe, non-billable work, including:
- Read-only repository, branch, PR, CI, and infrastructure inspection.
- Free-service research and comparison.
- Architecture and compatibility analysis.
- Local implementation and refactoring on the existing feature branch.
- Automated tests, static analysis, build checks, and security checks.
- Documentation and implementation-matrix maintenance.
- Preparation of staging, recovery, migration, and deployment plans.
- Safe troubleshooting and evidence collection.

When a technical choice is needed, investigate the alternatives, choose the best compliant option, record the rationale, and continue. Ask the user only when a real user-controlled action or an authorization boundary makes it unavoidable.

### 8.4 Explicit authorization boundaries remain in force

This standing direction is not blanket permission to make external or irreversible changes. Explicit user approval is still required before:
- Creating accounts or provisioning external infrastructure.
- Performing staging writes or creating/modifying external resources.
- Adding payment methods, enabling paid services, or taking any action that may incur charges.
- Changing production resources, production databases, production settings, or production secrets.
- Merging pull requests or deploying to production.
- Activating external MCP execution.
- Performing destructive, irreversible, or security-sensitive credential operations.

If one of these gates blocks a task, continue all independent safe work and explain the exact action that needs authorization in plain language. Do not ask the user to make unrelated technical decisions.

### 8.5 Required interpretation

The user's lack of familiarity with technical approval terminology must not be treated as consent to a risky action, nor as a reason to stop ordinary engineering work. The agent must distinguish routine safe engineering from actions that genuinely require authorization.

The controlling priority is: **build and complete the real permanent 24/7 customized OpenCode Android App server using the best viable free external-service architecture, transparently handling free-tier limits and never introducing unapproved cost or risk.**

## 9. User's external-service discovery and access preference

When researching external services for Session 1 (and temporary infrastructure that supports it), apply this service-selection rule:

**Prefer services that become usable through ordinary account sign-up or sign-in alone. The user is willing to accept reasonable free-tier limits; the priority is being able to access and use the service without extra prerequisites, payment, or complicated setup.**

### 9.1 Preferred access model

Prioritize providers where:
- A normal free account can be created or an existing account can be signed into.
- The required free capability is available immediately after sign-up/sign-in, subject only to ordinary account access and the provider's published free-tier limits.
- No payment card or billing instrument is required.
- No paid trial conversion, subscription, upgrade, or purchase is required.
- No manual sales contact, enterprise approval, invitation, waitlist, special eligibility application, or lengthy human review is required.
- No phone/SMS verification or identity-document submission is required where an alternative provider offers equivalent functionality without it.
- The service can be configured through a straightforward web dashboard or supported integration, without requiring the user to operate a local terminal.

Normal sign-up/sign-in is acceptable. Ordinary authentication and a clearly explained, necessary account-connection authorization (such as a user-approved OAuth consent screen) may be unavoidable; explain these plainly and do not bypass them.

### 9.2 Accept free-tier limitations

Do not reject an otherwise suitable provider merely because it has:
- Monthly usage quotas.
- CPU, RAM, storage, bandwidth, or request limits.
- Limited build minutes or execution time.
- Sleep/idle behavior.
- Instance or project limits.
- Retention limits.
- Rate limits.
- A bounded free allowance.

Instead, determine whether the system can work safely within those limits through service composition, workload scheduling, caching, backups, recovery, rotation, or failover. Record the actual limits and their operational consequences.

A free-tier limit may reduce availability or capacity; never hide that fact or claim guaranteed 24/7 service where the provider does not support it.

### 9.3 Exclude unnecessary access barriers

Prefer another provider when a candidate requires additional steps or conditions beyond ordinary sign-up/sign-in, especially:
- Adding a payment card.
- Enabling billing or accepting possible automatic charges.
- Purchasing a plan or consuming trial credits that may later bill.
- Applying for special access or waiting for manual approval.
- Obtaining an invitation or referral.
- Providing unnecessary identity documents or personal verification.
- Completing complicated setup that can be avoided with an equivalent service.

Do not spend the user's time repeatedly asking them to complete provider-specific hurdles when a simpler compliant alternative exists.

### 9.4 Research and recommendation method

For each candidate, report:
1. What capability it provides.
2. Whether ordinary sign-up/sign-in is sufficient.
3. Any additional verification or account permissions required.
4. Whether a payment card or billing activation is required.
5. Its actual free-tier limits and expiry/reclamation behavior.
6. Whether it can be combined with other free services.
7. Its security, privacy, reliability, and compatibility implications.
8. The simplest Android-friendly access/setup path.
9. The reason to select it or reject it.

Search broadly across current free external services and maintain an evolving shortlist. Do not restrict research to providers already mentioned in older plans.

### 9.5 Account and authorization boundary

The preference for sign-up/sign-in-only services does not authorize the agent to create accounts in the user's name, accept legal terms on the user's behalf, grant account permissions, connect private accounts, or provision external resources without the user's required authorization.

The agent should do the research and technical preparation autonomously, then ask only for the specific user-controlled sign-up/sign-in or consent action that is genuinely necessary. Never request passwords, recovery codes, private keys, or access tokens in chat.

**Selection principle:** choose the simplest useful free service that the user can access with ordinary sign-up/sign-in, accept its documented limits, and avoid providers that demand extra prerequisites when a suitable lower-friction alternative exists.



### Continue-until-complete operating protocol (2026-12-17)

- The user's default continuation instruction is the single word **"Continue"**. Treat it as direction to resume the next safe, highest-priority Session 1 task without asking the user to restate the plan or approve ordinary read-only GitHub work, branch-scoped code/documentation changes, or non-production tests.
- ChatGPT must maintain and execute the end-to-end Session 1 checklist, select the next dependency-aware task, verify its result, update the canonical execution log, and continue iteratively until the GitHub and Cloudflare implementation/integration/test/security/readiness workstreams have been completed to the extent possible without owner-only actions or external-provider activation.
- **Prioritize the complete GitHub and Cloudflare sides first.** Cover repository/workflow/source integration, GitHub App and webhook implementation/evidence, Cloudflare Worker/ingress/D1 integration plans and code, security boundaries, tests, configuration validation, operational documentation, and readiness evidence. Do not claim live integration or deployment until independently verified.
- **Defer owner-only steps and external-provider onboarding/activation until the end**, after the implementation and verification work that can be completed by ChatGPT. Identify each remaining owner-only action precisely and ask the user to perform it only when it genuinely requires the user's personal account authority, identity, acceptance of terms, billing choice, or a credential that must remain private. Never request secrets in chat.
- The word "Continue" is not blanket approval. Existing explicit-approval requirements remain in force for PR merges, staging writes, production database/settings/secrets changes, production deployment, paid services/AI, account creation or terms acceptance, external MCP execution, destructive/irreversible operations, and any other gated action.
- Keep Sessions 2 and 3 paused until the user explicitly reactivates them. This protocol applies only to Session 1 in `XuQ-Official-Organization/OpenCode` on `feat/remote-coordinator`.


## Session 3 temporary access outcome — Instabox.gg (user-reported 2026-12-19)

- **Outcome: SUCCESSFUL for the immediate temporary-access objective.** The user explicitly reported that the OpenCode Android App has been moved to and is currently using an Instabox.gg-hosted server.
- **Evidence level: USER-REPORTED / operationally confirmed by the user.** ChatGPT has not independently inspected the Instabox.gg account, server configuration, uptime, persistence, security posture, resource limits, or billing terms. Do not upgrade this evidence level or claim those properties are verified.
- **Role: TEMPORARY ONLY.** Instabox.gg is the current temporary OpenCode server access arrangement for Session 3. It does not replace or redefine Session 1's permanent 24/7 Customized OpenCode App Server.
- **Session 1 remains the active engineering priority** and retains its complete scope, acceptance criteria, and no-scope-reduction rule. Session 2 remains paused unless explicitly reactivated by the user.
- Do not infer that Session 3 is a permanent-host qualification, production approval, guaranteed-24/7 service, or proof of persistent storage, backup/recovery, or security acceptance.
- Future verification, if needed, should be read-only first and cover the actual server endpoint/provider identity, access security, runtime compatibility, uptime/sleep behavior, persistence/restart behavior, quotas/expiry, and any billing/card requirements. Do not change provider settings, provision resources, or incur charges without the user's explicit approval.
