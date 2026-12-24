import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/application-performance-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ firstRows = [], allRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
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

test("migration 0064 defines immutable owner-scoped performance observations", async () => {
  const sql = await readFile(new URL("../migrations/0064_application_performance_monitoring.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS application_performance_observations/);
  assert.match(sql, /metric TEXT NOT NULL DEFAULT 'latency' CHECK\(metric IN \('latency','error_rate','throughput','other'\)\)/);
  assert.match(sql, /value REAL NOT NULL CHECK\(value >= 0\)/);
  assert.match(sql, /application_performance_observation_immutable/);
  assert.match(sql, /application_performance_observation_no_delete/);
});

test("observation recording validates service, endpoint, metric, value, unit, period and notes", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({ firstRows: [{ id: "obs-1", service_name: "command-center-api", metric: "latency", value: 180, observation_period: "2026-12" }] });
  await assert.rejects(
    () => service.recordApplicationPerformanceObservation(env, "owner-a", "actor-a", { serviceName: "  ", value: 1, observationPeriod: "2026-12" }),
    /app_performance_service_invalid/
  );
  await assert.rejects(
    () => service.recordApplicationPerformanceObservation(env, "owner-a", "actor-a", { serviceName: "svc", metric: "jitter", value: 1, observationPeriod: "2026-12" }),
    /app_performance_metric_invalid/
  );
  await assert.rejects(
    () => service.recordApplicationPerformanceObservation(env, "owner-a", "actor-a", { serviceName: "svc", value: -1, observationPeriod: "2026-12" }),
    /app_performance_value_invalid/
  );
  await assert.rejects(
    () => service.recordApplicationPerformanceObservation(env, "owner-a", "actor-a", { serviceName: "svc", value: 1, observationPeriod: "  " }),
    /app_performance_period_invalid/
  );
  const recorded = await service.recordApplicationPerformanceObservation(env, "owner-a", "actor-a", { serviceName: "command-center-api", endpoint: "/api/tasks", metric: "latency", value: 180, unit: "ms", observationPeriod: "2026-12" });
  assert.equal(recorded.id, "obs-1");
  const insert = calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO application_performance_observations/);
  assert.equal(insert.values[1], "owner-a");
});

test("listing aggregates per service owner-scoped with rounded averages", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [{ service_name: "command-center-api", observation_count: 2, average_value: 145.25 }]
  });
  const overview = await service.listApplicationPerformance(env, "owner-a", { observationPeriod: "2026-12" });
  assert.equal(overview.totals.by_service[0].observation_count, 2);
  assert.equal(overview.totals.by_service[0].average_value, 145.3);
  for (const call of calls.filter((c) => c.kind === "all")) {
    assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
    assert.ok(call.sql.includes("observation_period = ?"), "period filter parameterized");
  }
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/INSERT INTO application_performance_observations/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  };
  await assert.rejects(
    () => service.recordApplicationPerformanceObservation(env, "owner-a", "actor-a", { serviceName: "svc", value: 5, observationPeriod: "2026-12" }),
    /app_performance_record_failed/
  );
});

test("application performance routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/application-performance" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/application-performance" && request.method === "POST"'));
  assert.ok(api.includes("recordApplicationPerformanceObservation(env, ownerId, actorSubject"));
  assert.ok(api.includes("listApplicationPerformance(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/application-performance$/]'));
  assert.ok(html.includes('id="application-performance-form"'));
  assert.ok(html.includes('id="application-performance-list"'));
  assert.ok(app.includes("loadApplicationPerformance()"));
  assert.ok(app.includes('api("/api/application-performance"'));
  assert.ok(app.includes("escapeHtml(String(item.service_name"));
});