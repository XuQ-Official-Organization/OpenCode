import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/usage-service.ts", import.meta.url), "utf8");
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

test("migration 0054 defines immutable owner-scoped usage observations", async () => {
  const sql = await readFile(new URL("../migrations/0054_usage_monitoring.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS provider_usage_observations/);
  assert.match(sql, /value REAL NOT NULL CHECK\(value >= 0\)/);
  assert.match(sql, /connection_id TEXT REFERENCES ai_provider_connections\(id\) ON DELETE SET NULL/);
  assert.match(sql, /provider_usage_observation_connection_owner_insert/);
  assert.match(sql, /WHEN NEW\.connection_id IS NOT NULL AND NOT EXISTS/);
  assert.match(sql, /provider_usage_observation_immutable/);
  assert.match(sql, /provider_usage_observation_no_delete/);
});

test("usage recording validates provider, metric, value, unit, period and connection ownership", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordProviderUsageObservation(missingEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", metricKey: "tokens", value: 10, usagePeriod: "2026-12" }),
    /usage_connection_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [null, null, null, null] });
  await assert.rejects(
    () => service.recordProviderUsageObservation(invalidEnv.env, "owner-a", "actor-a", { providerKey: "a", metricKey: "tokens", value: 10, usagePeriod: "2026-12" }),
    /usage_provider_invalid/
  );
  await assert.rejects(
    () => service.recordProviderUsageObservation(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", metricKey: "  ", value: 10, usagePeriod: "2026-12" }),
    /usage_metric_invalid/
  );
  await assert.rejects(
    () => service.recordProviderUsageObservation(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", metricKey: "tokens", value: -1, usagePeriod: "2026-12" }),
    /usage_value_invalid/
  );
  await assert.rejects(
    () => service.recordProviderUsageObservation(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", metricKey: "tokens", value: 10, usagePeriod: "  " }),
    /usage_period_invalid/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "conn-x" }, { id: "obs-1", provider_key: "anthropic", metric_key: "tokens", value: 1000, usage_period: "2026-12" }] });
  const recorded = await service.recordProviderUsageObservation(okEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", metricKey: "tokens", value: 1000, unit: "tokens", usagePeriod: "2026-12" });
  assert.equal(recorded.id, "obs-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO provider_usage_observations/);
  assert.equal(insert.values[1], "owner-a");
  assert.equal(insert.values[3], "conn-x");
});

test("usage listing aggregates by provider and metric owner-scoped", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [{ provider_key: "anthropic", total_value: 1500, observation_count: 2 }]
  });
  const overview = await service.listProviderUsage(env, "owner-a", { usagePeriod: "2026-12" });
  assert.equal(overview.totals.by_provider[0].provider_key, "anthropic");
  assert.equal(overview.totals.by_provider[0].total_value, 1500);
  for (const call of calls.filter((c) => c.kind === "all")) {
    assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
    assert.ok(call.sql.includes("usage_period = ?"), "period filter parameterized");
  }
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/INSERT INTO provider_usage_observations/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  };
  await assert.rejects(
    () => service.recordProviderUsageObservation(env, "owner-a", "actor-a", { providerKey: "anthropic", metricKey: "tokens", value: 5, usagePeriod: "2026-12" }),
    /usage_record_failed/
  );
});

test("usage routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/provider-usage" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/provider-usage" && request.method === "POST"'));
  assert.ok(api.includes("recordProviderUsageObservation(env, ownerId, actorSubject"));
  assert.ok(api.includes("listProviderUsage(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/provider-usage$/]'));
  assert.ok(html.includes('id="provider-usage-form"'));
  assert.ok(html.includes('id="provider-usage-list"'));
  assert.ok(app.includes("loadProviderUsage()"));
  assert.ok(app.includes('api("/api/provider-usage"'));
  assert.ok(app.includes("escapeHtml(String(item.provider_key"));
});