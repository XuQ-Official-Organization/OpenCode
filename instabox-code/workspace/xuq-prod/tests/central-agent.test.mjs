import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/central-agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

test("Central Agent schema enforces owner-scoped intakes and non-executable operating boundaries", async () => {
  const sql = await readFile(new URL("../migrations/0016_central_agent_control_plane.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS central_agent_profiles/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS central_agent_intakes/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS central_agent_events/);
  assert.match(sql, /UNIQUE\(owner_id, idempotency_key\)/);
  assert.match(sql, /central_agent_profile_mode_guard/);
  assert.match(sql, /central_agent_profile_update_guard/);
  assert.match(sql, /central_agent_intakes_owner_insert/);
  assert.match(sql, /central_agent_events_owner_insert/);
  assert.match(sql, /central_agent_events_no_update/);
  assert.match(sql, /central_agent_events_no_delete/);
  assert.match(sql, /may_execute_agents":false/);
  assert.match(sql, /may_execute_automations":false/);
  assert.match(sql, /may_call_external_mcp":false/);
  assert.match(sql, /may_use_paid_ai":false/);
});

test("Central Agent task intake is bounded, idempotent, and atomically creates one canonical Task Engine task", async () => {
  const service = await loadService();
  const calls = [];
  const env = { DB: {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; },
        async first() {
          calls.push({ kind: "first", sql: this.sql, values: this.values });
          if (this.sql.includes("FROM central_agent_intakes") && this.sql.includes("idempotency_key")) return null;
          if (this.sql.includes("JOIN tasks")) return {
            id: "intake-1", task_id: "task-1", task_title: "Review release plan",
            task_status: "inbox", task_priority: "high"
          };
          return null;
        },
        async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
      };
      return statement;
    },
    async batch(statements) {
      calls.push({ kind: "batch", statements: statements.map((item) => ({ sql: item.sql, values: item.values })) });
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  }};
  const result = await service.submitCentralAgentIntake(env, "owner-1", "owner-1", {
    title: "Review release plan", requestText: "Review readiness and list remaining blockers.",
    priority: "high", idempotencyKey: "intake-request-001"
  });
  assert.equal(result.task_id, "task-1");
  const batch = calls.find((call) => call.kind === "batch");
  assert.equal(batch.statements.length, 4);
  assert.match(batch.statements[0].sql, /INSERT INTO tasks/);
  assert.match(batch.statements[1].sql, /INSERT INTO task_events/);
  assert.match(batch.statements[2].sql, /INSERT INTO central_agent_intakes/);
  assert.match(batch.statements[3].sql, /INSERT INTO central_agent_events/);
  assert.equal(batch.statements[0].values[1], "owner-1");
  assert.equal(batch.statements[2].values[1], "owner-1");
  await assert.rejects(() => service.submitCentralAgentIntake(env, "owner-1", "owner-1", {
    title: "", requestText: "valid", idempotencyKey: "x"
  }), /central_agent_title_invalid/);
  await assert.rejects(() => service.submitCentralAgentIntake(env, "owner-1", "owner-1", {
    title: "valid", requestText: "", idempotencyKey: "x"
  }), /central_agent_request_invalid/);
});

test("Central Agent context assembly is owner-scoped, bounded, and read-only", async () => {
  const service = await loadService();
  const queries = [];
  const env = { DB: {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; },
        async all() { queries.push({ sql: this.sql, values: this.values }); return { results: [] }; },
        async first() {
          queries.push({ sql: this.sql, values: this.values });
          return {
            owner_id: "owner-1", display_name: "Central Agent", operating_mode: "manual_only",
            system_boundaries_json: JSON.stringify({
              may_create_tasks: true, may_read_owner_context: true, may_assign_agents: false,
              may_execute_agents: false, may_execute_automations: false,
              may_call_external_mcp: false, may_use_paid_ai: false
            })
          };
        },
        async run() { return { meta: { changes: 1 } }; }
      };
      return statement;
    }
  }};
  const result = await service.getCentralAgentContext(env, "owner-1");
  assert.equal(result.profile.operating_mode, "manual_only");
  assert.equal(result.execution.enabled, false);
  assert.equal(result.execution.paid_ai_enabled, false);
  assert.equal(result.execution.external_mcp_enabled, false);
  assert.equal(result.execution.agent_dispatch_enabled, false);
  assert.ok(queries.every((query) => query.values.includes("owner-1")));
  assert.ok(queries.filter((query) => query.sql.trimStart().startsWith("SELECT")).every((query) => /WHERE owner_id = \?/.test(query.sql)));
});

test("Central Agent API exposes context and intake only, without autonomous execution routes", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.ok(api.includes("/api/central-agent/overview"));
  assert.ok(api.includes("/api/central-agent/intakes"));
  assert.match(api, /submitCentralAgentIntake/);
  assert.doesNotMatch(api, /executeCentralAgent|dispatchCentralAgent|invokeCentralAgentModel/);
});


test("Central Agent mobile workspace exposes task intake and canonical context without execution controls", async () => {
  const [html, app, appSource, styles, styleSource] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8")
  ]);
  assert.match(html, /data-view="central-agent"/);
  assert.match(html, /id="central-agent-section"/);
  assert.match(html, /id="central-agent-intake-form"/);
  assert.match(html, /id="central-agent-context"/);
  assert.match(app, /loadCentralAgent/);
  assert.match(app, /idempotency_key: crypto\.randomUUID\(\)/);
  assert.match(app, /\/api\/central-agent\/intakes/);
  assert.equal(app, appSource, "public application bundle must match its canonical source");
  assert.match(styles, /\.central-agent-intake-form/);
  assert.equal(styles, styleSource, "public stylesheet must match its canonical source");
});

test("Central Agent idempotency keys reject reuse with a different title, request, or priority", async () => {
  const service = await loadService();
  const existing = {
    id: "intake-existing", request_text: "Review the release readiness.",
    task_title: "Review release", task_priority: "high"
  };
  const env = { DB: {
    prepare() {
      return { bind() { return this; }, async first() { return existing; } };
    },
    async batch() { throw new Error("an existing idempotency key must not create another task"); }
  }};
  const input = {
    title: "Review release", requestText: "Review the release readiness.",
    priority: "high", idempotencyKey: "same-key"
  };
  const repeated = await service.submitCentralAgentIntake(env, "owner-1", "owner-1", input);
  assert.equal(repeated.id, "intake-existing");
  await assert.rejects(
    () => service.submitCentralAgentIntake(env, "owner-1", "owner-1", { ...input, requestText: "Different request." }),
    /central_agent_idempotency_conflict/
  );
  await assert.rejects(
    () => service.submitCentralAgentIntake(env, "owner-1", "owner-1", { ...input, priority: "low" }),
    /central_agent_idempotency_conflict/
  );
  await assert.rejects(
    () => service.submitCentralAgentIntake(env, "owner-1", "owner-1", { ...input, title: "Different title" }),
    /central_agent_idempotency_conflict/
  );
});

test("Central Agent API reports idempotency payload conflicts as HTTP 409", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.ok(api.includes('code === "central_agent_idempotency_conflict" ? 409 : 400'));
  assert.ok(api.includes("This idempotency key was already used for a different task request."));
});


class CentralAgentSQLiteStatement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new CentralAgentSQLiteStatement(this.database, this.sql, values); }
  first() { return this.database.prepare(this.sql).get(...this.values) ?? null; }
  all() { return { results: this.database.prepare(this.sql).all(...this.values) }; }
  run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}
class CentralAgentSQLiteD1 {
  constructor(database) { this.database = database; }
  prepare(sql) { return new CentralAgentSQLiteStatement(this.database, sql); }
  batch(statements) {
    this.database.exec("BEGIN");
    try {
      const results = statements.map((statement) => statement.run());
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}
async function createCentralAgentSQLiteHarness() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec(`
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, workspace_id TEXT,
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'inbox', priority TEXT NOT NULL DEFAULT 'normal'
    );
    CREATE TABLE task_events (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, task_id TEXT NOT NULL,
      actor_id TEXT NOT NULL, event_type TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}'
    );
  `);
  const migration = await readFile(new URL("../migrations/0016_central_agent_control_plane.sql", import.meta.url), "utf8");
  database.exec(migration);
  const source = await readFile(new URL("../src/operations/central-agent-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  return { database, env: { DB: new CentralAgentSQLiteD1(database) }, service };
}

test("Central Agent intake and task/audit records roll back together when the final audit insert fails", async () => {
  const { database, env, service } = await createCentralAgentSQLiteHarness();
  try {
    const owner = "owner-a";
    const input = {
      title: "Review release readiness",
      requestText: "Review the complete release checklist and identify blockers.",
      priority: "high",
      idempotencyKey: "atomic-intake-001"
    };
    database.exec(`
      CREATE TRIGGER fail_central_agent_event
      BEFORE INSERT ON central_agent_events
      BEGIN SELECT RAISE(ABORT, 'forced_central_agent_event_failure'); END;
    `);
    await assert.rejects(
      () => service.submitCentralAgentIntake(env, owner, owner, input),
      /central_agent_intake_create_failed/
    );
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM tasks WHERE owner_id = ?").get(owner).count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM task_events WHERE owner_id = ?").get(owner).count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM central_agent_intakes WHERE owner_id = ?").get(owner).count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM central_agent_events WHERE owner_id = ?").get(owner).count, 0);

    database.exec("DROP TRIGGER fail_central_agent_event");
    const created = await service.submitCentralAgentIntake(env, owner, owner, input);
    assert.equal(created.task_title, input.title);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM tasks WHERE owner_id = ?").get(owner).count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM task_events WHERE owner_id = ?").get(owner).count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM central_agent_intakes WHERE owner_id = ?").get(owner).count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM central_agent_events WHERE owner_id = ?").get(owner).count, 1);
  } finally {
    database.close();
  }
});


test("Central Agent profile reads never create or mutate a missing profile", async () => {
  const service = await loadService();
  const statements = [];
  const env = { DB: {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; },
        async first() {
          statements.push({ method: "first", sql: this.sql, values: this.values });
          assert.ok(this.sql.trimStart().toUpperCase().startsWith("SELECT"));
          return null;
        },
        async run() {
          statements.push({ method: "run", sql: this.sql, values: this.values });
          throw new Error("profile reads must not write");
        }
      };
      return statement;
    }
  }};
  const profile = await service.getCentralAgentProfile(env, "owner-read-only");
  assert.equal(profile.owner_id, "owner-read-only");
  assert.equal(profile.display_name, "Central Agent");
  assert.equal(profile.operating_mode, "manual_only");
  assert.equal(JSON.parse(profile.system_boundaries_json).may_use_paid_ai, false);
  assert.equal(statements.length, 1);
  assert.equal(statements[0].method, "first");
  assert.deepEqual(statements[0].values, ["owner-read-only"]);
});
