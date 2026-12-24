import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/execution-budget-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], budgetRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  let allIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            const rows = allIndex === 0 ? budgetRows : groupRows;
            allIndex += 1;
            return { results: rows };
          },
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch(statements) {
        for (const statement of statements) calls.push({ kind: "batch", sql: statement.sql, values: statement.values });
        return batchChanges.map((changes) => ({ meta: { changes } }));
      }
    }
  };
  return { env, calls };
};

test("migration 0079 defines the owner-scoped budget register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0079_execution_budget_management.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS execution_budgets/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS execution_budget_events/);
  assert.match(sql, /budget_limit REAL NOT NULL CHECK\(budget_limit > 0\)/);
  assert.match(sql, /period TEXT NOT NULL DEFAULT 'per_run' CHECK\(period IN \('per_run','per_day','per_week','per_month'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','paused','retired'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_execution_budgets_owner_key/);
  assert.match(sql, /execution_budget_identity_immutable/);
  assert.match(sql, /execution_budget_events_owner_insert/);
  assert.match(sql, /execution_budget_events_no_update/);
  assert.match(sql, /execution_budget_events_no_delete/);
});

test("budget creation validates key, scope, limit, period, unit and duplicates", async () => {
  const service = await loadService();
  const budget = { id: "bud-1", owner_id: "owner-a", budget_key: "central_agent_daily", status: "active" };
  await assert.rejects(() => service.createExecutionBudget(makeEnv().env, "owner-a", "actor-a", { budgetKey: "  ", budgetLimit: 1 }), /execution_budget_key_invalid/);
  await assert.rejects(() => service.createExecutionBudget(makeEnv().env, "owner-a", "actor-a", { budgetKey: "k", budgetLimit: 1, scopeLabel: "s".repeat(121) }), /execution_budget_scope_invalid/);
  await assert.rejects(() => service.createExecutionBudget(makeEnv().env, "owner-a", "actor-a", { budgetKey: "k", budgetLimit: 0 }), /execution_budget_limit_invalid/);
  await assert.rejects(() => service.createExecutionBudget(makeEnv().env, "owner-a", "actor-a", { budgetKey: "k", budgetLimit: -5 }), /execution_budget_limit_invalid/);
  await assert.rejects(() => service.createExecutionBudget(makeEnv().env, "owner-a", "actor-a", { budgetKey: "k", budgetLimit: 1, period: "per_year" }), /execution_budget_period_invalid/);
  await assert.rejects(() => service.createExecutionBudget(makeEnv().env, "owner-a", "actor-a", { budgetKey: "k", budgetLimit: 1, unit: "u".repeat(41) }), /execution_budget_unit_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createExecutionBudget(dupEnv.env, "owner-a", "actor-a", { budgetKey: "Dup", budgetLimit: 1 }),
    /execution_budget_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, budget] });
  const created = await service.createExecutionBudget(env, "owner-a", "actor-a", { budgetKey: "central_agent_daily", scopeLabel: "Central agent orchestration", budgetLimit: 500, period: "per_day", unit: "units" });
  assert.equal(created.id, "bud-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO execution_budgets/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[4], 500);
  assert.equal(inserts[0].values[5], "per_day");
  assert.match(inserts[1].sql, /'execution_budget\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createExecutionBudget(env, "owner-a", "actor-a", { budgetKey: "k", budgetLimit: 1 }),
    /execution_budget_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const budgets = [{ id: "bud-1", budget_key: "a", status: "active" }];
  const groups = [{ status: "active", count: 2 }, { status: "retired", count: 1 }];
  const { env, calls } = makeEnv({ budgetRows: budgets, groupRows: groups });
  const overview = await service.listExecutionBudgets(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.retired, 1);
  assert.deepEqual(overview.budgets, budgets);
  const listCall = calls.find((call) => call.kind === "all" && /FROM execution_budgets WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "bud-1", status: "active" }, { id: "bud-1", status: "paused" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateExecutionBudgetStatus(env, "owner-a", "actor-a", "bud-1", { status: "paused" });
  assert.equal(updated.status, "paused");
  const update = calls.find((call) => call.sql.startsWith("UPDATE execution_budgets"));
  assert.deepEqual(update.values, ["paused", "actor-a", "bud-1", "owner-a", "active"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO execution_budget_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"active"/);
  await assert.rejects(
    () => service.updateExecutionBudgetStatus(env, "owner-a", "actor-a", "bud-1", { status: "deleted" }),
    /execution_budget_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "bud-1", status: "active" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateExecutionBudgetStatus(conflictEnv.env, "owner-a", "actor-a", "bud-1", { status: "retired" }),
    /execution_budget_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "bud-1", status: "active" }, { id: "bud-1", status: "active" }] });
  const same = await service.updateExecutionBudgetStatus(sameEnv.env, "owner-a", "actor-a", "bud-1", { status: "active" });
  assert.equal(same.status, "active", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateExecutionBudgetStatus(missingEnv.env, "owner-a", "actor-a", "bud-x", { status: "active" }), null);
});

test("execution budget routes, policy and UI wiring stay connected end to end (register-only surface)", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/execution-budgets" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/execution-budgets" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/execution-budgets\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/execution-budgets\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createExecutionBudget(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateExecutionBudgetStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/execution-budgets$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/execution-budgets\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="execution-budget-form"'));
  assert.ok(html.includes('id="execution-budget-list"'));
  assert.ok(app.includes("loadExecutionBudgets()"));
  assert.ok(app.includes("data-execution-budget-status"));
  assert.ok(app.includes('api("/api/execution-budgets"'));
  assert.ok(app.includes("escapeHtml(String(item.budget_key"));
  // Register-only surface: no usage-measurement, enforcement, block or throttle route exists.
  assert.ok(!api.includes('path === "/api/execution-budgets" && request.method === "DELETE"'));
  assert.ok(!api.includes("/api/execution-budgets/usage"));
  assert.ok(!api.includes("/api/execution-budgets/enforce"));
});