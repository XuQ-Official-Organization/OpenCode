import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/tech-debt-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

// Minimal D1-shaped mock: records statements and replays scripted results.
// firstRows explicitly sequences .first() results in call order.
const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], itemRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  let allIndex = 0;
  const firstResults = firstRows;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() {
            calls.push({ kind: "first", sql: this.sql, values: this.values });
            const row = firstResults[firstIndex] ?? null;
            firstIndex += 1;
            return row;
          },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            const rows = allIndex === 0 ? itemRows : groupRows;
            allIndex += 1;
            return { results: rows };
          },
          async run() {
            calls.push({ kind: "run", sql: this.sql, values: this.values });
            return { meta: { changes: 1 } };
          }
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

test("migration 0044 defines the owner-scoped technical debt register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0044_tech_debt_management.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS tech_debt_items/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS tech_debt_events/);
  assert.match(sql, /severity TEXT NOT NULL DEFAULT 'medium' CHECK\(severity IN \('low','medium','high','critical'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'open' CHECK\(status IN \('open','accepted','mitigated','resolved'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_tech_debt_items_owner_id/);
  assert.match(sql, /tech_debt_events_owner_insert/);
  assert.match(sql, /tech_debt_items_identity_immutable/);
  assert.match(sql, /tech_debt_events_no_update/);
  assert.match(sql, /tech_debt_events_no_delete/);
  assert.match(sql, /REFERENCES tech_debt_items\(id\) ON DELETE CASCADE/);
});

test("technical debt creation validates input and records an owner-scoped audit event", async () => {
  const service = await loadService();
  const item = { id: "debt-1", owner_id: "owner-a", title: "Remove legacy shim", status: "open", severity: "high" };
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [item] });

  await assert.rejects(() => service.createTechDebtItem(env, "owner-a", "actor-a", { title: "   " }), /tech_debt_title_invalid/);
  await assert.rejects(() => service.createTechDebtItem(env, "owner-a", "actor-a", { title: "x", severity: "apocalyptic" }), /tech_debt_severity_invalid/);
  await assert.rejects(() => service.createTechDebtItem(env, "owner-a", "actor-a", { title: "x", area: "y".repeat(81) }), /tech_debt_area_invalid/);
  assert.equal(calls.length, 0, "invalid input must not touch the database");

  const created = await service.createTechDebtItem(env, "owner-a", "actor-a", {
    title: "Remove legacy shim", area: "API", severity: "high", description: "Deprecated in v2.", sourceRef: "repo/alert-1"
  });
  assert.equal(created.id, "debt-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.equal(inserts.length, 2);
  assert.match(inserts[0].sql, /INSERT INTO tech_debt_items/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.match(inserts[1].sql, /INSERT INTO tech_debt_events[\s\S]*'tech_debt\.created'[\s\S]*WHERE changes\(\) = 1/);
  assert.equal(inserts[1].values[1], "owner-a");
  const select = calls.find((call) => call.kind === "first" && /FROM tech_debt_items WHERE id = \? AND owner_id = \?/.test(call.sql));
  assert.ok(select, "created item is re-read under owner scope");
  assert.deepEqual(select.values, [inserts[0].values[0], "owner-a"]);
});

test("failed technical debt creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createTechDebtItem(env, "owner-a", "actor-a", { title: "Nope" }),
    /tech_debt_create_failed/
  );
});

test("technical debt overview aggregates owner-scoped counts and clamps limits", async () => {
  const service = await loadService();
  const items = [{ id: "debt-1", title: "A", severity: "critical", status: "open" }];
  const groups = [
    { status: "open", severity: "critical", count: 2 },
    { status: "open", severity: "low", count: 1 },
    { status: "resolved", severity: "medium", count: 4 }
  ];
  const { env, calls } = makeEnv({ itemRows: items, groupRows: groups });
  const overview = await service.listTechDebtOverview(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 7);
  assert.equal(overview.counts.by_status.open, 3);
  assert.equal(overview.counts.by_status.resolved, 4);
  assert.equal(overview.counts.by_severity.critical, 2);
  assert.equal(overview.counts.open_critical, 2);
  assert.deepEqual(overview.items, items);
  const listCall = calls.find((call) => call.kind === "all" && /FROM tech_debt_items WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");

  const filtered = await service.listTechDebtOverview(env, "owner-a", { status: "open", severity: "critical" });
  const filteredCall = calls.filter((call) => call.kind === "all" && /status = \?/.test(call.sql)).pop();
  assert.ok(filteredCall, "status filter is parameterized");
  assert.ok(filteredCall.sql.includes("owner_id = ?"), "filter stays owner-scoped");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "debt-1", status: "open" }, { id: "debt-1", status: "mitigated" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateTechDebtItemStatus(env, "owner-a", "actor-a", "debt-1", { status: "mitigated", note: "Shim removed." });
  assert.equal(updated.status, "mitigated");
  const update = calls.find((call) => call.sql.startsWith("UPDATE tech_debt_items"));
  assert.ok(update);
  assert.deepEqual(update.values, ["mitigated", "actor-a", "debt-1", "owner-a", "open"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO tech_debt_events/.test(call.sql));
  assert.ok(event);
  assert.match(event.sql, /tech_debt\.status_changed/);
  assert.match(String(event.values[4]), /"from":"open"/);

  await assert.rejects(
    () => service.updateTechDebtItemStatus(env, "owner-a", "actor-a", "debt-1", { status: "bogus" }),
    /tech_debt_status_invalid/
  );

  const conflictEnv = makeEnv({ firstRows: [{ id: "debt-1", status: "open" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateTechDebtItemStatus(conflictEnv.env, "owner-a", "actor-a", "debt-1", { status: "resolved" }),
    /tech_debt_update_conflict/
  );

  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateTechDebtItemStatus(missingEnv.env, "owner-a", "actor-a", "debt-x", { status: "open" }), null);
});

test("technical debt routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical to the browser asset");
  assert.ok(api.includes('path === "/api/tech-debt" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/tech-debt" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/tech-debt\\/([\\w-]+)$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/tech-debt\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes("createTechDebtItem(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateTechDebtItemStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/tech-debt$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/tech-debt\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="tech-debt-form"'));
  assert.ok(html.includes('id="tech-debt-list"'));
  assert.ok(app.includes("loadTechDebt()"));
  assert.ok(app.includes("data-tech-debt-status"));
  assert.ok(app.includes('api("/api/tech-debt"'));
  // Every rendered item field passes through escapeHtml (XSS safety convention).
  assert.ok(app.includes("escapeHtml(String(item.title"));
});