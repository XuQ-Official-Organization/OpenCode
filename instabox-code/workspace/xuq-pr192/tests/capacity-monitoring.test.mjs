import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/capacity-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ firstRows = [], allRows = [], firstResult = null } = {}) => {
  const calls = [];
  let firstIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstIndex === 0 && firstResult !== null ? firstResult : (firstRows[firstIndex++] ?? null); },
          async all() { calls.push({ kind: "all", sql: this.sql, values: this.values }); return { results: allRows }; },
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch() { return []; }
    }
  };
  return { env, calls };
};

test("migration 0050 defines immutable owner-scoped capacity observations", async () => {
  const sql = await readFile(new URL("../migrations/0050_capacity_monitoring.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_capacity_observations/);
  assert.match(sql, /state TEXT NOT NULL DEFAULT 'unknown' CHECK\(state IN \('ok','warning','critical','unknown'\)\)/);
  assert.match(sql, /used_value REAL NOT NULL CHECK\(used_value >= 0\)/);
  assert.match(sql, /total_value REAL CHECK\(total_value IS NULL OR total_value > 0\)/);
  assert.match(sql, /REFERENCES resource_inventory\(id\) ON DELETE CASCADE/);
  assert.match(sql, /infrastructure_capacity_observation_owner_insert/);
  assert.match(sql, /infrastructure_capacity_observation_immutable/);
  assert.match(sql, /infrastructure_capacity_observation_no_delete/);
});

test("capacity recording validates resource, metric, values, unit and state", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordInfrastructureCapacityObservation(missingEnv.env, "owner-a", "actor-a", { resourceId: "res-x", metricKey: "requests", usedValue: 1 }),
    /capacity_resource_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "res-x" }, { id: "res-x" }, { id: "res-x" }] });
  await assert.rejects(
    () => service.recordInfrastructureCapacityObservation(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", metricKey: "  ", usedValue: 1 }),
    /capacity_metric_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureCapacityObservation(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", metricKey: "requests", usedValue: -5 }),
    /capacity_used_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureCapacityObservation(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", metricKey: "requests", usedValue: 5, totalValue: 0 }),
    /capacity_total_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureCapacityObservation(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", metricKey: "requests", usedValue: 5, state: "exploded" }),
    /capacity_state_invalid/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "obs-1", resource_id: "res-x", metric_key: "requests", used_value: 95, total_value: 100, state: "warning" }] });
  const recorded = await service.recordInfrastructureCapacityObservation(okEnv.env, "owner-a", "actor-a", { resourceId: "res-x", metricKey: "requests", usedValue: 95, totalValue: 100, unit: "req/s", state: "warning" });
  assert.equal(recorded.id, "obs-1");
  assert.equal(recorded.utilization_percent, 95);
  assert.equal(recorded.above_threshold, true, "95% is at/above the derived 90% threshold");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO infrastructure_capacity_observations/);
  assert.equal(insert.values[1], "owner-a");
});

test("unlimited totals derive null utilization and never exceed the threshold", async () => {
  const service = await loadService();
  const okEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "obs-2", resource_id: "res-x", metric_key: "storage", used_value: 10, total_value: null, state: "unknown" }] });
  const recorded = await service.recordInfrastructureCapacityObservation(okEnv.env, "owner-a", "actor-a", { resourceId: "res-x", metricKey: "storage", usedValue: 10 });
  assert.equal(recorded.utilization_percent, null);
  assert.equal(recorded.above_threshold, false);
});

test("overview derives per-metric newest state owner-scoped with threshold counts", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [
      { resource_id: "res-a", metric_key: "requests", used_value: 95, total_value: 100, state: "warning", recorded_at: "t2" },
      { resource_id: "res-a", metric_key: "storage", used_value: 10, total_value: 1000, state: "ok", recorded_at: "t2" },
      { resource_id: "res-b", metric_key: "requests", used_value: 1, total_value: 100, state: "ok", recorded_at: "t2" }
    ],
    firstResult: { total_observations: 7 }
  });
  const overview = await service.getInfrastructureCapacityOverview(env, "owner-a");
  assert.equal(overview.counts.metrics_observed, 3);
  assert.equal(overview.counts.by_state.warning, 1);
  assert.equal(overview.counts.by_state.ok, 2);
  assert.equal(overview.counts.threshold_exceeded, 1);
  assert.equal(overview.counts.total_observations, 7);
  const hot = overview.observations.find((o) => o.metric_key === "requests" && o.resource_id === "res-a");
  assert.equal(hot.utilization_percent, 95);
  assert.equal(hot.above_threshold, true);
  const latestCall = calls.find((call) => /MAX\(o2\.recorded_at\)/.test(call.sql));
  assert.ok(latestCall);
  assert.equal(latestCall.values[0], "owner-a", "overview stays owner-scoped");
  assert.match(latestCall.sql, /o2\.metric_key = o\.metric_key/);
});

test("history is owner-scoped, metric-filterable, bounded and input-guarded", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({ allRows: [{ id: "obs-1", metric_key: "requests", used_value: 50, total_value: 100 }] });
  const history = await service.listInfrastructureCapacityHistory(env, "owner-a", "res-x", "requests", 9999);
  assert.equal(history.length, 1);
  assert.equal(history[0].utilization_percent, 50);
  const query = calls.find((call) => /WHERE owner_id = \? AND resource_id = \?/.test(call.sql));
  assert.ok(query);
  assert.ok(query.sql.includes("metric_key = ?"), "metric filter parameterized");
  assert.equal(query.values[3], 200, "limit clamps to 200");
  assert.deepEqual(await service.listInfrastructureCapacityHistory(env, "owner-a", ""), []);
  assert.deepEqual(await service.listInfrastructureCapacityHistory(env, "owner-a", "x".repeat(200)), []);
});

test("capacity routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/infrastructure/capacity" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/infrastructure/capacity" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/capacity\\/([\\w-]+)$/)'));
  assert.ok(api.includes("recordInfrastructureCapacityObservation(env, ownerId, actorSubject"));
  assert.ok(api.includes("getInfrastructureCapacityOverview(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/capacity$/]'));
  assert.ok(html.includes('id="infra-capacity-form"'));
  assert.ok(html.includes('id="infra-capacity-list"'));
  assert.ok(app.includes("loadInfraCapacity()"));
  assert.ok(app.includes("data-infra-capacity-history"));
  assert.ok(app.includes('api("/api/infrastructure/capacity"'));
  assert.ok(app.includes("ABOVE THRESHOLD"));
  assert.ok(app.includes("escapeHtml(String(item.display_name"));
});