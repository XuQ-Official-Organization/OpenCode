import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/root-cause-investigation-service.ts", import.meta.url), "utf8");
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

test("migration 0067 defines the owner-scoped investigation register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0067_root_cause_investigation.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS root_cause_investigation_cases/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS root_cause_investigation_events/);
  assert.match(sql, /investigation_status TEXT NOT NULL DEFAULT 'investigating' CHECK\(investigation_status IN \('investigating','identified','mitigated','closed'\)\)/);
  assert.match(sql, /error_id TEXT REFERENCES error_tracking_records\(id\) ON DELETE SET NULL/);
  assert.match(sql, /root_cause_case_identity_immutable/);
  assert.match(sql, /root_cause_events_owner_insert/);
  assert.match(sql, /root_cause_events_no_update/);
  assert.match(sql, /root_cause_events_no_delete/);
});

test("investigation creation validates input and optional owner-checked error linkage", async () => {
  const service = await loadService();
  const investigation = { id: "case-1", owner_id: "owner-a", title: "Recurring API timeouts", investigation_status: "investigating" };
  await assert.rejects(() => service.createRootCauseCase(makeEnv().env, "owner-a", "actor-a", { title: "  " }), /root_cause_title_invalid/);
  await assert.rejects(() => service.createRootCauseCase(makeEnv().env, "owner-a", "actor-a", { title: "x", summary: "s".repeat(1001) }), /root_cause_summary_invalid/);
  await assert.rejects(() => service.createRootCauseCase(makeEnv().env, "owner-a", "actor-a", { title: "x", correctiveAction: "c".repeat(1001) }), /root_cause_corrective_invalid/);

  const errorMissing = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.createRootCauseCase(errorMissing.env, "owner-a", "actor-a", { title: "x", errorId: "err-x" }),
    /root_cause_error_not_found/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [investigation] });
  const created = await service.createRootCauseCase(env, "owner-a", "actor-a", { title: "Recurring API timeouts" });
  assert.equal(created.id, "case-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO root_cause_investigation_cases/);
  assert.equal(inserts[0].values[4], null, "unlinked cases bind NULL error id");
  assert.match(inserts[1].sql, /'root_cause\.created'/);

  const linkedEnv = makeEnv({ batchChanges: [1], firstRows: [{ id: "err-1" }, investigation] });
  await service.createRootCauseCase(linkedEnv.env, "owner-a", "actor-a", { title: "Linked", errorId: "err-1" });
  assert.ok(linkedEnv.calls.some((call) => call.kind === "batch" && call.values.includes("err-1")), "linked case binds the owner-checked error id");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createRootCauseCase(env, "owner-a", "actor-a", { title: "Nope" }),
    /root_cause_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const cases = [{ id: "case-1", title: "A", investigation_status: "investigating" }];
  const groups = [{ investigation_status: "investigating", count: 2 }, { investigation_status: "closed", count: 1 }];
  const { env, calls } = makeEnv({ caseRows: cases, groupRows: groups });
  const overview = await service.listRootCauseCases(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.investigating, 2);
  assert.equal(overview.counts.by_status.closed, 1);
  assert.deepEqual(overview.cases, cases);
  const listCall = calls.find((call) => call.kind === "all" && /FROM root_cause_investigation_cases c/.test(call.sql));
  assert.ok(listCall);
  assert.match(listCall.sql, /LEFT JOIN error_tracking_records e ON e\.id = c\.error_id AND e\.owner_id = c\.owner_id/, "error join stays owner-scoped");
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "case-1", investigation_status: "investigating" }, { id: "case-1", investigation_status: "identified" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateRootCauseStatus(env, "owner-a", "actor-a", "case-1", { status: "identified" });
  assert.equal(updated.investigation_status, "identified");
  const update = calls.find((call) => call.sql.startsWith("UPDATE root_cause_investigation_cases"));
  assert.deepEqual(update.values, ["identified", "", "", "actor-a", "case-1", "owner-a", "investigating"], "CAS pins the prior status and preserves the corrective action when none is supplied");
  const event = calls.find((call) => /INSERT INTO root_cause_investigation_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"investigating"/);
  await assert.rejects(
    () => service.updateRootCauseStatus(env, "owner-a", "actor-a", "case-1", { status: "ignored" }),
    /root_cause_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "case-1", investigation_status: "investigating" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateRootCauseStatus(conflictEnv.env, "owner-a", "actor-a", "case-1", { status: "closed" }),
    /root_cause_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateRootCauseStatus(missingEnv.env, "owner-a", "actor-a", "case-x", { status: "closed" }), null);
});

test("root cause routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/root-cause-investigations" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/root-cause-investigations" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/root-cause-investigations\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/root-cause-investigations\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createRootCauseCase(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateRootCauseStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/root-cause-investigations$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/root-cause-investigations\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="root-cause-form"'));
  assert.ok(html.includes('id="root-cause-list"'));
  assert.ok(app.includes("loadRootCauseInvestigations()"));
  assert.ok(app.includes("data-root-cause-status"));
  assert.ok(app.includes('api("/api/root-cause-investigations"'));
  assert.ok(app.includes("escapeHtml(String(item.title"));
});