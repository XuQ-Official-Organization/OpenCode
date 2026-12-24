import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/rate-limit-service.ts", import.meta.url), "utf8");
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

test("migration 0056 defines immutable owner-scoped rate limit observations", async () => {
  const sql = await readFile(new URL("../migrations/0056_rate_limit_monitoring.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS provider_rate_limit_observations/);
  assert.match(sql, /limit_value REAL NOT NULL CHECK\(limit_value > 0\)/);
  assert.match(sql, /observed_peak REAL NOT NULL DEFAULT 0 CHECK\(observed_peak >= 0\)/);
  assert.match(sql, /connection_id TEXT REFERENCES ai_provider_connections\(id\) ON DELETE SET NULL/);
  assert.match(sql, /provider_rate_limit_observation_connection_owner_insert/);
  assert.match(sql, /provider_rate_limit_observation_immutable/);
  assert.match(sql, /provider_rate_limit_observation_no_delete/);
});

test("rate limit recording validates provider, key, values, unit, period and connection ownership", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordProviderRateLimitObservation(missingEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", limitKey: "rpm", limitValue: 100, rateLimitPeriod: "2026-12" }),
    /rate_limit_connection_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [null, null, null, null] });
  await assert.rejects(
    () => service.recordProviderRateLimitObservation(invalidEnv.env, "owner-a", "actor-a", { providerKey: "a", limitKey: "rpm", limitValue: 100, rateLimitPeriod: "2026-12" }),
    /rate_limit_provider_invalid/
  );
  await assert.rejects(
    () => service.recordProviderRateLimitObservation(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", limitKey: "rpm", limitValue: 0, rateLimitPeriod: "2026-12" }),
    /rate_limit_value_invalid/
  );
  await assert.rejects(
    () => service.recordProviderRateLimitObservation(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", limitKey: "rpm", limitValue: 100, observedPeak: -1, rateLimitPeriod: "2026-12" }),
    /rate_limit_peak_invalid/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "conn-x" }, { id: "obs-1", provider_key: "anthropic", limit_key: "rpm", limit_value: 100, observed_peak: 85, rate_limit_period: "2026-12" }] });
  const recorded = await service.recordProviderRateLimitObservation(okEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", limitKey: "rpm", limitValue: 100, observedPeak: 85, unit: "req/min", rateLimitPeriod: "2026-12" });
  assert.equal(recorded.id, "obs-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO provider_rate_limit_observations/);
  assert.equal(insert.values[1], "owner-a");
  assert.equal(insert.values[3], "conn-x");
});

test("rate limit listing stays owner-scoped and aggregates provider counts", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [{ provider_key: "anthropic", observation_count: 3 }]
  });
  const overview = await service.listProviderRateLimits(env, "owner-a", { rateLimitPeriod: "2026-12" });
  assert.equal(overview.totals.by_provider[0].observation_count, 3);
  for (const call of calls.filter((c) => c.kind === "all")) {
    assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
    assert.ok(call.sql.includes("rate_limit_period = ?"), "period filter parameterized");
  }
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/INSERT INTO provider_rate_limit_observations/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  };
  await assert.rejects(
    () => service.recordProviderRateLimitObservation(env, "owner-a", "actor-a", { providerKey: "anthropic", limitKey: "rpm", limitValue: 100, rateLimitPeriod: "2026-12" }),
    /rate_limit_record_failed/
  );
});

test("rate limit routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/provider-rate-limits" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/provider-rate-limits" && request.method === "POST"'));
  assert.ok(api.includes("recordProviderRateLimitObservation(env, ownerId, actorSubject"));
  assert.ok(api.includes("listProviderRateLimits(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/provider-rate-limits$/]'));
  assert.ok(html.includes('id="provider-rate-limit-form"'));
  assert.ok(html.includes('id="provider-rate-limit-list"'));
  assert.ok(app.includes("loadProviderRateLimits()"));
  assert.ok(app.includes('api("/api/provider-rate-limits"'));
  assert.ok(app.includes("% of limit)"));
  assert.ok(app.includes("escapeHtml(String(item.provider_key"));
});