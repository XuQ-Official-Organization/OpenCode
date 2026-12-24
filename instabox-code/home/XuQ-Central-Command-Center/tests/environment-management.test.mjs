import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/environment-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ firstRows = [], allRows = [], runChanges = 1 } = {}) => {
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
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: runChanges } }; }
        };
        return statement;
      },
      async batch() { return []; }
    }
  };
  return { env, calls };
};

test("migration 0049 defines the owner-scoped environment registry", async () => {
  const sql = await readFile(new URL("../migrations/0049_environment_management.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_environments/);
  assert.match(sql, /environment_type TEXT NOT NULL DEFAULT 'development' CHECK\(environment_type IN \('production','staging','development','administration','documentation','other'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','inactive','archived'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_infra_environments_owner_name/);
  assert.match(sql, /infrastructure_environments_identity_immutable/);
  // The classification must stay consistent with the resource inventory.
  const inventory = await readFile(new URL("../migrations/0002_core_schema.sql", import.meta.url), "utf8").catch(() => "");
  if (inventory) assert.ok(inventory.includes("production"), "inventory classification reference");
});

test("environment creation validates name, type, description and duplicates", async () => {
  const service = await loadService();
  const dupEnv = makeEnv({ firstRows: [{ id: "env-x" }] });
  await assert.rejects(
    () => service.createInfrastructureEnvironment(dupEnv.env, "owner-a", "actor-a", { name: "Production" }),
    /environment_duplicate/
  );
  const invalidEnv = makeEnv({ firstRows: [null, null, null] });
  await assert.rejects(
    () => service.createInfrastructureEnvironment(invalidEnv.env, "owner-a", "actor-a", { name: "  " }),
    /environment_name_invalid/
  );
  await assert.rejects(
    () => service.createInfrastructureEnvironment(invalidEnv.env, "owner-a", "actor-a", { name: "Prod", environmentType: "qa" }),
    /environment_type_invalid/
  );
  await assert.rejects(
    () => service.createInfrastructureEnvironment(invalidEnv.env, "owner-a", "actor-a", { name: "Prod", description: "d".repeat(501) }),
    /environment_description_invalid/
  );
  const okEnv = makeEnv({ firstRows: [null, { id: "env-1", owner_id: "owner-a", name: "Prod", status: "active" }] });
  const created = await service.createInfrastructureEnvironment(okEnv.env, "owner-a", "actor-a", { name: "Prod", environmentType: "production", description: "Live traffic." });
  assert.equal(created.id, "env-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO infrastructure_environments/);
  assert.deepEqual(insert.values.slice(1, 4), ["owner-a", "Prod", "production"]);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ firstRows: [null, null], runChanges: 0 });
  await assert.rejects(
    () => service.createInfrastructureEnvironment(env, "owner-a", "actor-a", { name: "Prod" }),
    /environment_create_failed/
  );
});

test("lifecycle updates are compare-and-swap, owner-scoped and validation-guarded", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "env-1", status: "active", description: "Live." }, { id: "env-1", status: "inactive", description: "Live." }]
  });
  const updated = await service.updateInfrastructureEnvironment(env, "owner-a", "actor-a", "env-1", { status: "inactive" });
  assert.equal(updated.status, "inactive");
  const update = calls.find((call) => call.sql.startsWith("UPDATE infrastructure_environments"));
  assert.deepEqual(update.values, ["inactive", "Live.", "actor-a", "env-1", "owner-a", "active"], "CAS pins the prior status");

  await assert.rejects(
    () => service.updateInfrastructureEnvironment(env, "owner-a", "actor-a", "env-1", { status: "retired" }),
    /environment_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "env-1", status: "active", description: "" }], runChanges: 0 });
  await assert.rejects(
    () => service.updateInfrastructureEnvironment(conflictEnv.env, "owner-a", "actor-a", "env-1", { status: "archived" }),
    /environment_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateInfrastructureEnvironment(missingEnv.env, "owner-a", "actor-a", "env-x", { status: "archived" }), null);
});

test("registry listing stays owner-scoped and aggregates counts", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [{ status: "active", environment_type: "production", count: 2 }, { status: "archived", environment_type: "other", count: 3 }]
  });
  const overview = await service.listInfrastructureEnvironments(env, "owner-a");
  assert.equal(overview.counts.total, 5);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.archived, 3);
  assert.equal(overview.counts.by_type.production, 2);
  const totalsCall = calls.find((call) => /GROUP BY status, environment_type/.test(call.sql));
  assert.equal(totalsCall.values[0], "owner-a");
  const filtered = await service.listInfrastructureEnvironments(env, "owner-a", { status: "active", limit: 9999 });
  const listCall = calls.filter((call) => /FROM infrastructure_environments WHERE/.test(call.sql) && /status = \?/.test(call.sql)).pop();
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("owner_id = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
});

test("environment routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/infrastructure/environments" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/infrastructure/environments" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/environments\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createInfrastructureEnvironment(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateInfrastructureEnvironment(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/environments$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/infrastructure\\/environments\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="infra-environment-form"'));
  assert.ok(html.includes('id="infra-environment-list"'));
  assert.ok(app.includes("loadInfraEnvironments()"));
  assert.ok(app.includes("data-infra-environment-status"));
  assert.ok(app.includes('api("/api/infrastructure/environments"'));
  assert.ok(app.includes("escapeHtml(String(item.name"));
});