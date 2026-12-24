import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/resource-utilization-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ typeRows = [], capacityRows = [], usageRows = [] } = {}) => {
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ sql, values }); return null; },
          async all() {
            calls.push({ sql, values: statement.values });
            if (/FROM resource_inventory WHERE owner_id = \? GROUP BY resource_type/.test(sql)) return { results: typeRows };
            if (/FROM infrastructure_capacity_observations/.test(sql)) return { results: capacityRows };
            if (/FROM provider_usage_observations/.test(sql)) return { results: usageRows };
            return { results: [] };
          },
          async run() { return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch() { return []; }
    }
  };
  return { env, calls };
};

test("resource utilization aggregates inventory, capacity and provider usage owner-scoped", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    typeRows: [{ resource_type: "worker", count: 2 }, { resource_type: "d1_database", count: 1 }],
    capacityRows: [
      { resource_id: "res-a", metric_key: "requests", used_value: 95, total_value: 100, unit: "req/s", recorded_at: "t2", display_name: "A", resource_type: "worker" },
      { resource_id: "res-a", metric_key: "requests", used_value: 90, total_value: 100, recorded_at: "t2" },
      { resource_id: "res-b", metric_key: "storage", used_value: 10, total_value: null, recorded_at: "t2", display_name: "B", resource_type: "d1_database" }
    ],
    usageRows: [{ provider_key: "anthropic", total_value: 1500, observation_count: 2 }]
  });
  const overview = await service.getResourceUtilization(env, "owner-a");
  assert.equal(overview.resources.total, 3);
  assert.equal(overview.resources.by_resource_type.length, 2);
  assert.equal(overview.utilization.length, 2, "same-timestamp ties collapse to one row per resource+metric");
  const hot = overview.utilization.find((row) => row.resource_id === "res-a");
  assert.equal(hot.utilization_percent, 95);
  assert.equal(hot.above_threshold, true);
  const unlimited = overview.utilization.find((row) => row.resource_id === "res-b");
  assert.equal(unlimited.utilization_percent, null);
  assert.equal(unlimited.above_threshold, false);
  assert.equal(overview.provider_usage[0].total_value, 1500);
  assert.ok(overview.generated_at);
  assert.equal(calls.length, 3, "exactly one owner-scoped query per aggregate");
  for (const call of calls) assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
});

test("utilization percentages derive deterministically and clamp safely", async () => {
  const service = await loadService();
  const { env } = makeEnv({
    capacityRows: [
      { resource_id: "res-a", metric_key: "m", used_value: 33.333, total_value: 100, recorded_at: "t" },
      { resource_id: "res-b", metric_key: "m", used_value: 1, total_value: 3, recorded_at: "t" }
    ]
  });
  const overview = await service.getResourceUtilization(env, "owner-a");
  assert.equal(overview.utilization[0].utilization_percent, 33.3);
  assert.equal(overview.utilization[1].utilization_percent, 33.3);
});

test("utilization route and UI wiring stay connected end to end (read-only)", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/analytics/resource-utilization" && request.method === "GET"'));
  assert.ok(api.includes("getResourceUtilization(env, ownerId)"));
  assert.ok(!api.includes('path === "/api/analytics/resource-utilization" && request.method === "POST"'), "read-only surface");
  assert.ok(html.includes('id="resource-utilization-summary"'));
  assert.ok(html.includes('id="resource-utilization-list"'));
  assert.ok(app.includes("loadResourceUtilization()"));
  assert.ok(app.includes('api("/api/analytics/resource-utilization")'));
  assert.ok(app.includes("ABOVE THRESHOLD"));
  assert.ok(app.includes("escapeHtml(String(item.display_name"));
});