import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/custom-report-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], definitionRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? definitionRows : groupRows;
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

test("migration 0063 defines the owner-scoped custom report register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0063_custom_reports.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS custom_report_definitions/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS custom_report_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','paused'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_custom_reports_owner_name/);
  assert.match(sql, /custom_report_definition_identity_immutable/);
  assert.match(sql, /custom_report_events_owner_insert/);
  assert.match(sql, /custom_report_events_no_update/);
  assert.match(sql, /custom_report_events_no_delete/);
});

test("report definition creation validates input and duplicates", async () => {
  const service = await loadService();
  const definition = { id: "report-1", owner_id: "owner-a", name: "Weekly ops summary", status: "active" };
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, definition] });
  await assert.rejects(() => service.createCustomReportDefinition(env, "owner-a", "actor-a", { name: "  ", reportKey: "k" }), /custom_report_name_invalid/);
  await assert.rejects(() => service.createCustomReportDefinition(env, "owner-a", "actor-a", { name: "x", reportKey: "  " }), /custom_report_key_invalid/);
  await assert.rejects(() => service.createCustomReportDefinition(env, "owner-a", "actor-a", { name: "x", reportKey: "k", scheduleHint: "s".repeat(81) }), /custom_report_schedule_invalid/);
  const created = await service.createCustomReportDefinition(env, "owner-a", "actor-a", { name: "Weekly ops summary", reportKey: "weekly_ops_summary", scheduleHint: "weekly, Monday" });
  assert.equal(created.id, "report-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO custom_report_definitions/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.match(inserts[1].sql, /'custom_report\.created'/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createCustomReportDefinition(dupEnv.env, "owner-a", "actor-a", { name: "Dup", reportKey: "k" }),
    /custom_report_duplicate/
  );
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createCustomReportDefinition(env, "owner-a", "actor-a", { name: "Nope", reportKey: "k" }),
    /custom_report_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const definitions = [{ id: "report-1", name: "A", status: "active" }];
  const groups = [{ status: "active", count: 2 }, { status: "paused", count: 1 }];
  const { env, calls } = makeEnv({ definitionRows: definitions, groupRows: groups });
  const overview = await service.listCustomReportDefinitions(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.paused, 1);
  assert.deepEqual(overview.definitions, definitions);
  const listCall = calls.find((call) => call.kind === "all" && /FROM custom_report_definitions WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "report-1", status: "active" }, { id: "report-1", status: "paused" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateCustomReportStatus(env, "owner-a", "actor-a", "report-1", { status: "paused" });
  assert.equal(updated.status, "paused");
  const update = calls.find((call) => call.sql.startsWith("UPDATE custom_report_definitions"));
  assert.deepEqual(update.values, ["paused", "actor-a", "report-1", "owner-a", "active"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO custom_report_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"active"/);
  await assert.rejects(
    () => service.updateCustomReportStatus(env, "owner-a", "actor-a", "report-1", { status: "deleted" }),
    /custom_report_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "report-1", status: "active" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateCustomReportStatus(conflictEnv.env, "owner-a", "actor-a", "report-1", { status: "paused" }),
    /custom_report_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateCustomReportStatus(missingEnv.env, "owner-a", "actor-a", "report-x", { status: "active" }), null);
});

test("custom report routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/custom-reports" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/custom-reports" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/custom-reports\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/custom-reports\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createCustomReportDefinition(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateCustomReportStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/custom-reports$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/custom-reports\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="custom-report-form"'));
  assert.ok(html.includes('id="custom-report-list"'));
  assert.ok(app.includes("loadCustomReports()"));
  assert.ok(app.includes("data-custom-report-status"));
  assert.ok(app.includes('api("/api/custom-reports"'));
  assert.ok(app.includes("escapeHtml(String(item.name"));
});