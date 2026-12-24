import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/cost-service.ts", import.meta.url), "utf8");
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

test("migration 0051 defines immutable owner-scoped cost records", async () => {
  const sql = await readFile(new URL("../migrations/0051_cost_intelligence.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_cost_records/);
  assert.match(sql, /resource_id TEXT REFERENCES resource_inventory\(id\) ON DELETE CASCADE/);
  assert.match(sql, /amount REAL NOT NULL CHECK\(amount >= 0\)/);
  assert.match(sql, /currency TEXT NOT NULL DEFAULT 'USD' CHECK\(currency GLOB '\[A-Z\]\[A-Z\]\[A-Z\]'\)/);
  assert.match(sql, /infrastructure_cost_record_owner_insert/);
  assert.match(sql, /WHEN NEW\.resource_id IS NOT NULL AND NOT EXISTS/);
  assert.match(sql, /infrastructure_cost_record_immutable/);
  assert.match(sql, /infrastructure_cost_record_no_delete/);
});

test("cost recording validates period, amount, currency, category and resource ownership", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordInfrastructureCost(missingEnv.env, "owner-a", "actor-a", { resourceId: "res-x", costPeriod: "2026-12", amount: 10 }),
    /cost_resource_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [null, null, null, null] });
  await assert.rejects(
    () => service.recordInfrastructureCost(invalidEnv.env, "owner-a", "actor-a", { costPeriod: "  ", amount: 10 }),
    /cost_period_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureCost(invalidEnv.env, "owner-a", "actor-a", { costPeriod: "2026-12", amount: -1 }),
    /cost_amount_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureCost(invalidEnv.env, "owner-a", "actor-a", { costPeriod: "2026-12", amount: 10, currency: "usdollar" }),
    /cost_currency_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureCost(invalidEnv.env, "owner-a", "actor-a", { costPeriod: "2026-12", amount: 10, category: "c".repeat(61) }),
    /cost_category_invalid/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "cost-1", cost_period: "2026-12", amount: 12.5, currency: "USD" }] });
  const recorded = await service.recordInfrastructureCost(okEnv.env, "owner-a", "actor-a", { resourceId: "res-x", costPeriod: "2026-12", amount: 12.5, currency: "usd", category: "compute" });
  assert.equal(recorded.id, "cost-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO infrastructure_cost_records/);
  assert.equal(insert.values[5], "USD", "currency normalizes to uppercase");
  assert.equal(insert.values[2], "res-x");
});

test("account-level cost records omit the resource reference", async () => {
  const service = await loadService();
  const okEnv = makeEnv({ firstRows: [{ id: "cost-2", resource_id: null, cost_period: "2026-12", amount: 0, currency: "USD" }] });
  const recorded = await service.recordInfrastructureCost(okEnv.env, "owner-a", "actor-a", { resourceId: null, costPeriod: "2026-12", amount: 0 });
  assert.equal(recorded.id, "cost-2");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.equal(insert.values[2], null, "account-level records bind NULL resource_id");
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  env.DB.prepare = ((original) => (sql) => {
    const statement = original(sql);
    if (/INSERT INTO infrastructure_cost_records/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  })(env.DB.prepare.bind(env.DB));
  await assert.rejects(
    () => service.recordInfrastructureCost(env, "owner-a", "actor-a", { costPeriod: "2026-12", amount: 5 }),
    /cost_record_failed/
  );
});

test("cost register aggregates per currency, category and resource owner-scoped", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: []
  });
  // Script the four aggregate queries by SQL shape.
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    const originalAll = statement.all.bind(statement);
    if (/GROUP BY currency/.test(sql)) statement.all = async () => ({ results: [{ currency: "USD", total_amount: 30, record_count: 2 }] });
    else if (/GROUP BY category/.test(sql)) statement.all = async () => ({ results: [{ category: "compute", total_amount: 30, record_count: 2 }] });
    else if (/GROUP BY c\.resource_id/.test(sql)) statement.all = async () => ({ results: [{ resource_id: "res-x", resource_name: "X", total_amount: 30, record_count: 2 }] });
    else statement.all = async () => ({ results: [{ id: "cost-1", cost_period: "2026-12", amount: 30, currency: "USD" }] });
    return statement;
  };
  const overview = await service.listInfrastructureCosts(env, "owner-a", { costPeriod: "2026-12" });
  assert.equal(overview.totals.by_currency[0].total_amount, 30);
  assert.equal(overview.totals.by_category[0].category, "compute");
  assert.equal(overview.totals.by_resource[0].resource_name, "X");
  assert.equal(overview.records.length, 1);
  for (const call of calls.filter((c) => c.kind === "all")) {
    assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
    assert.ok(call.sql.includes("cost_period = ?"), "period filter parameterized");
  }
});

test("cost routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/infrastructure/costs" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/infrastructure/costs" && request.method === "POST"'));
  assert.ok(api.includes("recordInfrastructureCost(env, ownerId, actorSubject"));
  assert.ok(api.includes("listInfrastructureCosts(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/costs$/]'));
  assert.ok(html.includes('id="infra-cost-form"'));
  assert.ok(html.includes('id="infra-cost-list"'));
  assert.ok(app.includes("loadInfraCosts()"));
  assert.ok(app.includes('api("/api/infrastructure/costs"'));
  assert.ok(app.includes("Account-level (no specific resource)"));
  assert.ok(app.includes("escapeHtml(String(item.resource_name"));
});