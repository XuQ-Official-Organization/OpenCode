import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/benchmark-service.ts", import.meta.url), "utf8");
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

test("migration 0062 defines immutable owner-scoped benchmark records", async () => {
  const sql = await readFile(new URL("../migrations/0062_performance_benchmarking.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS performance_benchmark_records/);
  assert.match(sql, /baseline_value REAL NOT NULL/);
  assert.match(sql, /observed_value REAL NOT NULL/);
  assert.match(sql, /higher_is_better INTEGER NOT NULL DEFAULT 0 CHECK\(higher_is_better IN \(0, 1\)\)/);
  assert.match(sql, /performance_benchmark_record_immutable/);
  assert.match(sql, /performance_benchmark_record_no_delete/);
});

test("benchmark recording validates keys, values, unit, period and notes", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({ firstRows: [{ id: "bm-1", benchmark_key: "task_api_latency", baseline_value: 250, observed_value: 180, higher_is_better: 0 }] });
  await assert.rejects(
    () => service.recordBenchmark(env, "owner-a", "actor-a", { benchmarkKey: "  ", baselineValue: 1, observedValue: 2, benchmarkPeriod: "2026-12" }),
    /benchmark_key_invalid/
  );
  await assert.rejects(
    () => service.recordBenchmark(env, "owner-a", "actor-a", { benchmarkKey: "k", baselineValue: "x", observedValue: 2, benchmarkPeriod: "2026-12" }),
    /benchmark_baseline_invalid/
  );
  await assert.rejects(
    () => service.recordBenchmark(env, "owner-a", "actor-a", { benchmarkKey: "k", baselineValue: 1, observedValue: 2, benchmarkPeriod: "  " }),
    /benchmark_period_invalid/
  );
  const recorded = await service.recordBenchmark(env, "owner-a", "actor-a", { benchmarkKey: "task_api_latency", subjectLabel: "GET /api/tasks p95", baselineValue: 250, observedValue: 180, unit: "ms", benchmarkPeriod: "2026-12" });
  assert.equal(recorded.id, "bm-1");
  assert.equal(recorded.verdict, "improved", "lower latency with higher-is-better=0 is an improvement");
  assert.equal(recorded.delta, -70);
  const insert = calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO performance_benchmark_records/);
  assert.equal(insert.values[1], "owner-a");
});

test("verdicts derive deterministically in both directions", async () => {
  const service = await loadService();
  const row = (baseline, observed, higher) => ({ id: "bm-x", benchmark_key: "k", baseline_value: baseline, observed_value: observed, higher_is_better: higher, benchmark_period: "2026-12" });
  const throughput = makeEnv({ allRows: [row(100, 140, 1)] });
  const overview = await service.listBenchmarks(throughput.env, "owner-a", {});
  assert.equal(overview.records[0].verdict, "improved");
  assert.equal(overview.totals.improved, 1);
  const latency = makeEnv({ allRows: [row(100, 140, 0)] });
  const latencyOverview = await service.listBenchmarks(latency.env, "owner-a", {});
  assert.equal(latencyOverview.records[0].verdict, "regressed");
  assert.equal(latencyOverview.totals.regressed, 1);
  const flat = makeEnv({ allRows: [row(100, 100, 0)] });
  const flatOverview = await service.listBenchmarks(flat.env, "owner-a", {});
  assert.equal(flatOverview.records[0].verdict, "unchanged");
  assert.equal(flatOverview.totals.unchanged, 1);
});

test("benchmark listing stays owner-scoped and lists are bounded", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({ allRows: [] });
  await service.listBenchmarks(env, "owner-a", { benchmarkKey: "k", benchmarkPeriod: "2026-12", limit: 9999 });
  const query = calls.find((call) => call.kind === "all");
  assert.equal(query.values[0], "owner-a");
  assert.ok(query.sql.includes("benchmark_key = ?"));
  assert.ok(query.sql.includes("benchmark_period = ?"));
  assert.equal(query.values[query.values.length - 1], 200, "limit clamps to 200");
});

test("benchmark routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/performance-benchmarks" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/performance-benchmarks" && request.method === "POST"'));
  assert.ok(api.includes("recordBenchmark(env, ownerId, actorSubject"));
  assert.ok(api.includes("listBenchmarks(env, ownerId"));
  assert.ok(api.includes('body.higher_is_better === "1"'), "form string is normalized to a boolean at the route");
  assert.ok(policy.includes('["POST", /^\\/api\\/performance-benchmarks$/]'));
  assert.ok(html.includes('id="performance-benchmark-form"'));
  assert.ok(html.includes('id="performance-benchmark-list"'));
  assert.ok(app.includes("loadBenchmarks()"));
  assert.ok(app.includes('api("/api/performance-benchmarks"'));
  assert.ok(app.includes("escapeHtml(String(item.benchmark_key"));
});