# XûQ Central Command Center — Complete Frontend and Feature Completion Mandate

**Status:** Active implementation mandate  
**Production baseline:** Worker version 12 at source commit `5015e7f0f951e4a84d248109242711fb1f370754`. **Current repository baseline:** `main` at `6a439f1d04f9f56aa91779a6e35fff8e2a3c0505` (2026-12-07). PR #82 and PR #84 are merged; the exact current main SHA has no returned push-workflow run and must be validated before release.  
**Canonical scope:** `MASTER_FEATURE_CATALOG.md` — 224 named capabilities across 20 domains; this is a baseline, not a scope ceiling.  
**Product:** XûQ Central Command Center  
**Priority:** Highest-quality complete frontend, end-to-end feature parity, and production acceptance.  
**Continuation protocol:** The owner may simply say **“Continue”**. Resume from the first incomplete checklist item, preserve completed evidence, and do not ask the owner to restate this mandate.

## 1. Non-negotiable objective

Deliver the complete intended XûQ Central Command Center—not an MVP, mockup, frontend-only shell, or a collection of decorative navigation items. The Command Center is the central control point for the XûQ ecosystem. Its user experience must make the full supported capability set discoverable, understandable, responsive, accessible, and operationally trustworthy.

The 224 capabilities in the canonical catalog must each be assessed. The implementation scope may expand when genuine requirements are found. Do not claim completeness because a page, card, menu item, API route, database table, or placeholder exists.

The owner has not confirmed that the observed **New Task** issue is the only defect. Treat it as one reported symptom, not the entire bug list. Perform a systematic audit of every page, navigation item, button, form, dialog, filter, search control, menu, responsive interaction, and API-backed workflow.

## 2. Work protocol for every “Continue”

1. Read this mandate, `IMPLEMENTATION_CHECKLIST.md`, `MASTER_FEATURE_CATALOG.md`, `PLATFORM_IMPLEMENTATION_BLUEPRINT.md`, the latest frontend audit, open PRs, CI results, and the latest verified branch/runtime state.
2. Identify the earliest incomplete, highest-priority task. Check current source and tests before editing to avoid duplicate work.
3. Implement a coherent, reviewable slice on a dedicated non-production branch. Do not make speculative UI-only changes that imply unsupported backend behavior.
4. Add or update automated tests and documentation in the same change.
5. Run the narrow relevant tests first, then the full applicable CI, production build, security checks, and responsive/accessibility checks.
6. Inspect the resulting diff and verify the changed behavior from source and test evidence. Record commit, test, and artifact evidence in the checklist.
7. Report only verified outcomes, blockers, and the exact next item. Continue without asking the owner for routine direction.
8. Defer any unavoidable owner-only action until the final handoff; maintain a consolidated list so the owner is not repeatedly interrupted.

## 3. Complete frontend quality requirements

### 3.1 Product-wide experience
- Use the exact product identity **XûQ Central Command Center** consistently.
- Build a coherent owner command home that prioritizes actionable ecosystem status, pending decisions, tasks needing attention, incidents, integration health, recent activity, and next actions.
- Provide a clear information architecture grouping related destinations while retaining access to every module and capability.
- Provide global cross-module search, contextual navigation, breadcrumbs or equivalent orientation, recent destinations, and useful empty-state onboarding.
- Every visible control must have a defined purpose, accessible name, working interaction, loading/disabled state, success/error feedback, and correct destination or mutation.
- Remove dead controls, fake metrics, decorative-only actions, placeholder links, misleading success states, and controls that silently do nothing.
- Clearly distinguish available, configured, connected, verified, read-only, planning-only, disabled, approval-required, degraded, unavailable, and not-yet-implemented states.

### 3.2 Full module coverage
Audit and complete the user-facing workflows for every domain in the 224-capability catalog, including:
- Command and Control
- Ecosystem Management
- Engineering and GitHub
- Cloud and Infrastructure
- AI Workforce
- Central Agent and Orchestration
- AI Offices and Collaboration
- Knowledge and Intelligence
- Automation
- Communications
- AI Providers
- MCP and External Integrations
- Analytics and Intelligence
- Monitoring and Reliability
- Security
- Administration and Governance
- All remaining catalog domains and capabilities

For every capability, map the frontend screen(s), interaction(s), backend route/service, database model/migration, integration dependency, authorization boundary, audit behavior, tests, recovery path, monitoring, documentation, and release evidence. Identify missing UI for existing backend routes and missing backend support for visible UI. Implement supported workflows end-to-end; explicitly label blocked or unsafe operations rather than presenting them as functional.

### 3.3 Per-module workflow parity
Where supported by the product contract and backend, provide complete list/detail/create/edit/archive/delete workflows, validation, filters, sorting, pagination, safe bulk operations, confirmation, activity history, and useful empty/loading/error/unauthorized states. Do not invent destructive operations or bypass domain ownership and authorization.

### 3.4 Mobile, accessibility, and visual quality
- Mobile-first Android-sized viewport testing as well as desktop and tablet.
- Verify every navigation destination and control at touch sizes; no overlapping layers, clipped dialogs, blocked scroll, hidden actions, or dead tap targets.
- Keyboard operation, logical focus order, focus restoration, semantic landmarks/headings, accessible labels, contrast, reduced-motion behavior, and screen-reader announcements.
- Consistent design tokens, typography, spacing, responsive tables/cards, forms, dialogs, and status indicators.
- Verify light/dark themes if both are offered.
- No visual redesign may remove a capability or make an existing workflow harder to discover.

## 4. Systematic interaction and defect audit

Create and maintain a route-and-control inventory. For each interactive element record:
- Stable selector/component and owning module
- Expected behavior and destination
- Event binding and event propagation
- Overlay/stacking/pointer-events/touch behavior
- Client-side validation and state transition
- API request, response handling, and persistence
- Authorization/CSRF/ownership expectations
- Loading, disabled, success, empty, and failure feedback
- Automated test and runtime evidence

Specifically investigate the reported New Task interaction, but do not assume it is isolated. Check for duplicate IDs, missing elements, event delegation failures, JavaScript exceptions, stale bundle/cache issues, modal focus/overlay interception, mobile hit-target conflicts, disabled attributes, API failures, authentication/session errors, and mismatched frontend/backend contracts. Add regression tests for the actual root cause once proven.

## 5. Backend, integration, and safety parity

Frontend completeness depends on real backend behavior. For each capability, verify durable persistence, owner isolation, input validation, authorization, audit events, idempotency where needed, safe retries/recovery, and useful observability.

Do not activate or imply execution for capabilities whose safety/security prerequisites are incomplete. In particular:
- Paid AI stays disabled unless separately approved.
- External MCP execution stays disabled unless separately approved and independently reviewed.
- Autonomous agent side effects and scheduled automation stay disabled until policy, approvals, budgets, recovery, and security gates are verified and separately approved.
- Read-only/provider metadata must not be represented as live remote control.
- Planning-only orchestration must not be represented as an execution engine.
- No secrets in source, logs, client bundles, or test fixtures.

## 6. Test and release acceptance gates

A capability may be marked complete only with evidence for all applicable dimensions:
1. Frontend discoverability and functional interaction.
2. Backend/API contract and durable data behavior.
3. Database schema/migration correctness and rollback/recovery implications.
4. Real integration behavior or an explicit honest unsupported/disabled state.
5. Authentication, authorization, owner isolation, CSRF/XSS/IDOR and input safety.
6. Audit trail and operational observability.
7. Unit, integration, route, DOM/navigation, regression, and failure-path tests.
8. Android/mobile, desktop, accessibility, and responsive verification.
9. Documentation and user-facing help.
10. Build, CI, security scans, artifact provenance, and release evidence.

Release checklist:
- [ ] 224-capability implementation matrix reconciled against source and product blueprint.
- [ ] All module routes and controls inventoried and exercised by tests.
- [ ] No dead buttons, inert sidebars, fake metrics, or silent form failures in audited UI.
- [ ] All frontend/backend mismatches resolved or honestly marked blocked/disabled.
- [ ] All supported end-to-end workflows verified.
- [ ] Mobile and desktop acceptance completed.
- [ ] Accessibility review completed.
- [ ] Security review and regression suites passed.
- [ ] Full CI and production build passed on the exact candidate commit.
- [ ] Cloudflare Worker, D1 migrations, bindings, Access policy, logs, and rollback readiness verified.
- [ ] Authenticated owner-session production smoke tests completed.
- [ ] Post-release verification completed and evidence recorded.

## 7. Authority and change boundaries

The owner has asked the assistant to continue implementation autonomously and to defer owner-only steps until the end. This authorizes routine repository inspection, documentation, branch-based code changes, tests, and preparation of reviewable changes.

The following boundaries remain in force and are not waived by the “Continue” protocol:
- Never merge a pull request without explicit merge approval.
- Never deploy to production or modify production database/schema/settings/secrets without explicit approval for that action.
- Never make staging writes without explicit approval.
- Never enable paid AI or activate external MCP execution without explicit approval.
- Never weaken authentication, Cloudflare Access, authorization, or security controls to make a test pass.
- Never delete repositories, data, migrations, branches, secrets, or existing functionality as a shortcut.
- Agent Lee remains responsible for Cloudflare infrastructure coordination; prepare exact, evidence-backed instructions for Agent Lee when infrastructure work is required.

Prior approval for a specific release action must not be interpreted as blanket approval for every future deployment or production mutation.

## 8. Owner-only work — defer to final handoff

Keep a single consolidated list of tasks that genuinely require the owner, such as:
- Completing an authenticated browser check where the assistant has no authorized session.
- Approving a specific PR merge or production deployment.
- Providing an external account authorization or secret through the proper secure UI.
- Confirming a product decision that cannot safely be inferred.

Do not ask the owner to perform routine GitHub edits, local CLI commands, or repeated exploratory tests when the connected tools can handle the work. Give Android-friendly, click-by-click instructions only when the owner action is unavoidable. Ask for owner input only when a decision or permission is genuinely required.

## 9. Current known baseline and immediate next work

- Production Worker version 12 was deployed at 100% traffic from commit `5015e7f0f951e4a84d248109242711fb1f370754`; this does not prove complete feature acceptance.
- Production migrations `0024` and `0025` were applied. Do not reapply them.
- Authenticated production browser verification remains outstanding because Cloudflare Access blocked unauthenticated inspection.
- The repository's frontend audit explicitly records significant P1–P4 work as open; use that audit as evidence, not as proof of completion.
- The New Task button is a reported symptom; root cause is not yet established.
- First task: establish a current route/control inventory and reproduce/diagnose New Task and all other critical interactions using automated browser/DOM tests and available authenticated runtime evidence. Then continue through the full feature parity matrix and frontend completion sequence.

## 10. Progress log

Append dated entries here with:
- Branch and commit SHA
- Files and capability IDs changed
- Root cause or design gap addressed
- Tests run and exact outcomes
- Build/security artifact references
- Remaining gaps and next checklist item
- Whether any owner approval or Agent Lee action is required

Never replace historical evidence with a newer unverified status.
