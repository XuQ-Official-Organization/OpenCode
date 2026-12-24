import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/infrastructure-deployment-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ firstRows = [], allQueues = [], batchChanges = [1] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  const queueState = allQueues.map(() => 0);
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            const target = allQueues.findIndex((q) => q.sqlTest(sql));
            const queue = allQueues[target];
            if (!queue) return { results: [] };
            const rows = queue.rows[queueState[target]++ % queue.rows.length] ?? [];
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

test("migration 0047 defines the owner-scoped deployment register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0047_infrastructure_deployment_management.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_deployments/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_deployment_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'planned' CHECK\(status IN \('planned','in_progress','succeeded','failed','rolled_back'\)\)/);
  assert.match(sql, /REFERENCES resource_inventory\(id\) ON DELETE CASCADE/);
  assert.match(sql, /infrastructure_deployments_endpoint_owner_insert/);
  assert.match(sql, /infrastructure_deployments_identity_immutable/);
  assert.match(sql, /infrastructure_deployment_events_owner_insert/);
  assert.match(sql, /infrastructure_deployment_events_no_update/);
  assert.match(sql, /infrastructure_deployment_events_no_delete/);
});

test("deployment creation validates the resource, version reference and notes", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.createInfrastructureDeployment(missingEnv.env, "owner-a", "actor-a", { resourceId: "res-x", versionRef: "v1" }),
    /infra_deployment_resource_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "res-x" }] });
  await assert.rejects(
    () => service.createInfrastructureDeployment(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", versionRef: "  " }),
    /infra_deployment_version_invalid/
  );
  await assert.rejects(
    () => service.createInfrastructureDeployment(invalidEnv.env, "owner-a", "actor-a", { resourceId: "res-x", versionRef: "v1", notes: "n".repeat(501) }),
    /infra_deployment_notes_invalid/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "res-x" }, { id: "dep-1", owner_id: "owner-a", status: "planned" }] });
  const created = await service.createInfrastructureDeployment(okEnv.env, "owner-a", "actor-a", { resourceId: "res-x", versionRef: "worker-v42", notes: "Rolling release." });
  assert.equal(created.id, "dep-1");
  const inserts = okEnv.calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO infrastructure_deployments/);
  assert.equal(inserts[0].values[2], "res-x");
  assert.match(inserts[1].sql, /infrastructure_deployment\.created/);
  assert.equal(inserts[1].values[1], "owner-a");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ firstRows: [{ id: "res-x" }, null], batchChanges: [0] });
  await assert.rejects(
    () => service.createInfrastructureDeployment(env, "owner-a", "actor-a", { resourceId: "res-x", versionRef: "v1" }),
    /infra_deployment_create_failed/
  );
});

test("status transitions use compare-and-swap with append-only events", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "dep-1", status: "planned" }, { id: "dep-1", status: "in_progress" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateInfrastructureDeploymentStatus(env, "owner-a", "actor-a", "dep-1", { status: "in_progress" });
  assert.equal(updated.status, "in_progress");
  const update = calls.find((call) => call.sql.startsWith("UPDATE infrastructure_deployments"));
  assert.deepEqual(update.values, ["in_progress", "", "actor-a", "dep-1", "owner-a", "planned"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO infrastructure_deployment_events/.test(call.sql));
  assert.match(String(event.values[4]), /"from":"planned"/);

  await assert.rejects(
    () => service.updateInfrastructureDeploymentStatus(env, "owner-a", "actor-a", "dep-1", { status: "exploded" }),
    /infra_deployment_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "dep-1", status: "planned" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateInfrastructureDeploymentStatus(conflictEnv.env, "owner-a", "actor-a", "dep-1", { status: "succeeded" }),
    /infra_deployment_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateInfrastructureDeploymentStatus(missingEnv.env, "owner-a", "actor-a", "dep-x", { status: "succeeded" }), null);
});

test("register listing stays owner-scoped and aggregates status counts", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allQueues: [
      { sqlTest: (s) => /FROM infrastructure_deployments d JOIN/.test(s), rows: [[{ id: "dep-1", status: "planned" }]] },
      { sqlTest: (s) => /GROUP BY status/.test(s), rows: [[{ status: "planned", count: 2 }, { status: "succeeded", count: 5 }]] }
    ]
  });
  const overview = await service.listInfrastructureDeployments(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 7);
  assert.equal(overview.counts.by_status.planned, 2);
  assert.equal(overview.counts.by_status.succeeded, 5);
  assert.equal(overview.counts.by_status.in_progress, 0);
  const listCall = calls.find((call) => /FROM infrastructure_deployments d JOIN/.test(call.sql));
  assert.equal(listCall.values[0], "owner-a");
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  const filtered = await service.listInfrastructureDeployments(env, "owner-a", { resourceId: "res-x", status: "failed" });
  const filteredCall = calls.filter((call) => /d\.resource_id = \?/.test(call.sql) && /d\.status = \?/.test(call.sql)).pop();
  assert.ok(filteredCall, "filters are parameterized");
  assert.ok(filteredCall.sql.includes("d.owner_id = ?"), "filters stay owner-scoped");
});

test("deployment routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/infrastructure/deployments" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/infrastructure/deployments" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/deployments\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/deployments\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createInfrastructureDeployment(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateInfrastructureDeploymentStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/deployments$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/infrastructure\\/deployments\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="infra-deployment-form"'));
  assert.ok(html.includes('id="infra-deployment-list"'));
  assert.ok(app.includes("loadInfraDeployments()"));
  assert.ok(app.includes("data-infra-deployment-status"));
  assert.ok(app.includes('api("/api/infrastructure/deployments"'));
  assert.ok(app.includes("escapeHtml(String(item.resource_name"));
});