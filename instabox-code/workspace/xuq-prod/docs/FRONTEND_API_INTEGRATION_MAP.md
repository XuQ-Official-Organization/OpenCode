# Frontend API integration map

**Product:** XûQ Central Command Center  
**Base branch:** `main` at `414dbb996b936dd4054bc067f19345651bc24f56`  
**Implementation branch:** `frontend/analytics-dashboard-experience-2026-12-07`

## Analytics read model

| UI | Method / endpoint | Response fields consumed | Persistence / authority | Notes |
|---|---|---|---|---|
| Command-home charts | GET `/api/analytics/overview` and GET `/api/analytics/snapshots` | `analytics.tasksByStatus`, `snapshots[].metrics.totals` | Same owner-scoped D1 aggregates and immutable snapshot records | Loaded with `Promise.allSettled`; chart-specific unavailable state on source failure |
| Analytics KPI summary | GET `/api/analytics/overview` | `analytics.totals` | Aggregated from owner-scoped D1 records | Includes tasks, open/overdue tasks, agents, knowledge documents, orchestration plans, runs, provider connections, resources and 7-day activity |
| Task status bar | GET `/api/analytics/overview` | `analytics.tasksByStatus[]` | `tasks` table grouped by status | Current counts, not a time series |
| Task status donut | GET `/api/analytics/overview` | `analytics.tasksByStatus[]` | Same owner-scoped grouped result | Part-to-whole view of current tasks |
| Historical trend line | GET `/api/analytics/snapshots` | `snapshots[].captured_at`, `snapshots[].metrics.totals` | `analytics_snapshots`, maximum 90 snapshots | Client-side 7/30/90-day filter; only captured points, no interpolation or fabricated values |
| Snapshot capture | POST `/api/analytics/snapshots` | `snapshot` | Inserts immutable owner-scoped metrics JSON | Existing button; explicit owner action |
| Provider connection 100% stacked chart | GET `/api/analytics/overview` | `connectionsByProvider[]` grouped by provider and status | Existing owner-scoped provider connection records | Connected versus all other states shown as a 100% composition; no mutation |
| Project performance list and grouped bar chart | GET `/api/analytics/projects` | `projects[]` including total, open, completed, cancelled, blocked and overdue task counts | Owner-scoped project/task aggregate | Grouped bar compares disjoint open/completed/cancelled counts for up to six highest-workload projects |
| Project performance | GET `/api/analytics/projects` | `projects[]` | Owner-scoped project/task aggregate | Completion, blocked, overdue, open, cancelled and latest activity |
| Project selector | GET `/api/projects` | `projects[].id`, `projects[].name` | Existing owner-scoped project API | Used by read-only ecosystem impact workflow |

## Authentication and authorization

- Browser requests use the existing `api()` helper.
- The Worker validates Cloudflare Access authentication for protected API routes.
- The analytics service queries use the authenticated owner ID supplied by the Worker; browser-supplied owner IDs are not used as the analytics principal.
- Frontend charts must not bypass the existing API helper or call D1 directly.
- API failure must remain visible and must not be rendered as an empty successful dataset.

## Data limitations and chart semantics

- Current analytics overview contains category counts, not timestamped raw events.
- Historical line chart is therefore based on persisted snapshots only.
- Current API does not provide OHLC, geographic, continuous distribution, correlation, stage-conversion, weighted-flow, or schedule series.
- Do not implement candlestick, map, histogram, scatter, Sankey, funnel or Gantt visuals until the corresponding authorized backend contract exists.
- Additional analytics endpoints or schema changes require separate review and must not be silently introduced from the frontend.
