import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/regression-alert-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], alertRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? alertRows : groupRows;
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

test("migration 0069 defines the owner-scoped regression alert register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0069_regression_detection.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS regression_alerts/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS regression_alert_events/);
  assert.match(sql, /alert_status TEXT NOT NULL DEFAULT 'detected' CHECK\(alert_status IN \('detected','confirmed','false_positive','resolved'\)\)/);
  assert.match(sql, /observed_delta REAL/);
  assert.match(sql, /regression_alert_identity_immutable/);
  assert.match(sql, /regression_alert_events_owner_insert/);
  assert.match(sql, /regression_alert_events_no_update/);
  assert.match(sql, /regression_alert_events_no_delete/);
});

test("alert creation validates key, title, baseline, notes and delta", async () => {
  const service = await loadService();
  const alert = { id: "alert-1", owner_id: "owner-a", benchmark_key: "task_api_latency", alert_status: "detected" };
  await assert.rejects(() => service.createRegressionAlert(makeEnv().env, "owner-a", "actor-a", { benchmarkKey: "  ", alertTitle: "T" }), /regression_alert_key_invalid/);
  await assert.rejects(() => service.createRegressionAlert(makeEnv().env, "owner-a", "actor-a", { benchmarkKey: "k", alertTitle: "  " }), /regression_alert_title_invalid/);
  await assert.rejects(() => service.createRegressionAlert(makeEnv().env, "owner-a", "actor-a", { benchmarkKey: "k", alertTitle: "T", baselineRef: "b".repeat(121) }), /regression_alert_baseline_invalid/);
  await assert.rejects(() => service.createRegressionAlert(makeEnv().env, "owner-a", "actor-a", { benchmarkKey: "k", alertTitle: "T", notes: "n".repeat(501) }), /regression_alert_notes_invalid/);
  await assert.rejects(() => service.createRegressionAlert(makeEnv().env, "owner-a", "actor-a", { benchmarkKey: "k", alertTitle: "T", observedDelta: "x" }), /regression_alert_delta_invalid/);

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [alert] });
  const created = await service.createRegressionAlert(env, "owner-a", "actor-a", { benchmarkKey: "task_api_latency", alertTitle: "p95 latency regressed 40%", observedDelta: 70 });
  assert.equal(created.id, "alert-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO regression_alerts/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[4], 70);
  assert.match(inserts[1].sql, /'regression_alert\.created'/);

  const noDeltaEnv = makeEnv({ batchChanges: [1], firstRows: [alert] });
  await service.createRegressionAlert(noDeltaEnv.env, "owner-a", "actor-a", { benchmarkKey: "k", alertTitle: "T" });
  const noDeltaInsert = noDeltaEnv.calls.find((call) => call.kind === "batch" && /INSERT INTO regression_alerts/.test(call.sql));
  assert.equal(noDeltaInsert.values[4], null, "missing delta binds NULL");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createRegressionAlert(env, "owner-a", "actor-a", { benchmarkKey: "k", alertTitle: "T" }),
    /regression_alert_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts, filters and clamps limits", async () => {
  const service = await loadService();
  const alerts = [{ id: "alert-1", alert_title: "A", alert_status: "detected" }];
  const groups = [{ alert_status: "detected", count: 2 }, { alert_status: "resolved", count: 1 }];
  const { env, calls } = makeEnv({ alertRows: alerts, groupRows: groups });
  const overview = await service.listRegressionAlerts(env, "owner-a", { status: "detected", benchmarkKey: "k", limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.detected, 2);
  assert.equal(overview.counts.by_status.resolved, 1);
  assert.deepEqual(overview.alerts, alerts);
  const listCall = calls.find((call) => call.kind === "all" && /FROM regression_alerts WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("alert_status = ?"));
  assert.ok(listCall.sql.includes("benchmark_key = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "alert-1", alert_status: "detected" }, { id: "alert-1", alert_status: "confirmed" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateRegressionAlertStatus(env, "owner-a", "actor-a", "alert-1", { status: "confirmed" });
  assert.equal(updated.alert_status, "confirmed");
  const update = calls.find((call) => call.sql.startsWith("UPDATE regression_alerts"));
  assert.deepEqual(update.values, ["confirmed", "actor-a", "alert-1", "owner-a", "detected"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO regression_alert_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"detected"/);
  await assert.rejects(
    () => service.updateRegressionAlertStatus(env, "owner-a", "actor-a", "alert-1", { status: "ignored" }),
    /regression_alert_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "alert-1", alert_status: "detected" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateRegressionAlertStatus(conflictEnv.env, "owner-a", "actor-a", "alert-1", { status: "resolved" }),
    /regression_alert_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "alert-1", alert_status: "detected" }, { id: "alert-1", alert_status: "detected" }] });
  const same = await service.updateRegressionAlertStatus(sameEnv.env, "owner-a", "actor-a", "alert-1", { status: "detected" });
  assert.equal(same.alert_status, "detected", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateRegressionAlertStatus(missingEnv.env, "owner-a", "actor-a", "alert-x", { status: "resolved" }), null);
});

test("regression alert routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/regression-alerts" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/regression-alerts" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/regression-alerts\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/regression-alerts\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createRegressionAlert(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateRegressionAlertStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/regression-alerts$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/regression-alerts\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="regression-alert-form"'));
  assert.ok(html.includes('id="regression-alert-list"'));
  assert.ok(app.includes("loadRegressionAlerts()"));
  assert.ok(app.includes("data-regression-alert-status"));
  assert.ok(app.includes('api("/api/regression-alerts"'));
  assert.ok(app.includes("escapeHtml(String(item.alert_title"));
});