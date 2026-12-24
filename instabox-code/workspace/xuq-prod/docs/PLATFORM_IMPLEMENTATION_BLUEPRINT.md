# XûQ Central Command Center — Final Implementation Blueprint

**Status:** Finalized implementation specification; implementation and release remain evidence-gated.  
**Canonical scope:** `docs/MASTER_FEATURE_CATALOG.md` — 224 named capabilities across 20 domains.  
**Applies to:** the complete XûQ Central Command Center platform, including its existing modules, user-requested UI/UX improvements, and cross-cutting platform requirements.

> This blueprint finalizes what must be built and how completion is proven. It does not declare unimplemented work complete, authorize production changes, or activate paid/external services.

## 1. Product outcome and boundaries

XûQ Central Command Center is the central control plane for the XûQ ecosystem. It provides one secure place to understand, navigate, coordinate, govern, and monitor authorized organizations, projects, applications, infrastructure, AI systems, and external services.

The Command Center must be a complete product—not an MVP, static dashboard, shortcut page, or frontend-only shell. All applicable capabilities require real backend behavior, durable data, authorization, auditability, failure handling, tests, documentation, and verified release evidence.

### 1.1 Ownership boundaries

- The Command Center owns the ecosystem-level resource registry, portfolio relationships, cross-system command and coordination policy, integration metadata, central governance, and ecosystem-wide operational visibility.
- Each connected project or service remains authoritative for its own domain records and business operations unless an explicit contract assigns ownership elsewhere.
- aûXQént AI Office remains a specialized peer AI workspace. Integrate through versioned, authenticated APIs and explicit ownership contracts; do not collapse the products, silently share databases, duplicate active execution, or move/delete existing functionality without an approved migration plan.
- Existing Command Center modules must be preserved and completed where in scope. A similarly named module in another application is not grounds to remove it.
- Every external integration must declare its owner, supported operations, scopes, data classification, rate limits, failure behavior, and audit events.

### 1.2 Product-wide invariants

1. XûQ owns identity, authorization policy, approval decisions, canonical resource identity, and audit governance.
2. Providers and frameworks are replaceable dependencies, never the authority for XûQ permissions.
3. No fake integration, fabricated metric, sample record, or cached response may be represented as live.
4. No capability is complete merely because a route, page, table, endpoint, registry entry, mock, or successful build exists.
5. No required backend behavior may be replaced by a frontend-only interaction.
6. Sensitive actions require server-side authorization and, where policy requires, exact-target approval and one-time approval consumption.
7. All provider and execution paths must have explicit limits, timeouts, cancellation, failure handling, and attributable audit records.
8. Preserve user data and existing functionality during upgrades; migrations must be additive, reversible where practical, and verified.
9. Fail closed for unsafe or unauthorized operations; preserve safe read-only and degraded functionality where possible.
10. Production changes, staging writes, merges, secret/settings/database changes, paid AI, billing activation, and external MCP execution remain subject to explicit owner approval.

## 2. Canonical feature scope

The exact feature names, numbering, and domain grouping are defined in `docs/MASTER_FEATURE_CATALOG.md`. That file is the authoritative source for the 224 initial capabilities in these 20 domains:

1. Command and Control
2. Ecosystem Management
3. Engineering and GitHub
4. Cloud and Infrastructure
5. AI Workforce
6. Central Agent and Orchestration
7. AI Offices and Collaboration
8. Knowledge and Intelligence
9. Automation
10. Communications
11. AI Providers
12. MCP and External Integrations
13. Analytics and Intelligence
14. Monitoring and Reliability
15. Security
16. Administration and Governance
17. Release and Deployment Management
18. Business Continuity
19. Platform Experience
20. Platform Extensibility

The 224 are the initial committed baseline, not a ceiling. Preserve every existing number and name. Add genuinely new requirements with new stable identifiers through documented scope governance; never renumber existing entries.

## 3. Complete UI/UX implementation standard

The interface must make the platform understandable and operable on Android phones, tablets, and desktop browsers. Visual polish is not sufficient: every visible control must have a defined action, a working state, and a test.

### 3.1 Information architecture

- Provide one consistent application shell with product identity, workspace context, global search/command access, notifications, account/security access, and predictable navigation.
- Organize the 20 domains into coherent module groups without hiding any in-scope destination.
- Keep global navigation consistent across modules. Clearly distinguish global actions from actions scoped to a project, provider, environment, task, or resource.
- Show the active module and current resource context. Breadcrumbs and back-navigation must preserve useful context.
- Use contextual sub-navigation for large modules rather than excessively long pages.
- Keep dashboard-only summaries out of unrelated module screens; module pages should focus on their own workflows.
- Provide useful empty, loading, success, partial, offline, permission-denied, quota-exhausted, and error states.
- Search results must show resource type, owner/provider, environment, status, and a clear destination/action.

### 3.2 Android and touch interaction requirements

- Use mobile-first layouts and a touch-friendly navigation model; provide a bottom navigation for primary destinations and an accessible More/All Modules sheet for the remaining modules.
- Every desktop destination must remain reachable on Android without relying on hover, tiny controls, or a desktop-only sidebar.
- Make the entire intended control surface tappable. Remove dead zones, overlapping hit areas, clipped edge controls, and elements that intercept taps unintentionally.
- Establish consistent minimum touch-target sizing and spacing; keep primary actions away from device gesture areas.
- Use correct stacking contexts and pointer-event behavior for drawers, sheets, menus, dialogs, and overlays.
- Navigation and in-app module links must route within the application. Only explicitly external resources should open the browser or a new tab, with a clear external-link indication.
- Provide a predictable Android back behavior: dismiss the topmost overlay first, then return to the previous in-app view, and only then allow browser-level navigation.
- Prevent accidental double submission; show progress and disable duplicate submission while a request is pending.
- Preserve scroll position and module context when appropriate. Avoid horizontal overflow and ensure forms, tables, charts, and dialogs fit narrow screens.
- Test real touch/pointer behavior at common Android viewport widths, orientation changes, browser zoom, and standalone PWA mode.

### 3.3 Desktop, keyboard, and accessibility

- Provide a usable desktop sidebar or equivalent navigation with clear active states and collapse behavior.
- Support keyboard navigation, visible focus, Escape-to-dismiss, logical tab order, and documented command shortcuts.
- Ensure dialogs and sheets have correct focus management, accessible names, focus return, and screen-reader semantics.
- Use semantic headings, labels, table headers, status text, and accessible chart summaries.
- Meet WCAG 2.2 AA as the target: contrast, keyboard operation, focus visibility, reflow, target size, error identification, and assistive-technology compatibility.
- Do not communicate status through color alone. Respect reduced-motion preferences and provide a readable light/dark theme.
- Use consistent typography, spacing, density, icon meaning, status labels, confirmation patterns, and destructive-action styling.

### 3.4 UI states and interaction contracts

Every form and action must define: validation, pending state, success feedback, recoverable failure, permission failure, retry behavior, and audit outcome where applicable. Destructive or externally visible operations require a confirmation that names the exact target and consequence. Long-running work must expose status, cancellation where safe, and a durable result/history view.

### 3.5 UI/UX acceptance gate

A module cannot pass UI verification until:
- all in-scope routes are reachable from desktop and Android navigation;
- all visible controls have working handlers and appropriate permission checks;
- there are no dead tap regions, clipped content, unintended browser launches, or inaccessible overlays;
- loading/empty/error/denied/offline states are tested;
- forms and tables work at mobile widths;
- keyboard and screen-reader basics are checked;
- regression tests cover route parity, touch targets/overlays, and browser asset synchronization;
- a real owner-session smoke test is recorded for critical user journeys.

## 4. Backend, API, and domain-service standard

Each capability must have an explicit service owner and server-side implementation where behavior or protected data is involved.

- Define typed request/response contracts, validation, pagination, filtering, sorting, and stable error codes.
- Enforce authentication and object-level authorization on every request; never rely on hidden UI controls as security.
- Scope all records and queries to the correct owner, organization, project, tenant, and environment.
- Use transactions for related state changes and enforce referential integrity in the database.
- Use idempotency keys for retryable mutations and external actions.
- Apply bounded timeouts, retries with jitter, rate limits, concurrency limits, cancellation, and circuit breakers where appropriate.
- Avoid unbounded payloads, queries, fan-out, and execution time.
- Keep external API calls behind provider adapters and service contracts.
- Validate provider responses and treat all external content as untrusted input.
- Separate read-only inventory from mutation/execution permissions.
- Record actor, target, requested operation, policy decision, approval reference, outcome, and correlation ID in audit events without logging secrets.
- Provide API contract tests, authorization/IDOR tests, failure tests, and end-to-end workflow tests.

## 5. Database and data governance standard

- Maintain a documented data model, entity ownership, relationships, uniqueness rules, indexes, retention, and deletion semantics.
- Use versioned migrations with preflight checks, backups/exports before risky changes, integrity checks, and a recovery plan.
- Keep canonical XûQ records separate from provider snapshots; provider sync must not overwrite user-owned data without an explicit merge policy.
- Track provider resource identifiers, normalized identifiers, last-seen timestamps, sync cursors, and provenance.
- Protect tenant/owner boundaries with query predicates, constraints, and tests; use database constraints/triggers where they add reliable protection.
- Encrypt credentials and sensitive fields server-side; do not put secrets in browser storage, source code, logs, or audit payloads.
- Define retention, export, deletion, legal/operational hold, backup, restore, and portability policies.
- Verify migrations, foreign keys, ownership constraints, indexes, row counts, backup restore, and compatibility before declaring database work complete.

## 6. Provider independence and ecosystem resilience

The platform must not depend on a single AI vendor, framework, integration, or external service. Resilience applies to the full platform—not only model inference.

### 6.1 XûQ-owned control plane

Implement and govern these XûQ-owned services:
1. Provider and Tool Registry
2. Model and Capability Registry
3. Central AI Router and Policy Engine
4. Provider Health and Availability Monitor
5. Quota, Rate Limit, and Budget Manager
6. Failover and Circuit-Breaker Controller
7. Integration Adapter Framework
8. Durable Task, Queue, and Retry Management
9. Secrets and Credential Governance
10. Usage, Cost, and Performance Intelligence
11. Data Portability, Backup, and Restore Management
12. Dependency, Version, and Compatibility Monitoring
13. Audit and Approval Governance
14. Disaster Recovery and Business Continuity Coordinator

These are target subsystems, not claims that each is already implemented.

### 6.2 AI provider routing rules

- Route by task capability, model quality requirements, context window, latency, data classification, provider authorization, quota, and cost policy.
- Prefer approved free-tier or already-authorized low-cost capacity when it meets requirements; never assume free quota is permanent or unlimited.
- Before routing, check provider status, model availability, applicable quota, budget, data policy, and permission.
- No unexpected paid requests, automatic billing activation, or silent paid fallback.
- On quota exhaustion or provider failure, use only a pre-approved alternative whose data handling is permitted for that classification; otherwise queue, degrade, or stop safely.
- Do not send confidential, personal, credential-bearing, or restricted data to a provider unless its handling terms and XûQ policy explicitly permit it.
- Redact or minimize context where feasible and record provider/model, policy decision, token/usage metadata, cost estimate/actual cost where available, latency, and outcome without retaining sensitive prompt content unnecessarily.
- Support model evaluation, version pinning, canary comparison, fallback thresholds, and rollback.
- Provider changes must not alter XûQ identity, authorization, audit, approval, or data ownership.

### 6.3 Open-source and external tool evaluation

Public repositories and services are candidates for evaluation—not automatic dependencies. Categories include:
- provider gateways and routers (for example LiteLLM, Portkey, Bifrost, OmniRoute, RouteLLM);
- agent frameworks and orchestration libraries (for example LangGraph, CrewAI, and Microsoft agent tooling);
- durable workflows and queues (for example Temporal and compatible alternatives);
- retrieval, indexing, vector search, and document processing;
- MCP servers, gateways, and connector frameworks;
- observability, tracing, evaluation, and model-quality tooling;
- policy, sandboxing, secrets, supply-chain, and security tooling;
- backup, recovery, and portability tooling.

For each candidate, record repository URL, license and commercial-use constraints, maintainer activity, release cadence, security advisories, dependency health, runtime/Cloudflare compatibility, deployment footprint, data handling, telemetry, free-tier terms, cost, operational burden, portability, and a proof-of-concept result. Use statuses `Evaluating`, `Approved`, `Integrated`, `Verified`, `Disabled`, or `Rejected`.

Do not adopt a project solely because it is popular or has many stars. Do not embed a server-based Python/Go gateway into a Cloudflare Worker without proving runtime compatibility. Prefer an adapter or separately operated service when required. Preserve the ability to replace any candidate.

### 6.4 Full-platform failure handling

- **Provider outage:** circuit-break, route to an approved alternative, or queue safely.
- **Quota exhaustion:** stop/queue/degrade; never exceed budget or trigger paid billing silently.
- **Transient network/API failure:** bounded retry with jitter and idempotency.
- **Duplicate delivery:** deduplicate using stable operation keys.
- **Queue backlog:** expose age/depth, enforce limits, prioritize critical work, and support safe pause/resume.
- **Database degradation:** preserve read-only or cached safe views where correctness allows; reject unsafe writes and surface data freshness.
- **Worker/runtime outage:** document recovery and redeploy/rollback procedures; maintain independent backup access to essential data.
- **Authentication/provider token expiry:** mark connection degraded, guide reauthorization, and never expose credential material.
- **Monitoring outage:** keep application audit records durable and provide an independent health path.
- **Partial ecosystem outage:** display per-service health and preserve unrelated working modules.
- **Restore:** test actual restoration and integrity, not just successful backup creation.

Every degraded state must identify affected capability, last successful check, data freshness, safe available actions, and recovery owner/action.

## 7. AI Workforce, Central Agent, and execution governance

The Central Agent is the main conversational and coordination interface, not an unrestricted superuser.

### 7.1 Operating modes

- **Intelligence mode:** answer questions, search authorized context, analyze, recommend, plan, and report.
- **Governed execution mode:** delegate or execute only through approved tools, scoped permissions, budget limits, policy checks, and approval gates.

### 7.2 Execution lifecycle

Every execution must follow a traceable lifecycle:
1. Receive and normalize the request.
2. Resolve actor, tenant, target, intent, and risk.
3. Gather only authorized context.
4. Build a typed plan with explicit operations and dependencies.
5. Validate capability, provider, permissions, quota, budget, and policy.
6. Simulate/dry-run when supported.
7. Request exact-target approval when required.
8. Revalidate policy and approval immediately before execution.
9. Execute with idempotency, timeout, bounded retries, and cancellation.
10. Verify the resulting state independently where possible.
11. Record outputs, provenance, cost/usage, audit events, and recovery actions.
12. Notify the owner and update the task/operation timeline.

Agents must have named responsibilities, scoped tools, versioned instructions, least-privilege identities, budgets, health/performance metrics, and revocation. Agent-to-agent delegation must preserve the original actor and approval context. No agent may self-approve a sensitive operation or widen its own permissions.

### 7.3 Automation and MCP

- Keep definitions, versions, triggers, schedules, dry-runs, execution records, and runtime execution as distinct lifecycle states.
- Validate schedules, dependency cycles, trigger signatures, concurrency, replay protection, and safe cancellation.
- External MCP discovery/registration does not authorize execution.
- MCP tools require schema validation, server identity verification, destination allowlists, SSRF protections, egress controls, sandboxing, timeout/output limits, scoped credentials, approval policy, and audit.
- External MCP execution remains disabled until security review and explicit owner approval are complete.

## 8. Integration contract and ecosystem interoperability

Every integration must publish:
- provider/service identity and supported resource types;
- versioned API contract and compatibility policy;
- authentication method and minimum scopes;
- read/write/execute capability flags;
- data classification and retention expectations;
- rate limits, quotas, pagination, and sync behavior;
- idempotency and retry semantics;
- error mapping and degraded-state behavior;
- audit event schema and correlation IDs;
- owner, support path, health check, and disconnect/revocation behavior.

Cross-application integrations with aûXQént AI Office must use explicit service contracts and scoped credentials. Do not share database credentials or rely on direct table access. Add contract tests and verify identity, tenant mapping, and permissions before enabling cross-app operations.

## 9. Monitoring, analytics, and operational intelligence

- Instrument application, API, database, provider, queue, task, agent, workflow, and integration boundaries.
- Track availability, latency, error rate, saturation, queue age/depth, retry rate, quota, cost, and data freshness.
- Use correlation IDs across requests, jobs, agents, and provider calls.
- Define service-level indicators/objectives for critical user journeys and dependencies.
- Correlate alerts and incidents; provide timeline, impact, suspected cause, actions, and post-incident evidence.
- Distinguish live, cached, sampled, stale, unavailable, and estimated values.
- Provide owner-facing alerts with actionable context and notification preferences.
- Keep audit records independent from optional analytics pipelines.
- Test alert delivery, monitoring failure, alert deduplication, and recovery.

## 10. Security and privacy baseline

- Verify authentication on every protected request and authorization on every object/action.
- Apply least privilege, role separation, scoped credentials, session controls, and periodic access review.
- Protect against CSRF, XSS/DOM-XSS, injection, SSRF, IDOR, request smuggling, replay, abuse, rate-limit bypass, and approval race conditions.
- Enforce secure headers, restrictive CSP, safe URL handling, output encoding, input schemas, and safe file processing.
- Encrypt secrets at rest and in transit; support rotation, revocation, and least-privilege scopes.
- Redact credentials and sensitive payloads from logs, errors, analytics, and audit detail.
- Protect public repository contents from secrets, personal data, database exports, and sensitive operational metadata.
- Pin and audit dependencies; scan source, build artifacts, actions, containers, and supply-chain provenance.
- Define incident response, evidence preservation, retention, backup, restore, and security notification procedures.
- Perform route-wide authorization/IDOR tests, adversarial tests, dependency review, and an independent security review before release.

## 11. Testing and verification strategy

A passing build is necessary but not sufficient. Tests must cover all applicable layers:

| Test layer | Required evidence |
|---|---|
| Static/type checks | Typecheck, lint/format, syntax, schema validation |
| Unit | Domain rules, policy decisions, validators, adapters, retry/idempotency |
| Database | Migrations, constraints, ownership isolation, transactions, backup/restore |
| API/contract | Request/response contracts, provider contracts, cross-app contracts |
| Security | Authentication, authorization, IDOR, CSRF, XSS, SSRF, injection, abuse, secrets |
| Integration | Real authorized test connections, scopes, pagination, rate limits, failure handling |
| UI/browser | Desktop/mobile route parity, forms, dialogs, keyboard, accessibility, responsive behavior |
| End-to-end | Critical owner journeys across frontend, backend, database, and integrations |
| Resilience | Provider outage, quota exhaustion, timeout, duplicate delivery, queue backlog, partial outage |
| Release | Artifact provenance, migration state, configuration preservation, smoke tests, rollback readiness |
| Post-release | Owner-session verification, production health, audit events, real user workflows |

For each test, record environment, commit/build identity, test result, timestamp, and evidence link. Never use production data or execute a real external side effect in tests unless explicitly authorized and safely scoped.

## 12. Per-capability completion record

Maintain a single implementation matrix keyed by the exact feature number and name in the master catalog. Each row must contain:

- Feature ID and exact canonical name.
- Domain and accountable module/service owner.
- Purpose and acceptance criteria.
- Duplicate-functionality review and ownership boundary.
- Dependencies and external providers/tools.
- Frontend route/view and interaction evidence.
- Backend service/API and contract evidence.
- Database tables/migrations/constraints and migration evidence.
- Integration status, scopes, and live connection evidence.
- Authentication/authorization and security controls.
- Approval/audit requirements and evidence.
- Unit, integration, security, UI, and end-to-end test evidence.
- Error handling, monitoring, recovery, and operational runbook.
- Documentation link.
- Status, blocker, next action, and required approval.

Use only the canonical statuses:
- `Planned`
- `Implemented`
- `Integrated`
- `Tested`
- `Verified`
- `Production Released`
- `Needs Approval`

A status must not be advanced without its required evidence. If a dimension is not applicable, record the reason; do not leave it ambiguous. Provider-dependent or approval-gated work remains in scope and must be recorded as blocked/gated rather than removed or falsely completed.

## 13. Implementation sequence and dependency gates

The sequence below is a dependency-aware work order, not permission to deploy or perform restricted operations.

### Phase A — Baseline and preservation
- Reconcile current main, open PRs, source tree, migrations, CI, production version, and existing module inventory.
- Preserve existing data, features, naming, and approved architecture.
- Link every 224 catalog item to a module owner, acceptance criteria, dependencies, and status.
- Identify duplicate functionality and document ownership boundaries without deleting functionality.

### Phase B — Platform foundations
- Complete identity, session, authorization, audit, policy, approval, configuration, and error-handling foundations.
- Complete data model and migration governance, provider adapter contracts, secrets lifecycle, and resource identity.
- Establish global navigation, responsive shell, design system, accessibility, and route-level UI test harness.

### Phase C — Core ecosystem and engineering
- Complete organization/project/resource registry, relationship graph, GitHub, Cloudflare, Supabase, Vercel, and extensible provider inventory.
- Verify real authorized read-only inventory first; separately gate every mutation capability.
- Complete cross-project search, dependencies, impact analysis, lifecycle, and resource history.

### Phase D — AI and execution control plane
- Complete provider/model registry, capability matching, routing policies, budgets, health, evaluations, usage accounting, and failover.
- Complete agent registry, task engine, Central Agent, orchestration, approvals, execution records, and recovery.
- Do not enable paid AI or live execution until the relevant approval and security gates pass.

### Phase E — Knowledge, communications, and automation
- Complete knowledge ingestion/indexing/retrieval/provenance, Messenger, notifications, automation lifecycle, schedules, triggers, and durable execution.
- Verify access boundaries, retention, delivery, retries, duplicate prevention, and recovery.

### Phase F — MCP, analytics, monitoring, security hardening
- Complete MCP registry and safe discovery; keep execution gated.
- Complete metrics, tracing, incident correlation, SLOs, alerting, security controls, access reviews, audit integrity, and continuity.
- Perform full threat model, route-wide authorization testing, dependency/supply-chain review, and independent security assessment.

### Phase G — Experience, extensibility, and release controls
- Complete all platform experience and extensibility capabilities, developer documentation, version compatibility, plugin contracts, and upgrade paths.
- Complete release provenance, readiness, deployment history, rollback readiness, backup/restore drills, and post-release assessment.

### Phase H — Verification and release
- Resolve all blockers and verify every feature against the completion record.
- Run full CI, functional, security, integration, resilience, accessibility, and owner-session tests.
- Confirm artifact provenance, migration state, secrets/bindings/configuration preservation, monitoring, backup, and rollback readiness.
- Obtain explicit approval for each restricted action.
- Deploy only under the approved release plan; verify production behavior and record the release evidence.
- Do not declare the whole platform production released while any critical capability, security gate, required approval, or recovery test remains unresolved.

## 14. Release acceptance criteria

The platform-wide release gate is passed only when all of the following are true:

- All 224 initial capabilities have explicit acceptance criteria, owners, dependencies, and truthful statuses.
- No in-scope capability is silently omitted; every exception is explicitly approved and documented.
- All applicable frontend, backend, database, integration, security, and operational dimensions are implemented and tested.
- Critical journeys work on Android and desktop, including touch navigation and in-app routing.
- No dead controls, fake live integrations, fabricated metrics, unresolved critical security findings, or unauthorized execution paths remain.
- Provider failover, quota exhaustion, degraded mode, task recovery, backup restore, and rollback have been tested.
- Authentication, authorization, approvals, audit, secrets, and data boundaries pass security verification.
- All required integrations have verified identity, scopes, health, and failure behavior.
- Production artifact and configuration are traceable to the reviewed source commit.
- Owner-session smoke tests and post-release checks are recorded.
- All restricted production actions have explicit owner approval.

If any criterion is unmet, report the exact blocker and evidence; do not label the release complete.

## 15. Owner approval boundaries and change control

The following must never be inferred from a generic “continue” or from scope finalization:
- merge any pull request;
- deploy or promote a production release;
- write to staging or production databases;
- change production settings, bindings, or secrets;
- enable paid AI, billing, or paid capacity;
- execute external MCP tools or other consequential external actions.

Before each such action, present the exact target, change, expected impact, verification plan, and rollback/recovery approach, then obtain explicit approval. Agent Lee remains the Cloudflare infrastructure counterpart; infrastructure changes must be coordinated and reported with evidence.

Changes to the canonical scope require a documented decision. Implementation status changes require links to source, tests, runtime evidence, and release records. Do not duplicate work: inspect current code, PRs, migrations, and production state before starting a task.

## 16. Documentation map

- `MASTER_FEATURE_CATALOG.md` — canonical 224 capability names and domain groupings.
- `PLATFORM_IMPLEMENTATION_BLUEPRINT.md` — complete architecture, UI/UX, resilience, security, testing, and release specification.
- `IMPLEMENTATION_CHECKLIST.md` — evidence-backed current implementation and production state.
- `ARCHITECTURE.md` and `UNIFIED_MANAGEMENT_ARCHITECTURE.md` — current technical architecture; keep aligned with this blueprint.
- `CROSS-APP-INTEGRATION-MAP.md` — Command Center / AI Office ownership and integration boundary.
- `SECURITY.md` and `DEPLOYMENT.md` — detailed security and release runbooks.

**Final rule:** scope is finalized here; implementation is complete only when the evidence-backed matrix and release acceptance criteria prove it.
