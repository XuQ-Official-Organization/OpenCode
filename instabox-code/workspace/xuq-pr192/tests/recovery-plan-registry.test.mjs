import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/recovery-plan-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], planRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? planRows : groupRows;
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

test("migration 0075 defines the owner-scoped recovery plan register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0075_recovery_plan_registry.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS recovery_plans/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS recovery_plan_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'draft' CHECK\(status IN \('draft','active','superseded','retired'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_recovery_plans_owner_key/);
  assert.match(sql, /recovery_plan_identity_immutable/);
  assert.match(sql, /recovery_plan_events_owner_insert/);
  assert.match(sql, /recovery_plan_events_no_update/);
  assert.match(sql, /recovery_plan_events_no_delete/);
});

test("plan creation validates key, title, scope, targets and duplicates", async () => {
  const service = await loadService();
  const plan = { id: "plan-1", owner_id: "owner-a", plan_key: "d1_restore_plan", status: "draft" };
  await assert.rejects(() => service.createRecoveryPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "  ", title: "T" }), /recovery_plan_key_invalid/);
  await assert.rejects(() => service.createRecoveryPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "  " }), /recovery_plan_title_invalid/);
  await assert.rejects(() => service.createRecoveryPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "T", scope: "s".repeat(1001) }), /recovery_plan_scope_invalid/);
  await assert.rejects(() => service.createRecoveryPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "T", targetRecoveryTime: "t".repeat(81) }), /recovery_plan_rto_invalid/);
  await assert.rejects(() => service.createRecoveryPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "T", targetDataLoss: "d".repeat(81) }), /recovery_plan_rpo_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createRecoveryPlan(dupEnv.env, "owner-a", "actor-a", { planKey: "Dup", title: "T" }),
    /recovery_plan_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, plan] });
  const created = await service.createRecoveryPlan(env, "owner-a", "actor-a", { planKey: "d1_restore_plan", title: "D1 point-in-time restore", targetRecoveryTime: "< 4 hours", targetDataLoss: "< 15 minutes" });
  assert.equal(created.id, "plan-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO recovery_plans/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.match(inserts[1].sql, /'recovery_plan\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createRecoveryPlan(env, "owner-a", "actor-a", { planKey: "k", title: "T" }),
    /recovery_plan_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const plans = [{ id: "plan-1", plan_key: "a", status: "draft" }];
  const groups = [{ status: "draft", count: 2 }, { status: "active", count: 1 }];
  const { env, calls } = makeEnv({ planRows: plans, groupRows: groups });
  const overview = await service.listRecoveryPlans(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.draft, 2);
  assert.equal(overview.counts.by_status.active, 1);
  assert.deepEqual(overview.plans, plans);
  const listCall = calls.find((call) => call.kind === "all" && /FROM recovery_plans WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "plan-1", status: "draft" }, { id: "plan-1", status: "active" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateRecoveryPlanStatus(env, "owner-a", "actor-a", "plan-1", { status: "active" });
  assert.equal(updated.status, "active");
  const update = calls.find((call) => call.sql.startsWith("UPDATE recovery_plans"));
  assert.deepEqual(update.values, ["active", "actor-a", "plan-1", "owner-a", "draft"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO recovery_plan_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"draft"/);
  await assert.rejects(
    () => service.updateRecoveryPlanStatus(env, "owner-a", "actor-a", "plan-1", { status: "deleted" }),
    /recovery_plan_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "plan-1", status: "draft" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateRecoveryPlanStatus(conflictEnv.env, "owner-a", "actor-a", "plan-1", { status: "active" }),
    /recovery_plan_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "plan-1", status: "draft" }, { id: "plan-1", status: "draft" }] });
  const same = await service.updateRecoveryPlanStatus(sameEnv.env, "owner-a", "actor-a", "plan-1", { status: "draft" });
  assert.equal(same.status, "draft", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateRecoveryPlanStatus(missingEnv.env, "owner-a", "actor-a", "plan-x", { status: "active" }), null);
});

test("recovery plan routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/recovery-plans" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/recovery-plans" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/recovery-plans\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/recovery-plans\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createRecoveryPlan(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateRecoveryPlanStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/recovery-plans$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/recovery-plans\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="recovery-plan-form"'));
  assert.ok(html.includes('id="recovery-plan-list"'));
  assert.ok(app.includes("loadRecoveryPlans()"));
  assert.ok(app.includes("data-recovery-plan-status"));
  assert.ok(app.includes('api("/api/recovery-plans"'));
  assert.ok(app.includes("escapeHtml(String(item.title"));
});