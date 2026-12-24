import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

const migrationDirectory = new URL("../migrations/", import.meta.url);
const loadService = async () => {
  const source = await readFile(new URL("../src/operations/agent-governance-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeDb = async () => {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE tasks (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, status TEXT NOT NULL, assigned_agent_id TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  database.exec(await readFile(new URL("0009_ai_workforce.sql", migrationDirectory), "utf8"));
  database.exec(await readFile(new URL("0032_ai_workforce_governance.sql", migrationDirectory), "utf8"));
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        sql,
        get values() { return values; },
        bind(...args) { values = args; return this; },
        async first() { return database.prepare(sql).get(...values) ?? null; },
        async all() { return { results: database.prepare(sql).all(...values) }; },
        async run() {
          const result = database.prepare(sql).run(...values);
          return { meta: { changes: Number(result.changes) } };
        }
      };
    },
    async batch(statements) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => {
          const result = database.prepare(statement.sql).run(...statement.values);
          return { meta: { changes: Number(result.changes) } };
        });
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    }
  };
  return { database, env: { DB } };
};

const seedAgent = (database, owner = "owner-a", id = "agent-a") => {
  database.prepare("INSERT INTO agent_profiles (id, owner_id, display_name, role, description, agent_type, provider_key, model_key, operating_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, owner, "Research Agent", "Research", "Research only", "human", "openai", "gpt-test", "approval_required");
  database.prepare("INSERT INTO agent_versions (id, owner_id, agent_id, version_number, profile_snapshot_json, created_by) VALUES (?, ?, ?, 1, ?, ?)")
    .run("version-initial-" + id, owner, id, JSON.stringify({ display_name: "Research Agent", role: "Research", description: "Research only", capabilities_json: "[]", agent_type: "human", provider_key: "openai", model_key: "gpt-test", operating_mode: "approval_required" }), owner);
};

test("AI Workforce governance migration creates tenant-scoped immutable and constrained records", async () => {
  const { database } = await makeDb();
  try {
    seedAgent(database);
    assert.throws(() => database.prepare(
      "INSERT INTO agent_versions (id, owner_id, agent_id, version_number, profile_snapshot_json, created_by) VALUES ('bad-version','owner-b','agent-a',2,'{}','owner-b')"
    ).run(), /agent version owner mismatch/);
    assert.throws(() => database.prepare("UPDATE agent_versions SET change_note = 'tamper' WHERE id = 'version-initial-agent-a'").run(), /append-only/);
    assert.throws(() => database.prepare(
      "INSERT INTO agent_permission_grants (id, owner_id, agent_id, permission_key, status, created_by) VALUES ('bad-permission','owner-a','agent-a','mcp.call','approved','owner-a')"
    ).run(), /CHECK constraint failed/);
    assert.throws(() => database.prepare(
      "INSERT INTO agent_trust_assessments (id, owner_id, agent_id, risk_level, decision, rationale, assessed_by) VALUES ('bad-trust','owner-a','agent-a','low','trusted','Not reviewed','owner-a')"
    ).run(), /CHECK constraint failed/);
    assert.throws(() => database.prepare(
      "INSERT INTO agent_recovery_cases (id, owner_id, agent_id, failure_category, summary, created_by, updated_by) VALUES ('bad-case','owner-b','agent-a','other','foreign','owner-b','owner-b')"
    ).run(), /agent recovery owner mismatch/);
  } finally { database.close(); }
});

test("agent version history updates the profile atomically and retains immutable snapshots", async () => {
  const service = await loadService();
  const { database, env } = await makeDb();
  try {
    seedAgent(database);
    const version = await service.createAgentVersion(env, "owner-a", "actor-a", "agent-a", {
      displayName: "Research Agent v2",
      role: "Research lead",
      description: "Reviewed research role",
      capabilities: ["research", "analysis"],
      changeNote: "Clarify responsibility and capabilities"
    });
    assert.equal(version.version_number, 2);
    assert.equal(version.created_by, "actor-a");
    const profile = database.prepare("SELECT display_name, role, capabilities_json FROM agent_profiles WHERE id = 'agent-a'").get();
    assert.equal(profile.display_name, "Research Agent v2");
    assert.equal(profile.role, "Research lead");
    assert.deepEqual(JSON.parse(profile.capabilities_json), ["research", "analysis"]);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM agent_versions WHERE owner_id = 'owner-a' AND agent_id = 'agent-a'").get().n, 2);
    assert.throws(() => database.prepare("UPDATE agent_versions SET change_note = 'rewrite' WHERE id = ?").run(version.id), /append-only/);
    const restored = await service.restoreAgentVersion(
      env, "owner-a", "actor-a", "agent-a", "version-initial-agent-a", "Return to the approved baseline"
    );
    assert.equal(restored.version_number, 3);
    assert.equal(restored.created_by, "actor-a");
    assert.match(restored.change_note, /^Restore from version 1:/);
    const restoredProfile = database.prepare("SELECT display_name, role, description, agent_type, provider_key, model_key, capabilities_json, operating_mode FROM agent_profiles WHERE id = 'agent-a'").get();
    assert.deepEqual({ ...restoredProfile }, {
      display_name: "Research Agent", role: "Research", description: "Research only",
      agent_type: "human", provider_key: "openai", model_key: "gpt-test",
      capabilities_json: "[]", operating_mode: "approval_required"
    });
    assert.deepEqual(database.prepare("SELECT version_number FROM agent_versions WHERE owner_id = 'owner-a' AND agent_id = 'agent-a' ORDER BY version_number").all().map((row) => row.version_number), [1, 2, 3]);
    await assert.rejects(() => service.restoreAgentVersion(env, "owner-b", "actor-b", "agent-a", "version-initial-agent-a", "Cross-tenant"), /agent_version_not_found/);
    await assert.rejects(() => service.restoreAgentVersion(env, "owner-a", "actor-a", "agent-a", "missing-version", "Missing"), /agent_version_not_found/);
    await assert.rejects(() => service.createAgentVersion(env, "owner-b", "actor-b", "agent-a", { changeNote: "Cross-tenant" }), /agent_not_found/);
  } finally { database.close(); }
});

test("permission governance is deny-by-default and blocks execution-grade scopes", async () => {
  const service = await loadService();
  const { database, env } = await makeDb();
  try {
    seedAgent(database);
    const requested = await service.requestAgentPermission(env, "owner-a", "actor-a", "agent-a", "tasks.read", "Read task metadata only");
    assert.equal(requested.status, "requested");
    const approved = await service.reviewAgentPermission(env, "owner-a", "owner-a", requested.id, "approved");
    assert.equal(approved.status, "approved");
    const dangerous = await service.requestAgentPermission(env, "owner-a", "actor-a", "agent-a", "mcp.call", "Request external tool execution");
    assert.equal(dangerous.status, "requested");
    await assert.rejects(() => service.reviewAgentPermission(env, "owner-a", "owner-a", dangerous.id, "approved"), /agent_permission_execution_disabled/);
    await service.reviewAgentPermission(env, "owner-a", "owner-a", dangerous.id, "blocked");
    const reRequested = await service.requestAgentPermission(env, "owner-a", "actor-a", "agent-a", "mcp.call", "Request reviewed again after policy change");
    assert.equal(reRequested.status, "requested");
    assert.notEqual(reRequested.id, dangerous.id);
    await service.reviewAgentPermission(env, "owner-a", "owner-a", requested.id, "revoked");
    const renewed = await service.requestAgentPermission(env, "owner-a", "actor-a", "agent-a", "tasks.read", "Renew a revoked read request");
    assert.equal(renewed.status, "requested");
    assert.notEqual(renewed.id, requested.id);
    const overview = await service.getAgentGovernanceOverview(env, "owner-a");
    assert.equal(overview.effectivePermissions, false);
    assert.equal(overview.executionEnabled, false);
    assert.equal(overview.permissions.length, 4);
    assert.equal((await service.getAgentGovernanceOverview(env, "owner-b")).permissions.length, 0);
  } finally { database.close(); }
});

test("trust assessment requires every review gate and records a non-automated decision", async () => {
  const service = await loadService();
  const { database, env } = await makeDb();
  try {
    seedAgent(database);
    const conditional = await service.createAgentTrustAssessment(env, "owner-a", "owner-a", "agent-a", {
      identityVerified: true, profileReviewed: true, capabilitiesReviewed: false,
      permissionsReviewed: true, historyReviewed: true, riskLevel: "low", rationale: "Capability review remains outstanding."
    });
    assert.equal(conditional.decision, "conditional");
    const trusted = await service.createAgentTrustAssessment(env, "owner-a", "owner-a", "agent-a", {
      identityVerified: true, profileReviewed: true, capabilitiesReviewed: true,
      permissionsReviewed: true, historyReviewed: true, riskLevel: "low", rationale: "All documented review gates completed."
    });
    assert.equal(trusted.decision, "trusted");
    const restricted = await service.createAgentTrustAssessment(env, "owner-a", "owner-a", "agent-a", {
      identityVerified: true, profileReviewed: true, capabilitiesReviewed: true,
      permissionsReviewed: true, historyReviewed: true, riskLevel: "high", rationale: "High residual risk."
    });
    assert.equal(restricted.decision, "restricted");
    assert.throws(() => database.prepare("UPDATE agent_trust_assessments SET decision = 'conditional' WHERE id = ?").run(trusted.id), /append-only/);
  } finally { database.close(); }
});

test("failure recovery cases are auditable plans and never trigger automatic retries", async () => {
  const service = await loadService();
  const { database, env } = await makeDb();
  try {
    seedAgent(database);
    database.prepare("INSERT INTO tasks (id, owner_id, status) VALUES ('task-a','owner-a','in_progress')").run();
    database.prepare("INSERT INTO agent_profiles (id, owner_id, display_name, role, description, status) VALUES ('agent-available','owner-a','Available Agent','Operator','Ready','available')").run();
    database.prepare("INSERT INTO agent_assignments (id, owner_id, task_id, agent_id, status, assigned_by, updated_by) VALUES ('assignment-a','owner-a','task-a','agent-available','proposed','owner-a','owner-a')").run();
    const created = await service.createAgentRecoveryCase(env, "owner-a", "actor-a", "agent-available", {
      assignmentId: "assignment-a", failureCategory: "assignment", summary: "Assignment could not progress."
    });
    assert.equal(created.status, "open");
    const investigating = await service.updateAgentRecoveryCase(env, "owner-a", "owner-a", created.id, { status: "investigating" });
    assert.equal(investigating.status, "investigating");
    const planned = await service.updateAgentRecoveryCase(env, "owner-a", "owner-a", created.id, {
      status: "retry_planned", resolutionNote: "Manual owner review is required before any retry."
    });
    assert.equal(planned.status, "retry_planned");
    assert.equal((await service.getAgentGovernanceOverview(env, "owner-a")).automaticRecoveryEnabled, false);
    assert.throws(
      () => database.prepare("DELETE FROM agent_assignments WHERE id = 'assignment-a'").run(),
      /FOREIGN KEY constraint failed/
    );
    assert.throws(
      () => database.prepare("UPDATE agent_recovery_cases SET assignment_id = NULL WHERE id = ?").run(created.id),
      /agent recovery identity is immutable/
    );
    await assert.rejects(() => service.updateAgentRecoveryCase(env, "owner-a", "owner-a", created.id, { status: "open" }), /agent_recovery_transition_invalid/);
    await assert.rejects(() => service.createAgentRecoveryCase(env, "owner-b", "owner-b", "agent-available", {
      failureCategory: "other", summary: "Cross-tenant recovery"
    }), /agent_not_found/);
  } finally { database.close(); }
});

test("AI Workforce governance API and role policy expose owner-controlled operations only", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const ui = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  for (const route of ["/api/agent-governance", "agentVersionMatch", "agentVersionRestoreMatch", "agentPermissionRequestMatch", "agentTrustMatch", "agentRecoveryMatch", "agentRecoveryCaseMatch"]) assert.ok(api.includes(route), route);
  assert.match(api, /effective: false/);
  assert.match(api, /automatic_retry: false/);
  assert.match(policy, /agent-versions/);
  assert.match(ui, /data-restore-agent-version/);
  assert.match(ui, /Compare with current/);
  assert.match(ui, /restored as a new immutable version/);
  assert.match(policy, /trust-assessments/);
  assert.match(policy, /agent-permissions/);
  assert.match(policy, /agent-recovery-cases/);
  assert.match(policy, /versions\|permissions/);
});
