import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/infrastructure-health-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ firstRows = [], allRows = [], firstResult = null } = {}) => {
  const calls = [];
  let firstIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstIndex === 0 && firstResult !== null ? firstResult : (firstRows[firstIndex++] ?? null); },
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

test("migration 0048 defines immutable owner-scoped health observations", async () => {
  const sql = await readFile(new URL("../migrations/0048_infrastructure_health_monitoring.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_health_observations/);
  assert.match(sql, /state TEXT NOT NULL CHECK\(state IN \('healthy','degraded','down','unknown','attention'\)\)/);
  assert.match(sql, /REFERENCES resource_inventory\(id\) ON DELETE CASCADE/);
  assert.match(sql, /json_valid\(details_json\)/);
  assert.match(sql, /infrastructure_health_observation_owner_insert/);
  assert.match(sql, /infrastructure_health_observation_immutable/);
  assert.match(sql, /infrastructure_health_observation_no_delete/);
});

test("health observation recording validates resource, state and details size", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordInfrastructureHealthObservation(missingEnv.env, "owner-a", "actor-a", { resourceId: "res-x", state: "healthy" }),
    /infra_health_resource_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "res-x" }, { id: "res-x" }] });
  await assert.rejects(
    () => service.recordInfrastructureHealthObservation(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", state: "exploded" }),
    /infra_health_state_invalid/
  );
  await assert.rejects(
    () => service.recordInfrastructureHealthObservation(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", state: "down", details: { blob: "x".repeat(3000) } }),
    /infra_health_details_too_large/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "obs-1", resource_id: "res-x", state: "degraded", recorded_at: "t1" }] });
  const recorded = await service.recordInfrastructureHealthObservation(okEnv.env, "owner-a", "actor-a", { resourceId: "res-x", state: "degraded", details: { latency_ms: 900 } });
  assert.equal(recorded.id, "obs-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO infrastructure_health_observations/);
  assert.equal(insert.values[3], "degraded");
  assert.equal(insert.values[1], "owner-a");
});

test("health overview aggregates newest-state counts owner-scoped", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [
      { resource_id: "res-a", current_state: "down", recorded_at: "t2", display_name: "A" },
      { resource_id: "res-b", current_state: "healthy", recorded_at: "t2", display_name: "B" }
    ],
    firstResult: { total_observations: 5 }
  });
  const overview = await service.getInfrastructureHealthOverview(env, "owner-a");
  assert.equal(overview.counts.resources_observed, 2);
  assert.equal(overview.counts.by_state.down, 1);
  assert.equal(overview.counts.by_state.healthy, 1);
  assert.equal(overview.counts.total_observations, 5);
  const latestCall = calls.find((call) => /MAX\(o2\.recorded_at\)/.test(call.sql));
  assert.ok(latestCall);
  assert.equal(latestCall.values[0], "owner-a", "latest-state query stays owner-scoped");
  assert.match(latestCall.sql, /o\.owner_id = \?/);
});

test("history queries are owner-scoped, bounded and input-guarded", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({ allRows: [{ id: "obs-1", state: "healthy" }] });
  const history = await service.listInfrastructureHealthHistory(env, "owner-a", "res-x", 9999);
  assert.equal(history.length, 1);
  const query = calls.find((call) => /WHERE owner_id = \? AND resource_id = \?/.test(call.sql));
  assert.ok(query);
  assert.equal(query.values[2], 200, "limit clamps to 200");
  assert.deepEqual(await service.listInfrastructureHealthHistory(env, "owner-a", ""), []);
  assert.deepEqual(await service.listInfrastructureHealthHistory(env, "owner-a", "x".repeat(200)), []);
});

test("infrastructure health routes, policy and UI wiring stay connected", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/infrastructure/health" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/infrastructure/health" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/health\\/([\\w-]+)$/)'));
  assert.ok(api.includes("recordInfrastructureHealthObservation(env, ownerId, actorSubject"));
  assert.ok(api.includes("getInfrastructureHealthOverview(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/health$/]'));
  assert.ok(html.includes('id="infra-health-form"'));
  assert.ok(html.includes('id="infra-health-list"'));
  assert.ok(app.includes("loadInfraHealth()"));
  assert.ok(app.includes("data-infra-health-history"));
  assert.ok(app.includes('api("/api/infrastructure/health"'));
  assert.ok(app.includes("escapeHtml(String(item.display_name"));
});