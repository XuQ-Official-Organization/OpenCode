import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/configuration-drift-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ firstRows = [], allRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
          async all() { calls.push({ kind: "all", sql: this.sql, values: this.values }); return { results: allRows }; },
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch() { return []; }
    }
  };
  return { env, calls };
};

test("migration 0046 defines immutable owner-scoped configuration observations", async () => {
  const sql = await readFile(new URL("../migrations/0046_configuration_drift_detection.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_config_baselines/);
  assert.match(sql, /REFERENCES resource_inventory\(id\) ON DELETE CASCADE/);
  assert.match(sql, /json_valid\(config_json\)/);
  assert.match(sql, /length\(config_json\) <= 8192/);
  assert.match(sql, /infrastructure_config_baseline_owner_insert/);
  assert.match(sql, /infrastructure_config_baseline_immutable/);
  assert.match(sql, /earlier configuration baseline observations are retained/);
  assert.match(sql, /idx_infra_config_baselines_owner_resource/);
});

test("baseline recording validates resource ownership, payload shape and size", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordInfrastructureBaseline(missingEnv.env, "owner-a", "actor-a", { resourceId: "res-x", config: {} }),
    /config_baseline_resource_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "res-x" }, { id: "res-x" }] });
  await assert.rejects(
    () => service.recordInfrastructureBaseline(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", config: [1] }),
    /config_baseline_payload_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureBaseline(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", config: { k: "v".repeat(9000) } }),
    /config_baseline_too_large/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "obs-1", resource_id: "res-x", recorded_at: "2026-12-22 00:00:00" }] });
  const recorded = await service.recordInfrastructureBaseline(okEnv.env, "owner-a", "actor-a", { resourceId: "res-x", config: { b: 2, a: 1 } });
  assert.equal(recorded.id, "obs-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO infrastructure_config_baselines/);
  // Canonicalized storage: keys sorted deterministically.
  assert.equal(insert.values[3], '{"a":1,"b":2}');
});

test("drift report distinguishes the four evidence states deterministically", async () => {
  const service = await loadService();
  const none = await service.getInfrastructureDriftReport(makeEnv({ allRows: [] }).env, "owner-a", "res-x");
  assert.equal(none.state, "unavailable_evidence");
  assert.equal(none.observation_count, 0);

  const single = await service.getInfrastructureDriftReport(
    makeEnv({ allRows: [{ config_json: '{"a":1}', recorded_at: "t1" }] }).env, "owner-a", "res-x");
  assert.equal(single.state, "insufficient_observations");
  assert.equal(single.observation_count, 1);

  const clean = await service.getInfrastructureDriftReport(makeEnv({
    allRows: [
      { config_json: '{"b":2,"a":1}', recorded_at: "t2" },
      { config_json: '{"a":1,"b":2}', recorded_at: "t1" }
    ]
  }).env, "owner-a", "res-x");
  assert.equal(clean.state, "no_drift_detected", "key insertion order must not create drift");

  const drifted = await service.getInfrastructureDriftReport(makeEnv({
    allRows: [
      { config_json: '{"a":2,"c":3}', recorded_at: "t2" },
      { config_json: '{"a":1,"b":9}', recorded_at: "t1" }
    ]
  }).env, "owner-a", "res-x");
  assert.equal(drifted.state, "drift_detected");
  assert.deepEqual(drifted.changed, [{ key: "a", baseline: 1, current: 2 }]);
  assert.deepEqual(drifted.added, [{ key: "c", current: 3 }]);
  assert.deepEqual(drifted.removed, [{ key: "b", baseline: 9 }]);
  assert.equal(drifted.baseline_recorded_at, "t1");
  assert.equal(drifted.current_recorded_at, "t2");

  const nested = await service.getInfrastructureDriftReport(makeEnv({
    allRows: [
      { config_json: '{"cfg":{"x":1,"y":[1,2]}}', recorded_at: "t2" },
      { config_json: '{"cfg":{"y":[1,2],"x":1}}', recorded_at: "t1" }
    ]
  }).env, "owner-a", "res-x");
  assert.equal(nested.state, "no_drift_detected", "nested key order must canonicalize identically");
});

test("drift queries stay owner-scoped and bounded", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({ allRows: [] });
  await service.getInfrastructureDriftReport(env, "owner-a", "res-x");
  const query = calls.find((call) => call.kind === "all");
  assert.match(query.sql, /WHERE owner_id = \? AND resource_id = \?/);
  assert.match(query.sql, /ORDER BY recorded_at DESC, id DESC LIMIT 2/);
  assert.deepEqual(query.values, ["owner-a", "res-x"]);
});

test("configuration drift routes, policy and UI wiring stay connected", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/infrastructure/baselines" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/baselines\\/([\\w-]+)\\/drift$/)'));
  assert.ok(api.includes("recordInfrastructureBaseline(env, ownerId, actorSubject"));
  assert.ok(api.includes("getInfrastructureDriftReport(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/baselines$/]'));
  assert.ok(html.includes('id="config-baseline-form"'));
  assert.ok(html.includes('id="config-drift-report"'));
  assert.ok(app.includes('api("/api/infrastructure/baselines"'));
  assert.ok(app.includes('/drift"'));
  assert.ok(app.includes("insufficient_observations"));
  assert.ok(app.includes("unavailable_evidence"));
});