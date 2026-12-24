# Frontend component inventory

**Baseline commit:** `414dbb996b936dd4054bc067f19345651bc24f56`  
**Implementation branch:** `frontend/analytics-dashboard-experience-2026-12-07`

The application is currently a vanilla browser application. This inventory records existing reusable structures and the analytics components added in this branch. It does not imply runtime verification.

| Component / area | Source | Responsibility | Data / interaction |
|---|---|---|---|
| Application shell | `public/index.html`, `public/styles.css` | Sidebar, topbar, content surface, responsive layout | Navigation and global controls |
| Navigation controller | `public/app.js` | Module navigation and active view | Existing module state and route/view mapping |
| Global search / command palette | `public/app.js` | Search and safe command execution | Existing search APIs and navigation commands |
| Theme control | `public/index.html`, `public/app.js`, `public/styles.css` | Dark/light preference | Local preference plus owner preference loading |
| Analytics KPI summary | `#analytics-summary` | Core operational totals | `GET /api/analytics/overview` |
| Analytics status bar chart | `#analytics-status-bar`, `#command-analytics-status-bar` | Task counts by status on Analytics and command home | `analytics.tasksByStatus` |
| Analytics status donut | `#analytics-status-donut`, `#command-analytics-status-donut` | Task-status composition on Analytics and command home | `analytics.tasksByStatus` |
| Analytics history line chart | `#analytics-history-line`, `#command-analytics-history-line`, `#analytics-trend-range` | Tasks, open tasks and 7-day activity over captured snapshots; selectable 7/30/90-day window | `GET /api/analytics/snapshots` |
| Project workload grouped bar chart | `#analytics-project-grouped-bar` | Open, completed and cancelled task counts across the six busiest projects | `GET /api/analytics/projects` |
| Provider connection 100% stacked bar | `#analytics-provider-stacked-bar` | Connected versus other connection states by provider | `analytics.connectionsByProvider` from `GET /api/analytics/overview` |
| Analytics breakdown meters | `#analytics-breakdowns` | Existing cross-domain category counts | Analytics overview arrays |
| Project analytics list | `#project-analytics` | Project task workload and completion | `GET /api/analytics/projects` |
| Ecosystem impact panel | `#impact-project-results` | Read-only dependency impact analysis | Existing project dependency API |
| Snapshot history | `#analytics-history` | Immutable point-in-time reports | `GET /api/analytics/snapshots` |
| Notice/status regions | Shared `role=status` areas | Loading, success and error feedback | Existing module-specific requests |

## Chart implementation notes

- Charts use native inline SVG generated from validated numeric values.
- No charting package or runtime dependency was added.
- The donut uses SVG stroke segments and a textual legend.
- The line chart orders saved snapshots chronologically and shows three existing metrics.
- Every chart has a title and description; labels and legends provide non-color context.
- SVG content is generated from fixed markup and escaped labels. Numeric geometry is derived from numeric values.

## Known follow-up inventory

- Extract shared chart primitives only if additional chart families are implemented and reuse is justified.
- Added `tests/analytics-charts.test.mjs` covering zero-task, zero-count categories, one-snapshot, multi-snapshot, chronological trend, escaped-label and command-home target states; PR #91 CI passed (458/458 tests).
- Complete visual checks for dark and light themes.
- Complete accessibility review with keyboard and assistive technology.
