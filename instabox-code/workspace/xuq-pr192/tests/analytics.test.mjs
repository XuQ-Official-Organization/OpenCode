import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Analytics read model aggregates owner-scoped canonical module records only", async () => {
  const service = await readFile(new URL("../src/operations/analytics-service.ts", import.meta.url), "utf8");
  for (const table of ["tasks", "agent_profiles", "knowledge_documents", "orchestration_plans", "task_runs", "provider_connections", "resource_inventory", "task_events", "task_run_events", "agent_events", "knowledge_events", "orchestration_events", "audit_events", "ai_office_events", "conversation_events", "automation_events", "ai_provider_events", "mcp_events", "monitoring_incident_events", "admin_audit_events", "action_approval_events"]) {
    assert.ok(service.includes("FROM " + table), "missing analytics source " + table);
  }
  assert.match(service, /WHERE owner_id = \?/);
  assert.match(service, /julianday\(due_at\) < julianday\('now'\)/);
  assert.match(service, /activityEvents7d/);
  for (const event of ["aiOfficeEvents", "conversationEvents", "automationEvents", "aiProviderEvents", "mcpEvents", "monitoringIncidentEvents", "adminAuditEvents", "approvalEvents"]) {
    assert.ok(service.includes("Number(" + event + "?.count || 0)"), "missing activity total for " + event);
  }
  assert.doesNotMatch(service, /INSERT INTO|UPDATE |DELETE FROM|fetch\(/);
});

test("Analytics API and UI expose read-only cross-module metrics with refresh and search", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/analytics\/overview"/);
  assert.match(api, /getAnalyticsOverview\(env, ownerId\)/);
  assert.match(html, /data-view="analytics"/);
  assert.match(html, /id="analytics-section"/);
  assert.match(html, /id="refresh-analytics"/);
  assert.match(app, /api\("\/api\/analytics\/overview"\)/);
  assert.match(app, /filterAnalytics/);
  assert.doesNotMatch(api, /createAnalytics|updateAnalytics|deleteAnalytics/);
});

test("Analytics snapshots persist bounded owner-scoped immutable reports", async () => {
  const schema = await readFile(new URL("../migrations/0014_analytics_snapshots.sql", import.meta.url), "utf8");
  const service = await readFile(new URL("../src/operations/analytics-snapshot-service.ts", import.meta.url), "utf8");
  assert.match(schema, /CREATE TABLE IF NOT EXISTS analytics_snapshots/);
  assert.match(schema, /idx_analytics_snapshots_owner_time/);
  assert.match(schema, /analytics_snapshots_identity_immutable/);
  assert.match(schema, /analytics_snapshots_no_delete/);
  assert.match(service, /getAnalyticsOverview\(env, ownerId\)/);
  assert.match(service, /65_536/);
  assert.match(service, /WHERE owner_id = \?/);
  assert.match(service, /LIMIT 90/);
  assert.match(service, /JSON\.parse/);
});

test("Analytics snapshot APIs and UI support capture and historical trend comparison", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(api, /captureAnalyticsSnapshot\(env, ownerId\)/);
  assert.match(api, /listAnalyticsSnapshots\(env, ownerId\)/);
  assert.match(html, /id="capture-analytics-snapshot"/);
  assert.match(html, /id="analytics-history"/);
  assert.match(app, /renderAnalyticsSnapshots/);
  assert.match(app, /vs previous/);
});

test("Analytics snapshot history rejects malformed or incomplete metric payloads", async () => {
  const service = await readFile(new URL("../src/operations/analytics-snapshot-service.ts", import.meta.url), "utf8");
  assert.match(service, /function isAnalyticsOverview\(value: unknown\): value is AnalyticsOverview/);
  for (const key of ["tasks", "openTasks", "overdueTasks", "agents", "knowledgeDocuments", "orchestrationPlans", "taskRuns", "providerConnections", "discoveredResources", "activityEvents7d"]) {
    assert.ok(service.includes('"'+key+'"'), "snapshot validator must check total " + key);
  }
  for (const key of ["tasksByStatus", "tasksByPriority", "agentsByStatus", "knowledgeByStatus", "plansByStatus", "runsByStatus", "connectionsByProvider", "resourcesByProvider"]) {
    assert.ok(service.includes('"'+key+'"'), "snapshot validator must check row collection " + key);
  }
  assert.match(service, /if \(!isAnalyticsOverview\(metrics\)\) return \[\]/);
  assert.match(service, /Number\.isSafeInteger/);
});

test("Project Analytics aggregates task outcomes by owner-scoped workspace without join multiplication", async () => {
  const source = await readFile(new URL("../src/operations/analytics-service.ts", import.meta.url), "utf8");
  const ts = await import("typescript");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        return {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async all() {
            calls.push({ sql: this.sql, values: this.values });
            return { results: [
              { project_id: "project-a", project_name: "Project A", project_status: "active", total_tasks: 6, open_tasks: 2, blocked_tasks: 1, overdue_tasks: 1, completed_tasks: 3, cancelled_tasks: 1, last_task_activity: "2026-12-07 10:00:00" },
              { project_id: "project-b", project_name: "Project B", project_status: "paused", total_tasks: 0, open_tasks: 0, blocked_tasks: 0, overdue_tasks: 0, completed_tasks: 0, cancelled_tasks: 0, last_task_activity: null }
            ] };
          }
        };
      }
    }
  };
  const projects = await service.getProjectAnalytics(env, "owner-a");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].values, ["owner-a"]);
  assert.match(calls[0].sql, /LEFT JOIN tasks t ON t\.workspace_id = p\.id AND t\.owner_id = p\.owner_id/);
  assert.match(calls[0].sql, /WHERE p\.owner_id = \?/);
  assert.equal(projects[0].completion_rate, 60);
  assert.equal(projects[0].open_tasks, 2);
  assert.equal(projects[0].overdue_tasks, 1);
  assert.equal(projects[1].completion_rate, null);
});

test("Project Analytics API and responsive UI are connected to the canonical project workspace", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const appSource = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const styles = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const styleSource = await readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/analytics\/projects"/);
  assert.match(api, /getProjectAnalytics\(env, ownerId\)/);
  assert.match(html, /id="project-analytics"/);
  assert.match(app, /api\("\/api\/analytics\/projects"\)/);
  assert.match(app, /project\.completion_rate/);
  assert.match(app, /#project-analytics/);
  assert.equal(app, appSource);
  assert.ok(styles.includes(".project-analytics{"));
  assert.equal(styles, styleSource);
});


test("Scheduled analytics snapshots paginate every active organization without a fixed first-page cap", async () => {
  const service = await readFile(new URL("../src/operations/analytics-snapshot-service.ts", import.meta.url), "utf8");
  assert.match(service, /const pageSize = 100/);
  assert.match(service, /id > \?/);
  assert.match(service, /ORDER BY id LIMIT \?/);
  assert.match(service, /\.bind\(afterId, pageSize\)/);
  assert.match(service, /while \(true\)/);
  assert.match(service, /afterId = nextAfterId/);
  assert.match(service, /organizationCount \+= page\.results\.length/);
  assert.match(service, /analytics_snapshot_pagination_cursor_invalid/);
  assert.doesNotMatch(service, /ORDER BY id LIMIT 100/);
});


test("Scheduled analytics snapshots capture all active organizations across multiple pages", async () => {
  const ts = await import("typescript");
  const analyticsSource = await readFile(new URL("../src/operations/analytics-service.ts", import.meta.url), "utf8");
  const analyticsCompiled = ts.transpileModule(analyticsSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const analyticsUrl = "data:text/javascript;base64," + Buffer.from(analyticsCompiled).toString("base64");

  const snapshotSource = (await readFile(new URL("../src/operations/analytics-snapshot-service.ts", import.meta.url), "utf8"))
    .replace('from "./analytics-service";', 'from "' + analyticsUrl + '";');
  const snapshotCompiled = ts.transpileModule(snapshotSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const snapshotModule = await import("data:text/javascript;base64," + Buffer.from(snapshotCompiled).toString("base64"));

  const organizationIds = Array.from({ length: 205 }, (_, index) => "org-" + String(index + 1).padStart(3, "0"));
  const capturedOwners = [];
  const pageSizes = [];
  const scheduledTime = Date.parse("2026-12-10T00:00:00.000Z");
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          values: [],
          bind(...values) { this.values = values; return this; },
          async all() {
            if (sql.includes("FROM organizations")) {
              const page = organizationIds
                .filter((id) => id > this.values[0])
                .slice(0, this.values[1])
                .map((id) => ({ id }));
              pageSizes.push(page.length);
              return { results: page };
            }
            return { results: [] };
          },
          async first() {
            if (sql.includes("SELECT captured_at FROM analytics_snapshots")) {
              return { captured_at: new Date(scheduledTime).toISOString() };
            }
            return { count: 0 };
          },
          async run() {
            if (sql.startsWith("INSERT OR IGNORE INTO analytics_snapshots")) {
              capturedOwners.push(this.values[1]);
            }
            return { meta: { changes: 1 } };
          }
        };
        return statement;
      }
    }
  };

  const result = await snapshotModule.captureScheduledAnalyticsSnapshots(env, scheduledTime);
  assert.deepEqual(result, { organizations: 205, captured: 205, failed: 0 });
  assert.deepEqual(pageSizes, [100, 100, 5]);
  assert.deepEqual(capturedOwners, organizationIds);
});
