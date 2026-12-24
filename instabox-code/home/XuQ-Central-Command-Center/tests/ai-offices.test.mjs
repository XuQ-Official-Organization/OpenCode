import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/ai-office-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

test("AI Office schema enforces owner-scoped offices, members, canonical resources, and cross-office handoffs", async () => {
  const sql = await readFile(new URL("../migrations/0017_ai_offices.sql", import.meta.url), "utf8");
  for (const table of ["ai_offices", "ai_office_memberships", "ai_office_resources", "ai_office_handoffs", "ai_office_events"]) {
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /UNIQUE\(owner_id, slug\)/);
  assert.match(sql, /ai_offices_identity_immutable/);
  assert.match(sql, /ai_office_memberships_owner_insert/);
  assert.match(sql, /ai_office_memberships_status_transition/);
  assert.match(sql, /ai_office_resources_owner_insert/);
  assert.match(sql, /ai_office_handoffs_owner_insert/);
  assert.match(sql, /ai_office_handoffs_status_transition/);
  assert.match(sql, /ai_office_events_owner_insert/);
  assert.match(sql, /ai_office_events_no_update/);
  assert.match(sql, /ai_office_events_no_delete/);
  assert.match(sql, /NEW.updated_by, 'ai_office.handoff.status.changed'/);
  assert.match(sql, /operating_mode TEXT NOT NULL DEFAULT 'manual_only' CHECK\(operating_mode = 'manual_only'\)/);
  assert.doesNotMatch(sql, /api_key|private_key|access_token|refresh_token/i);
});

test("AI Office lifecycle transitions are explicit and terminal states cannot be reopened except removed memberships", async () => {
  const service = await loadService();
  assert.equal(service.canTransitionAIOfficeStatus("active", "paused"), true);
  assert.equal(service.canTransitionAIOfficeStatus("paused", "active"), true);
  assert.equal(service.canTransitionAIOfficeStatus("archived", "active"), false);
  assert.equal(service.canTransitionAIOfficeMembership("invited", "active"), true);
  assert.equal(service.canTransitionAIOfficeMembership("active", "removed"), true);
  assert.equal(service.canTransitionAIOfficeMembership("removed", "invited"), true);
  assert.equal(service.canTransitionAIOfficeHandoff("proposed", "accepted"), true);
  assert.equal(service.canTransitionAIOfficeHandoff("accepted", "completed"), true);
  assert.equal(service.canTransitionAIOfficeHandoff("declined", "accepted"), false);
  assert.equal(service.canTransitionAIOfficeHandoff("completed", "cancelled"), false);
});

test("AI Office service uses owner-scoped lookups and canonical resource references without duplicating work", async () => {
  const source = await readFile(new URL("../src/operations/ai-office-service.ts", import.meta.url), "utf8");
  assert.match(source, /WHERE owner_id = \?/);
  assert.match(source, /FROM tasks WHERE id = \? AND owner_id = \?/);
  assert.ok(source.includes('resourceType === "task" ? "tasks" : resourceType === "knowledge" ? "knowledge_documents" : "orchestration_plans"'));
  assert.match(source, /WHERE id = \? AND owner_id = \?/);
  assert.match(source, /INSERT INTO ai_office_resources/);
  assert.match(source, /INSERT INTO ai_office_handoffs/);
  assert.match(source, /updated_by = \?/);
  assert.doesNotMatch(source, /dispatchAgent|executeAgent|invokeModel|runInference|fetch\(/);
});

test("AI Office API exposes owner-scoped directory, membership, resources, events, and handoffs", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  for (const route of [
    "/api/ai-offices", "/api/ai-office-handoffs",
    "members$/", "resources$/", "events$/", "ai-office-memberships"
  ]) assert.ok(api.includes(route), "Missing AI Office route contract: " + route);
  assert.ok(api.includes("createAIOfficeHandoff(env, ownerId, actorSubject"));
  assert.ok(api.includes("addAIOfficeMember(env, ownerId, actorSubject"));
  assert.ok(api.includes("linkAIOfficeResource(env, ownerId, actorSubject"));
  assert.ok(api.includes("createAIOffice(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateAIOfficeHandoffStatus(env, ownerId, actorSubject"));
});

test("AI Offices workspace provides mobile forms and canonical record links with matching source assets", async () => {
  const [html, app, appSource, styles, styleSource] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8")
  ]);
  assert.ok(html.includes('data-view="ai-offices"'));
  assert.ok(html.includes('id="ai-offices-section"'));
  assert.ok(html.includes('id="ai-office-form"'));
  assert.ok(html.includes('id="ai-office-handoff-form"'));
  assert.ok(app.includes("loadAIOffices"));
  assert.ok(app.includes("/api/ai-office-handoffs"));
  assert.ok(app.includes("no agent was dispatched"));
  assert.equal(app, appSource);
  assert.ok(styles.includes(".ai-office-form"));
  assert.equal(styles, styleSource);
});


test("AI Office state and audit-event mutations use one atomic D1 batch", async () => {
  const source = await readFile(new URL("../src/operations/ai-office-service.ts", import.meta.url), "utf8");
  const body = (name) => {
    const start = source.indexOf("export async function " + name);
    assert.ok(start >= 0, "missing " + name);
    const next = source.indexOf("\nexport async function ", start + 1);
    return source.slice(start, next < 0 ? source.length : next);
  };
  for (const name of ["createAIOffice", "updateAIOfficeStatus", "addAIOfficeMember", "updateAIOfficeMemberStatus", "linkAIOfficeResource"]) {
    const fn = body(name);
    assert.match(fn, /env\.DB\.batch\(\[/, name + " must use an atomic D1 batch");
    assert.match(fn, /officeEventStatement\(/, name + " must include its audit event in the batch");
  }
  assert.match(source, /WHERE changes\(\) = 1/);
  assert.doesNotMatch(source, /appendOfficeEvent/);
  const migration = await readFile(new URL("../migrations/0017_ai_offices.sql", import.meta.url), "utf8");
  assert.match(migration, /ai_office_handoff_event_insert/);
  assert.match(migration, /ai_office_handoff_event_update/);
});


class OfficeSQLiteStatement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new OfficeSQLiteStatement(this.database, this.sql, values); }
  first() { return this.database.prepare(this.sql).get(...this.values) ?? null; }
  all() { return { results: this.database.prepare(this.sql).all(...this.values) }; }
  run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}
class OfficeSQLiteD1 {
  constructor(database) { this.database = database; }
  prepare(sql) { return new OfficeSQLiteStatement(this.database, sql); }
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
async function createOfficeSQLiteHarness() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec(`
    CREATE TABLE agent_profiles (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, display_name TEXT NOT NULL,
      role TEXT NOT NULL, agent_type TEXT NOT NULL, status TEXT NOT NULL,
      operating_mode TEXT NOT NULL DEFAULT 'manual_only'
    );
    CREATE TABLE tasks (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, status TEXT NOT NULL);
    CREATE TABLE knowledge_documents (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL);
    CREATE TABLE orchestration_plans (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL);
  `);
  const migration = await readFile(new URL("../migrations/0017_ai_offices.sql", import.meta.url), "utf8");
  database.exec(migration);
  const source = await readFile(new URL("../src/operations/ai-office-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  return { database, env: { DB: new OfficeSQLiteD1(database) }, service };
}

test("AI Office state and audit writes roll back together when an audit insert fails", async () => {
  const { database, env, service } = await createOfficeSQLiteHarness();
  try {
    const owner = "owner-a";
    database.exec(`
      CREATE TRIGGER fail_office_create_event
      BEFORE INSERT ON ai_office_events
      WHEN NEW.event_type = 'ai_office.created'
      BEGIN SELECT RAISE(ABORT, 'forced_office_create_event_failure'); END;
    `);
    await assert.rejects(() => service.createAIOffice(env, owner, owner, { name: "Operations" }), /ai_office_create_failed/);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM ai_offices WHERE owner_id = ?").get(owner).count, 0);
    database.exec("DROP TRIGGER fail_office_create_event");
    const office = await service.createAIOffice(env, owner, owner, { name: "Operations" });
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM ai_office_events WHERE office_id = ?").get(office.id).count, 1);

    database.exec(`
      CREATE TRIGGER fail_office_status_event
      BEFORE INSERT ON ai_office_events
      WHEN NEW.event_type = 'ai_office.status.changed'
      BEGIN SELECT RAISE(ABORT, 'forced_event_failure'); END;
    `);
    await assert.rejects(() => service.updateAIOfficeStatus(env, owner, owner, office.id, "paused"), /forced_event_failure/);
    assert.equal(database.prepare("SELECT status FROM ai_offices WHERE id = ?").get(office.id).status, "active");
    database.exec("DROP TRIGGER fail_office_status_event");

    await service.updateAIOfficeStatus(env, owner, owner, office.id, "paused");
    assert.equal(database.prepare("SELECT status FROM ai_offices WHERE id = ?").get(office.id).status, "paused");
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM ai_office_events WHERE office_id = ?").get(office.id).count, 2);

    await service.updateAIOfficeStatus(env, owner, owner, office.id, "active");
    database.prepare("INSERT INTO agent_profiles (id, owner_id, display_name, role, agent_type, status) VALUES (?, ?, ?, ?, ?, ?)").run("agent-a", owner, "Agent A", "reviewer", "ai", "available");
    database.exec(`
      CREATE TRIGGER fail_member_invite_event
      BEFORE INSERT ON ai_office_events
      WHEN NEW.event_type = 'ai_office.member.invited'
      BEGIN SELECT RAISE(ABORT, 'forced_member_event_failure'); END;
    `);
    await assert.rejects(() => service.addAIOfficeMember(env, owner, owner, office.id, "agent-a", "member"), /forced_member_event_failure/);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM ai_office_memberships WHERE owner_id = ? AND office_id = ?").get(owner, office.id).count, 0);
    database.exec("DROP TRIGGER fail_member_invite_event");

    const membership = await service.addAIOfficeMember(env, owner, owner, office.id, "agent-a", "member");
    assert.equal(membership.status, "invited");
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM ai_office_events WHERE office_id = ? AND event_type = 'ai_office.member.invited'").get(office.id).count, 1);

    database.exec(`
      CREATE TRIGGER fail_member_status_event
      BEFORE INSERT ON ai_office_events
      WHEN NEW.event_type = 'ai_office.member.status.changed'
      BEGIN SELECT RAISE(ABORT, 'forced_member_status_event_failure'); END;
    `);
    await assert.rejects(() => service.updateAIOfficeMemberStatus(env, owner, owner, membership.id, "active"), /forced_member_status_event_failure/);
    assert.equal(database.prepare("SELECT status FROM ai_office_memberships WHERE id = ?").get(membership.id).status, "invited");
    database.exec("DROP TRIGGER fail_member_status_event");
    await service.updateAIOfficeMemberStatus(env, owner, owner, membership.id, "active");
    assert.equal(database.prepare("SELECT status FROM ai_office_memberships WHERE id = ?").get(membership.id).status, "active");

    database.prepare("INSERT INTO tasks (id, owner_id, status) VALUES (?, ?, ?)").run("task-a", owner, "inbox");
    database.exec(`
      CREATE TRIGGER fail_resource_link_event
      BEFORE INSERT ON ai_office_events
      WHEN NEW.event_type = 'ai_office.resource.linked'
      BEGIN SELECT RAISE(ABORT, 'forced_resource_event_failure'); END;
    `);
    await assert.rejects(() => service.linkAIOfficeResource(env, owner, owner, office.id, "task", "task-a"), /ai_office_resource_link_failed/);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM ai_office_resources WHERE owner_id = ? AND office_id = ?").get(owner, office.id).count, 0);
    database.exec("DROP TRIGGER fail_resource_link_event");

    const resource = await service.linkAIOfficeResource(env, owner, owner, office.id, "task", "task-a");
    assert.equal(resource.resource_id, "task-a");
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM ai_office_events WHERE office_id = ? AND event_type = 'ai_office.resource.linked'").get(office.id).count, 1);
  } finally {
    database.close();
  }
});
