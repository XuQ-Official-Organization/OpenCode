import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

test("Orchestrator schema keeps plans, ordered task references, and events owner-scoped", async () => {
  const sql = await readFile(new URL("../migrations/0012_orchestration_plans.sql", import.meta.url), "utf8");
  for (const table of ["orchestration_plans", "orchestration_plan_steps", "orchestration_events"]) {
    assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /orchestration_plans_identity_immutable/);
  assert.match(sql, /orchestration_steps_owner_insert/);
  assert.match(sql, /orchestration_steps_identity_immutable/);
  assert.match(sql, /orchestration_events_owner_insert/);
  assert.match(sql, /orchestration_events_no_update/);
  assert.match(sql, /orchestration_events_no_delete/);
  assert.match(sql, /orchestration_plan_status_transition/);
  assert.match(sql, /UNIQUE\(owner_id, plan_id, task_id\)/);
  assert.match(sql, /UNIQUE\(owner_id, plan_id, position\)/);
});

test("Orchestrator lifecycle only permits draft readiness and explicit completion or cancellation", async () => {
  const source = await readFile(new URL("../src/operations/orchestration-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  assert.equal(service.canTransitionOrchestrationStatus("draft", "ready"), true);
  assert.equal(service.canTransitionOrchestrationStatus("draft", "cancelled"), true);
  assert.equal(service.canTransitionOrchestrationStatus("ready", "completed"), true);
  assert.equal(service.canTransitionOrchestrationStatus("ready", "cancelled"), true);
  assert.equal(service.canTransitionOrchestrationStatus("completed", "ready"), false);
  assert.equal(service.canTransitionOrchestrationStatus("cancelled", "completed"), false);
  assert.equal(service.ORCHESTRATION_STATUSES.size, 4);
});

test("Orchestrator composes existing Task Engine records and validates dependency order without executing work", async () => {
  const service = await readFile(new URL("../src/operations/orchestration-service.ts", import.meta.url), "utf8");
  assert.match(service, /WHERE owner_id = \?/);
  assert.match(service, /orchestration_plan_steps/);
  assert.match(service, /task_dependencies/);
  assert.match(service, /orchestration_dependency_order_invalid/);
  assert.match(service, /orchestration_external_dependency_unresolved/);
  assert.match(service, /orchestration_tasks_incomplete/);
  assert.match(service, /orchestration_task_blocked/);
  assert.match(service, /t\.status IN \(\x27cancelled\x27, \x27blocked\x27\)/);
  assert.match(service, /orchestration\.plan\.created/);
  assert.match(service, /orchestration\.plan\.status\.changed/);
  assert.match(service, /const readinessGuard = status === "ready"/);
  assert.match(service, /AND NOT EXISTS \([\s\S]*?task_dependencies/);
  assert.match(service, /t\.status <> 'completed'/);
  assert.match(service, /current\.status, \.\.\.guardBindings/);
  assert.doesNotMatch(service, /fetch\(|dispatchAgent|executeTask|runAutomation|invokeModel/);
});

test("Orchestrator API and mobile UI provide owner-scoped plan creation and readiness controls only", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/orchestration-plans"/);
  assert.match(api, /createOrchestrationPlan\(env, ownerId, actorSubject/);
  assert.match(api, /updateOrchestrationPlanStatus\(env, ownerId, actorSubject/);
  assert.ok(api.includes('code === "orchestration_status_conflict" ? 409 : 400'));
  assert.match(api, /listOrchestrationEvents\(env, ownerId/);
  assert.ok(api.includes("simulateOrchestrationPlan(env, ownerId"));
  assert.ok(api.includes("/simulation"));
  assert.match(html, /id="orchestration-simulation-panel"/);
  assert.match(html, /id="orchestration-simulation"/);
  assert.match(app, /data-simulate-orchestration/);
  assert.match(app, /renderOrchestrationSimulation/);
  assert.match(app, /Read-only simulation complete/);
  assert.match(html, /data-view="orchestrator"/);
  assert.match(html, /id="orchestrator-section"/);
  assert.match(html, /id="orchestration-dialog"/);
  assert.match(html, /id="orchestration-task-picker"/);
  assert.match(html, /id="orchestration-selected-tasks"/);
  assert.match(app, /data-orchestration-status/);
  assert.match(app, /orchestrationTaskOrder/);
  assert.match(app, /data-move-orchestration-task/);
  assert.match(app, /renderOrchestrationTaskPicker/);
  assert.match(html, /DEPENDENCY-AWARE WORK PLANNING/);
  assert.doesNotMatch(api, /executeOrchestration|dispatchPlan|runOrchestration/);
});

test("Orchestrator dry-run simulation classifies ordered, waiting, blocked and completed tasks without side effects", async () => {
  const source = await readFile(new URL("../src/operations/orchestration-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const plan = { id: "plan-1", title: "Release plan", status: "draft" };
  const tasks = [
    { task_id: "a", task_title: "Prepare", task_status: "open", position: 0 },
    { task_id: "b", task_title: "Review", task_status: "open", position: 1 },
    { task_id: "c", task_title: "Publish", task_status: "completed", position: 2 }
  ];
  const dependencies = [{ task_id: "b", depends_on_task_id: "a", blocker_title: "Prepare", blocker_status: "open" }];
  const simulation = service.buildOrchestrationSimulation(plan, tasks, dependencies, "2026-12-07T00:00:00.000Z");
  assert.equal(simulation.can_mark_ready, true);
  assert.equal(simulation.can_complete, false);
  assert.equal(simulation.ordered_count, 1);
  assert.equal(simulation.waiting_count, 1);
  assert.equal(simulation.completed_count, 1);
  assert.equal(simulation.steps[1].state, "waiting");
  assert.deepEqual(simulation.steps[1].waiting_for, ["a"]);

  const invalidOrder = service.buildOrchestrationSimulation(plan, tasks.slice(0, 2), [
    { task_id: "a", depends_on_task_id: "b", blocker_title: "Review", blocker_status: "open" }
  ]);
  assert.equal(invalidOrder.can_mark_ready, false);
  assert.equal(invalidOrder.blocked_count, 1);
  assert.equal(invalidOrder.issues[0].code, "dependency_order_invalid");

  const externalBlocker = service.buildOrchestrationSimulation(plan, tasks.slice(0, 1), [
    { task_id: "a", depends_on_task_id: "external", blocker_title: "External task", blocker_status: "open" }
  ]);
  assert.equal(externalBlocker.can_mark_ready, false);
  assert.equal(externalBlocker.issues[0].code, "external_dependency_unresolved");

  const cancelled = service.buildOrchestrationSimulation(plan, [
    { task_id: "x", task_title: "Cancelled", task_status: "cancelled", position: 0 }
  ], []);
  assert.equal(cancelled.can_mark_ready, false);
  assert.equal(cancelled.issues[0].code, "task_cancelled");

  const blocked = service.buildOrchestrationSimulation(plan, [
    { task_id: "blocked-1", task_title: "Blocked task", task_status: "blocked", position: 0 }
  ], []);
  assert.equal(blocked.can_mark_ready, false);
  assert.equal(blocked.blocked_count, 1);
  assert.equal(blocked.issues[0].code, "task_blocked");

  const completed = service.buildOrchestrationSimulation({ ...plan, status: "ready" }, [
    { task_id: "done", task_title: "Done", task_status: "completed", position: 0 }
  ], []);
  assert.equal(completed.can_complete, true);
  assert.equal(completed.completed_count, 1);
  const empty = service.buildOrchestrationSimulation(plan, [], []);
  assert.equal(empty.can_mark_ready, false);
  assert.equal(empty.can_complete, false);
});

test("Orchestrator simulation reads only the authenticated owner's plan, tasks and dependencies", async () => {
  const source = await readFile(new URL("../src/operations/orchestration-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const DB = {
    prepare(sql) {
      const query = { sql, bindings: [], bind(...values) { this.bindings = values; calls.push({ sql, bindings: values }); return this; } };
      query.first = async () => ({ id: "plan-1", title: "Owner plan", status: "draft" });
      query.all = async () => sql.includes("orchestration_plan_steps")
        ? { results: [{ task_id: "task-1", task_title: "Owner task", task_status: "open", position: 0 }] }
        : { results: [] };
      return query;
    },
    batch() { throw new Error("simulation must not write"); }
  };
  const simulation = await service.simulateOrchestrationPlan({ DB }, "owner-1", "plan-1");
  assert.equal(simulation.plan_id, "plan-1");
  assert.ok(calls.every((call) => call.sql.includes("owner_id = ?")));
  assert.ok(calls.every((call) => call.bindings.includes("owner-1")));
});



test("Orchestrator simulation only offers lifecycle actions valid for the current plan status", async () => {
  const source = await readFile(new URL("../src/operations/orchestration-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const completedTask = [{ task_id: "done", task_title: "Done", task_status: "completed", position: 0 }];
  const draft = service.buildOrchestrationSimulation(
    { id: "p1", title: "Draft", status: "draft" }, completedTask, [], "2026-12-07T00:00:00.000Z"
  );
  assert.equal(draft.can_mark_ready, true);
  assert.equal(draft.can_complete, false);

  const ready = service.buildOrchestrationSimulation(
    { id: "p2", title: "Ready", status: "ready" }, completedTask, [], "2026-12-07T00:00:00.000Z"
  );
  assert.equal(ready.can_mark_ready, false);
  assert.equal(ready.can_complete, true);

  for (const status of ["completed", "cancelled"]) {
    const terminal = service.buildOrchestrationSimulation(
      { id: "p3", title: "Terminal", status }, completedTask, [], "2026-12-07T00:00:00.000Z"
    );
    assert.equal(terminal.can_mark_ready, false);
    assert.equal(terminal.can_complete, false);
  }
});

test("Orchestrator readiness joins task and dependency records on the authenticated owner key", async () => {
  const source = await readFile(new URL("../src/operations/orchestration-service.ts", import.meta.url), "utf8");
  assert.ok(source.includes("JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id WHERE s.owner_id = ?"));
  assert.ok(source.includes("JOIN tasks blocker ON blocker.id = d.depends_on_task_id AND blocker.owner_id = d.owner_id WHERE d.owner_id = ?"));
});

test("Orchestrator completion count joins task records through the same owner key", async () => {
  const source = await readFile(new URL("../src/operations/orchestration-service.ts", import.meta.url), "utf8");
  assert.ok(source.includes("SELECT COUNT(*) AS count FROM orchestration_plan_steps s JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id WHERE s.owner_id = ?"));
});
