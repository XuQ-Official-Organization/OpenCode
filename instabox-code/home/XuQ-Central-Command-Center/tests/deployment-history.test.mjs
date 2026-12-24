import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/deployment-history-service.ts", import.meta.url), "utf8");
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

test("migration 0073 defines immutable owner-scoped deployment history", async () => {
  const sql = await readFile(new URL("../migrations/0073_deployment_history.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS release_deployment_history/);
  assert.match(sql, /outcome TEXT NOT NULL CHECK\(outcome IN \('success','failed','rolled_back'\)\)/);
  assert.match(sql, /release_deployment_history_immutable/);
  assert.match(sql, /release_deployment_history_no_delete/);
});

test("history recording validates release ref, environment, outcome and notes", async () => {
  const service = await loadService();
  const entry = { id: "dep-1", owner_id: "owner-a", release_ref: "release 2026-12", environment: "staging", outcome: "success" };
  await assert.rejects(() => service.recordReleaseDeployment(makeEnv().env, "owner-a", "actor-a", { releaseRef: "  ", environment: "staging", outcome: "success" }), /deployment_history_ref_invalid/);
  await assert.rejects(() => service.recordReleaseDeployment(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", environment: "  ", outcome: "success" }), /deployment_history_environment_invalid/);
  await assert.rejects(() => service.recordReleaseDeployment(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", environment: "staging", outcome: "exploded" }), /deployment_history_outcome_invalid/);
  await assert.rejects(() => service.recordReleaseDeployment(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", environment: "staging", outcome: "success", notes: "n".repeat(501) }), /deployment_history_notes_invalid/);
  const { env, calls } = makeEnv({ firstRows: [entry] });
  const recorded = await service.recordReleaseDeployment(env, "owner-a", "actor-a", { releaseRef: "release 2026-12", environment: "staging", outcome: "success", notes: "Canary clean" });
  assert.equal(recorded.id, "dep-1");
  const insert = calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO release_deployment_history/);
  assert.equal(insert.values[1], "owner-a");
  assert.equal(insert.values[4], "success");
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/INSERT INTO release_deployment_history/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  };
  await assert.rejects(
    () => service.recordReleaseDeployment(env, "owner-a", "actor-a", { releaseRef: "r", environment: "staging", outcome: "success" }),
    /deployment_history_record_failed/
  );
});

test("listing derives latest-per-release deterministically from newest-first rows", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [
      { id: "dep-3", release_ref: "r2", environment: "production", outcome: "failed", recorded_at: "t3" },
      { id: "dep-2", release_ref: "r1", environment: "staging", outcome: "success", recorded_at: "t2" },
      { id: "dep-1", release_ref: "r1", environment: "production", outcome: "rolled_back", recorded_at: "t1" }
    ]
  });
  const overview = await service.listReleaseDeploymentHistory(env, "owner-a", { environment: "production", limit: 9999 });
  assert.equal(overview.entries.length, 3);
  assert.deepEqual(overview.latest_by_release.map((row) => [row.release_ref, row.outcome]), [["r2", "failed"], ["r1", "success"]], "first newest-first occurrence per release wins");
  const query = calls.find((call) => call.kind === "all");
  assert.equal(query.values[0], "owner-a");
  assert.ok(query.sql.includes("environment = ?"));
  assert.ok(query.sql.includes("ORDER BY recorded_at DESC"));
  assert.equal(query.values[query.values.length - 1], 200, "limit clamps to 200");
});

test("deployment history routes, policy and UI wiring stay connected end to end (immutable surface)", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/release-deployments" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/release-deployments" && request.method === "POST"'));
  assert.ok(api.includes("recordReleaseDeployment(env, ownerId, actorSubject"));
  assert.ok(api.includes("listReleaseDeploymentHistory(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/release-deployments$/]'));
  // Immutable surface: no update/delete route or policy entry exists.
  assert.ok(!api.includes('path === "/api/release-deployments" && request.method === "PATCH"'));
  assert.ok(!api.includes('path === "/api/release-deployments" && request.method === "DELETE"'));
  assert.ok(!policy.includes("release-deployments") || policy.match(/release-deployments/g).length === 1, "only the POST mutation is policy-listed");
  assert.ok(html.includes('id="deployment-history-form"'));
  assert.ok(html.includes('id="deployment-history-list"'));
  assert.ok(app.includes("loadDeploymentHistory()"));
  assert.ok(app.includes('api("/api/release-deployments"'));
  assert.ok(app.includes("escapeHtml(String(item.release_ref"));
  assert.ok(!app.includes("data-deployment-history-status"), "no lifecycle actions on immutable history");
});