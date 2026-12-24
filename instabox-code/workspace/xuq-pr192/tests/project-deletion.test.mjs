import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

import { writeFile as __writeTempModule, unlink as __unlinkTempModule } from "node:fs/promises";
import { join as __tempModuleJoin } from "node:path";
import { tmpdir as __tempModuleDir } from "node:os";
import { pathToFileURL as __tempModuleURL } from "node:url";

let __tempModuleSeq = 0;

const __importCompiledModule = async (name, counter, compiled) => {
  const file = __tempModuleJoin(__tempModuleDir(), `xuq-test-${name}-${++__tempModuleSeq}-${process.pid}.mjs`);
  await __writeTempModule(file, compiled, "utf8");
  try {
    return await import(__tempModuleURL(file).href);
  } finally {
    __unlinkTempModule(file).catch(() => {});
  }
};


let instance = 0;
const loadService = async () => {
  const source = await readFile(new URL("../src/operations/project-deletion-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("project-deletion", instance, compiled);
};

const makeEnv = ({ counts = {}, batchChanges = [1, 1, 1] } = {}) => {
  const calls = [];
  const batches = [];
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql,
          values: [],
          bind(...values) { this.values = values; return this; },
          async first() {
            calls.push({ sql: this.sql, values: this.values });
            if (this.sql.includes("SELECT id, name FROM projects")) return { id: "project-1", name: "Project One" };
            if (this.sql.includes("COUNT(*)") && this.sql.includes("FROM projects WHERE parent_id")) return { total: counts.children || 0 };
            if (this.sql.includes("COUNT(*)") && this.sql.includes("FROM tasks")) return { total: counts.tasks || 0 };
            if (this.sql.includes("COUNT(*)") && this.sql.includes("FROM resource_inventory")) return { total: counts.resources || 0 };
            if (this.sql.includes("COUNT(*)") && this.sql.includes("FROM project_dependencies")) return { total: counts.dependencies || 0 };
            if (this.sql.includes("COUNT(*)") && this.sql.includes("FROM shortcuts")) return { total: counts.shortcuts || 0 };
            return { total: 0 };
          }
        };
        return statement;
      },
      async batch(statements) {
        batches.push(statements);
        return batchChanges.map((changes) => ({ meta: { changes } }));
      }
    }
  };
  return { env, calls, batches };
};

const input = {
  ownerId: "org-1",
  actorId: "owner-requester",
  projectId: "project-1",
  approvalId: "approval-1",
  now: Date.parse("2026-12-09T00:00:00.000Z")
};

test("project deletion requires an independently approved exact target and atomically records the audit event", async () => {
  const { deleteProjectWithApproval } = await loadService();
  const { env, batches } = makeEnv({ counts: { shortcuts: 2 } });
  const result = await deleteProjectWithApproval(env, input);
  assert.deepEqual(result, { projectId: "project-1", projectName: "Project One", deletedShortcuts: 2 });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3);
  assert.match(batches[0][0].sql, /action = 'project\.delete'/);
  assert.match(batches[0][0].sql, /target_type = 'project' AND target_id = \?/);
  assert.match(batches[0][0].sql, /risk_level = 'destructive'/);
  assert.match(batches[0][0].sql, /environment = 'other'/);
  assert.match(batches[0][0].sql, /approver\.role = 'owner' AND approver\.status = 'active'/);
  assert.match(batches[0][0].sql, /actor\.status = 'active'/);
  assert.match(batches[0][0].sql, /status = 'approved' AND consumed_at IS NULL/);
  assert.match(batches[0][1].sql, /status = 'consumed' AND consumed_by = \?/);
  assert.match(batches[0][2].sql, /'project\.deleted'/);
  assert.match(batches[0][2].sql, /'succeeded'/);
  assert.match(batches[0][2].sql, /WHERE changes\(\) = 1/);
});

test("project deletion preserves projects that still have child, task, resource, or dependency relationships", async () => {
  const { deleteProjectWithApproval } = await loadService();
  for (const counts of [{ children: 1 }, { tasks: 1 }, { resources: 1 }, { dependencies: 1 }]) {
    const { env, batches } = makeEnv({ counts });
    await assert.rejects(() => deleteProjectWithApproval(env, input), /project_delete_relationship_conflict/);
    assert.equal(batches.length, 0, "no approval may be consumed when relationships block deletion");
  }
});

test("project deletion fails closed when the exact approval cannot be consumed", async () => {
  const { deleteProjectWithApproval } = await loadService();
  const { env } = makeEnv({ batchChanges: [0, 0, 0] });
  await assert.rejects(() => deleteProjectWithApproval(env, input), /project_delete_approval_invalid/);
});

test("project deletion requires a confirmed audit insert", async () => {
  const { deleteProjectWithApproval } = await loadService();
  const { env } = makeEnv({ batchChanges: [1, 1, 0] });
  await assert.rejects(() => deleteProjectWithApproval(env, input), /project_delete_audit_failed/);
});

test("project delete API delegates to the guarded service and returns explicit conflict states", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  assert.match(api, /deleteProjectWithApproval\(env/);
  assert.match(api, /X-Action-Approval-Id/);
  assert.match(api, /project_delete_relationship_conflict/);
  assert.ok(policy.split("\n").some((line) => line.includes('["DELETE",') && line.includes("projects")));
});

test("project deletion UI requests a destructive Owner approval and keeps the published bundle synchronized", async () => {
  const [source, published] = await Promise.all([
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8")
  ]);
  assert.match(source, /approvalHeadersFor\(\s*"project\.delete",\s*"project",\s*project\.id/);
  assert.match(source, /riskLevel: "destructive"/);
  assert.match(source, /environment: "other"/);
  assert.match(source, /A different active workspace Owner must approve/);
  assert.equal(published, source);
});
