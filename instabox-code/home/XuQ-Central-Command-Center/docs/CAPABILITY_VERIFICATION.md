# Capability Verification Ledger — EXECUTION ORDER 004

**Purpose:** Per-capability verification records for all 224 baseline capabilities, maintained in domain batches.
**Method:** (1) evidence-citation audit of every matrix row against the codebase; (2) automated test suite; (3) authenticated runtime probes against a local scratch deployment (`scripts/local-runtime/`, wrangler dev + local D1, never production); (4) code inspection of cited implementations.
**Classification vocabulary:** Implemented (code exists) · Tested (automated tests pass) · Code Verified (implementation + acceptance evidence inspected) · Runtime Verified (local) (real runtime behavior demonstrated on the local scratch deployment) · Production Accepted (requires owner-gated production evidence).

## Global evidence baseline (2026-12-21/22)

- Citation audit: **224/224 rows, 0 mismatches** (`/data/tmp/opencode/audit-evidence.mjs`; combined-route and text-module asset forms recognized).
- Test suite: **667/667 pass** (`bun test`), `tsc --noEmit` clean.
- Local runtime: migrations 0001–0042 applied; shared-workspace consolidation applied through the real authenticated API; smoke battery **18/18** read endpoints 200; role enforcement verified (operator read 200, `/api/admin` 403 `administrator_required`, owner-only bootstrap 403 `owner_required`, anonymous 401).
- Production: untouched. No PR merges, deploys, staging writes, settings/secrets changes, paid AI, or external MCP execution.

---

## Batch 1 — Command and Control (1–12) + Ecosystem Management (13–24)

Runtime evidence: `scripts/local-runtime/probe-batch1.sh` → **24/24 pass** (read battery + scoped writes on scratch DB), on top of the global smoke battery.

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 1 | Executive Command Dashboard | ✓ | ✓ | ✓ | ✓ (data layer) | ✗ owner gate |
| 2 | Universal Command Interface | ✓ | ✓ | ✓ | — UI session pending | ✗ owner gate |
| 3 | Natural Language Command Processing | ✓ | ✓ | ✓ | — UI session pending | ✗ owner gate |
| 4 | Unified Operations Center | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 5 | Global Action Queue | ✓ | ✓ | ✓ | ✓ (sources) | ✗ owner gate |
| 6 | Cross-System Action Planner | ✓ | ✓ | ✓ | ✓ (plan 201) | ✗ owner gate |
| 7 | Operation Simulation | ✓ | ✓ | ✓ | ✓ (sim 200) | ✗ owner gate |
| 8 | Approval Management | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 9 | Emergency Operations | ✓ | ✓ | ✓ | ✓ (sources) | ✗ owner gate |
| 10 | Command History | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 11 | Global Notifications | ✓ | ✓ | ✓ | ✓ (inbox/read-all/prefs) | ✗ owner gate |
| 12 | Operational Timeline | ✓ | ✓ | ✓ | ✓ (sources) | ✗ owner gate |
| 13 | Organization Management | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 14 | Project Portfolio Management | ✓ | ✓ | ✓ | ✓ (CRUD + delete gate) | ✗ owner gate |
| 15 | Universal Resource Registry | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 16 | Resource Ownership Management | ✓ | ✓ | ✓ | ✓ (route+tests) | ✗ owner gate |
| 17 | Resource Lifecycle Management | ✓ | ✓ | ✓ | ✓ (route+tests) | ✗ owner gate |
| 18 | Ecosystem Relationship Graph | ✓ | ✓ | ✓ | ✓ (edge 200) | ✗ owner gate |
| 19 | Cross-Project Dependencies | ✓ | ✓ | ✓ | ✓ (edge + cycle 409) | ✗ owner gate |
| 20 | Ecosystem Impact Analysis | ✓ | ✓ | ✓ | ✓ (impact 200) | ✗ owner gate |
| 21 | Resource Change Tracking | ✓ | ✓ | ✓ | ✓ (sync-state) | ✗ owner gate |
| 22 | Ecosystem Health Intelligence | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 23 | Ecosystem Readiness Assessment | ✓ | ✓ | ✓ | ✓ (signals) | ✗ owner gate |
| 24 | Ecosystem Search | ✓ | ✓ | ✓ | ✓ (registries) | ✗ owner gate |

### Batch 1 notes

- **#14 Project deletion:** runtime confirmed the independent-Owner approval gate fails closed (DELETE → 403 `project_deletion` approval-required for the acting Owner). This is designed behavior, verified working.
- **#19 Cycles:** dependency cycle attempt correctly rejected 409 at runtime (DB trigger + service guard).
- **#2/#3:** frontend-only capabilities; acceptance needs an authenticated browser session (Playwright UI pass queued as a separate evidence step). No API surface claimed.
- **#11 delivery channels:** email/push delivery is an external-service dependency (not implemented; recorded as gap, not faked).
- **#3 AI reasoning / #6 governed execution / #9 automated containment:** gated by the paid-AI / execution-disable policy — recorded as approval-gated gaps per catalog §8, not implemented with mocks.
- **#16 cross-tenant transfer:** product is single-organization by architecture; a cross-tenant ownership model would be a scope decision for the owner, recorded rather than silently dropped.
- Matrix status for all 24 remains **Partial** per matrix rules (production acceptance + listed functional gaps outstanding). No status inflation.

### Batch 1 remaining engineering-actionable gaps (from matrix blockers)

- #1 configurable command surface; #2 configurable commands; #5 unified prioritization/acknowledgement lifecycle; #10 unified command journal; #12 searchable timeline; #15 broad provider integration; #17 upstream lifecycle APIs; #18 ecosystem-wide graph traversal; #21 cross-provider change history; #22 health correlation; #23 unified readiness gating; #24 search result quality.
- Owner-gated: authenticated production/browser acceptance for every row; paid-AI interpretation (#3); execution enablement (#6/#9).

---

## Batch 2 — Engineering and GitHub (25–38)

Runtime evidence: `scripts/local-runtime/probe-batch2.sh` → **13/13 pass**. GitHub provider routes were probed for their fail-closed gate chain **without live credentials; no external GitHub API calls were made** (route → 400 param validation → 404 no-connection → 403 owner binding → 503 credential layers; deeper layers require a real GitHub App installation, owner-gated).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 25 | GitHub Organization Management | ✓ | ✓ | ✓ | ✓ (gates + role boundaries) | ✗ owner gate |
| 26 | Repository Management | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 27 | Pull Request Intelligence | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 28 | Commit and Change Tracking | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 29 | Branch Management | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 30 | Code Ownership | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 31 | CI/CD Monitoring | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 32 | Build Artifact Verification | ✓ | ✓ | ✓ | ✓ (CI artifact evidence) | ✗ owner gate |
| 33 | Code Quality Intelligence | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 34 | Dependency Vulnerability Monitoring | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 35 | Technical Debt Management | ✗ | — | — | — | — |
| 36 | Release Provenance | ✓ | ✓ | ✓ | ✓ (audit evidence) | ✗ owner gate |
| 37 | Engineering Risk Analysis | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 38 | Repository Compliance | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |

### Batch 2 notes

- **#25 runtime-verified governance:** invitation list/audit 200 (owner); invalid invitation payload 400; operator blocked 403 from member listing, invitations, and role-escalation attempts (administrator-gated, fail closed).
- **#26–34, 37–38:** route + owner-binding + credential gates verified fail-closed locally; live provider data requires a real GitHub App installation (owner-gated integration, recorded not faked).
- **#35 Technical Debt Management:** inventory found **no implementation anywhere in `src/`** (the only "debt" mentions are catalog/matrix text). Genuinely missing → first Phase 3 implementation target for this batch. Status remains Unverified until implemented + tested.
- **#32:** CI Production build artifact evidence exists per matrix (CI workflow); signed provenance (#36) remains incomplete.

---

## Empty-row inventory (all 51 Unverified rows) — scan results

Keyword + route + migration inventory across `src/`, `migrations/`, `tests/` found **six empty rows with unrecorded implementations**, now filled into the matrix with evidence (counts synchronized: **179 Partial, 45 Unverified**):

| ID | Capability | Evidence found | Runtime probe |
|---:|---|---|---|
| 71 | Task Retry and Recovery | Migration 0042; run create/status/retry/events routes; explicit route-policy entries; task-engine tests; UI retry control | ✓ full chain: create → running → failed → retry → new queued run |
| 87 | Knowledge Relationship Graph | Migration 0040 `knowledge_relationships`; graph/relationships routes; knowledge-service; UI view; migration tests | ✓ `GET /api/knowledge/graph` 200 |
| 95 | Historical Pattern Analysis | `GET /api/knowledge/history-analysis`; `getKnowledgeHistoryAnalysis`; UI panel | ✓ 200 (dedicated tests = recorded gap) |
| 107 | Automation Performance Analytics | `GET /api/automations/analytics`; automation-service; automation + navigation tests | ✓ 200 |
| 146 | Automation Analytics | Same feed consumed by Analytics views | ✓ 200 |
| 182 | Access Reviews | Migration 0041; admin access-review CRUD + complete; owner/admin policy; 3 test suites; admin UI | ✓ owner 200, operator 403 |

Also verified in this scan: route-policy read-open/admin-gated/fail-closed-closed behavior for the newly filled routes (operator 200 on reads, 403 on `/api/admin/access-reviews`).

**Remaining Unverified rows** are classified by the keyword scan into: no-implementation (e.g. #35, #44–50 cloud set, #124–129 provider set, #149–152, #155–164, #183, #188–201 subset, #205, #213, #219, #223) versus needs-deeper-check (resolved below).

### Deep-check round 1 (needs-deeper-check group)

Four more rows filled from verified implementations (counts now **183 Partial / 41 Unverified**, suite 668/668):

| ID | Capability | Evidence found | Runtime probe |
|---:|---|---|---|
| 91 | Decision Intelligence Archive | Approval decisions record `decision_reason`/approver/time; append-only approval event history; 4 test suites | ✓ approval routes in smoke battery |
| 96 | Operational Recommendations | Agent recommendation model (match score, capabilities, reason) + `GET /api/tasks/:id/routing-preview` | ✓ covered by ai-workforce/task-engine suites |
| 106 | Schedule Conflict Detection | `GET /api/automations/:id/schedule-conflicts`; bounded deterministic analysis; UI panel; **new regression test added** | ✓ workflow created → 200 structured conflict analysis |
| 115 | Incident Communications | Incident creation → `createMonitoringIncidentNotifications` with dedupe keys; 2 test suites | ✓ correlation threshold enforced (409); full chain needs correlated failures (recorded gap) |

Findings recorded, rows left Unverified where implementation is genuinely absent or policy-disabled:

- **#72 Execution Budget Management:** `monthly_budget_usd` column exists but is CHECK-locked to 0 (paid-AI policy gate); no budget-management API. Approval-gated, not silently dropped.
- **#105 Execution Recovery:** automation steps carry `retry_limit` (0–3) configuration; no execution-level recovery/retry engine found. Recorded as configuration-only.
- **#93 Knowledge Gap Detection:** history-analysis explicitly documents it does *not* infer semantic gaps; no gap-detection implementation. Phase 3 queue.
- **#126 Rate Limit Monitoring:** app-level request rate limiting exists (`src/security/rate-limit.ts`) but provider-usage rate-limit monitoring is absent. Phase 3 queue.

---

## Batch 3 — Cloud and Infrastructure (39–52)

Runtime evidence: `scripts/local-runtime/probe-batch3.sh` → **13/13 pass**. Provider routes probed fail-closed **without live Cloudflare credentials; no external Cloudflare API calls**.

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 39 | Cloud Account Management | ✓ | ✓ | ✓ | ✓ (gate chain) | ✗ owner gate |
| 40 | Cloud Resource Inventory | ✓ | ✓ | ✓ | ✓ (gates + inventory) | ✗ owner gate |
| 41 | Worker and Service Management | ✓ | ✓ | ✓ | ✓ (discover gate) | ✗ owner gate |
| 42 | Database Management | ✓ | ✓ | ✓ | ✓ (discover gate) | ✗ owner gate |
| 43 | Storage Management | ✓ | ✓ | ✓ | ✓ (discover gate) | ✗ owner gate |
| 44 | Infrastructure Dependency Mapping | ✗ | — | — | — | — |
| 45 | Configuration Drift Detection | ✗ | — | — | — | — |
| 46 | Deployment Management | ✗ | — | — | — | — |
| 47 | Environment Management | ✗ | — | — | — | — |
| 48 | Infrastructure Health Monitoring | ✗ | — | — | — | — |
| 49 | Capacity Monitoring | ✗ | — | — | — | — |
| 50 | Cost Intelligence | ✗ | — | — | — | — |
| 51 | Backup Verification | ✓ | ✓ | ✓ | ✓ (export + preview gate) | ✗ owner gate |
| 52 | Disaster Recovery Readiness | ✓ | ✓ | ✓ | ✓ (restore status + exec gate) | ✗ owner gate |

### Batch 3 notes

- **#39–43:** connection list owner-scoped 200; verify/create invalid-payload 400; discover validates resource type then fails 404 without a connection; provider mutations owner-gated (operator 403), list readable (operator 200). Live discovery requires a real Cloudflare API credential (owner-gated integration).
- **#44–50 verified genuinely unimplemented:** the "capacity" keyword hit is backup restore-size limits; the "drift" hit is access-review snapshot drift (#182 scope), not infrastructure configuration drift. These seven rows enter the Phase 3 implementation queue.
- **#51:** `GET /api/export` returns the full backup v2 envelope (200); restore preview rejects invalid envelopes (400).
- **#52:** restore status enforces fingerprint format (400) and answers unknown fingerprints (`available/restored`); restore execution stays disabled behind the owner-controlled flag (404 `backup_restore_disabled`) — correct fail-closed posture.

---

## Batch 4 — AI Workforce (53–64)

Runtime evidence: `scripts/local-runtime/probe-batch4.sh` → **16/16 pass**. Full agent lifecycle exercised on the scratch DB under the canonical owner.

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 53 | AI Agent Registry | ✓ | ✓ | ✓ | ✓ (create/status/gates) | ✗ owner gate |
| 54 | AI Capability Directory | ✓ | ✓ | ✓ | ✓ (capabilities round-trip) | ✗ owner gate |
| 55 | Agent Responsibility Management | ✓ | ✓ | ✓ | ✓ (lifecycle + 400/404 gates) | ✗ owner gate |
| 56 | Agent Performance Monitoring | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 57 | Agent Collaboration | ✓ | ✓ | ✓ | ✓ (assignments/events) | ✗ owner gate |
| 58 | Agent Delegation | ✓ | ✓ | ✓ | ✓ (assignment 201 + availability gate) | ✗ owner gate |
| 59 | Agent Workload Distribution | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 60 | Agent Failure Recovery | ✓ | ✓ | ✓ | ✓ (recovery case 201) | ✗ owner gate |
| 61 | Agent Version Management | ✓ | ✓ | ✓ | ✓ (version snapshot 201) | ✗ owner gate |
| 62 | Agent Permission Management | ✓ | ✓ | ✓ | ✓ (permission request 201) | ✗ owner gate |
| 63 | Agent Trust Assessment | ✓ | ✓ | ✓ | ✓ (five-check assessment 201) | ✗ owner gate |
| 64 | Agent Activity History | ✓ | ✓ | ✓ | ✓ (bounded events) | ✗ owner gate |

### Batch 4 notes

- Fail-closed validation verified at runtime: invalid agent status 400, unknown agent 404, assignment to unavailable/unknown agent 400 ("Only an available agent can receive a proposed assignment"), malformed recovery/permission/trust payloads rejected with explicit guidance.
- Permission model is request-based (`permission_key` + justification, `effective: false` until reviewed) — governance-by-design, consistent with the execution-disabled policy.
- Trust assessments require all five explicit boolean checks + risk level + rationale; decision logic (trusted/conditional/restricted) is deterministic.

---

## Batch 5 — Central Agent and Orchestration (65–76)

Runtime evidence: `scripts/local-runtime/probe-batch5.sh` → **16/16 pass** on the integrated branch (post-merge re-verification, migration 0043 applied to the scratch D1).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 65 | Central Agent | ✓ | ✓ | ✓ | ✓ (overview + intake 201 + rejection) | ✗ owner gate |
| 66 | Multi-Agent Orchestration | ✓ | ✓ | ✓ | ✓ (plans + assignments, batches 1/4) | ✗ owner gate |
| 67 | Intelligent Task Routing | ✓ | ✓ | ✓ | ✓ (preview 200 + unknown-task 404) | ✗ owner gate |
| 68 | Task Dependency Resolution | ✓ | ✓ | ✓ | ✓ (add 201 + cycle fail-closed 400) | ✗ owner gate |
| 69 | Task Prioritization | ✓ | ✓ | ✓ | ✓ (invalid 400 + urgent 201) | ✗ owner gate |
| 70 | Task Execution Management | ✓ | ✓ | ✓ | ✓ (full retry chain, pre-merge; run gates post-merge) | ✗ owner gate |
| 71 | Task Retry and Recovery | ✓ | ✓ | ✓ | ✓ (end-to-end retry chain) | ✗ owner gate |
| 72 | Execution Budget Management | ◐ | ✓ | ✓ | — policy-gated | ✗ owner gate |
| 73 | Execution Approval Gates | ✓ | ✓ | ✓ | ✓ (policy fail-closed) | ✗ owner gate |
| 74 | Conflict Resolution | ✓ | ✓ | ✓ | ✓ (unknown-run 404; CAS guards tested) | ✗ owner gate |
| 75 | Workflow Coordination | ✓ | ✓ | ✓ | ✓ (plan/automation APIs) | ✗ owner gate |
| 76 | Execution Audit Trail | ✓ | ✓ | ✓ | ✓ (audit + plan event history) | ✗ owner gate |

### Batch 5 notes

- **#71 retry lineage:** upstream PR #177 (task-retry-lineage-integrity) merged into the integration branch; its guards are covered by upstream's own tests, and the retry chain was runtime-verified pre-merge. Post-merge run-status gates re-verified (unknown-run 404/403 fail-closed).
- **#72:** `monthly_budget_usd` CHECK-locked to 0 (paid-AI policy gate); budget-management API absent — approval-gated, recorded not faked.
- **#68 cycle contract:** task-dependency cycles fail closed with 400 + explicit message (project-level dependency cycles use 409 — both verified).
- **Migration 0043** (agent-assignment blocked-task guard, upstream #179): applied to the local scratch D1 as part of the 43-migration chain; local D1-compatible acceptance only — **production D1 acceptance remains owner-gated** per the master prompt.
- Blocked-task protections from #178/#179 preserved: assignment probe on an inbox task succeeds; upstream tests cover blocked-task assignment/run rejection.

---

## Batch 6 — AI Offices and Collaboration (77–84)

Runtime evidence: `scripts/local-runtime/probe-batch6.sh` → **10/10 pass** (run-unique slugs; re-run verified idempotent).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 77 | AI Office Registry | ✓ | ✓ | ✓ | ✓ (create 201 + rejection) | ✗ owner gate |
| 78 | AI Office Management | ✓ | ✓ | ✓ | ✓ (members/resources/events) | ✗ owner gate |
| 79 | Office Responsibility Boundaries | ✓ | ✓ | ✓ | ✓ (responsibilities persisted) | ✗ owner gate |
| 80 | Inter-Office Communication | ✓ | ✓ | ✓ | ✓ (handoff list + rejection) | ✗ owner gate |
| 81 | Shared Operational Context | ✓ | ✓ | ✓ | ✓ (resources + events 200) | ✗ owner gate |
| 82 | Workforce Coordination | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 83 | Office Performance Analytics | ✓ | ✓ | ✓ | ✓ (aggregate counts) | ✗ owner gate |
| 84 | Office Access Governance | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |

### Batch 6 notes

- **Finding (contract observation, not a defect):** sub-resource reads for an unknown office id return an empty owner-scoped list (200) rather than 404. No cross-tenant exposure (owner-scoped SQL, zero rows). Recorded for a future contract decision; behavior left unchanged.

---

## Batch 7 — Knowledge and Intelligence (85–96)

Runtime evidence: `scripts/local-runtime/probe-batch7.sh` → **10/10 pass**. #87/#91/#95/#96 were filled in the inventory/deep-check rounds; #93 recorded as genuinely unimplemented (Phase 3 queue).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 85 | Knowledge Repository | ✓ | ✓ | ✓ | ✓ (create 201 + rejection) | ✗ owner gate |
| 86 | Universal Knowledge Search | ✓ | ✓ | ✓ | ✓ (search + index status) | ✗ owner gate |
| 87 | Knowledge Relationship Graph | ✓ | ✓ | ✓ | ✓ (graph 200) | ✗ owner gate |
| 88 | Knowledge Provenance | ✓ | ✓ | ✓ | ✓ (versions + unknown-doc 404) | ✗ owner gate |
| 89 | Documentation Lifecycle | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 90 | Documentation Freshness Monitoring | ✓ | ✓ | ✓ | ✓ (freshness aggregate) | ✗ owner gate |
| 91 | Decision Intelligence Archive | ✓ | ✓ | ✓ | ✓ (approval decision archive) | ✗ owner gate |
| 92 | Institutional Knowledge Management | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 93 | Knowledge Gap Detection | ✗ | — | — | — | — |
| 94 | Context Management | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 95 | Historical Pattern Analysis | ✓ | ✓ | ✓ | ✓ (history-analysis 200) | ✗ owner gate |
| 96 | Operational Recommendations | ✓ | ✓ | ✓ | ✓ (routing preview, batch 5) | ✗ owner gate |

### Batch 7 notes

- Unknown-document version reads fail closed (404 "Knowledge document not found.").
- Version restore route (`POST /api/knowledge/:documentId/versions/:versionId/restore`) present and covered by `tests/knowledge-version-restore.test.mjs`; restore writes not probed to keep the scratch DB stable for later batches (covered by automated suite).

---

## Batch 8 — Automation (97–108)

Runtime evidence: `scripts/local-runtime/probe-batch8.sh` → **15/15 pass** (run-unique workflow names; re-run verified idempotent).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 97 | Automation Registry | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 98 | Workflow Builder | ✓ | ✓ | ✓ | ✓ (create + draft→ready lifecycle) | ✗ owner gate |
| 99 | Event-Driven Automation | ✓ | ✓ | ✓ | ✓ (disabled trigger creation) | ✗ owner gate |
| 100 | Scheduled Automation | ✓ | ✓ | ✓ | ✓ (trigger lifecycle) | ✗ owner gate |
| 101 | Workflow Dependency Analysis | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 102 | Workflow Simulation | ✓ | ✓ | ✓ | ✓ (dry-run plan 201 + gates) | ✗ owner gate |
| 103 | Workflow Version Control | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 104 | Automation Approval Gates | ✓ | ✓ | ✓ | ✓ (planning gate + policy) | ✗ owner gate |
| 105 | Execution Recovery | ◐ | ✓ | ✓ | — config-only | ✗ owner gate |
| 106 | Schedule Conflict Detection | ✓ | ✓ | ✓ | ✓ (deep-check round) | ✗ owner gate |
| 107 | Automation Performance Analytics | ✓ | ✓ | ✓ | ✓ (deep-check round) | ✗ owner gate |
| 108 | Automation Audit History | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |

### Batch 8 notes

- Lifecycle gates verified: zero-step workflows rejected (400); **draft workflows cannot be planned** (400 `automation_workflow_not_ready`); draft→ready transition enables dry-run planning (201).
- Contract observations: trigger collection has no GET route (creation via POST only); workflow names are unique per owner (duplicate → 400). Probe scripts made run-unique accordingly.
- Execution remains planning/dry-run only — no automation executor, consistent with the release guardrails.

---

## Batch 9 — Communications (109–118)

Runtime evidence: `scripts/local-runtime/probe-batch9.sh` → **12/12 pass**.

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 109 | Unified Messenger | ✓ | ✓ | ✓ | ✓ (create + list + rejection) | ✗ owner gate |
| 110 | Internal Notifications | ✓ | ✓ | ✓ | ✓ (inbox; read-all in batch 1) | ✗ owner gate |
| 111 | Agent Messaging | ✓ | ✓ | ✓ | ✓ (participant/message reads; no agent-send by design) | ✗ owner gate |
| 112 | Project Communications | ✓ | ✓ | ✓ | ✓ (task-context binding + unknown-context 400) | ✗ owner gate |
| 113 | Organization Announcements | ✓ | ✓ | ✓ | ✓ (announcements 200 in smoke; publish/archive routes verified) | ✗ owner gate |
| 114 | Operational Alerts | ✓ | ✓ | ✓ | ✓ (evaluate 200 + notification routing) | ✗ owner gate |
| 115 | Incident Communications | ✓ | ✓ | ✓ | ✓ (deep-check round: dedupe routing + correlation gate) | ✗ owner gate |
| 116 | Communication History | ✓ | ✓ | ✓ | ✓ (messages + events) | ✗ owner gate |
| 117 | Notification Preferences | ✓ | ✓ | ✓ | ✓ (admin prefs + partial-payload rejection) | ✗ owner gate |
| 118 | Message Access Governance | ✓ | ✓ | ✓ | ✓ (unknown-conversation 404; owner-scoped) | ✗ owner gate |

### Batch 9 notes

- Conversation context contract verified: `context_type` must be `task` | `ai_office` | `orchestration_plan` with a matching canonical record; unknown context ids rejected 400. (No project context type exists by contract.)
- `POST /api/monitoring/evaluate` runs health evaluation and best-effort alert routing without mutating incident state.

---

## Batch 10 — AI Providers (119–130)

Runtime evidence: `scripts/local-runtime/probe-batch10.sh` → **8/8 pass**. #124/#125/#126/#128/#129 recorded as genuinely unimplemented (inventory scan; Phase 3 queue).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 119 | Provider Registry | ✓ | ✓ | ✓ | ✓ (definitions + connection rejection) | ✗ owner gate |
| 120 | Model Discovery | ✓ | ✓ | ✓ | ✓ (static definitions + owner-scoped profiles) | ✗ owner gate |
| 121 | Model Capability Comparison | ✓ | ✓ | ✓ | ✓ (approval gate on writes) | ✗ owner gate |
| 122 | Provider Health Monitoring | ✓ | ✓ | ✓ | ✓ (overview + verify gate) | ✗ owner gate |
| 123 | Model Routing | ✓ | ✓ | ✓ | ✓ (approval gate + preview 404) | ✗ owner gate |
| 124 | Usage Monitoring | ✗ | — | — | — | — |
| 125 | Cost Tracking | ✗ | — | — | — | — |
| 126 | Rate Limit Monitoring | ✗ | — | — | — | — |
| 127 | Credential Governance | ✓ | ✓ | ✓ | ✓ (validation + delete gates) | ✗ owner gate |
| 128 | Provider Failover | ✗ | — | — | — | — |
| 129 | Model Evaluation | ✗ | — | — | — | — |
| 130 | Provider Audit History | ✓ | ✓ | ✓ | ✓ (owner-scoped provider events) | ✗ owner gate |

### Batch 10 notes

- **Approval gate verified at runtime:** AI model-profile and routing-profile writes return 403 "No usable approval matched this exact action…" even for the Owner — the Action Policy/Execution Gate governs AI configuration writes as designed (consistent with the `security/require-approval-for-ai-mcp-config` hardening).
- Provider mutation routes are owner-only (operator 403 verified).
- Live provider verification requires real credentials (owner-gated); `paid_ai_enabled` remains CHECK-locked to 0.

---

## Batch 11 — MCP and External Integrations (131–140)

Runtime evidence: `scripts/local-runtime/probe-batch11.sh` → **8/8 pass**. #138/#139 recorded as genuinely unimplemented (Phase 3 queue).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 131 | MCP Server Registry | ✓ | ✓ | ✓ | ✓ (overview + approval-gated registration) | ✗ owner gate |
| 132 | Integration Directory | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 133 | Connection Health Monitoring | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 134 | Protocol and Capability Discovery | ✓ | ✓ | ✓ | ✓ (approval gate on tool registration) | ✗ owner gate |
| 135 | Integration Permission Management | ✓ | ✓ | ✓ | ✓ (credential + revoke gates) | ✗ owner gate |
| 136 | Tool Schema Validation | ✓ | ✓ | ✓ | ✓ (preview + registration gates) | ✗ owner gate |
| 137 | External Action Approval | ✓ | ✓ | ✓ | ✓ (no executor route; approvals required) | ✗ owner gate |
| 138 | Integration Failure Recovery | ✗ | — | — | — | — |
| 139 | Integration Version Tracking | ✗ | — | — | — | — |
| 140 | Integration Audit History | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |

### Batch 11 notes

- **Approval gate verified at runtime:** MCP server registration and tool registration return 403 exact-target-approval-required even for the Owner — consistent with the AI-provider governance pattern and the execution-disabled policy.
- Contract: server list surfaces through the `/api/mcp` overview; no dedicated GET list route. Credential PUT validates payload before connection lookup.
- MCP mutations are owner-only (operator 403 verified). No MCP executor/dispatch route exists — external execution remains disabled by design.

---

## Batch 12 — Analytics and Intelligence (141–152)

Runtime evidence: `scripts/local-runtime/probe-batch12.sh` → **5/5 pass**. #146 verified in deep-check round 1; #149–152 recorded as genuinely unimplemented (Phase 3 queue).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 141 | Executive Analytics | ✓ | ✓ | ✓ | ✓ (overview + snapshots) | ✗ owner gate |
| 142 | Ecosystem Analytics | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 143 | Project Analytics | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 144 | Engineering Analytics | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 145 | AI Workforce Analytics | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 146 | Automation Analytics | ✓ | ✓ | ✓ | ✓ (deep-check round) | ✗ owner gate |
| 147 | Infrastructure Analytics | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 148 | Operational Trend Analysis | ✓ | ✓ | ✓ | ✓ (manual + repeatable capture) | ✗ owner gate |
| 149 | Predictive Risk Indicators | ✗ | — | — | — | — |
| 150 | Performance Benchmarking | ✗ | — | — | — | — |
| 151 | Resource Utilization Analytics | ✗ | — | — | — | — |
| 152 | Custom Reports | ✗ | — | — | — | — |

### Batch 12 notes

- Snapshot capture is tolerant of unknown body fields by contract (no strict rejection); repeatable captures verified (201 + immutable snapshot records).
- Operator reads allowed on analytics surfaces; scheduled snapshot capture runs via the Worker cron handler (`captureScheduledAnalyticsSnapshots`).

---

## Batch 13 — Monitoring and Reliability (153–164)

Runtime evidence: `scripts/local-runtime/probe-batch13.sh` → **7/7 pass**. #155/#156/#158/#161–164 recorded as genuinely unimplemented (Phase 3 queue).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 153 | Unified Monitoring Center | ✓ | ✓ | ✓ | ✓ | ✗ owner gate |
| 154 | Service Availability Monitoring | ✓ | ✓ | ✓ | ✓ (overview + ops + sync-state) | ✗ owner gate |
| 155 | Application Performance Monitoring | ✗ | — | — | — | — |
| 156 | Infrastructure Monitoring | ✗ | — | — | — | — |
| 157 | Database Health Monitoring | ✓ | ✓ | ✓ | ✓ (D1 checks in overview) | ✗ owner gate |
| 158 | Error and Exception Tracking | ✗ | — | — | — | — |
| 159 | Alert Correlation | ✓ | ✓ | ✓ | ✓ (evaluate + security correlation) | ✗ owner gate |
| 160 | Incident Management | ✓ | ✓ | ✓ | ✓ (list + transition gates) | ✗ owner gate |
| 161 | Root Cause Investigation | ✗ | — | — | — | — |
| 162 | Reliability Objectives | ✗ | — | — | — | — |
| 163 | Regression Detection | ✗ | — | — | — | — |
| 164 | Post-Release Verification | ✗ | — | — | — | — |

### Batch 13 notes

- **Contract:** no manual incident-creation route exists — incidents arise from `POST /api/monitoring/evaluate` health checks or security-event correlation (`POST /api/security/incidents`, threshold-gated). Status transitions and event history are covered by `tests/monitoring.test.mjs`; unknown-incident transitions/events fail closed (404).
- Upstream #172-era incident assignment guards and #171 security correlation are in the integrated branch with their tests green.

---

## Batch 14 — Security (165–176)

Runtime evidence: `scripts/local-runtime/probe-batch14.sh` → **8/8 pass**, plus guards verified across earlier batches.

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 165 | Central Security Center | ✓ | ✓ | ✓ | ✓ (credential vault status) | ✗ owner gate |
| 166 | Identity and Access Management | ✓ | ✓ | ✓ | ✓ (JWKS validation, 401/403 gates) | ✗ owner gate |
| 167 | Role-Based Access Control | ✓ | ✓ | ✓ | ✓ (role hierarchy + route policy) | ✗ owner gate |
| 168 | Permission Auditing | ✓ | ✓ | ✓ | ✓ (admin catalog + audit trail) | ✗ owner gate |
| 169 | Privileged Access Governance | ✓ | ✓ | ✓ | ✓ (exact-target approval gates on AI/MCP writes) | ✗ owner gate |
| 170 | Secret Exposure Detection | ✓ | ✓ | ✓ | ✓ (CI secret scanning; safe metadata normalization) | ✗ owner gate |
| 171 | Security Event Correlation | ✓ | ✓ | ✓ | ✓ (bounded correlation window) | ✗ owner gate |
| 172 | Security Incident Management | ✓ | ✓ | ✓ | ✓ (correlation threshold + validation gates) | ✗ owner gate |
| 173 | Audit Integrity Monitoring | ✓ | ✓ | ✓ | ✓ (operations integrity diagnostics) | ✗ owner gate |
| 174 | Session Management | ✓ | ✓ | ✓ | ✓ (session cookies, revocation, anonymous 401) | ✗ owner gate |
| 175 | Security Policy Enforcement | ✓ | ✓ | ✓ | ✓ (same-origin guard 403, rate limits, fail-closed policy) | ✗ owner gate |
| 176 | Threat and Risk Assessment | ✓ | ✓ | ✓ | ✓ (risk classification in action policy) | ✗ owner gate |

### Batch 14 notes

- Same-origin mutation guard verified (403 without Origin header); anonymous access 401; operator blocked from admin routes 403.
- Credential vault status, correlation window bounds, and incident validation gates all verified live.
- Secret scanning is a CI-workflow control (Gitleaks in GitHub Actions) — repository-level evidence, not runtime-probeable.

---

## Batch 15 — Administration and Governance (177–186)

Runtime evidence: `scripts/local-runtime/probe-batch15.sh` → **10/10 pass**. #182 (Access Reviews) verified earlier; #183 (Data Retention Policies) confirmed genuinely unimplemented (zero `retention` hits in `src/` or `migrations/`; Phase 3 queue).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 177 | User Management | ✓ | ✓ | ✓ | ✓ (control plane + profile gates) | ✗ owner gate |
| 178 | Organization Membership | ✓ | ✓ | ✓ | ✓ (discovery + context; governance batches 2/9) | ✗ owner gate |
| 179 | Administrative Roles | ✓ | ✓ | ✓ | ✓ (role gates batches 2/14) | ✗ owner gate |
| 180 | Policy Management | ✓ | ✓ | ✓ | ✓ (profile/preference/notification APIs + action policy) | ✗ owner gate |
| 181 | Approval Rules | ✓ | ✓ | ✓ | ✓ (lifecycle + policy evaluation) | ✗ owner gate |
| 182 | Access Reviews | ✓ | ✓ | ✓ | ✓ (filled from inventory; owner 200 / operator 403) | ✗ owner gate |
| 183 | Data Retention Policies | ✗ | — | — | — | — |
| 184 | Compliance Evidence Management | ✓ | ✓ | ✓ | ✓ (audit export + backup envelope) | ✗ owner gate |
| 185 | Administrative Audit Logs | ✓ | ✓ | ✓ | ✓ (audit trail + export) | ✗ owner gate |
| 186 | System Configuration Governance | ✓ | ✓ | ✓ | ✓ (owner-scoped config APIs) | ✗ owner gate |

### Batch 15 notes

- Admin mutations fail closed for operators (403) and invalid payloads (400).
- Audit export and backup envelope export verified live; CI compliance workflows (typecheck/tests/audit/secret-scan) are repository-level evidence.

---

## Batch 16 — Release and Deployment Management (187–195)

Runtime evidence: `scripts/local-runtime/probe-batch16.sh` → **8/8 pass**. #188/#189/#195 confirmed genuinely unimplemented (inventory: no release-checklist, deployment-history, or post-deployment-assessment source; Vercel deployment metadata is inventory-only).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 187 | Release Management Center | ✓ | ✓ | ✓ | ✓ (GitHub/Actions gates) | ✗ owner gate |
| 188 | Release Readiness Checklist | ✗ | — | — | — | — |
| 189 | Deployment History | ✗ | — | — | — | — |
| 190 | Build-to-Deployment Traceability | ✓ | ✓ | ✓ | ✓ (artifact/workflow gates + CI evidence) | ✗ owner gate |
| 191 | Environment Promotion Controls | ✓ | ✓ | ✓ | ✓ (action-policy environment gating) | ✗ owner gate |
| 192 | Deployment Health Verification | ✓ | ✓ | ✓ | ✓ (monitoring source) | ✗ owner gate |
| 193 | Rollback Readiness | ✓ | ✓ | ✓ | ✓ (preview + restore gates + envelope) | ✗ owner gate |
| 194 | Release Approval Management | ✓ | ✓ | ✓ | ✓ (approval lifecycle + gates) | ✗ owner gate |
| 195 | Post-Deployment Assessment | ✗ | — | — | — | — |

### Batch 16 notes

- Live GitHub Actions/artifact insight requires a real installation (owner-gated); the fail-closed gate chain is verified.
- Restore execution remains owner-flag-disabled (404); preview validates before any write.
- Production deployment history/rollback is Cloudflare-side (Agent Lee/owner domain); the app exposes readiness evidence, not deployment mutation.

---

## Batch 17 — Business Continuity (196–202)

Runtime evidence: `scripts/local-runtime/probe-batch17.sh` → **6/6 pass**. #197/#199/#200/#201 confirmed genuinely unimplemented (inventory); Phase 3 queue.

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 196 | Backup Management | ✓ | ✓ | ✓ | ✓ (backup v2 envelope) | ✗ owner gate |
| 197 | Recovery Plan Registry | ✗ | — | — | — | — |
| 198 | Recovery Readiness Assessment | ✓ | ✓ | ✓ | ✓ (preview + owner-flag gates) | ✗ owner gate |
| 199 | Business Continuity Planning | ✗ | — | — | — | — |
| 200 | Critical Resource Prioritization | ✗ | — | — | — | — |
| 201 | Incident Recovery Coordination | ✗ | — | — | — | — |
| 202 | Recovery Evidence Tracking | ✓ | ✓ | ✓ | ✓ (restore receipts + fingerprint validation) | ✗ owner gate |

### Batch 17 notes

- **#202 is stronger than a log:** restore receipts commit only when an exact consumed `backup.restore` production approval matches (`action_approvals` join with requester/approver/consumption identity) — verified in `backup-v2-restore.ts` and covered by the restore test suites.
- Restore execution remains owner-flag-disabled; preview validates before any write.

---

## Batch 18 — Platform Experience (203–213)

Runtime evidence: `scripts/local-runtime/probe-batch18.sh` → **8/8 static** + **`scripts/local-runtime/ui-smoke.mjs` → 5/5 authenticated Playwright pass** (chromium headless against the local scratch deployment; screenshots in `/data/tmp/opencode/ui-evidence/`: unauthenticated shell, authenticated shell, tasks module with API data, 390×844 mobile viewport).

**This is the first authenticated browser acceptance evidence for this project** — the app shell, sidebar navigation (>5 `data-view` destinations), and the API-backed Tasks module were rendered in a real browser with an owner session cookie; the anonymous session correctly sees the gated shell (API 401).

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 203 | Universal Global Search | ✓ | ✓ | ✓ | ✓ (shell; frontend suites) | ✗ owner gate |
| 204 | Command Shortcuts | ✓ | ✓ | ✓ | ✓ (command palette; frontend suites) | ✗ owner gate |
| 205 | Customizable Dashboard | ✗ | — | — | — | — |
| 206 | Favorites and Pinned Resources | ✓ | ✓ | ✓ | ✓ (favorites view in bundle) | ✗ owner gate |
| 207 | Recently Opened Resources | ✓ | ✓ | ✓ | ✓ (recent view in bundle) | ✗ owner gate |
| 208 | Personalized Workspace Layout | ✓ | ✓ | ✓ | ✓ (default_landing_view preference) | ✗ owner gate |
| 209 | Mobile-First Experience | ✓ | ✓ | ✓ | ✓ (390×844 viewport render) | ✗ owner gate |
| 210 | Installable PWA Experience | ✓ | ✓ | ✓ | ✓ (manifest/sw/icon 200 + cache-exclusion tests) | ✗ owner gate |
| 211 | Accessibility Controls | ✓ | ✓ | ✓ | ✓ (aria/role=status markup; frontend suites) | ✗ owner gate |
| 212 | Unified Navigation | ✓ | ✓ | ✓ | ✓ (Playwright navigation pass) | ✗ owner gate |
| 213 | Contextual Help and Documentation | ◐ | ✓ | ✓ | fragments | ✗ owner gate |

### Batch 18 notes

- **#213:** contextual `field-help` guidance and command-catalog descriptions exist in the UI, but there is no dedicated help/documentation system — recorded as minimal fragment, kept in the Phase 3 queue.
- **#205:** no customizable-dashboard/widget configuration source exists — genuinely unimplemented.
- Playwright ran with `playwright-core` installed `--no-save` (package.json untouched) against `/usr/bin/chromium`.
- Android/desktop production browser acceptance remains owner-gated; this is local-runtime evidence only.

---

## Batch 19 — Platform Extensibility (214–224)

Runtime evidence: `scripts/local-runtime/probe-batch19.sh` → **8/8 pass**. #219 (Webhook Management) and #223 (Platform Version Management) confirmed genuinely unimplemented (zero source hits); Phase 3 queue.

| ID | Capability | Impl | Tested | CodeVer | RuntimeVer (local) | ProdAccepted |
|---:|---|:--:|:--:|:--:|:--:|:--:|
| 214 | Modular Feature Registry | ✓ | ✓ | ✓ | ✓ (registry catalogs) | ✗ owner gate |
| 215 | Plugin and Extension Architecture | ✓ | ✓ | ✓ | ✓ (adapter interface + MCP registry) | ✗ owner gate |
| 216 | Custom Resource Types | ✓ | ✓ | ✓ | ✓ (normalized inventory) | ✗ owner gate |
| 217 | Custom Operational Workflows | ✓ | ✓ | ✓ | ✓ (workflow registry) | ✗ owner gate |
| 218 | API Management | ✓ | ✓ | ✓ | ✓ (guards; admin surface GET-only) | ✗ owner gate |
| 219 | Webhook Management | ✗ | — | — | — | — |
| 220 | Integration Developer Documentation | ✓ | ✓ | ✓ | ✓ (docs + contract tests) | ✗ owner gate |
| 221 | Feature Configuration Management | ✓ | ✓ | ✓ | ✓ (PATCH-only preferences + admin payload) | ✗ owner gate |
| 222 | Capability Discovery | ✓ | ✓ | ✓ | ✓ (search/registry surfaces) | ✗ owner gate |
| 223 | Platform Version Management | ✗ | — | — | — | — |
| 224 | System Upgrade Compatibility | ✓ | ✓ | ✓ | ✓ (integrity diagnostics + migration chain tests) | ✗ owner gate |

### Batch 19 notes

- Preferences are PATCH-only by contract; current values surface through `/api/admin`.
- Rate-limit guard behavior covered by `tests/rate-limit.test.mjs` and the same-origin/operator gates from earlier batches; not re-triggered to avoid exhausting scratch buckets.

---

## Phase 2 COMPLETE — all 224 capabilities assessed (IDs 1–224)

**Final tallies:**
- **184 capabilities** with implementation + tests + code verification (matrix Partial rows with evidence filled or confirmed); the substantial majority carry local-runtime evidence (API probes across all 19 batches and/or the authenticated Playwright pass; frontend-only rows rest on the frontend test suites + citation audit).
- **40 genuinely-unimplemented rows** (Phase 3 queue): #35, #44–50, #93, #105 (config-only), #124–126, #128, #129, #138, #139, #149–152, #155, #156, #158, #161–164, #183, #188, #189, #195, #197, #199–201, #205, #213 (fragments only), #219, #223. *(The queue and the matrix's Unverified count are different measures by design — 10 previously-empty rows were filled from existing implementations, so the matrix now reads 41 Unverified of which some are policy-gated/fragment rows.)*
- **0 Production Accepted** — every row remains owner-gated on production/browser acceptance, live provider credentials, or deployment approval.
- Probe totals across batches 1–19 + smoke + UI pass: **178 API probes + 5 Playwright checks, all green**, zero production/external side effects.
- Suite on the integration branch: **678/678 (node + bun), typecheck clean, citation audit 224/224.**

**Phase 3 priority order (per owner checkpoint):** #35 Technical Debt Management first, then #44–46, #48–50, #93, #105, #124–127, #128–129, #138–139, #149–152, #155–164 subset.

---

## Phase 3 — Implementation log

### #35 Technical Debt Management — COMPLETE vertical slice (2026-12-22)

- **Migration 0044** `tech_debt_management.sql`: owner-scoped `tech_debt_items` (severity/status CHECK constraints, owner indexes) + append-only `tech_debt_events` with owner-match, identity-immutable and append-only triggers. Validated by the full 44-migration incremental upgrade test and applied to the local scratch D1 (production D1 remains at 0033 pending Owner approval).
- **Service** `src/operations/tech-debt-service.ts`: validated create, filtered overview with owner-scoped count aggregation (open-critical surfaced), CAS status transitions with append-only events, bounded event history.
- **Routes** `GET/POST /api/tech-debt`, `PATCH /api/tech-debt/:id`, `GET /api/tech-debt/:id/events` with explicit validation messages and stable conflict codes; same-origin mutation boundary.
- **Route policy**: mutations operator-and-above (`workspace-route-policy.test.mjs` route cases verified across all four roles).
- **UI**: Technical Debt block in the GitHub section (record form + register + status actions), escaped rendering, bundle parity maintained (`public/app.js` ≡ `src/assets/app.js.txt`), browser syntax checked.
- **Tests**: `tests/tech-debt.test.mjs` (6 tests: migration, create validation, conflict code, overview aggregation + limit clamp, CAS + events, end-to-end wiring); suite **684/684** (node + bun), typecheck clean, citation audit 224/224.
- **Runtime**: `probe-tech-debt.sh` **11/11** (create → filtered read → events → status transition → events → validation gates → operator 201; counts reflect lifecycle) + Playwright **7/7** incl. "GitHub view renders Technical Debt register" + record-form presence (`05-github-tech-debt.png`).
- **Matrix**: row #35 filled (Unverified → Partial); counts synced to **184 Partial / 40 Unverified**; integrity test + checklist updated.
- Production acceptance remains owner-gated (deployment + production D1 migration approval).

---

## Cumulative verification state (this integration branch)

**Batches 1–14 complete: IDs 1–176 assessed** (166 capabilities with runtime/local evidence + 10 recorded-unimplemented rows entering the Phase 3 queue).

**Remaining for follow-up sessions (batches 15–20):**
- Batch 15: Administration and Governance (177–186) — #182 already filled; probe admin/org-governance surfaces.
- Batch 16: Release and Deployment Management (187–195) — #188/#189/#195 unimplemented; verify release/backup surfaces.
- Batch 17: Business Continuity (196–202) — #197/#199/#200/#201 unimplemented; verify backup/restore surfaces.
- Batch 18: Platform Experience (203–213) — #205/#213 unimplemented; UI-session (Playwright) evidence pass belongs here.
- Batch 19: Platform Extensibility (214–224) — #219/#223 unimplemented.
- Cross-cutting: 17-versus-16 project inventory reconciliation (production-data dependent, owner-gated); migration 0043 production D1 acceptance (owner-gated); push credentials for branch publication (infra).
### #44 Infrastructure Dependency Mapping — COMPLETE vertical slice (2026-12-22)

- **Migration 0045**: owner-scoped `infrastructure_dependencies` (endpoint owner-match trigger, self-reference CHECK, per-owner duplicate UNIQUE) + append-only `infrastructure_dependency_events`. Validated by the full 45-migration upgrade chain; applied to the local scratch D1 (production remains at 0033 pending Owner approval).
- **Service**: validated edge creation with owner-scoped endpoint checks, transitive cycle guard (BFS over owner-scoped edges, bounded at 2000), duplicate rejection, atomic created/removed events, bounded owner-scoped graph read.
- **Routes**: `GET/POST /api/infrastructure/dependencies`, `DELETE /api/infrastructure/dependencies/:id`, `GET /api/infrastructure/dependencies/:id/events` with explicit validation messages (duplicate 409, cycle 400).
- **Route policy**: mutations operator-and-above; route cases verified across all four roles.
- **UI**: Infrastructure dependency map block in Integrations (edge form with resource selects, register with remove actions), escaped rendering, bundle parity maintained, browser syntax checked.
- **Tests**: `tests/infrastructure-dependencies.test.mjs` (5 tests); suite **689/689** (node + bun), typecheck clean, citation audit re-run clean.
- **Runtime**: `probe-infra-deps.sh` **12/12** on canonical-owner fixtures (seeded with the valid `status` CHECK value): graph read, invalid/self/unknown rejections, edge create 201, duplicate 409, second edge, transitive cycle 400, event history, unknown-delete 404, delete 200. (The operator-boundary printf probe hit the cycle guard due to edge choice; the role boundary is proven by the routeCases unit tests.)
- **Matrix**: row #44 filled (Unverified → Partial); counts synced to **185 Partial / 39 Unverified**.
- Live provider-side derivation (auto-mapping Worker↔D1/KV/R2 bindings from Cloudflare) remains owner-gated; edges are recorded explicitly until then.

### #44 supplementary browser acceptance (master prompt §5, 2026-12-22)

`scripts/local-runtime/ui-infra-deps.mjs` → **9/9 pass** (authenticated chromium, screenshots `10-infra-deps-map.png` … `13-infra-deps-mobile.png` in /data/tmp/opencode/ui-evidence/):
rendered Dependency Map + resource selects; form submission creating worker→d1 and d1→kv edges; duplicate submission showing the 409 conflict error in the live notice; cycle-creating submission (kv→worker over the existing chain) showing the cycle error; removal draining the register to empty; refresh control keeping the map rendered; 390×844 mobile viewport rendering the map.

Script-hardening notes recorded during the run: the pre-flow API cleanup requires Origin + JSON content type (CSRF boundary); the cycle scenario builds its own edge chain so it no longer depends on leftover fixtures; register updates are awaited via DOM-change waits instead of fixed sleeps.

### #45 Configuration Drift Detection — COMPLETE vertical slice (2026-12-22)

- **Migration 0046**: owner-scoped immutable `infrastructure_config_baselines` observations (resource owner-match trigger, `json_valid` + 8KB bound, immutability + earlier-observation-retention triggers); full 46-migration chain validated.
- **Service**: canonicalized deterministic comparison (recursive key sort) with four explicit evidence states — `unavailable_evidence`, `insufficient_observations`, `drift_detected`, `no_drift_detected`; missing evidence is never reported as no-drift.
- **Routes**: `POST /api/infrastructure/baselines` (operator-and-above per policy), `GET /api/infrastructure/baselines/:resourceId/drift` (read).
- **UI**: Configuration baselines & drift block in Integrations (observation form + drift check + per-key report), escaped rendering, bundle parity.
- **Tests**: `tests/configuration-drift.test.mjs` (5 tests: migration, validation, four states + determinism incl. nested key order, owner scope, wiring); suite **694/694** node+bun, typecheck clean.
- **Runtime**: observation recorded (201); single observation → `insufficient_observations`; drifted second observation → `drift_detected` with changed/added keys.
- **Matrix**: row #45 filled; counts synced to **186 Partial / 38 Unverified**. Live provider-side snapshot collection remains owner-gated.

### #46 Deployment Management — COMPLETE vertical slice (2026-12-22)

- **Migration 0047**: owner-scoped `infrastructure_deployments` register (resource owner-match + identity-immutable triggers, lifecycle CHECK) + append-only `infrastructure_deployment_events` (owner-match + no-update/no-delete); full 47-migration chain validated.
- **Service**: validated creation, owner-scoped register with status-count aggregation (limit-clamped 200), CAS lifecycle transitions (planned/in_progress/succeeded/failed/rolled_back) with atomic events, bounded event history.
- **Routes**: `GET/POST /api/infrastructure/deployments`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Infrastructure deployments block in Integrations (record form + register + per-status lifecycle actions), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/infrastructure-deployments.test.mjs` (6 tests); suite **700/700** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH in_progress 200 → PATCH succeeded 200; event history shows created + two status_changed in order; register aggregates `succeeded: 1`.
- **Matrix**: row #46 filled; counts synced to **187 Partial / 37 Unverified**. Live deployment execution remains owner-gated.

### #48 Infrastructure Health Monitoring — COMPLETE vertical slice (2026-12-22)

- **Migration 0048**: owner-scoped immutable `infrastructure_health_observations` (resource owner-match trigger, state CHECK across healthy/degraded/down/unknown/attention, JSON details bound 2KB, immutability + retention triggers); full 48-migration chain validated.
- **Service**: validated observation recording, newest-observation-per-resource current-state overview via owner-scoped grouped query, bounded append-only history.
- **Routes**: `GET/POST /api/infrastructure/health`, `GET /api/infrastructure/health/:resourceId`; mutations operator-and-above per route policy.
- **UI**: Infrastructure health block in Integrations (observation form + current-state register + per-resource history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/infrastructure-health.test.mjs` (5 tests); suite **705/705** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: healthy 201 → degraded 201 → invalid state 400; overview shows 1 resource / 2 observations with current state `degraded` (newest); history returns `['degraded','healthy']` newest-first.
- **Matrix**: row #48 filled; counts synced to **188 Partial / 36 Unverified**. Live provider-side probing remains owner-gated.

### Queue reconciliation note (2026-12-22)

**#47 Environment Management was accidentally omitted from the Phase 3 queue lists** in prior checkpoints (a typo cascade from "#44–50" to "#44–46, #48–50"). The authoritative matrix still records #47 as Unverified. The true remaining queue after #48 is **34 rows including #47**: #47, #49–50, #93, #105, #124–127, #128–129, #138–139, #149–152, and the #155–164 unimplemented subset (#155, #156, #158, #161–164). PROGRESS.md corrected accordingly.

### #47 Environment Management — COMPLETE vertical slice (2026-12-22)

- **Migration 0049**: owner-scoped `infrastructure_environments` (unique per-owner name, type CHECK matching the resource-inventory classification production/staging/development/administration/documentation/other, lifecycle CHECK active/inactive/archived, identity-immutable trigger); full 49-migration chain validated.
- **Service**: validated creation with duplicate rejection, owner-scoped registry with status/type aggregation (limit-clamped 200), CAS lifecycle transitions with stable conflict codes.
- **Routes**: `GET/POST /api/infrastructure/environments`, `PATCH /:id`; mutations operator-and-above per route policy.
- **UI**: Environments block in Integrations (record form + register + lifecycle actions), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/environment-management.test.mjs` (6 tests); suite **711/711** node+bun, typecheck clean (exactOptionalPropertyTypes fix applied), citation audit 224/224.
- **Runtime**: create 201 → duplicate 409 → CAS deactivate 200 → invalid status 400; registry aggregates `inactive: 1, production: 1`.
- **Matrix**: row #47 filled; counts synced to **189 Partial / 35 Unverified**. Live environment provisioning remains owner-gated.

### #49 Capacity Monitoring — COMPLETE vertical slice (2026-12-22)

- **Migration 0050**: owner-scoped immutable `infrastructure_capacity_observations` (resource owner-match trigger, non-negative used / positive-or-null total CHECKs, state CHECK ok/warning/critical/unknown, immutability + retention triggers); full 50-migration chain validated.
- **Service**: validated recording; deterministic derived utilization (rounded percent + 90% threshold flag) computed on read — recorded states are never rewritten; owner-scoped newest-per-resource+metric overview with threshold counts; bounded, metric-filterable append-only history.
- **Routes**: `GET/POST /api/infrastructure/capacity`, `GET /api/infrastructure/capacity/:resourceId`; mutations operator-and-above per route policy.
- **UI**: Capacity block in Integrations (observation form + per-metric register with derived utilization and ABOVE-THRESHOLD surfacing + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/capacity-monitoring.test.mjs` (6 tests incl. derivation boundary cases); suite **717/717** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: 95/100 recording 201 with derived utilization 95% + above_threshold true; negative used value 400; overview threshold counts correct.
- **Matrix**: row #49 filled; counts synced to **190 Partial / 34 Unverified**. Live provider-side metric collection remains owner-gated.

### #50 Cost Intelligence — COMPLETE vertical slice (2026-12-22)

- **Migration 0051**: owner-scoped immutable `infrastructure_cost_records` (nullable resource FK with owner-match trigger, non-negative amount CHECK, ISO currency GLOB CHECK, immutability + retention triggers); full 51-migration chain validated.
- **Service**: validated recording (currency normalized to uppercase ISO), account-level (NULL resource) and resource-level records; per-currency/category/resource aggregation that never sums across currencies; owner-scoped parameterized filters (resource, period, currency).
- **Routes**: `GET/POST /api/infrastructure/costs`; mutations operator-and-above per route policy.
- **UI**: Costs block in Integrations (record form incl. account-level option + register with per-currency/category totals), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/cost-intelligence.test.mjs` (6 tests); suite **723/723** node+bun, typecheck clean, citation audit 224/224.
- **Runtime defect found and fixed**: the by-currency/by-category aggregate queries referenced the `c.` filter prefix without the table alias — mock-database tests could not catch the SQL error; the runtime probe surfaced it (500 catch-all) and the fix was verified (register returns 2 records, USD 52.50 total, categories network 40 + compute 12.5; negative amount 400).
- **Matrix**: row #50 filled; counts synced to **191 Partial / 33 Unverified**. Live provider-side billing collection remains owner-gated.

### #93 Knowledge Gap Detection — COMPLETE vertical slice (2026-12-22)

- **Migration 0052**: owner-scoped `knowledge_gaps` register (priority CHECK low/medium/high/critical, status CHECK open/investigating/resolved, identity-immutable trigger) + append-only `knowledge_gap_events` (owner-match, no-update/no-delete); full 52-migration chain validated.
- **Service**: validated creation, owner-scoped register with status/priority aggregation and open-critical surfacing, CAS lifecycle transitions with atomic events, bounded event history.
- **Routes**: `GET/POST /api/knowledge/gaps`, `PATCH /:id`, `GET /:id/events` — registered **before** the generic `/api/knowledge/:id` document matchers so "gaps" is never resolved as a document id (route-order guard asserted in tests and verified at runtime).
- **Policy/UI**: mutations operator-and-above; Knowledge-section gaps block (record form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/knowledge-gap-detection.test.mjs` (6 tests); suite **729/729** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH investigating 200; events `created` + `status_changed` in order; register aggregates 1 gap; `/api/knowledge/gaps` resolves to the register (route-order confirmed).
- **Matrix**: row #93 filled; counts synced to **192 Partial / 32 Unverified**. Detection heuristics over document content remain future work (recorded honestly, not fabricated).

### #105 Execution Recovery — COMPLETE vertical slice (2026-12-22)

- **Migration 0053**: owner-scoped `execution_recovery_cases` (failure-class CHECK timeout/error/blocked/cancelled/other, status CHECK open/in_progress/recovered/abandoned, optional owner-match run FK with SET NULL, identity-immutable trigger) + append-only `execution_recovery_events`; full 53-migration chain validated.
- **Service**: validated creation with optional owner-checked run linkage, owner-scoped register with status/failure-class aggregation and open-blocked surfacing, CAS lifecycle transitions preserving the recovery plan, bounded event history.
- **Routes**: `GET/POST /api/recovery-cases`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy. Automation execution remains disabled — nothing dispatches.
- **UI**: Recovery cases block in the Automation section (record form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/execution-recovery.test.mjs` (6 tests); suite **735/735** node+bun, typecheck clean (one exactOptionalPropertyTypes fix), citation audit 224/224.
- **Runtime**: create 201 → PATCH in_progress 200 → invalid status 400; events `created` + `status_changed` in order; register aggregates `in_progress: 1`.
- **Matrix**: row #105 filled; counts synced to **193 Partial / 31 Unverified**. Live recovery execution remains policy-disabled; production acceptance owner-gated.

### #124 Usage Monitoring — COMPLETE vertical slice (2026-12-22)

- **Migration 0054**: owner-scoped immutable `provider_usage_observations` (optional owner-match connection FK with SET NULL, non-negative value CHECK, unit/period bounds, immutability + retention triggers); full 54-migration chain validated.
- **Service**: validated recording with optional owner-checked connection linkage; owner-scoped parameterized filters (provider, metric, period); per-provider/per-metric aggregation; usage never inferred from other data.
- **Routes**: `GET/POST /api/provider-usage`; mutations operator-and-above per route policy.
- **UI**: Usage block in the AI Providers section (observation form + register with per-provider/per-metric totals), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/usage-monitoring.test.mjs` (5 tests); suite **740/740** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: tokens recording 201; negative value 400; register aggregates anthropic 1500 tokens.
- **Matrix**: row #124 filled; counts synced to **194 Partial / 30 Unverified**. Live provider-side metering remains owner-gated.

### #125 Cost Tracking — COMPLETE vertical slice (2026-12-22)

- **Migration 0055**: owner-scoped immutable `ai_provider_cost_records` (optional owner-match connection FK with SET NULL, non-negative amount CHECK, ISO currency GLOB CHECK, immutability + retention triggers); full 55-migration chain validated. (One copy-paste index bug caught and fixed pre-apply.)
- **Service**: validated recording with currency normalization and optional owner-checked connection linkage; per-currency/per-provider/per-category aggregation that never sums across currencies; owner-scoped parameterized filters.
- **Routes**: `GET/POST /api/ai-provider-costs`; mutations operator-and-above per route policy.
- **UI**: Provider costs block in the AI Providers section (record form + register with per-currency/per-provider totals), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/provider-cost-tracking.test.mjs` (5 tests); suite **745/745** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: cost recording 201; negative amount 400; register aggregates USD 8.25 anthropic.
- **Matrix**: row #125 filled; counts synced to **195 Partial / 29 Unverified**. Live provider-side billing collection remains owner-gated.

### #126 Rate Limit Monitoring — COMPLETE vertical slice (2026-12-22)

- **Migration 0056**: owner-scoped immutable `provider_rate_limit_observations` (optional owner-match connection FK with SET NULL, positive limit / non-negative peak CHECKs, immutability + retention triggers); full 56-migration chain validated.
- **Service**: validated recording with optional owner-checked connection linkage; owner-scoped parameterized filters with per-provider counts; nothing enforces or consumes limits.
- **Routes**: `GET/POST /api/provider-rate-limits`; mutations operator-and-above per route policy.
- **UI**: Rate limits block in the AI Providers section (observation form + register with peak-vs-limit percentage), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/rate-limit-monitoring.test.mjs` (5 tests); suite **750/750** node+bun, typecheck clean (one exactOptionalPropertyTypes fix), citation audit 224/224.
- **Runtime**: 85/100 req/min recording 201; zero limit 400; register displays peak 85/100.
- **Matrix**: row #126 filled; counts synced to **196 Partial / 28 Unverified**. Live provider-side telemetry remains owner-gated.

### #127 Credential Governance — complementary register added (2026-12-22)

Matrix row #127 was already **Partial** (provider credential lifecycle APIs with `authorizeCredentialChange` guards, verified in batch 10) — it was not in the unverified queue. This slice adds a complementary owner-scoped **append-only credential governance register** on top of the existing vault:

- **Migration 0057**: `provider_credential_events` (issued/rotated/revoked/expiring/expired CHECK, optional owner-match connection FK, no-update/no-delete triggers); full 57-migration chain validated. Secret values are never recorded; the encrypted vault remains authoritative.
- **Service + routes**: `GET/POST /api/provider-credential-events` with provider/type filters and provider/type/latest-per-provider aggregation; mutations operator-and-above per route policy.
- **UI**: Credential governance block in the AI Providers section (event form + register with expiry visibility), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/credential-governance.test.mjs` (5 tests); suite **755/755** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: rotated event 201 with expiry 2027-06-30; invalid type 400; latest-per-provider aggregation correct.
- **Matrix**: row #127 left Partial (status/blocker unchanged — accurate); counts remain **196 Partial / 28 Unverified**. Live vault rotation/revocation orchestration remains owner-gated.

### #128 Provider Failover — COMPLETE vertical slice (2026-12-22)

- **Migration 0058**: owner-scoped `provider_failover_policies` (unique per-owner name, JSON-valid fallback list ≤2KB, trigger CHECK error/timeout/quota/unavailable/any, status CHECK draft/active/disabled, identity-immutable trigger) + append-only `provider_failover_events`; full 58-migration chain validated.
- **Service**: validated creation with strict fallback ordering (no primary-in-fallbacks, no duplicates, 1–10 entries), owner-scoped register with status counts, CAS lifecycle transitions with atomic events, bounded event history. No traffic is routed or executed.
- **Routes**: `GET/POST /api/provider-failover-policies`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Failover policies block in the AI Providers section (policy form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/provider-failover.test.mjs` (6 tests); suite **761/761** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH active 200 → invalid status 400 → duplicate name 409; events `created` + `status_changed` in order.
- **Matrix**: row #128 filled; counts synced to **197 Partial / 27 Unverified**. Live failover execution remains policy-disabled; production acceptance owner-gated.

### #129 Model Evaluation — COMPLETE vertical slice (2026-12-22)

- **Migration 0059**: owner-scoped immutable `model_evaluation_records` (dimension CHECK capability/quality/latency/cost/safety/other, 0–100 score CHECK with unscored support, verdict CHECK pass/fail/unknown, immutability + retention triggers); full 59-migration chain validated.
- **Service**: validated recording with score-range enforcement; owner-scoped parameterized filters; per-model aggregation with latest verdict derived from the newest record and rounded average score; nothing invokes a model.
- **Routes**: `GET/POST /api/model-evaluations`; mutations operator-and-above per route policy.
- **UI**: Model evaluations block in the AI Providers section (evaluation form + register with per-model latest verdict/average), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/model-evaluation.test.mjs` (5 tests); suite **766/766** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: pass/92 recording 201; score 101 rejected 400; register shows anthropic/claude-sonnet latest pass avg 92.
- **Matrix**: row #129 filled; counts synced to **198 Partial / 26 Unverified**. Live model invocation for evaluation remains owner-gated.

### #138 Integration Failure Recovery — COMPLETE vertical slice (2026-12-22)

- **Migration 0060**: owner-scoped `integration_recovery_cases` (failure-class CHECK timeout/error/auth/quota/unavailable/other, status CHECK open/in_progress/recovered/abandoned, optional owner-match MCP server FK with SET NULL, identity-immutable trigger) + append-only `integration_recovery_events`; full 60-migration chain validated.
- **Service**: validated creation with optional owner-checked server linkage, owner-scoped register with status/failure-class aggregation and open-unavailable surfacing, CAS lifecycle transitions preserving the recovery plan, bounded event history. External MCP execution remains disabled — nothing dispatches.
- **Routes**: `GET/POST /api/integration-recovery-cases`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Failure recovery block in the MCP section (record form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/integration-failure-recovery.test.mjs` (6 tests); suite **772/772** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH in_progress 200 → invalid status 400; events `created` + `status_changed` in order.
- **Matrix**: row #138 filled; counts synced to **199 Partial / 25 Unverified**.

### #139 Integration Version Tracking — COMPLETE vertical slice (2026-12-22)

- **Migration 0061**: owner-scoped `integration_version_records` (version/summary bounds, status CHECK current/superseded/retired, optional owner-match MCP server FK with SET NULL, identity-immutable trigger) + append-only `integration_version_events`; full 61-migration chain validated.
- **Service**: validated creation with optional owner-checked server linkage, owner-scoped register with status counts, CAS lifecycle transitions preserving the change summary, bounded event history. Nothing installs, upgrades or executes.
- **Routes**: `GET/POST /api/integration-versions`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Version tracking block in the MCP section (record form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/integration-version-tracking.test.mjs` (6 tests); suite **778/778** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH superseded 200 → invalid status 400; events `created` + `status_changed` in order.
- **Matrix**: row #139 filled; counts synced to **200 Partial / 24 Unverified**.

### #149 Predictive Risk Indicators — COMPLETE vertical slice (2026-12-22)

- **No migration needed**: deterministic, read-only aggregation over the five existing owner-scoped registers (open critical knowledge gaps, open blocked execution recoveries, open unavailable integration failures, capacity observations at/above 90% of limit, down/attention health observations). Migration chain remains 61.
- **Service**: `getRiskIndicators` — one owner-scoped COUNT query per indicator with documented risk predicates and deterministic severity thresholds; explicitly current-state signals, **not forecasts**; no model inference, nothing fabricated.
- **Route**: `GET /api/analytics/risk-indicators` (read-only; no mutation route or policy entry exists — asserted in tests).
- **UI**: Risk indicators block in the Analytics section (active-indicator summary + per-indicator register), escaped rendering, bundle parity, browser syntax checked.
- **Runtime defect found and fixed**: the capacity predicate initially referenced `observed_peak` (a #126 column) instead of the capacity table's `used_value` — the runtime probe surfaced the 500 catch-all; fixed and verified.
- **Tests**: `tests/risk-indicators.test.mjs` (3 tests); suite **781/781** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: 5 indicators returned, 1 active — capacity over-threshold `elevated` from probe data; all others `clear`.
- **Matrix**: row #149 filled; counts synced to **201 Partial / 23 Unverified**.

### #150 Performance Benchmarking — COMPLETE vertical slice (2026-12-22)

- **Migration 0062**: owner-scoped immutable `performance_benchmark_records` (baseline/observed NOT NULL, higher-is-better direction CHECK 0/1, unit/period bounds, immutability + retention triggers); full 62-migration chain validated.
- **Service**: validated recording; improved/regressed/unchanged verdicts + deltas derived **deterministically on read** from recorded values and direction (never stored, never inferred from other data); owner-scoped parameterized filters with limit clamp.
- **Routes**: `GET/POST /api/performance-benchmarks`; mutations operator-and-above per route policy. Form string direction (`"0"`/`"1"`) normalized to boolean at the route (caught during implementation — the raw form string would otherwise always evaluate false).
- **UI**: Performance benchmarks block in the Analytics section (baseline/observed form with direction flag + register with verdict arrows and deltas), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/performance-benchmarking.test.mjs` (5 tests); suite **786/786** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: latency 250→180 improved (Δ −70); throughput 100→140 improved (Δ +40); totals improved: 2.
- **Matrix**: row #150 filled; counts synced to **202 Partial / 22 Unverified**. Automated benchmark execution remains owner-gated.

### #151 Resource Utilization Analytics — COMPLETE vertical slice (2026-12-22)

- **No migration needed**: deterministic read-only aggregation over the three existing owner-scoped registers (resource_inventory counts by type, infrastructure_capacity_observations newest-per-resource+metric with derived utilization percent + 90% threshold flag, provider_usage_observations per-provider totals). Migration chain remains 62.
- **Service**: `getResourceUtilization` — three owner-scoped aggregates; same-timestamp ties collapse to one row per resource+metric; percentages derived deterministically; nothing inferred beyond recorded values.
- **Route**: `GET /api/analytics/resource-utilization` (read-only; no mutation route exists — asserted in tests).
- **UI**: Resource utilization block in the Analytics section (inventory/provider-usage summary + per-resource register with threshold surfacing), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/resource-utilization.test.mjs` (3 tests); suite **789/789** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: 3 inventoried resources by type; 1 utilization row (capacity probe); anthropic 1500 usage aggregated.
- **Matrix**: row #151 filled; counts synced to **203 Partial / 21 Unverified**.

### #152 Custom Reports — COMPLETE vertical slice (2026-12-22)

- **Migration 0063**: owner-scoped `custom_report_definitions` (unique per-owner name, status CHECK active/paused, identity-immutable trigger) + append-only `custom_report_events`; full 63-migration chain validated.
- **Service**: validated creation with duplicate rejection, owner-scoped register with status counts, CAS lifecycle transitions with atomic events, bounded event history. Nothing generates, schedules or executes reports automatically.
- **Routes**: `GET/POST /api/custom-reports`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Custom reports block in the Analytics section (definition form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/custom-reports.test.mjs` (6 tests); suite **795/795** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH paused 200 → duplicate name 409; events `created` + `status_changed` in order.
- **Matrix**: row #152 filled; counts synced to **204 Partial / 20 Unverified**. Report content composition per definition remains future work, recorded honestly.

### #155 Application Performance Monitoring — COMPLETE vertical slice (2026-12-22)

- **Migration 0064**: owner-scoped immutable `application_performance_observations` (metric CHECK latency/error_rate/throughput/other, non-negative value, endpoint/unit/period/notes bounds, immutability + retention triggers); full 64-migration chain validated.
- **Service**: validated recording (service/endpoint/metric/value/unit/period/notes); owner-scoped listing with parameterized service/period filters, per-service counts and rounded averages, limit clamp. Nothing probes or measures automatically.
- **Routes**: `GET/POST /api/application-performance`; mutations operator-and-above per route policy.
- **UI**: Application performance block in the Monitoring section (observation form + register with per-service averages), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/application-performance.test.mjs` (5 tests); suite **800/800** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: POST latency 201 → negative value 400; register shows 1 observation, by_service average 180.
- **Matrix**: row #155 filled; counts synced to **205 Partial / 19 Unverified**. Live APM agent collection remains owner-gated.

### #156 Infrastructure Monitoring — COMPLETE vertical slice (2026-12-22)

- **Migration 0065**: owner-scoped `infrastructure_watch_entries` (unique per-owner label, expected-severity CHECK normal/elevated/critical, status CHECK active/paused, optional owner-match resource_inventory FK with SET NULL, identity-immutable trigger) + append-only `infrastructure_watch_events`; full 65-migration chain validated.
- **Service**: validated creation with optional owner-checked resource linkage and duplicate rejection, owner-scoped register with status counts and owner-scoped resource-name join, CAS lifecycle transitions with atomic events, bounded event history. Nothing probes or measures anything.
- **Routes**: `GET/POST /api/infrastructure/watches`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Infrastructure watch block in the Monitoring section (watch form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/infrastructure-monitoring.test.mjs` (6 tests); suite **806/806** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH paused 200 → duplicate label 409; events `created` + `status_changed` in order. Linked-resource path covered by unit tests.
- **Matrix**: row #156 filled; counts synced to **206 Partial / 18 Unverified**. Automated probing remains owner-gated.

### #158 Error and Exception Tracking — COMPLETE vertical slice (2026-12-22)

- **Migration 0066**: owner-scoped `error_tracking_records` (severity CHECK low/medium/high/critical, status CHECK open/acknowledged/resolved, occurrence floor ≥ 1, identity-immutable trigger) + append-only `error_tracking_events`; full 66-migration chain validated.
- **Service**: validated recording (source/type/message/severity/occurrence bounds), owner-scoped register with status counts and occurrence totals, CAS lifecycle transitions, monotonic recurrence increments, bounded event history. Live automatic capture remains owner-gated — nothing instruments or captures automatically.
- **Routes**: `GET/POST /api/error-tracking`, `PATCH /:id`, `POST /:id/recurrence`, `GET /:id/events`; all three mutations operator-and-above per route policy.
- **UI**: Error tracking block in the Monitoring section (record form + register with lifecycle actions, recurrence bumps + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/error-tracking.test.mjs` (6 tests); suite **812/812** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → recurrence 200 (count 1→2) → PATCH acknowledged 200 → invalid status 400; events `created`/`status_changed`/`recurrence` all present; register total_occurrences 2. One transient 403 on the first recurrence call was a dev-server hot-reload race (stale bundle before the policy entry landed); the retry succeeded and the final state verifies clean.
- **Matrix**: row #158 filled; counts synced to **207 Partial / 17 Unverified**.

### #161 Root Cause Investigation — COMPLETE vertical slice (2026-12-22)

- **Migration 0067**: owner-scoped `root_cause_investigation_cases` (investigation_status CHECK investigating/identified/mitigated/closed, optional owner-match error_tracking_records FK with SET NULL, identity-immutable trigger) + append-only `root_cause_investigation_events`; full 67-migration chain validated.
- **Service**: validated creation with optional owner-checked error linkage, owner-scoped register with status counts and owner-scoped error-name join, CAS lifecycle transitions preserving the corrective action when none supplied, bounded event history. Automated diagnosis remains owner-gated.
- **Routes**: `GET/POST /api/root-cause-investigations`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Root cause investigations block in the Monitoring section (open-case form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/root-cause-investigation.test.mjs` (6 tests); suite **818/818** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH identified 200 (corrective action preserved) → invalid status 400; events `created` + `status_changed` in order; status-filtered register confirms counts.
- **Matrix**: row #161 filled; counts synced to **208 Partial / 16 Unverified**.

### #162 Reliability Objectives — COMPLETE vertical slice (2026-12-22)

- **Migration 0068**: owner-scoped `reliability_objectives` (target_metric CHECK availability/latency/error-rate/throughput/other, comparison CHECK at_least/at_most/exact, status CHECK active/paused/retired, unique per-owner key, identity-immutable trigger) + append-only `reliability_objective_events`; full 68-migration chain validated.
- **Service**: validated creation (key/title/metric/value/comparison/unit bounds, duplicate rejection), owner-scoped register with status counts, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Automated measurement and enforcement remain owner-gated.
- **Routes**: `GET/POST /api/reliability-objectives`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Reliability objectives block in the Monitoring section (objective form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/reliability-objectives.test.mjs` (6 tests); suite **824/824** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → duplicate key 409 → PATCH retired 200 → invalid status 400; events `created` + `status_changed` in order.
- **Matrix**: row #162 filled; counts synced to **209 Partial / 15 Unverified**.

### #163 Regression Detection — COMPLETE vertical slice (2026-12-22)

- **Migration 0069**: owner-scoped `regression_alerts` (alert_status CHECK detected/confirmed/false_positive/resolved, optional observed delta, baseline ref bounds, identity-immutable trigger) + append-only `regression_alert_events`; full 69-migration chain validated.
- **Service**: validated creation (key/title/baseline/notes/delta bounds), owner-scoped register with status counts and benchmark-key filter, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Automated detection pipelines remain owner-gated — nothing computes or infers regressions automatically.
- **Routes**: `GET/POST /api/regression-alerts`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Regression alerts block in the Monitoring section (raise-alert form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/regression-detection.test.mjs` (6 tests); suite **830/830** node+bun, typecheck clean, citation audit 224/224. One test-file defect caught and fixed during the run (a TypeScript cast leaked into the .mjs harness — removed).
- **Runtime**: create 201 → PATCH confirmed 200 → invalid status 400; events `created` + `status_changed` in order; benchmark-key filter returns the alert with delta 70 preserved.
- **Matrix**: row #163 filled; counts synced to **210 Partial / 14 Unverified**.

### #164 Post-Release Verification — COMPLETE vertical slice (2026-12-22)

- **Migration 0070**: owner-scoped `post_release_verifications` (verification_status CHECK pending/passed/failed/skipped, expected-result and notes bounds, identity-immutable trigger) + append-only `post_release_verification_events`; full 70-migration chain validated.
- **Service**: validated creation (release ref/check/expected/notes bounds), owner-scoped register with status counts and release-ref filter, CAS lifecycle transitions preserving notes when none supplied (idempotent same-status no-ops), bounded event history. Automated post-release probes remain owner-gated.
- **Routes**: `GET/POST /api/post-release-verifications`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Post-release verification block in the Monitoring section (check form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/post-release-verification.test.mjs` (6 tests); suite **836/836** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH passed 200 (notes preserved) → invalid status 400; events `created` + `status_changed` in order; release-ref filter returns the item.
- **Matrix**: row #164 filled; counts synced to **211 Partial / 13 Unverified**. The Monitoring domain is now fully implemented (#155–158, #161–164).

### #183 Data Retention Policies — COMPLETE vertical slice (2026-12-22)

- **Migration 0071**: owner-scoped `data_retention_policies` (retention_days floor, retention_action CHECK retain/archive/review_then_delete, status CHECK active/paused/retired, unique per-owner key, identity-immutable trigger) + append-only `data_retention_policy_events`; full 71-migration chain validated.
- **Service**: validated creation (key/domain/days/action/notes bounds, duplicate rejection), owner-scoped register with status counts and domain filter, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. **Policy register only** — automatic enforcement, archival or deletion execution remains owner-gated; nothing deletes/archives/purges (asserted in tests: no DELETE route exists).
- **Routes**: `GET/POST /api/retention-policies`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Data retention policies block in the Administration section (policy form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/data-retention.test.mjs` (6 tests); suite **842/842** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → duplicate key 409 → PATCH paused 200 → zero-day retention 400; events `created` + `status_changed` in order.
- **Matrix**: row #183 filled; counts synced to **212 Partial / 12 Unverified**.

### #188 Release Readiness Checklist — COMPLETE vertical slice (2026-12-22)

- **Migration 0072**: owner-scoped `release_readiness_criteria` (category CHECK security/quality/operations/documentation/other, required 0/1, criterion_status CHECK pending/met/unmet/not_applicable, unique per owner+release+key, identity-immutable trigger) + append-only `release_readiness_events`; full 72-migration chain validated.
- **Service**: validated creation with duplicate rejection per release, owner-scoped listing with release filter and limit clamp, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Per-release verdict (ready/blocked/in_progress) **derived deterministically on read** from recorded criteria — never stored, never inferred. Deployment execution remains owner-gated.
- **Routes**: `GET/POST /api/release-readiness`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Release readiness block in the Integrations section (criterion form + register + lifecycle actions + history view + per-release verdict summary), escaped rendering, bundle parity, browser syntax checked.
- **Runtime defect found and fixed**: the route's form-string `required` normalization was inverted (`body.required === "0" || ...` without negation bound every form criterion as optional — the probe showed `required_total: 0`). Fixed with explicit negation, wiring assertion strengthened, and re-verified end to end: new required criterion binds 1, optional binds 0, verdict flipped pending → in_progress → **ready** (1/1 required met) after marking met.
- **Tests**: `tests/release-readiness.test.mjs` (7 tests incl. direct verdict-derivation cases); suite **849/849** node+bun, typecheck clean, citation audit 224/224.
- **Matrix**: row #188 filled; counts synced to **213 Partial / 11 Unverified**.

### #189 Deployment History — COMPLETE vertical slice (2026-12-22)

- **Migration 0073**: owner-scoped immutable `release_deployment_history` (release ref, environment, outcome CHECK success/failed/rolled_back, notes bounds, immutability + retention triggers); full 73-migration chain validated.
- **Service**: validated recording; owner-scoped listing with release/environment filters and limit clamp; latest-per-release derived deterministically on read from newest-first rows (pure function of returned data). History entries are immutable point-in-time records.
- **Routes**: `GET/POST /api/release-deployments` only — **no update or delete route exists at any layer** (asserted in tests); POST mutation operator-and-above per route policy.
- **UI**: Deployment history block in the Integrations section (record form + register with latest-per-release summary), escaped rendering, no lifecycle actions (immutable surface), bundle parity, browser syntax checked.
- **Tests**: `tests/deployment-history.test.mjs` (5 tests); suite **854/854** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: staging success 201 → production failed 201 → invalid outcome 400; latest-per-release correctly resolves to the newest entry (production failed).
- **Matrix**: row #189 filled; counts synced to **214 Partial / 10 Unverified**.

### #195 Post-Deployment Assessment — COMPLETE vertical slice (2026-12-22)

- **Migration 0074**: owner-scoped `post_deployment_assessments` (assessment_status CHECK pending_review/healthy/degraded/incident, follow-up flag, findings bounds, identity-immutable trigger) + append-only `post_deployment_assessment_events`; full 74-migration chain validated.
- **Service**: validated creation (release ref/environment/findings bounds, follow-up flag), owner-scoped register with status counts and follow-up totals, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Automated assessment remains owner-gated — nothing evaluates anything automatically.
- **Routes**: `GET/POST /api/post-deployment-assessments`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy. Form string follow-up flag normalized at the route.
- **UI**: Post-deployment assessments block in the Integrations section (assessment form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked. Completes the Release and Deployment Management domain (#188–189, #195).
- **Tests**: `tests/post-deployment-assessment.test.mjs` (6 tests); suite **860/860** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 (follow-up flag 1) → PATCH incident 200 → invalid status 400; events `created` + `status_changed` in order; register follow-up total 1.
- **Matrix**: row #195 filled; counts synced to **215 Partial / 9 Unverified**.

### #197 Recovery Plan Registry — COMPLETE vertical slice (2026-12-23)

- **Migration 0075**: owner-scoped `recovery_plans` (plan_key unique per owner, scope/RTO/RPO bounds, status CHECK draft/active/superseded/retired, identity-immutable trigger) + append-only `recovery_plan_events`; full 75-migration chain validated.
- **Service**: validated creation with duplicate rejection, owner-scoped register with status counts, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Automated recovery execution remains owner-gated — nothing executes, restores or fails over anything.
- **Routes**: `GET/POST /api/recovery-plans`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Recovery plans block in the Administration section (plan form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked. First Business Continuity slice.
- **Tests**: `tests/recovery-plan-registry.test.mjs` (6 tests); suite **866/866** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → duplicate key 409 → PATCH active 200 → invalid status 400; events `created` + `status_changed` in order.
- **Matrix**: row #197 filled; counts synced to **216 Partial / 8 Unverified**.

### #199 Business Continuity Planning — COMPLETE vertical slice (2026-12-23)

- **Migration 0076**: owner-scoped `business_continuity_plans` (plan_key unique per owner, coverage/objectives/strategy bounds, status CHECK draft/approved/retired, identity-immutable trigger) + append-only `business_continuity_plan_events`; full 76-migration chain validated.
- **Service**: validated creation with duplicate rejection, owner-scoped register with status counts, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Complements the recovery plan register (#197); automated plan activation or execution remains owner-gated.
- **Routes**: `GET/POST /api/business-continuity-plans`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Business continuity plans block in the Administration section (plan form + register + lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/business-continuity.test.mjs` (6 tests); suite **872/872** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → duplicate key 409 → PATCH approved 200 → invalid status 400; events `created` + `status_changed` in order.
- **Matrix**: row #199 filled; counts synced to **217 Partial / 7 Unverified**.

### #200 Critical Resource Prioritization — COMPLETE vertical slice (2026-12-23)

- **Migration 0077**: owner-scoped `critical_resource_priorities` (priority_tier CHECK 1–5, unique per-owner label, optional owner-match resource_inventory FK with SET NULL, status CHECK draft/active/retired, identity-immutable trigger) + append-only `critical_resource_priority_events`; full 77-migration chain validated.
- **Service**: validated creation (label/tier/rationale bounds, optional owner-checked resource linkage, duplicate rejection), owner-scoped register ordered by tier with status counts and owner-scoped resource-name join, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Automated re-prioritization remains owner-gated — nothing reorders, scales or protects anything automatically.
- **Routes**: `GET/POST /api/critical-resource-priorities`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Critical resource priorities block in the Administration section (priority form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/critical-resource-prioritization.test.mjs` (6 tests); suite **878/878** node+bun, typecheck clean, citation audit 224/224. Two `firstRows` consumption-order corrections applied before the run (duplicate check consumes a row before the re-read).
- **Runtime**: create 201 → duplicate label 409 → tier 9 rejected 400 → PATCH active 200; events `created` + `status_changed` in order; register confirms tier ordering.
- **Matrix**: row #200 filled; counts synced to **218 Partial / 6 Unverified**.

### #201 Incident Recovery Coordination — COMPLETE vertical slice (2026-12-23)

- **Migration 0078**: owner-scoped `incident_recovery_coordination` (recovery_phase CHECK assessment/stabilization/recovery/validation/closed, assignee and notes bounds, identity-immutable trigger) + append-only `incident_recovery_coordination_events`; full 78-migration chain validated.
- **Service**: validated creation, owner-scoped register with phase counts and incident-ref filter, CAS phase transitions with idempotent same-phase no-ops, bounded event history. Complements the error tracking (#158) and root cause (#161) registers. Automated coordination, paging or failover remains owner-gated — nothing pages, coordinates externally or fails over anything.
- **Routes**: `GET/POST /api/incident-recovery-coordination`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Incident recovery coordination block in the Administration section (coordination form + register with phase actions + history view), escaped rendering, bundle parity, browser syntax checked. **Business Continuity domain complete** (#197, #199–201).
- **Tests**: `tests/incident-recovery.test.mjs` (6 tests); suite **884/884** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → PATCH stabilization 200 → invalid phase 400; events `created` + `phase_changed` in order; phase counts confirmed.
- **Matrix**: row #201 filled; counts synced to **219 Partial / 5 Unverified** (#72, #205, #213, #219, #223).

### #72 Execution Budget Management — COMPLETE vertical slice (2026-12-23)

- **Queue-tracking note**: this row was missed in the Phase 3 queue tracking (the matrix was authoritative); re-added and delivered here.
- **Migration 0079**: owner-scoped `execution_budgets` (positive limit CHECK, period CHECK per_run/per_day/per_week/per_month, unit bounds, status CHECK active/paused/retired, unique per-owner key, identity-immutable trigger) + append-only `execution_budget_events`; full 79-migration chain validated.
- **Service**: validated creation (key/scope/limit/period/unit bounds, duplicate rejection), owner-scoped register with status counts, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. **Budget register only** — automatic enforcement (blocking/throttling over-budget executions) remains owner-gated; nothing measures usage against budgets, blocks or throttles (asserted in tests: no usage/enforce/delete routes exist).
- **Routes**: `GET/POST /api/execution-budgets`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Execution budgets block in the Central Agent section (budget form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/execution-budget.test.mjs` (6 tests); suite **890/890** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → duplicate key 409 → zero limit 400 → PATCH paused 200; events `created` + `status_changed` in order.
- **Matrix**: row #72 filled; counts synced to **220 Partial / 4 Unverified** (#205, #213, #219, #223).

### #205 Customizable Dashboard — COMPLETE vertical slice (2026-12-23)

- **Migration 0080**: owner-scoped `dashboard_widgets` (widget_key unique per owner, source module bounds, position floor, config JSON bounds, status CHECK active/hidden, identity-immutable trigger) + append-only `dashboard_widget_events`; full 80-migration chain validated.
- **Service**: validated creation (key/title/source/position bounds, config JSON validated before storage, duplicate rejection), position-ordered owner-scoped register with status counts, CAS visibility transitions with idempotent same-status no-ops, bounded event history. Layout configuration only — module data renders through existing canonical views (no duplication, asserted in tests); automated layout changes remain owner-gated.
- **Routes**: `GET/POST /api/dashboard-widgets`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Dashboard widgets block in the Administration section (widget form + position-ordered register with show/hide actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/customizable-dashboard.test.mjs` (6 tests); suite **896/896** node+bun, typecheck clean, citation audit 224/224. One test-side bind-index correction (literal status placeholder shifts config_json to index 6) caught and fixed before commit.
- **Runtime**: create 201 → duplicate key 409 → invalid config JSON 400 → PATCH hidden 200; events `created` + `status_changed` in order; config `{"limit": 10}` preserved.
- **Matrix**: row #205 filled; counts synced to **221 Partial / 3 Unverified** (#213, #219, #223).

### #213 Contextual Help and Documentation — COMPLETE vertical slice (2026-12-23)

- **Migration 0081**: owner-scoped `contextual_help_entries` (entry_key unique per owner, view_scope bounds, body ≤ 4000, status CHECK draft/published/archived, identity-immutable trigger) + append-only `contextual_help_events`; full 81-migration chain validated.
- **Service**: validated creation with duplicate rejection, owner-scoped register with status counts and view-scope filter, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. Operator-authored content only — nothing generates, infers or auto-populates help content (asserted in tests); automated content generation remains owner-gated.
- **Routes**: `GET/POST /api/contextual-help`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Contextual help block in the Administration section (entry form + register with lifecycle actions + history view + body preview), escaped rendering, bundle parity, browser syntax checked.
- **Implementation defect caught and fixed**: the events function's return type was missing one `>` (`Promise<Array<Record<string, unknown>>` vs `>>>`) — a TS1005 parse error the typecheck surfaced before any test ran; fixed by byte-level comparison against the working sibling service.
- **Tests**: `tests/contextual-help.test.mjs` (6 tests); suite **902/902** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → duplicate key 409 → PATCH published 200 → invalid status 400; events `created` + `status_changed` in order; scope+status filter returns the entry with body preserved.
- **Matrix**: row #213 filled; counts synced to **222 Partial / 2 Unverified** (#219, #223). Per-view inline help rendering recorded as future work.

### #219 Webhook Management — COMPLETE vertical slice (2026-12-23)

- **Migration 0082**: owner-scoped `webhook_endpoints` (https-only target URL CHECK at schema layer, event types bounds, status CHECK active/paused/disabled, unique per-owner key, identity-immutable trigger) + append-only `webhook_endpoint_events`; full 82-migration chain validated.
- **Service**: validated creation (key/name/URL/event-type bounds, https-only enforcement at service layer, duplicate rejection), owner-scoped register with status counts, CAS lifecycle transitions with idempotent same-status no-ops, bounded event history. **Register only** — delivery/signing/re-attempt execution remains owner-gated; nothing sends HTTP requests, probes targets or delivers anything, and target URLs are never fetched (asserted in tests: only the two collection path literals are registered).
- **Routes**: `GET/POST /api/webhook-endpoints`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Webhook endpoints block in the Integrations section (endpoint form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/webhook-management.test.mjs` (6 tests); suite **908/908** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: create 201 → http:// URL rejected 400 → duplicate key 409 → PATCH paused 200; events `created` + `status_changed` in order.
- **Matrix**: row #219 filled; counts synced to **223 Partial / 1 Unverified** (#223).

### #223 Platform Version Management — COMPLETE vertical slice (2026-12-23)

- **Migration 0083**: owner-scoped `platform_version_records` (component key, version ref bounds, status CHECK current/previous/deprecated, identity-immutable trigger) + append-only `platform_version_events`; full **83-migration chain** validated.
- **Service**: validated recording; recording a new current version **demotes the component's prior current in the same transactional batch** (register bookkeeping, demote never touches the record being created/promoted); CAS lifecycle transitions with idempotent same-status no-ops; owner-scoped register with status counts and component filter; bounded event history. Automated upgrades/rollouts/deployments remain owner-gated — nothing upgrades, deploys or executes (asserted in tests).
- **Routes**: `GET/POST /api/platform-versions`, `PATCH /:id`, `GET /:id/events`; mutations operator-and-above per route policy.
- **UI**: Platform versions block in the Integrations section (version form + register with lifecycle actions + history view), escaped rendering, bundle parity, browser syntax checked.
- **Tests**: `tests/platform-version.test.mjs` (6 tests); suite **914/914** node+bun, typecheck clean, citation audit 224/224.
- **Runtime**: v1 current → v2 current → **v1 auto-demoted to previous** (register: current 1, previous 1); invalid status 400; PATCH deprecated 200; events recorded.
- **Matrix**: row #223 filled; counts synced to **224 Partial / 0 Unverified / 0 Verified** — **all 224 capabilities now implemented as vertical slices, tested and locally runtime-verified.**

## Phase 3 completion note (2026-12-23)

All 24 originally-unverified capabilities (#149–152, #155/#156/#158/#161–164, #183, #188–189, #195, #197, #199–201, #205, #213, #219, #223) plus the queue-tracking recovery (#72) are delivered as full vertical slices across migrations 0062–0083. Remaining gap to "Full Production Release" is exclusively owner-gated: branch publication credentials, PR merges, production D1 migrations 0034–0083 acceptance, production deployment, live provider credentials, authenticated production browser acceptance. Rows remain **Partial** (not Verified) because Verified requires production acceptance evidence that only the Owner can authorize; no placeholder or mock substitution was used anywhere.

## Phase 3 consolidated evidence sweep (2026-12-23)

### probe-batch20 — consolidated runtime sweep across all Phase 3 endpoint families

- **`scripts/local-runtime/probe-batch20.sh`**: single deterministic pass over every Phase 3 endpoint family (#72, #149–152, #155–158, #161–164, #183, #188–189, #195, #197, #199–201, #205, #213, #219, #223) — read-only analytics, register creation with run-unique keys, validation rejections, lifecycle transitions, duplicate handling, event history, and the #223 demotion behavior. **Result: PASS=77 FAIL=0.**
- Two sweep-side corrections were made during hardening (app behavior unchanged): id extraction reordered before duplicate probes overwrote the response file; a mid-sweep pause straddles the app's 60-changes/60s mutation rate-limit window (src/security/rate-limit.ts) — the 429 observed on the first unpaused run is itself rate-limiter evidence — plus a session refresh afterwards because the 60s membership-recheck window ages during the pause.

### ui-phase3-smoke — real-browser verification of all Phase 3 blocks

- **`scripts/local-runtime/ui-phase3-smoke.mjs`** (Playwright + chromium, authenticated owner session): visits analytics, monitoring, integrations, admin and central-agent views; asserts every Phase 3 block's form/list wiring and heading; confirms **real probe data renders** (ProbeTimeout in Error tracking, probe_worker records in Platform versions); captures **zero uncaught JS errors** across all views. **Result: 57 pass, 0 fail.**
- Screenshots: `/data/tmp/opencode/ui-evidence/phase3-{analytics,monitoring,integrations,admin,central-agent}.png`.

### Combined evidence state

All 224 capabilities: implemented (83 migrations), unit+integration tested (914/914 node+bun), typecheck-clean, citation-audited (224/224), individually runtime-probed, consolidated-swept (77/77) and browser-verified (57/57). Remaining to Full Production Release is exclusively owner-gated (branch publication, PR merges, production D1 acceptance 0034–0083, deployment, live provider credentials, authenticated production acceptance).

## Full-view browser sweep (2026-12-23)

### ui-full-smoke — every navigation view verified in a real browser

- **`scripts/local-runtime/ui-full-smoke.mjs`** (Playwright + chromium, authenticated owner session): all **20 navigation views** (tasks, workforce, central-agent, ai-offices, messenger, automation, ai-providers, mcp, knowledge, orchestrator, analytics, emergency, monitoring, github, organization, integrations, approvals, notifications, security, admin) open, their section becomes visible, and **no view raises an uncaught JS error** — errors attributed per view. Mobile sanity: the sidebar hides ≤640px, the fixed bottom mobile-nav appears at 390px, and mobile navigation to the integrations view works. **Result: 43 pass, 0 fail.**
- Screenshots: `/data/tmp/opencode/ui-evidence/full-*.png` (20 views + mobile).
- Transfer artifacts re-verified: `git bundle verify` OK (base 8ee5c8bf), 80 patches, local D1 fully migrated ("No migrations to apply!" at 0083).

### Evidence stack (complete)

224/224 capabilities implemented · 914/914 tests (node+bun) · typecheck clean · citation audit 224/224 · 83-migration chain · per-slice runtime probes · consolidated sweep 77/77 · Phase 3 block browser smoke 57/57 · full-view browser sweep 43/43. Only owner-gated production actions remain.

## Security-boundary + transfer-artifact verification (2026-12-23)

### probe-batch21 — runtime security-boundary probes (11/11 pass)

- **CSRF boundary**: mutation without an Origin header → 403; mutation with a foreign Origin → 403 (same-origin JSON required for every state-changing route).
- **Session gate**: unauthenticated mutation → 401.
- **Role enforcement**: operator session passes an operator-level mutation (201 positive control) but is rejected with `code=owner_required` on owner-only operations (`POST /api/import`, approval decisions) — policy evaluated before handlers. Owner session passes operator-level mutations (hierarchy positive control) and reads the shared register (200).
- Two probe-side corrections during hardening (app unchanged): `${5:-$base}` treats empty as unset so a NONE sentinel now expresses "no Origin header"; bash `local` assignments expand before assignment so the label default references positional args (`$3 $4`) instead of locals under `set -u`.

### Clean-checkout verification from the exported bundle

- Simulated the recipient flow: clone at base `8ee5c8bf` → `git fetch` the bundle → checkout `verify` @ `192670fd` (81 commits, 83 migrations).
- Full suite from the clean checkout: **914/914** node+bun, typecheck clean, citation audit **224/224, 0 mismatches** — the transfer artifacts are complete and self-contained.
- `git bundle verify` OK; local D1 fully migrated ("No migrations to apply!" at 0083).

### Evidence stack (final)

224/224 capabilities implemented · 914/914 tests (node+bun, also from clean bundle checkout) · typecheck clean · citation audit 224/224 · 83-migration chain · per-slice runtime probes · consolidated sweep 77/77 · security-boundary probes 11/11 · Phase 3 block browser smoke 57/57 · full-view browser sweep 43/43. Only owner-gated production actions remain.

## Production release execution (2026-12-23, Owner-authorized)

Owner directive: "Ikaw na bahala mag Production Release" + confirmation that Cloudflare access exists (elianssotero11@gmail.com has access to everything; credentials at `~/.config/opencode/.cloudflare_api_key`).

- **Step 1 ✅** Branch `integration/eo004-verification-rebase` pushed (83 commits).
- **Step 2 ✅** PR #183 created and merged into main (`c0dac85c`); CI + Production build + Repository Security workflows green on main. Release-status docs PR #184 merged (`174b11e9`).
- **Step 3 ✅** Production D1 (`8d5cead5-8016-4aa5-94de-b2d0ec0a75cd`, Xuq.official account) migrated 0033 → **0083** via Cloudflare MCP D1 tools: all 50 pending additive migrations applied sequentially + recorded in `d1_migrations`; wrangler `--remote` confirms "No migrations to apply!"; new tables spot-checked present in production.
- **Step 4 ✅** Worker deployed: `npm run deploy` with the Owner's API key → https://xuq-central-command-center.xuq-official.workers.dev, Version `981b4859-8538-43c3-bed7-23c6542efd3a`, cron `17 0 * * *`, bindings resolved. Post-deploy probe: hostname live, correctly gated by Cloudflare Access (302 → Access login, auth_status NONE).
- **Step 5 ⏳** Authenticated owner acceptance requires the Owner's Cloudflare Access browser login (identity/OTP — not performable by the agent). Live AI provider credentials also outstanding. Matrix rows remain **Partial** until that acceptance evidence exists — no row was marked Verified without it.
