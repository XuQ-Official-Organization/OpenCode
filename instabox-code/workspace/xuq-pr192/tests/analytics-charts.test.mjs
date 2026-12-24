import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const start = app.indexOf("const analyticsChartPalette = [");
const end = app.indexOf("\nconst renderAnalyticsSnapshots", start);
assert.ok(start >= 0 && end > start, "analytics chart renderer exists");
const source = app.slice(start, end) + "\nglobalThis.renderAnalyticsCharts = renderAnalyticsCharts; globalThis.renderProjectAnalyticsChart = renderProjectAnalyticsChart; globalThis.renderProviderConnectionStackedChart = renderProviderConnectionStackedChart;";
const elements = Object.fromEntries([
  "#analytics-status-bar",
  "#analytics-status-donut",
  "#analytics-history-line",
  "#command-analytics-status-bar",
  "#command-analytics-status-donut",
  "#command-analytics-history-line",
  "#analytics-project-grouped-bar",
  "#analytics-trend-range",
  "#analytics-provider-stacked-bar"
].map((selector) => [selector, { innerHTML: "", value: "90" }]));
const context = {
  $: (selector) => elements[selector] || null,
  escapeHtml: (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]),
  Date, Math, Number, String
};
vm.runInNewContext(source, context);
const render = context.renderAnalyticsCharts;

test("analytics charts render owner-scoped task status counts as a horizontal bar chart and donut", () => {
  render({ tasksByStatus: [
    { status: "in_progress", count: 3 },
    { status: "completed", count: 5 },
    { status: "blocked", count: 2 }
  ] }, []);
  assert.match(elements["#analytics-status-bar"].innerHTML, /<svg/);
  assert.match(elements["#analytics-status-bar"].innerHTML, /Tasks by status/);
  assert.match(elements["#analytics-status-bar"].innerHTML, /in progress/);
  assert.match(elements["#analytics-status-bar"].innerHTML, />5</);
  assert.match(elements["#analytics-status-donut"].innerHTML, /Task status mix/);
  assert.match(elements["#analytics-status-donut"].innerHTML, /TASKS/);
  assert.match(elements["#analytics-status-donut"].innerHTML, /completed/);
});

test("analytics charts render an explicit empty state for a zero-task workspace", () => {
  render({ tasksByStatus: [] }, []);
  assert.match(elements["#analytics-status-bar"].innerHTML, /No task status records/);
  assert.match(elements["#analytics-status-donut"].innerHTML, /No task records/);
});

test("zero-count categories retain a true zero-width bar", () => {
  render({ tasksByStatus: [
    { status: "active", count: 4 },
    { status: "blocked", count: 0 }
  ] }, []);
  assert.match(elements["#analytics-status-bar"].innerHTML, /width="0\.00"/);
});

test("analytics line chart requires at least two persisted snapshots", () => {
  render({ tasksByStatus: [] }, [{
    captured_at: "2026-12-07 10:00:00",
    metrics: { totals: { tasks: 4, openTasks: 2, activityEvents7d: 6 } }
  }]);
  assert.match(elements["#analytics-history-line"].innerHTML, /Not enough snapshots in this range/);
});

test("analytics line chart plots task, open-task and activity series chronologically", () => {
  render({ tasksByStatus: [] }, [
    { captured_at: "2026-12-07 12:00:00", metrics: { totals: { tasks: 8, openTasks: 3, activityEvents7d: 9 } } },
    { captured_at: "2026-12-07 09:00:00", metrics: { totals: { tasks: 5, openTasks: 4, activityEvents7d: 6 } } }
  ]);
  const chart = elements["#analytics-history-line"].innerHTML;
  assert.match(chart, /<polyline/);
  assert.match(chart, /Total tasks/);
  assert.match(chart, /Open tasks/);
  assert.match(chart, /Activity · 7 days/);
  assert.match(chart, /Workspace historical trends/);
});

test("chart labels are escaped before insertion into SVG text", () => {
  render({ tasksByStatus: [{ status: "<script>alert(1)</script>", count: 1 }] }, []);
  assert.match(elements["#analytics-status-bar"].innerHTML, /&lt;script&gt;/);
  assert.doesNotMatch(elements["#analytics-status-bar"].innerHTML, /<script>/);
});

test("command home can render the same charts into its own dashboard targets", () => {
  render({ tasksByStatus: [{ status: "ready", count: 7 }, { status: "blocked", count: 1 }] }, [
    { captured_at: "2026-12-06 10:00:00", metrics: { totals: { tasks: 6, openTasks: 3, activityEvents7d: 4 } } },
    { captured_at: "2026-12-07 10:00:00", metrics: { totals: { tasks: 8, openTasks: 4, activityEvents7d: 9 } } }
  ], {
    bar: "#command-analytics-status-bar",
    donut: "#command-analytics-status-donut",
    trend: "#command-analytics-history-line"
  });
  assert.match(elements["#command-analytics-status-bar"].innerHTML, /Tasks by status/);
  assert.match(elements["#command-analytics-status-donut"].innerHTML, /Task status mix/);
  assert.match(elements["#command-analytics-history-line"].innerHTML, /Workspace historical trends/);
});

test("project analytics renders a grouped bar comparison for open, completed and cancelled work", () => {
  context.renderProjectAnalyticsChart([
    { project_name: "Website", total_tasks: 12, open_tasks: 5, completed_tasks: 6, cancelled_tasks: 1 },
    { project_name: "Operations", total_tasks: 8, open_tasks: 3, completed_tasks: 4, cancelled_tasks: 1 }
  ]);
  const chart = elements["#analytics-project-grouped-bar"].innerHTML;
  assert.match(chart, /Project workload mix/);
  assert.match(chart, /Website/);
  assert.match(chart, /Operations/);
  assert.match(chart, /Open/);
  assert.match(chart, /Completed/);
  assert.match(chart, /Cancelled/);
  assert.match(chart, /<rect/);
});

test("project analytics grouped bar shows a real empty state when no projects exist", () => {
  context.renderProjectAnalyticsChart([]);
  assert.match(elements["#analytics-project-grouped-bar"].innerHTML, /No project task records/);
});

test("Analytics page exposes the grouped project chart and connects its existing project API data", () => {
  assert.match(html, /id="analytics-project-grouped-bar"/);
  assert.ok(app.includes("renderProjectAnalyticsChart(projects);"));
  assert.ok(app.includes('api("/api/analytics/projects")'));
});

test("chart legends remain accessible outside image semantics while SVGs expose titles and descriptions", () => {
  assert.doesNotMatch(html, /id="analytics-status-donut"[^>]*role="img"/);
  assert.doesNotMatch(html, /id="analytics-history-line"[^>]*role="img"/);
  assert.ok(app.includes('role="img" aria-labelledby="task-status-donut-title task-status-donut-desc"'));
  assert.ok(app.includes('role="img" aria-labelledby="workspace-trend-title workspace-trend-desc"'));
  assert.ok(app.includes('class="chart-legend"'));
});

test("historical trend range filters persisted snapshots without fabricating missing points", () => {
  const now = Date.now();
  const older = new Date(now - 45 * 24 * 60 * 60 * 1000).toISOString();
  const recent = new Date(now - 1 * 24 * 60 * 60 * 1000).toISOString();
  const snapshots = [
    { captured_at: older, metrics: { totals: { tasks: 4, openTasks: 2, activityEvents7d: 5 } } },
    { captured_at: recent, metrics: { totals: { tasks: 6, openTasks: 3, activityEvents7d: 8 } } }
  ];
  elements["#analytics-trend-range"].value = "7";
  render({ tasksByStatus: [] }, snapshots, { trend: "#analytics-history-line", range: "#analytics-trend-range" });
  assert.match(elements["#analytics-history-line"].innerHTML, /Not enough snapshots in this range/);
  elements["#analytics-trend-range"].value = "90";
  render({ tasksByStatus: [] }, snapshots, { trend: "#analytics-history-line", range: "#analytics-trend-range" });
  assert.match(elements["#analytics-history-line"].innerHTML, /<polyline/);
});

test("provider connection chart renders a 100 percent stacked comparison from provider status counts", () => {
  context.renderProviderConnectionStackedChart({ connectionsByProvider: [
    { provider_key: "github", status: "connected", count: 3 },
    { provider_key: "github", status: "disconnected", count: 1 },
    { provider_key: "cloudflare", status: "connected", count: 2 },
    { provider_key: "cloudflare", status: "needs_reauth", count: 2 }
  ] });
  const chart = elements["#analytics-provider-stacked-bar"].innerHTML;
  assert.match(chart, /Provider connection mix/);
  assert.match(chart, /github/);
  assert.match(chart, /cloudflare/);
  assert.match(chart, /Connected/);
  assert.match(chart, /Other states/);
  assert.match(chart, /width="210\.00"/);
});

test("provider connection chart shows an honest empty state when there are no provider records", () => {
  context.renderProviderConnectionStackedChart({ connectionsByProvider: [] });
  assert.match(elements["#analytics-provider-stacked-bar"].innerHTML, /No provider connection records/);
});


test("command home HTML exposes the three operational chart mount points", async () => {
  for (const id of [
    "command-analytics-status-bar",
    "command-analytics-status-donut",
    "command-analytics-history-line"
  ]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /aria-label="Operational dashboard charts"/);
});

test("Analytics page exposes every chart mount point and the responsive chart layout", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  for (const id of [
    "analytics-status-bar",
    "analytics-status-donut",
    "analytics-history-line",
    "analytics-project-grouped-bar",
    "analytics-provider-stacked-bar",
    "analytics-trend-range"
  ]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(css, /\.analytics-chart-grid/);
  assert.match(css, /\.analytics-chart-card/);
  assert.match(css, /@media\(max-width:700px\).*analytics-chart-grid/s);
});
