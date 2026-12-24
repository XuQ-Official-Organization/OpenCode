import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/provider-cost-service.ts", import.meta.url), "utf8");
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

test("migration 0055 defines immutable owner-scoped provider cost records", async () => {
  const sql = await readFile(new URL("../migrations/0055_cost_tracking.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS ai_provider_cost_records/);
  assert.match(sql, /amount REAL NOT NULL CHECK\(amount >= 0\)/);
  assert.match(sql, /currency TEXT NOT NULL DEFAULT 'USD' CHECK\(currency GLOB '\[A-Z\]\[A-Z\]\[A-Z\]'\)/);
  assert.match(sql, /connection_id TEXT REFERENCES ai_provider_connections\(id\) ON DELETE SET NULL/);
  assert.match(sql, /ai_provider_cost_record_connection_owner_insert/);
  assert.match(sql, /ai_provider_cost_record_immutable/);
  assert.match(sql, /ai_provider_cost_record_no_delete/);
});

test("provider cost recording validates provider, period, amount, currency and connection ownership", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordProviderCost(missingEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", costPeriod: "2026-12", amount: 10 }),
    /provider_cost_connection_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [null, null, null, null] });
  await assert.rejects(
    () => service.recordProviderCost(invalidEnv.env, "owner-a", "actor-a", { providerKey: "a", costPeriod: "2026-12", amount: 10 }),
    /provider_cost_provider_invalid/
  );
  await assert.rejects(
    () => service.recordProviderCost(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", costPeriod: "2026-12", amount: -1 }),
    /provider_cost_amount_invalid/
  );
  await assert.rejects(
    () => service.recordProviderCost(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", costPeriod: "2026-12", amount: 10, currency: "usdollar" }),
    /provider_cost_currency_invalid/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "conn-x" }, { id: "cost-1", provider_key: "anthropic", cost_period: "2026-12", amount: 12.5, currency: "USD" }] });
  const recorded = await service.recordProviderCost(okEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", costPeriod: "2026-12", amount: 12.5, currency: "usd", category: "tokens" });
  assert.equal(recorded.id, "cost-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO ai_provider_cost_records/);
  assert.equal(insert.values[6], "USD", "currency normalizes to uppercase");
  assert.equal(insert.values[3], "conn-x");
});

test("provider cost listing aggregates per currency and provider owner-scoped", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [{ provider_key: "anthropic", total_amount: 30, record_count: 2 }]
  });
  const overview = await service.listProviderCosts(env, "owner-a", { costPeriod: "2026-12" });
  assert.equal(overview.totals.by_currency[0].total_amount, 30);
  assert.equal(overview.totals.by_provider[0].provider_key, "anthropic");
  for (const call of calls.filter((c) => c.kind === "all")) {
    assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
    assert.ok(call.sql.includes("cost_period = ?"), "period filter parameterized");
  }
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/INSERT INTO ai_provider_cost_records/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  };
  await assert.rejects(
    () => service.recordProviderCost(env, "owner-a", "actor-a", { providerKey: "anthropic", costPeriod: "2026-12", amount: 5 }),
    /provider_cost_record_failed/
  );
});

test("provider cost routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/ai-provider-costs" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/ai-provider-costs" && request.method === "POST"'));
  assert.ok(api.includes("recordProviderCost(env, ownerId, actorSubject"));
  assert.ok(api.includes("listProviderCosts(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/ai-provider-costs$/]'));
  assert.ok(html.includes('id="provider-cost-form"'));
  assert.ok(html.includes('id="provider-cost-list"'));
  assert.ok(app.includes("loadProviderCosts()"));
  assert.ok(app.includes('api("/api/ai-provider-costs"'));
  assert.ok(app.includes("escapeHtml(String(item.provider_key"));
});