import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/reliability-objective-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], objectiveRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? objectiveRows : groupRows;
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

test("migration 0068 defines the owner-scoped objective register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0068_reliability_objectives.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS reliability_objectives/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS reliability_objective_events/);
  assert.match(sql, /target_metric TEXT NOT NULL CHECK\(target_metric IN \('availability_percent','latency_ms','error_rate_percent','throughput_rps','other'\)\)/);
  assert.match(sql, /comparison TEXT NOT NULL DEFAULT 'at_least' CHECK\(comparison IN \('at_least','at_most','exact'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','paused','retired'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_reliability_objectives_owner_key/);
  assert.match(sql, /reliability_objective_identity_immutable/);
  assert.match(sql, /reliability_objective_events_owner_insert/);
  assert.match(sql, /reliability_objective_events_no_update/);
  assert.match(sql, /reliability_objective_events_no_delete/);
});

test("objective creation validates key, title, metric, value, comparison and unit, and rejects duplicates", async () => {
  const service = await loadService();
  const objective = { id: "obj-1", owner_id: "owner-a", objective_key: "api_availability_slo", status: "active" };
  await assert.rejects(() => service.createReliabilityObjective(makeEnv().env, "owner-a", "actor-a", { objectiveKey: "  ", title: "T", targetMetric: "availability_percent", targetValue: 1 }), /reliability_objective_key_invalid/);
  await assert.rejects(() => service.createReliabilityObjective(makeEnv().env, "owner-a", "actor-a", { objectiveKey: "k", title: "  ", targetMetric: "availability_percent", targetValue: 1 }), /reliability_objective_title_invalid/);
  await assert.rejects(() => service.createReliabilityObjective(makeEnv().env, "owner-a", "actor-a", { objectiveKey: "k", title: "T", targetMetric: "jitter", targetValue: 1 }), /reliability_objective_metric_invalid/);
  await assert.rejects(() => service.createReliabilityObjective(makeEnv().env, "owner-a", "actor-a", { objectiveKey: "k", title: "T", targetMetric: "availability_percent", targetValue: "x" }), /reliability_objective_value_invalid/);
  await assert.rejects(() => service.createReliabilityObjective(makeEnv().env, "owner-a", "actor-a", { objectiveKey: "k", title: "T", targetMetric: "availability_percent", targetValue: 1, comparison: "roughly" }), /reliability_objective_comparison_invalid/);
  await assert.rejects(() => service.createReliabilityObjective(makeEnv().env, "owner-a", "actor-a", { objectiveKey: "k", title: "T", targetMetric: "availability_percent", targetValue: 1, unit: "u".repeat(41) }), /reliability_objective_unit_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createReliabilityObjective(dupEnv.env, "owner-a", "actor-a", { objectiveKey: "Dup", title: "T", targetMetric: "availability_percent", targetValue: 1 }),
    /reliability_objective_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, objective] });
  const created = await service.createReliabilityObjective(env, "owner-a", "actor-a", { objectiveKey: "api_availability_slo", title: "99.9% API availability", targetMetric: "availability_percent", targetValue: 99.9, unit: "%" });
  assert.equal(created.id, "obj-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO reliability_objectives/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[6], "at_least", "default comparison is at_least");
  assert.match(inserts[1].sql, /'reliability_objective\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createReliabilityObjective(env, "owner-a", "actor-a", { objectiveKey: "k", title: "T", targetMetric: "availability_percent", targetValue: 1 }),
    /reliability_objective_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const objectives = [{ id: "obj-1", objective_key: "a", status: "active" }];
  const groups = [{ status: "active", count: 2 }, { status: "retired", count: 1 }];
  const { env, calls } = makeEnv({ objectiveRows: objectives, groupRows: groups });
  const overview = await service.listReliabilityObjectives(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.retired, 1);
  assert.deepEqual(overview.objectives, objectives);
  const listCall = calls.find((call) => call.kind === "all" && /FROM reliability_objectives WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "obj-1", status: "active" }, { id: "obj-1", status: "paused" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateReliabilityObjectiveStatus(env, "owner-a", "actor-a", "obj-1", { status: "paused" });
  assert.equal(updated.status, "paused");
  const update = calls.find((call) => call.sql.startsWith("UPDATE reliability_objectives"));
  assert.deepEqual(update.values, ["paused", "actor-a", "obj-1", "owner-a", "active"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO reliability_objective_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"active"/);
  await assert.rejects(
    () => service.updateReliabilityObjectiveStatus(env, "owner-a", "actor-a", "obj-1", { status: "deleted" }),
    /reliability_objective_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "obj-1", status: "active" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateReliabilityObjectiveStatus(conflictEnv.env, "owner-a", "actor-a", "obj-1", { status: "retired" }),
    /reliability_objective_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "obj-1", status: "active" }, { id: "obj-1", status: "active" }] });
  const same = await service.updateReliabilityObjectiveStatus(sameEnv.env, "owner-a", "actor-a", "obj-1", { status: "active" });
  assert.equal(same.status, "active", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateReliabilityObjectiveStatus(missingEnv.env, "owner-a", "actor-a", "obj-x", { status: "active" }), null);
});

test("reliability objective routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/reliability-objectives" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/reliability-objectives" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/reliability-objectives\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/reliability-objectives\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createReliabilityObjective(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateReliabilityObjectiveStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/reliability-objectives$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/reliability-objectives\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="reliability-objective-form"'));
  assert.ok(html.includes('id="reliability-objective-list"'));
  assert.ok(app.includes("loadReliabilityObjectives()"));
  assert.ok(app.includes("data-reliability-objective-status"));
  assert.ok(app.includes('api("/api/reliability-objectives"'));
  assert.ok(app.includes("escapeHtml(String(item.title"));
});