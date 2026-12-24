import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/recovery-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], caseRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? caseRows : groupRows;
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

test("migration 0053 defines the owner-scoped recovery register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0053_execution_recovery.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS execution_recovery_cases/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS execution_recovery_events/);
  assert.match(sql, /failure_class TEXT NOT NULL DEFAULT 'other' CHECK\(failure_class IN \('timeout','error','blocked','cancelled','other'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'open' CHECK\(status IN \('open','in_progress','recovered','abandoned'\)\)/);
  assert.match(sql, /automation_run_id TEXT REFERENCES automation_runs\(id\) ON DELETE SET NULL/);
  assert.match(sql, /execution_recovery_case_run_owner_insert/);
  assert.match(sql, /WHEN NEW\.automation_run_id IS NOT NULL AND NOT EXISTS/);
  assert.match(sql, /execution_recovery_case_identity_immutable/);
  assert.match(sql, /execution_recovery_events_no_update/);
  assert.match(sql, /execution_recovery_events_no_delete/);
});

test("recovery case creation validates input and optional run linkage", async () => {
  const service = await loadService();
  const recoveryCase = { id: "case-1", owner_id: "owner-a", title: "Nightly timeout", status: "open", failure_class: "timeout" };
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [recoveryCase] });
  await assert.rejects(() => service.createRecoveryCase(env, "owner-a", "actor-a", { title: "  " }), /recovery_case_title_invalid/);
  await assert.rejects(() => service.createRecoveryCase(env, "owner-a", "actor-a", { title: "x", failureClass: "catastrophe" }), /recovery_case_class_invalid/);
  await assert.rejects(() => service.createRecoveryCase(env, "owner-a", "actor-a", { title: "x", recoveryPlan: "p".repeat(2001) }), /recovery_case_plan_invalid/);
  assert.equal(calls.length, 0, "invalid input must not touch the database");
  const created = await service.createRecoveryCase(env, "owner-a", "actor-a", { title: "Nightly timeout", failureClass: "timeout", recoveryPlan: "Re-run after fix." });
  assert.equal(created.id, "case-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO execution_recovery_cases/);
  assert.equal(inserts[0].values[3], null, "unlinked cases bind NULL run id");
  assert.match(inserts[1].sql, /'recovery_case\.created'/);

  const runMissing = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.createRecoveryCase(runMissing.env, "owner-a", "actor-a", { title: "x", automationRunId: "run-x" }),
    /recovery_case_run_not_found/
  );
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createRecoveryCase(env, "owner-a", "actor-a", { title: "Nope" }),
    /recovery_case_create_failed/
  );
});

test("register overview aggregates owner-scoped counts and clamps limits", async () => {
  const service = await loadService();
  const cases = [{ id: "case-1", title: "A", failure_class: "blocked", status: "open" }];
  const groups = [
    { status: "open", failure_class: "blocked", count: 2 },
    { status: "open", failure_class: "timeout", count: 1 },
    { status: "recovered", failure_class: "error", count: 4 }
  ];
  const { env, calls } = makeEnv({ caseRows: cases, groupRows: groups });
  const overview = await service.listRecoveryCases(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 7);
  assert.equal(overview.counts.by_status.open, 3);
  assert.equal(overview.counts.by_status.recovered, 4);
  assert.equal(overview.counts.open_blocked, 2);
  assert.equal(overview.counts.by_failure_class.error, 4);
  assert.deepEqual(overview.cases, cases);
  const listCall = calls.find((call) => call.kind === "all" && /FROM execution_recovery_cases WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
  const filtered = await service.listRecoveryCases(env, "owner-a", { status: "open", failureClass: "blocked" });
  const filteredCall = calls.filter((call) => call.kind === "all" && /failure_class = \?/.test(call.sql)).pop();
  assert.ok(filteredCall, "failure-class filter is parameterized");
  assert.ok(filteredCall.sql.includes("owner_id = ?"), "filter stays owner-scoped");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "case-1", status: "open", recovery_plan: "Plan." }, { id: "case-1", status: "in_progress", recovery_plan: "Plan." }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateRecoveryCaseStatus(env, "owner-a", "actor-a", "case-1", { status: "in_progress" });
  assert.equal(updated.status, "in_progress");
  const update = calls.find((call) => call.sql.startsWith("UPDATE execution_recovery_cases"));
  assert.deepEqual(update.values, ["in_progress", "Plan.", "actor-a", "case-1", "owner-a", "open"], "CAS pins the prior status and preserves the plan");
  const event = calls.find((call) => /INSERT INTO execution_recovery_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"open"/);
  await assert.rejects(
    () => service.updateRecoveryCaseStatus(env, "owner-a", "actor-a", "case-1", { status: "closed" }),
    /recovery_case_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "case-1", status: "open", recovery_plan: "" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateRecoveryCaseStatus(conflictEnv.env, "owner-a", "actor-a", "case-1", { status: "recovered" }),
    /recovery_case_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateRecoveryCaseStatus(missingEnv.env, "owner-a", "actor-a", "case-x", { status: "open" }), null);
});

test("recovery routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/recovery-cases" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/recovery-cases" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/recovery-cases\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/recovery-cases\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createRecoveryCase(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateRecoveryCaseStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/recovery-cases$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/recovery-cases\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="recovery-case-form"'));
  assert.ok(html.includes('id="recovery-case-list"'));
  assert.ok(app.includes("loadRecoveryCases()"));
  assert.ok(app.includes("data-recovery-case-status"));
  assert.ok(app.includes('api("/api/recovery-cases"'));
  assert.ok(app.includes("escapeHtml(String(item.title"));
});