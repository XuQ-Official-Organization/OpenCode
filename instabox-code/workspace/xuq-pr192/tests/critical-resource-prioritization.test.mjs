import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/critical-resource-priority-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], priorityRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? priorityRows : groupRows;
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

test("migration 0077 defines the owner-scoped priority register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0077_critical_resource_prioritization.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS critical_resource_priorities/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS critical_resource_priority_events/);
  assert.match(sql, /priority_tier INTEGER NOT NULL CHECK\(priority_tier BETWEEN 1 AND 5\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'draft' CHECK\(status IN \('draft','active','retired'\)\)/);
  assert.match(sql, /resource_id TEXT REFERENCES resource_inventory\(id\) ON DELETE SET NULL/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_critical_resource_priorities_owner_label/);
  assert.match(sql, /critical_resource_priority_identity_immutable/);
  assert.match(sql, /critical_resource_priority_events_owner_insert/);
  assert.match(sql, /critical_resource_priority_events_no_update/);
  assert.match(sql, /critical_resource_priority_events_no_delete/);
});

test("priority creation validates label, tier, rationale, optional owner-checked resource linkage and duplicates", async () => {
  const service = await loadService();
  const priority = { id: "crp-1", owner_id: "owner-a", resource_label: "D1 scratch database", priority_tier: 1, status: "draft" };
  await assert.rejects(() => service.createCriticalResourcePriority(makeEnv().env, "owner-a", "actor-a", { resourceLabel: "  ", priorityTier: 1 }), /critical_resource_label_invalid/);
  await assert.rejects(() => service.createCriticalResourcePriority(makeEnv().env, "owner-a", "actor-a", { resourceLabel: "x", priorityTier: 0 }), /critical_resource_tier_invalid/);
  await assert.rejects(() => service.createCriticalResourcePriority(makeEnv().env, "owner-a", "actor-a", { resourceLabel: "x", priorityTier: 6 }), /critical_resource_tier_invalid/);
  await assert.rejects(() => service.createCriticalResourcePriority(makeEnv().env, "owner-a", "actor-a", { resourceLabel: "x", priorityTier: 1.5 }), /critical_resource_tier_invalid/);
  await assert.rejects(() => service.createCriticalResourcePriority(makeEnv().env, "owner-a", "actor-a", { resourceLabel: "x", priorityTier: 1, criticalityRationale: "r".repeat(501) }), /critical_resource_rationale_invalid/);

  const resourceMissing = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.createCriticalResourcePriority(resourceMissing.env, "owner-a", "actor-a", { resourceLabel: "x", resourceId: "res-x", priorityTier: 1 }),
    /critical_resource_resource_not_found/
  );

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createCriticalResourcePriority(dupEnv.env, "owner-a", "actor-a", { resourceLabel: "Dup", priorityTier: 1 }),
    /critical_resource_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, priority] });
  const created = await service.createCriticalResourcePriority(env, "owner-a", "actor-a", { resourceLabel: "D1 scratch database", priorityTier: 1, criticalityRationale: "Blocks all scratch validation" });
  assert.equal(created.id, "crp-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO critical_resource_priorities/);
  assert.equal(inserts[0].values[3], null, "unlinked priorities bind NULL resource id");
  assert.equal(inserts[0].values[4], 1);
  assert.match(inserts[1].sql, /'critical_resource_priority\.created'/);

  const linkedEnv = makeEnv({ batchChanges: [1], firstRows: [{ id: "res-a" }, null, priority] });
  await service.createCriticalResourcePriority(linkedEnv.env, "owner-a", "actor-a", { resourceLabel: "Linked", resourceId: "res-a", priorityTier: 2 });
  assert.ok(linkedEnv.calls.some((call) => call.kind === "batch" && call.values.includes("res-a")), "linked priority binds the owner-checked resource id");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createCriticalResourcePriority(env, "owner-a", "actor-a", { resourceLabel: "Nope", priorityTier: 1 }),
    /critical_resource_create_failed/
  );
});

test("register overview orders by tier, aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const priorities = [{ id: "crp-1", resource_label: "A", priority_tier: 1, resource_name: "Res A" }];
  const groups = [{ status: "draft", count: 2 }, { status: "active", count: 1 }];
  const { env, calls } = makeEnv({ priorityRows: priorities, groupRows: groups });
  const overview = await service.listCriticalResourcePriorities(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.draft, 2);
  assert.equal(overview.counts.by_status.active, 1);
  assert.deepEqual(overview.priorities, priorities);
  const listCall = calls.find((call) => call.kind === "all" && /FROM critical_resource_priorities p/.test(call.sql));
  assert.ok(listCall);
  assert.match(listCall.sql, /LEFT JOIN resource_inventory r ON r\.id = p\.resource_id AND r\.owner_id = p\.owner_id/, "resource join stays owner-scoped");
  assert.match(listCall.sql, /ORDER BY p\.priority_tier/, "register orders by tier");
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "crp-1", status: "draft" }, { id: "crp-1", status: "active" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateCriticalResourcePriorityStatus(env, "owner-a", "actor-a", "crp-1", { status: "active" });
  assert.equal(updated.status, "active");
  const update = calls.find((call) => call.sql.startsWith("UPDATE critical_resource_priorities"));
  assert.deepEqual(update.values, ["active", "actor-a", "crp-1", "owner-a", "draft"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO critical_resource_priority_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"draft"/);
  await assert.rejects(
    () => service.updateCriticalResourcePriorityStatus(env, "owner-a", "actor-a", "crp-1", { status: "deleted" }),
    /critical_resource_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "crp-1", status: "draft" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateCriticalResourcePriorityStatus(conflictEnv.env, "owner-a", "actor-a", "crp-1", { status: "active" }),
    /critical_resource_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "crp-1", status: "draft" }, { id: "crp-1", status: "draft" }] });
  const same = await service.updateCriticalResourcePriorityStatus(sameEnv.env, "owner-a", "actor-a", "crp-1", { status: "draft" });
  assert.equal(same.status, "draft", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateCriticalResourcePriorityStatus(missingEnv.env, "owner-a", "actor-a", "crp-x", { status: "active" }), null);
});

test("critical resource priority routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/critical-resource-priorities" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/critical-resource-priorities" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/critical-resource-priorities\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/critical-resource-priorities\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createCriticalResourcePriority(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateCriticalResourcePriorityStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/critical-resource-priorities$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/critical-resource-priorities\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="critical-resource-priority-form"'));
  assert.ok(html.includes('id="critical-resource-priority-list"'));
  assert.ok(app.includes("loadCriticalResourcePriorities()"));
  assert.ok(app.includes("data-critical-resource-status"));
  assert.ok(app.includes('api("/api/critical-resource-priorities"'));
  assert.ok(app.includes("escapeHtml(String(item.resource_label"));
});