# API route authorization inventory — static baseline 2026-12-08

> **Audit correction (2026-12-08, current main SHA `99bc48d5bedf9c1fe8d43da5536582a0e8b03693`):** A fresh static extraction from `src/api.ts` found **60 unique literal path equality checks and 62 regex matcher occurrences**. The 56/60 counts below belong to an earlier source snapshot and are superseded. This updated count is still a discovery inventory only; it is not a method-level route-to-service-to-SQL authorization sign-off. The current identity model also accepts GitHub Organization Owner OAuth and Cloudflare Access sessions; see [Deep Source and Identity Audit](DEEP_SOURCE_AND_IDENTITY_AUDIT_2026-12-08.md).


**Repository source inspected:** `src/api.ts` on `main` as read during this audit.  
**Method:** static extraction of literal `path === "..."` checks and regex route matchers.  
**Purpose:** establish a route-pattern inventory for the route-to-service-to-query security review.

> This is a route discovery baseline, not an authorization sign-off. It does not prove every method, branch, nested identifier, SQL query, export/import path, or tenant boundary is safe. Dynamic path construction and route dispatch changes can invalidate these counts; regenerate after source changes.

## Static counts

- **56** unique literal path equality checks.
- **60** unique regular-expression path matchers.
- Some matchers overlap or represent alternate forms of the same resource family. These are not 115 distinct user journeys.
- The API entry point applies Worker-level Cloudflare Access authentication before dispatch; `OPTIONS` is handled as preflight. State-changing methods pass through same-origin JSON, bounded-body, and rate-limit guards in `handleApi`. These global controls do not replace per-route resource authorization.

## Literal path checks

- `/api/admin/notifications`
- `/api/admin/preferences`
- `/api/admin/profile`
- `/api/agent-assignments`
- `/api/agent-events`
- `/api/agent-performance`
- `/api/agents`
- `/api/ai-model-profiles`
- `/api/ai-office-handoffs`
- `/api/ai-offices`
- `/api/ai-provider-connections`
- `/api/ai-providers`
- `/api/ai-routing-profiles`
- `/api/analytics/overview`
- `/api/analytics/projects`
- `/api/analytics/snapshots`
- `/api/approval-events`
- `/api/approvals`
- `/api/audit-events`
- `/api/audit-events/export`
- `/api/automations`
- `/api/central-agent/intakes`
- `/api/central-agent/overview`
- `/api/conversations`
- `/api/export`
- `/api/github/installations/callback`
- `/api/github/installations/start`
- `/api/github/pull-requests`
- `/api/github/repository-insights`
- `/api/health`
- `/api/import`
- `/api/import/preview`
- `/api/import/restore`
- `/api/import/restore/status`
- `/api/knowledge`
- `/api/knowledge/freshness`
- `/api/knowledge/index/backfill`
- `/api/knowledge/index/status`
- `/api/knowledge/index/verify`
- `/api/mcp`
- `/api/monitoring/evaluate`
- `/api/monitoring/incidents`
- `/api/monitoring/overview`
- `/api/operations`
- `/api/orchestration-plans`
- `/api/organization-invitations/accept`
- `/api/organization/bootstrap`
- `/api/projects`
- `/api/provider-connections`
- `/api/provider-connections/verify`
- `/api/provider-sync-state`
- `/api/providers`
- `/api/resources`
- `/api/shortcuts`
- `/api/task-templates`
- `/api/tasks`

## Dynamic route matchers

- `/^\/api\/agent-assignments\/([\w-]+)$/`
- `/^\/api\/agents\/([\w-]+)$/`
- `/^\/api\/ai-office-handoffs\/([\w-]+)$/`
- `/^\/api\/ai-office-memberships\/([\w-]+)$/`
- `/^\/api\/ai-offices\/([\w-]+)$/`
- `/^\/api\/ai-offices\/([\w-]+)\/events$/`
- `/^\/api\/ai-offices\/([\w-]+)\/members$/`
- `/^\/api\/ai-offices\/([\w-]+)\/resources$/`
- `/^\/api\/ai-provider-connections\/([\w-]+)\/credential$/`
- `/^\/api\/ai-routing-profiles\/([\w-]+)\/preview$/`
- `/^\/api\/approvals\/([\w-]+)\/decision$/`
- `/^\/api\/automation-runs\/([\w-]+)\/cancel$/`
- `/^\/api\/automation-runs\/([\w-]+)\/steps$/`
- `/^\/api\/automations\/([\w-]+)$/`
- `/^\/api\/automations\/([\w-]+)\/events$/`
- `/^\/api\/automations\/([\w-]+)\/runs$/`
- `/^\/api\/automations\/([\w-]+)\/triggers$/`
- `/^\/api\/automations\/([\w-]+)\/versions$/`
- `/^\/api\/conversations\/([\w-]+)$/`
- `/^\/api\/conversations\/([\w-]+)\/events$/`
- `/^\/api\/conversations\/([\w-]+)\/messages$/`
- `/^\/api\/conversations\/([\w-]+)\/read$/`
- `/^\/api\/knowledge\/([\w-]+)$/`
- `/^\/api\/knowledge\/([\w-]+)\/events$/`
- `/^\/api\/knowledge\/([\w-]+)\/versions$/`
- `/^\/api\/mcp(?:-servers|\/servers`
- `/^\/api\/mcp-servers\/([\w-]+)\/credential$/`
- `/^\/api\/mcp-servers\/([\w-]+)\/tools$/`
- `/^\/api\/mcp\/servers\/([\w-]+)\/credential$/`
- `/^\/api\/mcp\/servers\/([\w-]+)\/tools$/`
- `/^\/api\/mcp\/servers\/([\w-]+)\/trust$/`
- `/^\/api\/mcp\/tools\/([\w-]+)\/preview$/`
- `/^\/api\/monitoring\/incidents\/([\w-]+)$/`
- `/^\/api\/monitoring\/incidents\/([\w-]+)\/events$/`
- `/^\/api\/orchestration-plans\/([\w-]+)$/`
- `/^\/api\/orchestration-plans\/([\w-]+)\/events$/`
- `/^\/api\/orchestration-plans\/([\w-]+)\/simulation$/`
- `/^\/api\/organizations\/([^/]{16,80})\/invitations$/`
- `/^\/api\/organizations\/([^/]{16,80})\/invitations\/([^/]{1,80})$/`
- `/^\/api\/projects\/([\w-]+)$/`
- `/^\/api\/projects\/([\w-]+)\/dependencies$/`
- `/^\/api\/projects\/([\w-]+)\/impact$/`
- `/^\/api\/provider-connections\/([\w-]+)$/`
- `/^\/api\/provider-connections\/([\w-]+)\/check$/`
- `/^\/api\/provider-connections\/([\w-]+)\/discover$/`
- `/^\/api\/resources\/([\w-]+)\/lifecycle$/`
- `/^\/api\/resources\/([\w-]+)\/workspace$/`
- `/^\/api\/shortcuts\/([\w-]+)$/`
- `/^\/api\/task-runs\/([\w-]+)$/`
- `/^\/api\/task-runs\/([\w-]+)\/events$/`
- `/^\/api\/task-templates\/([\w-]+)$/`
- `/^\/api\/task-templates\/([\w-]+)\/tasks$/`
- `/^\/api\/tasks\/([\w-]+)$/`
- `/^\/api\/tasks\/([\w-]+)\/assignment$/`
- `/^\/api\/tasks\/([\w-]+)\/comments$/`
- `/^\/api\/tasks\/([\w-]+)\/dependencies$/`
- `/^\/api\/tasks\/([\w-]+)\/events$/`
- `/^\/api\/tasks\/([\w-]+)\/routing-preview$/`
- `/^\/api\/tasks\/([\w-]+)\/runs$/`

## Required audit columns

For every literal route and every dynamic matcher, add one row per supported HTTP method and record:

1. Route pattern and method.
2. Authentication principal source (must be the validated Worker Access identity).
3. Tenant/org membership resolver and required role.
4. Resource identifier(s) accepted from path, query, or body.
5. Service function and all downstream reads/writes.
6. SQL statements, owner/tenant predicates, join constraints, and pagination scope.
7. Cross-resource relationship checks (for example task-to-project, event-to-parent, conversation-to-message).
8. Export/import behavior and data-classification boundary.
9. Approval, idempotency, rate-limit, audit, and error behavior for mutations.
10. Positive, unauthenticated, wrong-role, foreign-tenant, nested-IDOR, replay, and failure-path tests.
11. Runtime acceptance evidence and exact tested commit.

## Audit work order

- Start with organization membership and invitation routes, then all administration and credential/provider routes.
- Continue through tasks, task runs/dependencies/comments/events, AI Offices, Messenger, Knowledge, Automation, Orchestration, MCP, Analytics, Monitoring, GitHub, projects/resources, and backup/export/import.
- Review service-layer SQL and nested joins, not just route-level checks.
- Add adversarial tests against at least two distinct tenant identities once the canonical tenant identity mapping is implemented.
- Mark a route verified only after method-level source review, database-backed tests, cross-tenant negative tests, and authenticated runtime acceptance.

## Current limitations

- The application still has an owner-subject identity baseline and a partially implemented organization tenant model. `src/db.ts` scopes projects and shortcuts by `owner_id`, and `src/index.ts` passes the Cloudflare Access `sub` into API handlers as that owner ID. Organization membership discovery/selection is not yet the shared authorization/data context for the module services. A GitHub Owner authenticating under a different subject would therefore still resolve to a different data partition until this gap is designed and tested. Do not infer shared-tenant membership from email domain or Cloudflare account access alone, and do not merge the two existing owner partitions without verified identity mapping and explicit sharing scope.
- The 25 existing selected tenant-isolation service tests are useful regression evidence but are not exhaustive route coverage.
- No production D1 migration, production/staging write, Worker setting/secret change, merge, deployment, paid AI activation, or external MCP execution was performed for this inventory.
