import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/risk-indicator-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ counts = {} } = {}) => {
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() {
            calls.push({ sql: this.sql, values: this.values });
            const table = /FROM (\w+)/.exec(this.sql)?.[1] ?? "";
            return { count: counts[table] ?? 0 };
          },
          async all() { return { results: [] }; },
          async run() { return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch() { return []; }
    }
  };
  return { env, calls };
};

test("risk indicators are deterministic read-only aggregations of recorded signals", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    counts: {
      knowledge_gaps: 2,
      execution_recovery_cases: 0,
      integration_recovery_cases: 1,
      infrastructure_capacity_observations: 3,
      infrastructure_health_observations: 0
    }
  });
  const overview = await service.getRiskIndicators(env, "owner-a");
  assert.equal(overview.active_indicator_count, 3);
  const byKey = Object.fromEntries(overview.indicators.map((item) => [item.key, item]));
  assert.equal(byKey.open_critical_knowledge_gaps.count, 2);
  assert.equal(byKey.open_critical_knowledge_gaps.severity, "critical", "1+ open critical gaps is critical");
  assert.equal(byKey.open_blocked_execution_recoveries.count, 0);
  assert.equal(byKey.open_blocked_execution_recoveries.severity, "clear");
  assert.equal(byKey.open_unavailable_integration_failures.count, 1);
  assert.equal(byKey.open_unavailable_integration_failures.severity, "elevated");
  assert.equal(byKey.capacity_observations_over_threshold.count, 3);
  assert.equal(byKey.capacity_observations_over_threshold.severity, "critical", "2+ over-threshold observations is critical");
  assert.ok(overview.generated_at);
  assert.equal(calls.length, 5, "exactly one owner-scoped query per indicator");
  for (const call of calls) {
    assert.equal(call.values[0], "owner-a", "every indicator query stays owner-scoped");
    assert.match(call.sql, /WHERE owner_id = \?/);
  }
});

test("risk indicator queries enforce their documented risk predicates", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({});
  await service.getRiskIndicators(env, "owner-a");
  const gaps = calls.find((call) => /FROM knowledge_gaps/.test(call.sql));
  assert.match(gaps.sql, /status = 'open' AND priority = 'critical'/);
  const recoveries = calls.find((call) => /FROM execution_recovery_cases/.test(call.sql));
  assert.match(recoveries.sql, /status = 'open' AND failure_class = 'blocked'/);
  const integrations = calls.find((call) => /FROM integration_recovery_cases/.test(call.sql));
  assert.match(integrations.sql, /status = 'open' AND failure_class = 'unavailable'/);
  const capacity = calls.find((call) => /FROM infrastructure_capacity_observations/.test(call.sql));
  assert.match(capacity.sql, /used_value >= 0\.9 \* total_value/);
  assert.match(capacity.sql, /total_value IS NOT NULL AND total_value > 0/);
  const health = calls.find((call) => /FROM infrastructure_health_observations/.test(call.sql));
  assert.match(health.sql, /state IN \('down','attention'\)/);
});

test("risk indicator route and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/analytics/risk-indicators" && request.method === "GET"'));
  assert.ok(api.includes("getRiskIndicators(env, ownerId)"));
  assert.ok(html.includes('id="risk-indicators-summary"'));
  assert.ok(html.includes('id="risk-indicators-list"'));
  assert.ok(app.includes("loadRiskIndicators()"));
  assert.ok(app.includes('api("/api/analytics/risk-indicators")'));
  assert.ok(app.includes("escapeHtml(String(item.label"));
  // Read-only surface: no mutation route or policy entry exists for this slice.
  assert.ok(!api.includes('path === "/api/analytics/risk-indicators" && request.method === "POST"'));
});