import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as ts from "typescript";

const root = new URL("../", import.meta.url);

test("daily analytics cron is configured and handled without activating execution modules", async () => {
  const [config, worker, service] = await Promise.all([
    readFile(new URL("wrangler.toml", root), "utf8"),
    readFile(new URL("src/index.ts", root), "utf8"),
    readFile(new URL("src/operations/analytics-snapshot-service.ts", root), "utf8")
  ]);
  assert.match(config, /\[triggers\][\s\S]*crons = \["17 0 \* \* \*"\]/);
  assert.match(worker, /async scheduled\(controller: ScheduledController, env: Env, ctx: ExecutionContext\)/);
  assert.match(worker, /captureScheduledAnalyticsSnapshots\(env, controller\.scheduledTime\)/);
  assert.match(worker, /analytics_snapshot_schedule_failed/);
  assert.match(service, /SELECT id FROM organizations WHERE status = 'active'/);
  assert.match(service, /captureAnalyticsSnapshot\(env, organization\.id, "scheduled"/);
  assert.doesNotMatch(service, /fetch\(|invokeAgent|executeAutomation|callMCP/);
});

test("scheduled analytics snapshots are workspace-scoped and idempotent by UTC date", async () => {
  let inserts = 0;
  const rows = new Map();
  const activeOrganizations = [{ id: "workspace-a" }, { id: "workspace-b" }];
  const metrics = {
    generatedAt: "2026-12-09T00:17:00.000Z",
    totals: {
      tasks: 0, openTasks: 0, overdueTasks: 0, agents: 0, knowledgeDocuments: 0,
      orchestrationPlans: 0, taskRuns: 0, providerConnections: 0, discoveredResources: 0,
      activityEvents7d: 0
    },
    tasksByStatus: [], tasksByPriority: [], agentsByStatus: [], knowledgeByStatus: [],
    plansByStatus: [], runsByStatus: [], connectionsByProvider: [], resourcesByProvider: []
  };
  const source = (await readFile(new URL("src/operations/analytics-snapshot-service.ts", root), "utf8"))
    .replace('import { getAnalyticsOverview, type AnalyticsOverview } from "./analytics-service";',
      'type AnalyticsOverview = any; const getAnalyticsOverview = async (env, ownerId) => env.getMetrics(ownerId);');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const env = {
    getMetrics: async () => structuredClone(metrics),
    DB: {
      prepare(sql) {
        return {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async all() {
            if (this.sql.includes("FROM organizations")) return { results: activeOrganizations };
            return { results: [] };
          },
          async first() {
            if (this.sql.includes("SELECT captured_at FROM analytics_snapshots")) {
              const [id, ownerId] = this.values;
              const row = [...rows.values()].find((item) => item.id === id);
              return row && row.owner_id === ownerId ? { captured_at: row.captured_at } : null;
            }
            if (this.sql.includes("SELECT id, captured_at, metrics_json FROM analytics_snapshots")) {
              const [ownerId, capturedAt] = this.values;
              return [...rows.values()].find((row) => row.owner_id === ownerId &&
                row.capture_source === "scheduled" &&
                row.captured_at.slice(0, 10) === capturedAt.slice(0, 10)) ?? null;
            }
            return null;
          },
          async run() {
            const [id, ownerId, capturedAt, metricsJson, captureSource] = this.values;
            const key = ownerId + ":" + capturedAt.slice(0, 10);
            if (captureSource === "scheduled" && rows.has(key)) return { meta: { changes: 0 } };
            const row = { id, owner_id: ownerId, captured_at: capturedAt, metrics_json: metricsJson, capture_source: captureSource };
            rows.set(key, row);
            inserts += 1;
            return { meta: { changes: 1 } };
          }
        };
      }
    }
  };
  const scheduledTime = Date.parse("2026-12-09T00:17:00.000Z");
  const first = await service.captureScheduledAnalyticsSnapshots(env, scheduledTime);
  const second = await service.captureScheduledAnalyticsSnapshots(env, scheduledTime);
  assert.deepEqual(first, { organizations: 2, captured: 2, failed: 0 });
  assert.deepEqual(second, { organizations: 2, captured: 2, failed: 0 });
  assert.equal(inserts, 2, "retries must not create duplicate daily snapshots");
  assert.deepEqual([...rows.values()].filter((row) => row.capture_source === "scheduled").map((row) => row.owner_id).sort(),
    ["workspace-a", "workspace-b"]);
});
