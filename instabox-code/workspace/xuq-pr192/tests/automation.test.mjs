import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/automation-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

test("Automation schema enforces immutable versions, disabled triggers, dry-run-only runs, and bounded steps", async () => {
  const sql = await readFile(new URL("../migrations/0019_automation_planning.sql", import.meta.url), "utf8");
  for (const table of ["automation_workflows", "automation_versions", "automation_triggers", "automation_runs", "automation_run_steps", "automation_events"]) {
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /automation_workflows_status_transition/);
  assert.match(sql, /automation_versions_owner_insert/);
  assert.match(sql, /automation_versions_no_update/);
  assert.match(sql, /automation_versions_no_delete/);
  assert.match(sql, /automation_triggers_enabled_guard/);
  assert.match(sql, /automation_runs_owner_insert/);
  assert.match(sql, /automation_runs_identity_immutable/);
  assert.match(sql, /automation_runs_status_transition/);
  assert.match(sql, /automation_run_steps_owner_insert/);
  assert.match(sql, /automation_run_steps_no_update/);
  assert.match(sql, /automation_events_no_update/);
  assert.match(sql, /automation_events_no_delete/);
  assert.match(sql, /CHECK\(enabled = 0\)/);
  assert.match(sql, /CHECK\(execution_mode = 'dry_run'\)/);
  assert.match(sql, /CHECK\(step_count BETWEEN 1 AND 25\)/);
  assert.match(sql, /CHECK\(retry_limit BETWEEN 0 AND 3\)/);
  assert.match(sql, /CHECK\(timeout_ms BETWEEN 100 AND 120000\)/);
});

test("Automation workflow, trigger, status, and cancellation mutations commit audit events atomically", async () => {
  const source = await readFile(new URL("../src/operations/automation-service.ts", import.meta.url), "utf8");
  assert.ok(source.includes("INSERT INTO automation_events") && source.includes("WHERE changes() = 1"));
  assert.ok(source.includes("env.DB.batch(["));
  assert.ok(source.includes("automation.workflow.status.changed"));
  assert.ok(source.includes("automation.trigger.created"));
  assert.ok(source.includes("automation.run.cancelled"));
  assert.doesNotMatch(source, /appendAutomationEvent/);
  assert.match(source, /enabled: false/);
  assert.match(source, /execution_mode: "dry_run"/);
});

test("Automation workflow lifecycle is explicit and archived workflows are terminal", async () => {
  const service = await loadService();
  assert.equal(service.canTransitionAutomationWorkflow("draft", "ready"), true);
  assert.equal(service.canTransitionAutomationWorkflow("ready", "paused"), true);
  assert.equal(service.canTransitionAutomationWorkflow("paused", "ready"), true);
  assert.equal(service.canTransitionAutomationWorkflow("archived", "ready"), false);
  assert.equal(service.canTransitionAutomationWorkflow("ready", "draft"), false);
});

test("Automation planner bounds steps and maps write, provider, MCP, and paid-AI actions to blocked risks", async () => {
  const source = await readFile(new URL("../src/operations/automation-service.ts", import.meta.url), "utf8");
  assert.match(source, /"task\.create": "internal_write"/);
  assert.match(source, /"provider\.write": "provider_write"/);
  assert.match(source, /"mcp\.call": "external_execution"/);
  assert.match(source, /"ai\.invoke_paid": "paid_ai"/);
  assert.match(source, /step\.risk_level === "read" \? "planned" : "blocked"/);
  assert.match(source, /requiresApproval = steps\.some\(\(step\) => step\.risk_level !== "read"\)/);
  assert.match(source, /execution_mode: "dry_run"/);
  assert.ok(source.includes("createAutomationVersion"));
  assert.ok(source.includes("listAutomationVersions"));
  assert.match(source, /timeout < 100 \|\| timeout > 120000/);
  assert.match(source, /retries < 0 \|\| retries > 3/);
  assert.doesNotMatch(source, /fetch\(|dispatchAgent|executeWorkflow|runAutomation/);
});

test("Automation steps validate owner-scoped canonical Task, Agent, and Orchestrator references", async () => {
  const source = await readFile(new URL("../src/operations/automation-service.ts", import.meta.url), "utf8");
  assert.match(source, /"orchestrator\.plan": "internal_write"/);
  assert.match(source, /validateAutomationReferences/);
  assert.match(source, /SELECT id FROM tasks WHERE id = \? AND owner_id = \?/);
  assert.match(source, /SELECT id FROM agent_profiles WHERE id = \? AND owner_id = \? AND status = 'available'/);
  assert.match(source, /SELECT id FROM orchestration_plans WHERE id = \? AND owner_id = \? AND status IN \('draft','ready'\)/);
  assert.match(source, /automation_task_not_found/);
  assert.match(source, /automation_agent_not_available/);
  assert.match(source, /automation_plan_not_found/);
  assert.match(source, /await validateAutomationReferences\(env, ownerId, steps\)/);
  assert.doesNotMatch(source, /createTask\(|updateTask\(|assignAgentToTask\(|createOrchestrationPlan\(/);
});

test("Automation APIs expose workflow definition, disabled triggers, dry-run plans, and cancellation only", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  for (const route of ["/api/automations", "/api/automations/analytics", "automationRunsMatch", "automationStatusMatch", "automationTriggersMatch", "automationRunStepsMatch", "automationRunCancelMatch", "automationEventsMatch"]) {
    assert.ok(api.includes(route), "Missing Automation API route: " + route);
  }
  assert.ok(api.includes("createAutomationWorkflow(env, ownerId, actorSubject"));
  assert.ok(api.includes("createAutomationVersion(env, ownerId, actorSubject"));
  assert.ok(api.includes("listAutomationVersions(env, ownerId"));
  assert.ok(api.includes("planAutomationRun(env, ownerId, actorSubject"));
  assert.ok(api.includes("createAutomationTrigger(env, ownerId, actorSubject"));
  assert.ok(api.includes("cancelAutomationRun(env, ownerId, actorSubject"));
  assert.ok(!api.includes("executeAutomation"));
  assert.ok(api.includes('code === "automation_status_conflict" ? 409 : 400'));
});

test("Automation audit history is bounded, owner-scoped, and safely parses event details", async () => {
  const service = await loadService();
  const calls = [];
  const env = { DB: { prepare(sql) {
    return {
      sql, bindings: [],
      bind(...values) { this.bindings = values; calls.push({ sql, bindings: values }); return this; },
      async all() { return { results: [
        { id: "event-1", workflow_id: "workflow-1", actor_id: "owner-1", event_type: "automation.workflow.created", details_json: "{\"version\":1}", created_at: "2026-12-07T00:00:00.000Z" },
        { id: "event-2", workflow_id: "workflow-1", actor_id: "owner-1", event_type: "automation.run.cancelled", details_json: "invalid-json", created_at: "2026-12-06T00:00:00.000Z" }
      ] }; }
    };
  } } };
  const events = await service.listAutomationEvents(env, "owner-1", "workflow-1");
  assert.equal(events.length, 2);
  assert.deepEqual(events[0].details, { version: 1 });
  assert.deepEqual(events[1].details, {});
  assert.ok(calls[0].sql.includes("WHERE owner_id = ? AND workflow_id = ?"));
  assert.ok(calls[0].sql.includes("ORDER BY created_at DESC, id DESC LIMIT 100"));
  assert.deepEqual(calls[0].bindings, ["owner-1", "workflow-1"]);
});

test("Automation UI provides bounded workflow definitions and dry-run inspection without execution controls", async () => {
  const [html, app, appSource, styles, styleSource] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8")
  ]);
  assert.ok(html.includes('data-view="automation"'));
  assert.ok(html.includes('id="automation-section"'));
  assert.ok(html.includes('id="automation-form"'));
  assert.ok(html.includes("Execution disabled · Triggers disabled"));
  assert.ok(app.includes("Create immutable next version"));
  assert.ok(app.includes("/versions"));
  assert.ok(app.includes("loadAutomation"));
  assert.ok(app.includes('"/events"'));
  assert.ok(app.includes("Audit history"));
  assert.ok(app.includes("state.automationEvents"));
  assert.ok(app.includes("Create dry-run plan"));
  assert.ok(app.includes("No workflow step was executed"));
  assert.equal(app, appSource);
  assert.ok(styles.includes(".automation-form"));
  assert.equal(styles, styleSource);
});


test("Automation workflow, trigger, status, and cancellation changes commit audit events atomically", async () => {
  const source = await readFile(new URL("../src/operations/automation-service.ts", import.meta.url), "utf8");
  const functionBody = (name) => {
    const start = source.indexOf(`export async function ${name}`);
    assert.ok(start >= 0, `missing ${name}`);
    const next = source.indexOf("\\nexport async function ", start + 1);
    return source.slice(start, next < 0 ? source.length : next);
  };
  for (const name of ["createAutomationWorkflow", "updateAutomationWorkflowStatus", "createAutomationTrigger", "cancelAutomationRun"]) {
    const body = functionBody(name);
    assert.ok(body.includes("env.DB.batch(["), `${name} must use an atomic D1 batch`);
    assert.ok(body.includes("automation_events"), `${name} must write its audit event in the batch`);
  }
});


test("Automation performance analytics clamps the reporting window and scopes every aggregate to the active owner", async () => {
  const service = await loadService();
  const calls = [];
  const env = { DB: { prepare(sql) {
    const query = {
      sql,
      bindings: [],
      bind(...values) { this.bindings = values; calls.push({ sql, bindings: values }); return this; },
      async all() {
        if (sql.includes("FROM automation_workflows")) {
          return { results: [{ status: "ready", count: 2 }, { status: "paused", count: 1 }] };
        }
        if (sql.includes("FROM automation_run_steps")) {
          return { results: [
            { risk_level: "high", status: "blocked", count: 2 },
            { risk_level: "read", status: "planned", count: 3 }
          ] };
        }
        if (sql.includes("GROUP BY date(created_at)")) {
          return { results: [
            { day: "2026-12-10", total: 2, planned: 1, cancelled: 1 },
            { day: "2026-12-09", total: 1, planned: 1, cancelled: 0 }
          ] };
        }
        throw new Error("Unexpected analytics query: " + sql);
      },
      async first() {
        return { total: 5, planned: 3, cancelled: 2, approval_required: 1 };
      }
    };
    return query;
  } } };
  const result = await service.getAutomationPerformanceAnalytics(env, "owner-a", 365);
  assert.equal(result.window_days, 90);
  assert.deepEqual(result.workflows, { total: 3, draft: 0, ready: 2, paused: 1, archived: 0 });
  assert.deepEqual(result.runs, { total: 5, planned: 3, cancelled: 2, approval_required: 1 });
  assert.deepEqual(result.steps, {
    total: 5, planned: 3, blocked: 2, cancelled: 0,
    by_risk: [
      { risk_level: "high", count: 2, blocked: 2 },
      { risk_level: "read", count: 3, blocked: 0 }
    ]
  });
  assert.deepEqual(result.daily.map((day) => day.day), ["2026-12-09", "2026-12-10"]);
  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.match(call.sql, /owner_id = \?/);
    assert.equal(call.bindings[0], "owner-a");
  }
  assert.deepEqual(calls[1].bindings, ["owner-a", "-90 days"]);
  assert.deepEqual(calls[2].bindings, ["owner-a", "-90 days"]);
  assert.deepEqual(calls[3].bindings, ["owner-a", "-90 days"]);
  assert.match(calls[2].sql, /r\.id = s\.run_id AND r\.owner_id = s\.owner_id/);
});

test("schedule conflict detection is owner-scoped, bounded and wired end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const service = await readFile(new URL("../src/operations/automation-service.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.ok(api.includes('path.match(/^\\/api\\/automations\\/([\\w-]+)\\/schedule-conflicts$/)'));
  assert.match(service, /getAutomationScheduleConflicts/);
  assert.match(service, /conflict_count/);
  assert.match(service, /conflicts_truncated/);
  assert.match(service, /invalid_schedule_count/);
  assert.ok(app.includes("/schedule-conflicts"));
});
