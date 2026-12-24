import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/infrastructure-dependency-service.ts", import.meta.url), "utf8");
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
          async first() {
            calls.push({ kind: "first", sql: this.sql, values: this.values });
            return firstRows[firstIndex++] ?? null;
          },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            // Match the queue by a distinguishing fragment of the SQL.
            const idx = allQueues.findIndex((q, i) => q.sqlTest(sql) && !q.consumed);
            const target = idx >= 0 ? idx : allQueues.findIndex((q, i) => q.sqlTest(sql));
            const queue = allQueues[target];
            const rows = queue ? (queue.rows[queueState[target]++ % queue.rows.length] ?? []) : [];
            return { results: rows };
          },
          async run() {
            calls.push({ kind: "run", sql: this.sql, values: this.values });
            return { meta: { changes: 1 } };
          }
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

test("migration 0045 defines owner-scoped infrastructure dependency edges with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0045_infrastructure_dependency_mapping.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_dependencies/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_dependency_events/);
  assert.match(sql, /CHECK\(source_resource_id <> target_resource_id\)/);
  assert.match(sql, /UNIQUE\(owner_id, source_resource_id, target_resource_id, dependency_type\)/);
  assert.match(sql, /REFERENCES resource_inventory\(id\) ON DELETE CASCADE/);
  assert.match(sql, /infrastructure_dependencies_endpoint_owner_insert/);
  assert.match(sql, /infrastructure_dependency_events_no_update/);
  assert.match(sql, /infrastructure_dependency_events_no_delete/);
  assert.match(sql, /dependency_type IN \('depends_on','binds','serves','routes_to'\)/);
});

test("dependency edges validate endpoints, reject self-references, cycles and duplicates", async () => {
  const service = await loadService();
  const resources = [{ id: "res-a" }, { id: "res-b" }];

  // Self-reference is rejected before any database access.
  const selfEnv = makeEnv();
  await assert.rejects(
    () => service.addInfrastructureDependency(selfEnv.env, "owner-a", "actor-a", { sourceResourceId: "res-a", targetResourceId: "res-a" }),
    /infra_dependency_self_reference/
  );
  assert.equal(selfEnv.calls.length, 0);

  // Unknown endpoints fail closed.
  const missingEnv = makeEnv({ allQueues: [{ sqlTest: (s) => /FROM resource_inventory/.test(s), rows: [[{ id: "res-a" }]] }] });
  await assert.rejects(
    () => service.addInfrastructureDependency(missingEnv.env, "owner-a", "actor-a", { sourceResourceId: "res-a", targetResourceId: "res-b" }),
    /infra_dependency_resource_not_found/
  );

  // Cycle: target already reaches the source transitively.
  const cycleEnv = makeEnv({
    allQueues: [
      { sqlTest: (s) => /FROM resource_inventory/.test(s), rows: [resources] },
      { sqlTest: (s) => /FROM infrastructure_dependencies WHERE owner_id = \? LIMIT/.test(s), rows: [[
        { id: "e1", source_resource_id: "res-b", target_resource_id: "res-c" },
        { id: "e2", source_resource_id: "res-c", target_resource_id: "res-a" }
      ]] }
    ]
  });
  await assert.rejects(
    () => service.addInfrastructureDependency(cycleEnv.env, "owner-a", "actor-a", { sourceResourceId: "res-a", targetResourceId: "res-b" }),
    /infra_dependency_cycle/
  );

  // Duplicate edge detection.
  const dupEnv = makeEnv({
    firstRows: [{ id: "existing-edge" }],
    allQueues: [
      { sqlTest: (s) => /FROM resource_inventory/.test(s), rows: [resources] },
      { sqlTest: (s) => /FROM infrastructure_dependencies WHERE owner_id = \? LIMIT/.test(s), rows: [[]] }
    ]
  });
  await assert.rejects(
    () => service.addInfrastructureDependency(dupEnv.env, "owner-a", "actor-a", { sourceResourceId: "res-a", targetResourceId: "res-b" }),
    /infra_dependency_duplicate/
  );

  // Happy path records the edge and its audit event atomically.
  // first() order: duplicate-check (null), then the post-batch re-read.
  const okEnv = makeEnv({
    firstRows: [null, { id: "edge-1", owner_id: "owner-a", source_resource_id: "res-a", target_resource_id: "res-b" }],
    allQueues: [
      { sqlTest: (s) => /FROM resource_inventory/.test(s), rows: [resources] },
      { sqlTest: (s) => /FROM infrastructure_dependencies WHERE owner_id = \? LIMIT/.test(s), rows: [[]] }
    ]
  });
  const created = await service.addInfrastructureDependency(okEnv.env, "owner-a", "actor-a", {
    sourceResourceId: "res-a", targetResourceId: "res-b", dependencyType: "binds", note: "Worker binds D1."
  });
  assert.equal(created.id, "edge-1");
  const inserts = okEnv.calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO infrastructure_dependencies/);
  assert.match(inserts[1].sql, /infrastructure_dependency\.created/);
  assert.equal(inserts[1].values[1], "owner-a");
});

test("graph read stays owner-scoped and bounded", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allQueues: [
      { sqlTest: (s) => /FROM resource_inventory WHERE owner_id = \?/.test(s), rows: [[{ id: "res-a", display_name: "A" }]] },
      { sqlTest: (s) => /FROM infrastructure_dependencies d JOIN resource_inventory/.test(s), rows: [[{ id: "e1" }]] }
    ]
  });
  const graph = await service.getInfrastructureDependencyGraph(env, "owner-a");
  assert.equal(graph.counts.nodes, 1);
  assert.equal(graph.counts.edges, 1);
  assert.equal(graph.truncated, false);
  const nodeCall = calls.find((call) => /FROM resource_inventory WHERE owner_id = \?/.test(call.sql));
  assert.ok(nodeCall.values.includes("owner-a"));
  assert.ok(nodeCall.values.includes(500));
});

test("removal is owner-scoped and records an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({ firstRows: [{ id: "edge-1" }], batchChanges: [1, 1] });
  assert.equal(await service.removeInfrastructureDependency(env, "owner-a", "actor-a", "edge-1"), true);
  const event = calls.find((call) => /infrastructure_dependency\.removed/.test(call.sql));
  assert.ok(event);

  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.removeInfrastructureDependency(missingEnv.env, "owner-a", "actor-a", "edge-x"), false);
});

test("infrastructure dependency routes, policy and migration chain stay connected", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  assert.ok(api.includes('path === "/api/infrastructure/dependencies" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/infrastructure/dependencies" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/dependencies\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/dependencies\\/([\\w-]+)$/)'));
  assert.ok(api.includes("addInfrastructureDependency(env, ownerId, actorSubject"));
  assert.ok(api.includes("removeInfrastructureDependency(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/dependencies$/]'));
  assert.ok(policy.includes('["DELETE", /^\\/api\\/infrastructure\\/dependencies\\/[\\w-]+$/]'));
});