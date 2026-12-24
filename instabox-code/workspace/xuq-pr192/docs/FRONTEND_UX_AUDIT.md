# Frontend UX audit — XûQ Central Command Center

**Audit baseline:** `main` at `414dbb996b936dd4054bc067f19345651bc24f56`  
**Implementation branch:** `frontend/analytics-dashboard-experience-2026-12-07`  
**Scope:** Command Center only. aûXQént AI Office remains a separate peer application.

## Existing experience

- A responsive single-page application shell already exists in `public/index.html`, `public/styles.css`, and `public/app.js`.
- Navigation includes portfolio, organization, integrations, operations, analytics, monitoring, approvals, administration and security.
- Existing search and command palette support are present.
- Existing dark/light theme toggle and persisted owner preference support are present.
- Analytics already aggregates owner-scoped operational metrics from Task Engine, AI Workforce, Knowledge, Orchestrator and provider inventory.
- Existing analytics includes KPI summaries, category meters, project performance, ecosystem impact and immutable snapshots.

## Improvements in this branch

1. Added a dedicated analytics chart workspace after the existing KPI summary and a compact chart row to the primary command-home dashboard.
2. Added a horizontal SVG bar chart for task counts by status.
3. Added an SVG donut chart for the proportional task-status mix, including a readable legend and total.
4. Added a historical multi-line SVG trend chart for total tasks, open tasks and seven-day activity, plus a grouped project-workload bar chart comparing open, completed and cancelled tasks, and a 100% stacked provider-connection status chart.
5. The trend chart uses only saved snapshots, with a 7/30/90-day range selector and a clear insufficient-data state when fewer than two points exist.
6. Charts include SVG titles/descriptions and textual labels rather than relying on color alone.
7. Chart cards use the existing design tokens, border language and accent palette; no charting dependency was introduced.
8. Mobile CSS collapses the chart grid and preserves a scrollable trend viewport on narrow screens.
9. The primary command-home dashboard now displays the same owner-scoped bar, donut and historical line charts without requiring a separate Analytics navigation step.
10. Added focused chart-rendering and command-home integration tests; PR #91 passed all 458 automated tests, browser JavaScript syntax validation, Worker dry-run build, dependency audit and secret scanning.

## Interaction and trust requirements

- Chart values come from authenticated owner-scoped APIs; no synthetic values are inserted.
- The historical chart must not imply continuous telemetry: it explicitly identifies snapshot history as its source.
- Empty task data and insufficient snapshot history have distinct messages.
- Analytics API failures remain visible through the existing live status notice.
- Existing capture/refresh controls remain connected to the existing APIs.

## Remaining UX work

- Audit every visible button, link, form, dialog and command across every module.
- Verify the existing dark/light theme on every module and ensure status meaning is not color-only.
- Validate mobile drawer, dialogs, tables, charts and global search on physical Android viewport sizes.
- Complete keyboard-only and screen-reader checks.
- Verify authenticated runtime behavior; source presence and automated tests alone are not acceptance evidence.
- Continue module-by-module improvements only where backed by existing API contracts. Record missing backend support instead of simulating functionality.

## Chart roadmap

Operational dashboards should prioritize:
- Bar/column for current category comparisons.
- Donut for small part-to-whole distributions.
- Line/multi-line and area for timestamped trend series.
- Stacked bars/areas only when categories form valid additive totals.
- Heatmaps only when a meaningful two-dimensional matrix exists.
- Funnel, waterfall, Sankey and Gantt only when the backend exposes stage, additive change, flow or schedule semantics respectively.

Financial, statistical-distribution and geographic charts are not appropriate for current records unless the backend later provides those data types. They must not be added as decorative placeholders.
