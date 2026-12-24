import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

test("AI Workforce schema enforces owner-scoped profiles, assignments, and append-only events", async () => {
  const sql = await readFile(new URL("../migrations/0009_ai_workforce.sql", import.meta.url), "utf8");
  for (const table of ["agent_profiles", "agent_assignments", "agent_events"]) {
    assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /agent_profiles_identity_immutable/);
  assert.match(sql, /agent_assignments_identity_immutable/);
  assert.match(sql, /agent_assignments_owner_insert/);
  assert.match(sql, /agent_assignments_owner_update/);
  assert.match(sql, /agent_events_owner_insert/);
  assert.match(sql, /agent_events_no_update/);
  assert.match(sql, /agent_events_no_delete/);
  assert.match(sql, /agent_assignment_event_on_insert/);
  assert.match(sql, /agent_assignment_event_on_update/);
  assert.match(sql, /task_terminal_status_cancel_assignments/);
  assert.match(sql, /agent_profiles_prevent_archive_with_open_assignments/);
  assert.match(sql, /updated_by TEXT NOT NULL/);
  assert.match(sql, /tasks_assigned_agent_owner_update/);
  assert.match(sql, /agent_assignments_status_transition/);
  assert.match(sql, /idx_agent_assignments_one_open_per_task/);
  assert.doesNotMatch(sql, /access_token|refresh_token|api_key|private_key/i);
});

test("AI Workforce lifecycle policy prevents accidental activation or invalid assignment transitions", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  assert.equal(service.canTransitionAgentStatus("draft", "available"), true);
  assert.equal(service.canTransitionAgentStatus("available", "paused"), true);
  assert.equal(service.canTransitionAgentStatus("paused", "available"), true);
  assert.equal(service.canTransitionAgentStatus("archived", "available"), false);
  assert.equal(service.canTransitionAssignmentStatus("proposed", "accepted"), true);
  assert.equal(service.canTransitionAssignmentStatus("accepted", "completed"), true);
  assert.equal(service.canTransitionAssignmentStatus("completed", "accepted"), false);
  assert.equal(service.canTransitionAssignmentStatus("declined", "accepted"), false);
  assert.equal(service.AGENT_STATUSES.size, 4);
  assert.equal(service.ASSIGNMENT_STATUSES.size, 5);
});

test("AI Workforce service stores descriptive agent metadata only and never executes agents", async () => {
  const service = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  assert.match(service, /WHERE owner_id = \?/);
  assert.match(service, /operatingMode \?\? "manual_only"/);
  assert.match(service, /agent\.created/);
  assert.match(service, /DB\.batch\(\[/);
  assert.match(service, /INSERT INTO agent_events[\s\S]*?SELECT \?, \?, \?, \?, \?, \? WHERE changes\(\) = 1/);
  assert.match(service, /WHERE id = \? AND owner_id = \? AND status = \?/);
  assert.match(service, /agent_status_conflict/);
  assert.match(service, /agent_assignment_conflict/);
  assert.match(service, /task_already_assigned/);
  assert.match(service, /The database status trigger appends the audit event in this same atomic update/);
  assert.match(service, /updated_by = \?/);
  assert.match(service, /updated_by, notes/);
  assert.match(service, /agent_assignment_task_terminal/);
  assert.match(service, /assignAgentToTask/);
  assert.doesNotMatch(service, /appendAgentEvent\(env, ownerId, actorId, agentId, "agent\.assignment/);
  assert.match(service, /updateAgentAssignment/);
  assert.doesNotMatch(service, /fetch\(|dispatchAgent|executeAgent|invokeModel|runInference/);
});


test("AI Workforce activity history is owner-scoped, append-only, paginated and inspectable", async () => {
  const service = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  assert.match(service, /FROM agent_events WHERE owner_id = \? ORDER BY created_at DESC, id DESC LIMIT \? OFFSET \?/);
  assert.match(service, /Math\.min\(Math\.max\(limitInput, 1\), 100\)/);
  assert.match(service, /Math\.min\(Math\.max\(offsetInput, 0\), 1_000_000\)/);
  assert.match(service, /JSON\.parse\(String\(row\.details_json/);
  assert.match(service, /catch \{ details = \{\}; \}/);

  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/agent-events"/);
  assert.match(api, /listAgentEvents\(env, ownerId, limit, offset\)/);
  assert.match(api, /SELECT COUNT\(\*\) AS total FROM agent_events WHERE owner_id = \?/);
  assert.match(api, /offset \+ events\.length < totalCount/);
  assert.match(api, /url\.searchParams\.get\("limit"\)/);
  assert.match(api, /url\.searchParams\.get\("offset"\)/);

  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const browserSource = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(html, /id="agent-events"/);
  assert.match(html, /id="load-more-agent-events"/);
  assert.match(app, /api\("\/api\/agent-events\?limit=50&offset=0"\)/);
  assert.match(app, /JSON\.stringify\(item\.details \|\| \{\}\)/);
  assert.match(app, /item\.event_type/);
  assert.match(app, /item\.actor_id/);
  assert.match(app, /Event details/);
  assert.match(app, /renderAgentEvents/);
  assert.match(app, /#agent-events/);
  assert.equal(browserSource, app, "the canonical and public browser bundles must remain identical");
});

test("AI Workforce event pagination clamps inputs and binds the authenticated owner", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async all() {
            calls.push({ sql: this.sql, values: this.values });
            return { results: [{ id: "event-1", details_json: '{"source":"assignment"}' }] };
          }
        };
        return statement;
      }
    }
  };

  const events = await service.listAgentEvents(env, "owner-a", 500, -25);
  assert.equal(calls[0].values[0], "owner-a");
  assert.equal(calls[0].values[1], 100);
  assert.equal(calls[0].values[2], 0);
  assert.deepEqual(events[0].details, { source: "assignment" });

  await service.listAgentEvents(env, "owner-b", 0, 2_000_000);
  assert.equal(calls[1].values[0], "owner-b");
  assert.equal(calls[1].values[1], 1);
  assert.equal(calls[1].values[2], 1_000_000);
});

test("AI Workforce API exposes owner-scoped registry and task assignment without execution routes", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const browserSource = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/agents"/);
  assert.match(api, /listAgents\(env, ownerId\)/);
  assert.match(api, /createAgent\(env, ownerId, actorSubject/);
  assert.match(api, /assignAgentToTask\(env, ownerId, actorSubject/);
  assert.match(api, /updateAgentAssignment\(env, ownerId, actorSubject/);
  assert.ok(api.includes('code === "agent_status_conflict" ? 409 : 400'));
  assert.ok(api.includes('code === "agent_assignment_conflict" ? 409 : 400'));
  assert.ok(api.includes('code === "task_already_assigned" || code === "agent_assignment_task_blocked" ? 409 : 400'));
  assert.match(api, /listAgentEvents\(env, ownerId, limit, offset\)/);
  assert.match(html, /AI Workforce/);
  assert.match(html, /id="workforce-section"/);
  assert.match(html, /id="agent-dialog"/);
  assert.match(browserSource, /data-task-assignment/);
  assert.match(browserSource, /data-create-task-assignment/);
  assert.match(browserSource, /Propose assignment/);
  assert.match(browserSource, /No agent execution was started/);
  assert.doesNotMatch(api, /executeAgent|dispatchAgent|invokeModel|runInference/);
});

test("AI Workforce performance reports owner-scoped assignment outcomes without implying agent execution quality", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        return {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async all() {
            calls.push({ sql: this.sql, values: this.values });
            return { results: [
              { agent_id: "agent-a", agent_name: "Agent A", agent_status: "available", total_assignments: 5, open_assignments: 1, completed_assignments: 3, declined_assignments: 1, cancelled_assignments: 0, last_assignment_activity: "2026-12-07 10:00:00" },
              { agent_id: "agent-b", agent_name: "Agent B", agent_status: "draft", total_assignments: 0, open_assignments: 0, completed_assignments: 0, declined_assignments: 0, cancelled_assignments: 0, last_assignment_activity: null }
            ] };
          }
        };
      }
    }
  };
  const rows = await service.getAgentPerformanceOverview(env, "owner-a");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].values, ["owner-a"]);
  assert.match(calls[0].sql, /LEFT JOIN agent_assignments/);
  assert.match(calls[0].sql, /x\.owner_id = a\.owner_id/);
  assert.equal(rows[0].resolved_assignments, 4);
  assert.equal(rows[0].completion_rate, 75);
  assert.equal(rows[0].open_assignments, 1);
  assert.equal(rows[1].completion_rate, null);
  assert.equal(rows[1].total_assignments, 0);
});

test("AI Workforce performance API and browser panel are connected and bundles stay identical", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const browserSource = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/agent-performance"/);
  assert.match(api, /getAgentPerformanceOverview\(env, ownerId\)/);
  assert.match(html, /id="agent-performance"/);
  assert.match(app, /api\("\/api\/agent-performance"\)/);
  assert.match(app, /item\.completion_rate/);
  assert.equal(browserSource, app);
});

test("task routing preview ranks exact declared capability matches and uses open workload as a tie-breaker", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const task = { id: "task-a", title: "Prepare security review", description: "Review access policy and threat model", priority: "high", status: "ready" };
  const agents = [
    { id: "agent-a", display_name: "Agent A", role: "Research", capabilities_json: '["security review","documentation"]' },
    { id: "agent-b", display_name: "Agent B", role: "Security", capabilities_json: '["security review"]' },
    { id: "agent-c", display_name: "Agent C", role: "Generalist", capabilities_json: '["customer support"]' }
  ];
  const preview = service.buildTaskRoutingPreview(task, agents, new Map([["agent-a", 3], ["agent-b", 0]]));
  assert.equal(preview.suggested_agent_id, "agent-b");
  assert.equal(preview.candidates[0].match_score, 12);
  assert.equal(preview.candidates[0].open_assignments, 0);
  assert.equal(preview.candidates[1].match_score, 10);
  assert.equal(preview.candidates[1].open_assignments, 3);
  assert.equal(preview.candidates[2].match_score, 0);
  assert.equal(preview.automatic_assignment, false);
  assert.equal(preview.execution_allowed, false);
  assert.equal(preview.routing_mode, "preview_only");
});

test("task routing preview has no suggested agent when declared capabilities do not match", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const preview = service.buildTaskRoutingPreview(
    { id: "task-b", title: "Write release notes", description: "", priority: "normal", status: "ready" },
    [{ id: "agent-a", display_name: "Agent A", role: "Support", capabilities_json: '["customer support"]' }],
    new Map()
  );
  assert.equal(preview.suggested_agent_id, null);
  assert.equal(preview.candidates[0].recommended, false);
});

test("task routing database reads are owner-scoped and only consider available agents", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const env = { DB: { prepare(sql) { return { sql, values: [], bind(...values) { this.values = values; return this; },
    async first() { calls.push({ sql: this.sql, values: this.values }); return { id: "task-a", title: "Security review", description: "", priority: "high", status: "ready" }; },
    async all() { calls.push({ sql: this.sql, values: this.values }); return this.sql.includes("agent_profiles")
      ? { results: [{ id: "agent-a", display_name: "Agent A", role: "Security", capabilities_json: '["security"]' }] }
      : { results: [{ agent_id: "agent-a", open_assignments: 2 }] }; }
  }; } } };
  const preview = await service.getTaskRoutingPreview(env, "owner-a", "task-a");
  assert.equal(preview.suggested_agent_id, "agent-a");
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.values.includes("owner-a")));
  assert.ok(calls[1].sql.includes("status = 'available'"));
  assert.ok(calls.every((call) => call.sql.includes("owner_id = ?")));
});

test("task routing preview API and Workforce UI are connected without assignment execution", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const browserSource = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.ok(api.includes("taskRoutingPreviewMatch = path.match"));
  assert.ok(api.includes("getTaskRoutingPreview(env, ownerId"));
  assert.match(html, /id="task-routing-select"/);
  assert.match(html, /id="task-routing-results"/);
  assert.ok(app.includes('api("/api/tasks/"+encodeURIComponent(taskId)+"/routing-preview")'));
  assert.match(app, /renderTaskRoutingPreview/);
  assert.equal(browserSource, app);
});


test("AI Workforce refuses to propose an agent assignment for a blocked task", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const env = { DB: { prepare(sql) {
    return {
      sql, values: [],
      bind(...values) { this.values = values; return this; },
      async first() {
        calls.push({ sql: this.sql, values: this.values });
        return this.sql.includes("FROM tasks")
          ? { id: "task-blocked", status: "blocked" }
          : { id: "agent-ready", status: "available" };
      },
      async run() { throw new Error("blocked task must not insert an assignment"); }
    };
  } } };
  await assert.rejects(
    service.assignAgentToTask(env, "owner-a", "actor-a", "task-blocked", "agent-ready"),
    /agent_assignment_task_blocked/
  );
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.values.includes("owner-a")));
  assert.ok(calls.every((call) => !call.sql.includes("agent_assignments")));
});

test("AI Workforce maps a database blocked-task race to the stable conflict code", async () => {
  const source = await readFile(new URL("../src/operations/agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const env = { DB: { prepare(sql) {
    return {
      sql, values: [],
      bind(...values) { this.values = values; return this; },
      async first() {
        calls.push({ sql: this.sql, values: this.values });
        if (this.sql.includes("FROM tasks")) return { id: "task-raced", status: "ready" };
        if (this.sql.includes("FROM agent_profiles")) return { id: "agent-ready", status: "available" };
        return null;
      },
      async run() {
        calls.push({ sql: this.sql, values: this.values });
        throw new Error("D1_ERROR: agent assignment task is blocked");
      }
    };
  } } };
  await assert.rejects(
    service.assignAgentToTask(env, "owner-a", "actor-a", "task-raced", "agent-ready"),
    /agent_assignment_task_blocked/
  );
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO agent_assignments")).length, 1);
  assert.equal(calls.filter((call) => call.sql.includes("FROM agent_assignments")).length, 2);
  assert.ok(calls.every((call) => call.values.includes("owner-a")));
});

test("AI Workforce API returns a conflict response for blocked-task assignment attempts", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /agent_assignment_task_blocked: "Blocked tasks must be unblocked before they can receive an agent assignment\."/);
  assert.match(api, /code === "task_already_assigned" \|\| code === "agent_assignment_task_blocked" \? 409 : 400/);
});
