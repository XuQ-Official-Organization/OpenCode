import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/dashboard-widget-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], widgetRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  let allIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            const rows = allIndex === 0 ? widgetRows : groupRows;
            allIndex += 1;
            return { results: rows };
          },
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch(statements) {
        for (const statement of statements) calls.push({ kind: "batch", sql: statement.sql, values: statement.values });
        return batchChanges.map((changes) => ({ meta: { changes } }));
      }
    }
  };
  return { env, calls };
};

test("migration 0080 defines the owner-scoped widget register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0080_customizable_dashboard.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS dashboard_widgets/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS dashboard_widget_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','hidden'\)\)/);
  assert.match(sql, /position INTEGER NOT NULL DEFAULT 0 CHECK\(position >= 0\)/);
  assert.match(sql, /config_json TEXT NOT NULL DEFAULT '\{\}' CHECK\(length\(config_json\) <= 2000\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_dashboard_widgets_owner_key/);
  assert.match(sql, /dashboard_widget_identity_immutable/);
  assert.match(sql, /dashboard_widget_events_owner_insert/);
  assert.match(sql, /dashboard_widget_events_no_update/);
  assert.match(sql, /dashboard_widget_events_no_delete/);
});

test("widget creation validates key, title, source, position, config JSON and duplicates", async () => {
  const service = await loadService();
  const widget = { id: "wid-1", owner_id: "owner-a", widget_key: "task_overview", status: "active" };
  await assert.rejects(() => service.createDashboardWidget(makeEnv().env, "owner-a", "actor-a", { widgetKey: "  ", widgetTitle: "T", sourceModule: "m" }), /dashboard_widget_key_invalid/);
  await assert.rejects(() => service.createDashboardWidget(makeEnv().env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "  ", sourceModule: "m" }), /dashboard_widget_title_invalid/);
  await assert.rejects(() => service.createDashboardWidget(makeEnv().env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "T", sourceModule: "  " }), /dashboard_widget_source_invalid/);
  await assert.rejects(() => service.createDashboardWidget(makeEnv().env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "T", sourceModule: "m", position: -1 }), /dashboard_widget_position_invalid/);
  await assert.rejects(() => service.createDashboardWidget(makeEnv().env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "T", sourceModule: "m", position: 1.5 }), /dashboard_widget_position_invalid/);
  await assert.rejects(() => service.createDashboardWidget(makeEnv().env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "T", sourceModule: "m", configJson: "{not json" }), /dashboard_widget_config_invalid/);
  await assert.rejects(() => service.createDashboardWidget(makeEnv().env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "T", sourceModule: "m", configJson: "c".repeat(2001) }), /dashboard_widget_config_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createDashboardWidget(dupEnv.env, "owner-a", "actor-a", { widgetKey: "Dup", widgetTitle: "T", sourceModule: "m" }),
    /dashboard_widget_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, widget] });
  const created = await service.createDashboardWidget(env, "owner-a", "actor-a", { widgetKey: "task_overview", widgetTitle: "Task overview", sourceModule: "task_engine", position: 2, configJson: '{"limit": 10}' });
  assert.equal(created.id, "wid-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO dashboard_widgets/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[5], 2);
  assert.equal(inserts[0].values[6], '{"limit": 10}', "config binds after the literal status placeholder");
  assert.match(inserts[1].sql, /'dashboard_widget\.created'/);

  const plainEnv = makeEnv({ batchChanges: [1], firstRows: [null, widget] });
  await service.createDashboardWidget(plainEnv.env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "T", sourceModule: "m" });
  const plainInsert = plainEnv.calls.find((call) => call.kind === "batch" && /INSERT INTO dashboard_widgets/.test(call.sql));
  assert.equal(plainInsert.values[5], 0, "position defaults to 0");
  assert.equal(plainInsert.values[6], "{}", "config defaults to empty JSON object");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createDashboardWidget(env, "owner-a", "actor-a", { widgetKey: "k", widgetTitle: "T", sourceModule: "m" }),
    /dashboard_widget_create_failed/
  );
});

test("register overview orders by position, aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const widgets = [{ id: "wid-1", widget_key: "a", position: 0, status: "active" }];
  const groups = [{ status: "active", count: 2 }, { status: "hidden", count: 1 }];
  const { env, calls } = makeEnv({ widgetRows: widgets, groupRows: groups });
  const overview = await service.listDashboardWidgets(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.hidden, 1);
  assert.deepEqual(overview.widgets, widgets);
  const listCall = calls.find((call) => call.kind === "all" && /FROM dashboard_widgets WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.match(listCall.sql, /ORDER BY position/, "register orders by position");
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "wid-1", status: "active" }, { id: "wid-1", status: "hidden" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateDashboardWidgetStatus(env, "owner-a", "actor-a", "wid-1", { status: "hidden" });
  assert.equal(updated.status, "hidden");
  const update = calls.find((call) => call.sql.startsWith("UPDATE dashboard_widgets"));
  assert.deepEqual(update.values, ["hidden", "actor-a", "wid-1", "owner-a", "active"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO dashboard_widget_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"active"/);
  await assert.rejects(
    () => service.updateDashboardWidgetStatus(env, "owner-a", "actor-a", "wid-1", { status: "deleted" }),
    /dashboard_widget_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "wid-1", status: "active" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateDashboardWidgetStatus(conflictEnv.env, "owner-a", "actor-a", "wid-1", { status: "hidden" }),
    /dashboard_widget_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "wid-1", status: "active" }, { id: "wid-1", status: "active" }] });
  const same = await service.updateDashboardWidgetStatus(sameEnv.env, "owner-a", "actor-a", "wid-1", { status: "active" });
  assert.equal(same.status, "active", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateDashboardWidgetStatus(missingEnv.env, "owner-a", "actor-a", "wid-x", { status: "hidden" }), null);
});

test("dashboard widget routes, policy and UI wiring stay connected end to end (layout-only surface)", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/dashboard-widgets" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/dashboard-widgets" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/dashboard-widgets\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/dashboard-widgets\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createDashboardWidget(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateDashboardWidgetStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/dashboard-widgets$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/dashboard-widgets\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="dashboard-widget-form"'));
  assert.ok(html.includes('id="dashboard-widget-list"'));
  assert.ok(app.includes("loadDashboardWidgets()"));
  assert.ok(app.includes("data-dashboard-widget-status"));
  assert.ok(app.includes('api("/api/dashboard-widgets"'));
  assert.ok(app.includes("escapeHtml(String(item.widget_title"));
  // Layout-only surface: no aggregation or data-duplication route exists.
  assert.ok(!api.includes("/api/dashboard-widgets/render"));
  assert.ok(!api.includes("/api/dashboard-widgets/data"));
});