import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

test("Task Engine schema provides owner-scoped tasks, dependencies, runs, and append-only events", async () => {
  const sql = await readFile(new URL("../migrations/0008_task_engine.sql", import.meta.url), "utf8");
  for (const table of ["tasks", "task_dependencies", "task_events", "task_runs"]) {
    assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /tasks_workspace_owner_insert/);
  assert.match(sql, /task_dependencies_owner_insert/);
  assert.match(sql, /task_events_owner_insert/);
  assert.match(sql, /task_runs_owner_insert/);
  assert.match(sql, /task_runs_owner_update/);
  assert.match(sql, /task_events_no_update/);
  assert.match(sql, /task_events_no_delete/);
  assert.match(sql, /UNIQUE\(owner_id, idempotency_key\)/);
  assert.doesNotMatch(sql, /CREATE TRIGGER[^;]*(?:execute|dispatch)[\s\S]*?BEGIN/i);
  const runSql = await readFile(new URL("../migrations/0011_task_run_lifecycle.sql", import.meta.url), "utf8");
  assert.match(runSql, /task_runs_identity_immutable/);
  assert.match(runSql, /task_runs_status_transition/);
  assert.match(runSql, /task_run_events_owner_insert/);
  assert.match(runSql, /task_run_events_no_update/);
  assert.match(runSql, /task_run_events_no_delete/);
});

test("Task Engine status policy permits safe progress and explicit reopen transitions only", async () => {
  let source = await readFile(new URL("../src/operations/task-service.ts", import.meta.url), "utf8");
  source = source.replace('import { ownsProject } from "../db";', "const ownsProject = async () => true;");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  assert.equal(service.canTransitionTaskStatus("inbox", "ready"), true);
  assert.equal(service.canTransitionTaskStatus("ready", "in_progress"), true);
  assert.equal(service.canTransitionTaskStatus("in_progress", "blocked"), true);
  assert.equal(service.canTransitionTaskStatus("in_progress", "completed"), true);
  assert.equal(service.canTransitionTaskStatus("completed", "ready"), true);
  assert.equal(service.canTransitionTaskStatus("cancelled", "inbox"), true);
  assert.equal(service.canTransitionTaskStatus("completed", "in_progress"), false);
  assert.equal(service.canTransitionTaskStatus("cancelled", "completed"), false);
  assert.equal(service.canTransitionTaskStatus("inbox", "blocked"), false);
  assert.equal(service.TASK_STATUSES.size, 6);
  assert.equal(service.TASK_PRIORITIES.size, 4);
  assert.equal(service.canTransitionTaskRunStatus("queued", "running"), true);
  assert.equal(service.canTransitionTaskRunStatus("queued", "cancelled"), true);
  assert.equal(service.canTransitionTaskRunStatus("running", "succeeded"), true);
  assert.equal(service.canTransitionTaskRunStatus("running", "failed"), true);
  assert.equal(service.canTransitionTaskRunStatus("succeeded", "running"), false);
  assert.equal(service.canTransitionTaskRunStatus("failed", "succeeded"), false);
  assert.equal(service.TASK_RUN_STATUSES.size, 5);
});

test("Task Engine service is owner-scoped and records auditable events without an execution trigger", async () => {
  const service = await readFile(new URL("../src/operations/task-service.ts", import.meta.url), "utf8");
  assert.match(service, /WHERE owner_id = \?/);
  assert.match(service, /task\.created/);
  assert.match(service, /task\.updated/);
  assert.match(service, /INSERT INTO task_events[\s\S]*?SELECT \?, \?, \?, \?, \?, \? WHERE changes\(\) = 1/);
  assert.match(service, /DB\.batch\(statements\)/);
  assert.match(service, /workspace_id IS \? AND due_at IS \? AND completed_at IS \? AND updated_at = \?/);
  assert.match(service, /task_update_conflict/);
  assert.match(service, /DB\.batch\(statements\)/);
  assert.match(service, /INSERT INTO task_events[\s\S]*?SELECT \?, \?, \?, \?, \?, \? WHERE changes\(\) = 1/);
  assert.match(service, /results\[0\]\?\.meta\?\.changes \?\? 0\) !== 1/);
  assert.match(service, /results\[0\]\?\.meta\?\.changes \?\? 0\) !== 1/);
  assert.match(service, /task\.dependency\.added/);
  assert.match(service, /task_dependency_cycle/);
  assert.match(service, /INSERT OR IGNORE INTO task_dependencies[\s\S]*?WITH RECURSIVE reachable/);
  assert.match(service, /listTaskDependencies/);
  assert.match(service, /listTaskEvents/);
  assert.match(service, /createManualTaskRun/);
  assert.match(service, /execution_mode, status, idempotency_key/);
  assert.match(service, /current\.execution_mode !== "manual"/);
  assert.match(service, /task_run_execution_disabled/);
  assert.match(service, /task_run\.status\.changed/);
  assert.match(service, /INSERT INTO task_run_events[\s\S]*?SELECT \?, \?, \?, \?, \?, \?, \? WHERE changes\(\) = 1/);
  assert.match(service, /DB\.batch\(statements\)/);
  assert.match(service, /DB\.batch\(\[update, event\]\)/);
  assert.match(service, /INSERT INTO task_run_events[\s\S]*?SELECT \?, \?, \?, \?, \?, \?, \? WHERE changes\(\) = 1/);
  assert.match(service, /results\[0\]\?\.meta\?\.changes/);
  assert.match(service, /WHERE id = \? AND owner_id = \? AND status = \? AND execution_mode = 'manual'/);
  assert.match(service, /results\[0\]\?\.meta\?\.changes \?\? 0\) !== 1/);
  assert.match(service, /task_run_status_conflict/);
  assert.match(service, /task_run_idempotency_conflict/);
  assert.match(service, /idempotency_key = \?/);
  assert.match(service, /listTaskRunEvents/);
  assert.doesNotMatch(service, /fetch\(|dispatchAgent|executeTask|runWorkflow/);
});


test("Task retry creates a new idempotent manual attempt with owner-scoped audit history", async () => {
  let source = await readFile(new URL("../src/operations/task-service.ts", import.meta.url), "utf8");
  source = source.replace('import { ownsProject } from "../db";', "const ownsProject = async () => true;");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const previous = {
    id: "failed-run", owner_id: "owner-1", task_id: "task-1", execution_mode: "manual",
    status: "failed", error_code: "provider_timeout", attempt_number: 1
  };
  const statements = [];
  let child = null;
  let batches = 0;
  const env = { DB: {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("SELECT * FROM task_runs WHERE owner_id = ? AND retry_of_run_id = ?")) return child;
          if (sql.includes("SELECT * FROM task_runs WHERE id = ? AND owner_id = ? AND task_id = ?")) return child;
          if (sql.includes("SELECT * FROM task_runs WHERE id = ? AND owner_id = ?")) return previous;
          if (sql.includes("SELECT id, status FROM tasks")) return { id: "task-1", status: "in_progress" };
          return null;
        }
      };
    },
    async batch(items) {
      batches += 1;
      statements.push(...items);
      const insert = items[0];
      child = {
        id: insert.values[0], owner_id: insert.values[1], task_id: insert.values[2],
        execution_mode: "manual", status: "queued", idempotency_key: insert.values[3],
        retry_of_run_id: insert.values[4], attempt_number: insert.values[5]
      };
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  } };
  const retry = await service.retryFailedTaskRun(env, "owner-1", "actor-1", "failed-run");
  assert.equal(retry.status, "queued");
  assert.equal(retry.execution_mode, "manual");
  assert.equal(retry.retry_of_run_id, "failed-run");
  assert.equal(retry.attempt_number, 2);
  assert.match(retry.idempotency_key, /^task-retry:failed-run:2$/);
  assert.equal(statements[1].values[5], "task_run.retry.created");
  assert.deepEqual(JSON.parse(statements[1].values[6]), {
    retry_of_run_id: "failed-run", attempt_number: 2, previous_error_code: "provider_timeout"
  });
  const again = await service.retryFailedTaskRun(env, "owner-1", "actor-1", "failed-run");
  assert.equal(again.id, retry.id);
  assert.equal(batches, 1);

  // A previously stored retry must match its parent task, execution mode and expected attempt.
  child = { ...retry, attempt_number: 3 };
  await assert.rejects(
    () => service.retryFailedTaskRun(env, "owner-1", "actor-1", "failed-run"),
    /task_run_retry_integrity_conflict/
  );
  assert.equal(batches, 1);

  child = { ...retry, task_id: "different-task" };
  await assert.rejects(
    () => service.retryFailedTaskRun(env, "owner-1", "actor-1", "failed-run"),
    /task_run_retry_integrity_conflict/
  );
  assert.equal(batches, 1);

  // The same integrity checks apply when a competing insert wins the unique-index race.
  child = null;
  env.DB.batch = async () => {
    batches += 1;
    child = { ...retry, execution_mode: "agent" };
    throw new Error("simulated unique-index race");
  };
  await assert.rejects(
    () => service.retryFailedTaskRun(env, "owner-1", "actor-1", "failed-run"),
    /task_run_retry_integrity_conflict/
  );
  assert.equal(batches, 2);
  assert.equal(service.MAX_TASK_RUN_ATTEMPTS, 5);
});

test("Task Engine API and UI are owner-scoped, auditable, and do not execute tasks", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/tasks"/);
  assert.match(api, /listTasks\(env, ownerId/);
  assert.match(api, /createTask\(env, ownerId, actorSubject/);
  assert.match(api, /updateTask\(env, ownerId, actorSubject/);
  assert.match(api, /addTaskDependency\(env, ownerId, actorSubject/);
  assert.match(api, /createManualTaskRun\(env, ownerId, actorSubject/);
  assert.match(api, /updateTaskRunStatus\(env, ownerId, actorSubject/);
  assert.match(api, /retryFailedTaskRun\(env, ownerId, actorSubject/);
  assert.match(api, /taskRunRetryMatch/);
  assert.match(api, /task_run_retry_limit_reached/);
  assert.match(api, /task_update_conflict: "This task changed in another request/);
  assert.match(api, /task_run_status_conflict: "This task run changed in another request/);
  assert.ok(api.includes('code === "task_run_status_conflict" ? 409 : 400'));
  assert.ok(api.includes('code === "task_update_conflict" ? 409 : 400'));
  assert.match(api, /task_run_execution_disabled/);
  assert.match(api, /Only manual task runs can be updated through this endpoint/);
  assert.match(api, /Agent and automation execution are disabled/);
  assert.match(api, /A valid manual run request is required/);
  assert.match(api, /task_run_idempotency_conflict/);
  assert.match(api, /listTaskDependencies\(env, ownerId/);
  assert.match(api, /WHERE id = \? AND owner_id = \?/);
  assert.match(html, /data-view="tasks"/);
  assert.match(app, /api\("\/api\/tasks/);
  assert.match(app, /Task Engine/);
  assert.match(app, /data-task-dependencies/);
  assert.match(app, /data-add-dependency/);
  assert.match(app, /data-task-runs/);
  assert.match(app, /data-create-manual-run/);
  assert.match(app, /data-retry-task-run/);
  assert.match(app, /Retry failed run/);
  assert.match(app, /\/api\/task-runs\//);
  assert.match(app, /Record manual run/);
  assert.match(html, /id="task-section"/);
  assert.match(html, /id="task-dialog"/);
  assert.doesNotMatch(api, /executeTask|dispatchAgent|runAutomation/);
});

test("task routes normalize missing or whitespace-only workspace selections to SQL NULL", async () => {
  // Runtime regression: an empty-string workspace_id aborts on real D1 via the
  // tasks_workspace_owner_insert/update triggers even though mock-database tests
  // pass. Every task-route workspace selection must normalize to SQL NULL.
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.ok(api.includes("const workspaceIdValue = cleanText(body.workspace_id, 128);"));
  assert.ok(api.includes("const workspaceId = workspaceIdValue === \"\" ? null : workspaceIdValue;"));
  assert.ok(api.includes("const templateWorkspaceValue = cleanText(body.workspace_id, 128);"));
  assert.ok(api.includes("const workspaceId = templateWorkspaceValue === \"\" ? null : templateWorkspaceValue;"));
  assert.ok(api.includes("const updateWorkspaceValue = cleanText(body.workspace_id, 128);"));
  assert.ok(api.includes("input.workspaceId = updateWorkspaceValue === \"\" ? null : updateWorkspaceValue;"));
  // The buggy partial-normalization pattern must not return for any task route.
  assert.doesNotMatch(api, /body\.workspace_id === null \|\| body\.workspace_id === "" \? null : cleanText\(body\.workspace_id, 128\)/);
});
