import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/business-continuity-service.ts", import.meta.url), "utf8");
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

test("migration 0076 defines the owner-scoped continuity plan register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0076_business_continuity_planning.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS business_continuity_plans/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS business_continuity_plan_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'draft' CHECK\(status IN \('draft','approved','retired'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_business_continuity_plans_owner_key/);
  assert.match(sql, /business_continuity_plan_identity_immutable/);
  assert.match(sql, /business_continuity_plan_events_owner_insert/);
  assert.match(sql, /business_continuity_plan_events_no_update/);
  assert.match(sql, /business_continuity_plan_events_no_delete/);
});

test("plan creation validates key, title, coverage, objectives, strategy notes and duplicates", async () => {
  const service = await loadService();
  const plan = { id: "bcp-1", owner_id: "owner-a", plan_key: "continuity_2027", status: "draft" };
  await assert.rejects(() => service.createBusinessContinuityPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "  ", title: "T" }), /business_continuity_key_invalid/);
  await assert.rejects(() => service.createBusinessContinuityPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "  " }), /business_continuity_title_invalid/);
  await assert.rejects(() => service.createBusinessContinuityPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "T", coveragePeriod: "c".repeat(81) }), /business_continuity_coverage_invalid/);
  await assert.rejects(() => service.createBusinessContinuityPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "T", objectives: "o".repeat(1001) }), /business_continuity_objectives_invalid/);
  await assert.rejects(() => service.createBusinessContinuityPlan(makeEnv().env, "owner-a", "actor-a", { planKey: "k", title: "T", strategyNotes: "s".repeat(2001) }), /business_continuity_strategy_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createBusinessContinuityPlan(dupEnv.env, "owner-a", "actor-a", { planKey: "Dup", title: "T" }),
    /business_continuity_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, plan] });
  const created = await service.createBusinessContinuityPlan(env, "owner-a", "actor-a", { planKey: "continuity_2027", title: "2027 business continuity plan", coveragePeriod: "Jan–Dec 2027", objectives: "Maintain critical operations" });
  assert.equal(created.id, "bcp-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO business_continuity_plans/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.match(inserts[1].sql, /'business_continuity\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createBusinessContinuityPlan(env, "owner-a", "actor-a", { planKey: "k", title: "T" }),
    /business_continuity_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const plans = [{ id: "bcp-1", plan_key: "a", status: "draft" }];
  const groups = [{ status: "draft", count: 2 }, { status: "approved", count: 1 }];
  const { env, calls } = makeEnv({ planRows: plans, groupRows: groups });
  const overview = await service.listBusinessContinuityPlans(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.draft, 2);
  assert.equal(overview.counts.by_status.approved, 1);
  assert.deepEqual(overview.plans, plans);
  const listCall = calls.find((call) => call.kind === "all" && /FROM business_continuity_plans WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "bcp-1", status: "draft" }, { id: "bcp-1", status: "approved" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateBusinessContinuityStatus(env, "owner-a", "actor-a", "bcp-1", { status: "approved" });
  assert.equal(updated.status, "approved");
  const update = calls.find((call) => call.sql.startsWith("UPDATE business_continuity_plans"));
  assert.deepEqual(update.values, ["approved", "actor-a", "bcp-1", "owner-a", "draft"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO business_continuity_plan_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"draft"/);
  await assert.rejects(
    () => service.updateBusinessContinuityStatus(env, "owner-a", "actor-a", "bcp-1", { status: "deleted" }),
    /business_continuity_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "bcp-1", status: "draft" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateBusinessContinuityStatus(conflictEnv.env, "owner-a", "actor-a", "bcp-1", { status: "approved" }),
    /business_continuity_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "bcp-1", status: "draft" }, { id: "bcp-1", status: "draft" }] });
  const same = await service.updateBusinessContinuityStatus(sameEnv.env, "owner-a", "actor-a", "bcp-1", { status: "draft" });
  assert.equal(same.status, "draft", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateBusinessContinuityStatus(missingEnv.env, "owner-a", "actor-a", "bcp-x", { status: "approved" }), null);
});

test("business continuity routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/business-continuity-plans" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/business-continuity-plans" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/business-continuity-plans\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/business-continuity-plans\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createBusinessContinuityPlan(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateBusinessContinuityStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/business-continuity-plans$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/business-continuity-plans\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="business-continuity-form"'));
  assert.ok(html.includes('id="business-continuity-list"'));
  assert.ok(app.includes("loadBusinessContinuityPlans()"));
  assert.ok(app.includes("data-business-continuity-status"));
  assert.ok(app.includes('api("/api/business-continuity-plans"'));
  assert.ok(app.includes("escapeHtml(String(item.title"));
});