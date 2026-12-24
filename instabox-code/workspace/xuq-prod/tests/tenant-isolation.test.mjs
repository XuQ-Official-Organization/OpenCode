import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const loadService = async (path) => {
  let source = await readFile(new URL("../" + path, import.meta.url), "utf8");
  source = source.replace('import { ownsProject } from "../db";', "const ownsProject = async () => true;");
  source = source.replace('import { getMonitoringOverview } from "./monitoring-service";', "const getMonitoringOverview = async () => ({ status: \"healthy\", issues: [] });");
  source = source.replace('import { listCorrelatedSecurityEvents } from "./security-event-correlation-service";', "const listCorrelatedSecurityEvents = async () => [];");
  source = source.replace('import { decryptMCPServerCredential, encryptMCPServerCredential } from "../integrations/credential-vault";', "const decryptMCPServerCredential = async () => null; const encryptMCPServerCredential = async () => ({ ciphertext_b64: \"\", iv_b64: \"\", algorithm: \"test\", key_version: 1 });");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const missingOwnerRecordDb = () => {
  const queries = [];
  return {
    queries,
    prepare(sql) {
      return {
        bind(...values) {
          queries.push({ sql, values });
          return {
            async first() { return null; },
            async all() { return { results: [] }; },
            async run() { return { meta: { changes: 0 } }; }
          };
        }
      };
    },
    async batch() { throw new Error("A foreign-owner lookup must not reach a write batch."); }
  };
};

test("AI Office status mutation treats a foreign-owner office identifier as not found", async () => {
  const service = await loadService("src/operations/ai-office-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateAIOfficeStatus({ DB }, "owner-b", "owner-b", "office-owned-by-a", "paused");
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["office-owned-by-a", "owner-b"]);
});

test("AI Office resource linking rejects a foreign-owner office before any resource lookup or write", async () => {
  const service = await loadService("src/operations/ai-office-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.linkAIOfficeResource({ DB }, "owner-b", "owner-b", "office-owned-by-a", "task", "task-owned-by-a"),
    /ai_office_not_found/
  );
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["office-owned-by-a", "owner-b"]);
});

test("AI Office handoff creation rejects foreign office and task identifiers before insert", async () => {
  const service = await loadService("src/operations/ai-office-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.createAIOfficeHandoff({ DB }, "owner-b", "owner-b", "source-a", "target-b", "task-a"),
    /ai_office_handoff_target_not_found/
  );
  assert.equal(DB.queries.length, 3);
  for (const query of DB.queries) {
    assert.match(query.sql, /WHERE id = \? AND owner_id = \?/);
    assert.equal(query.values.at(-1), "owner-b");
  }
});

test("Messenger refuses to append a message to a conversation owned by another tenant", async () => {
  const service = await loadService("src/operations/messenger-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.sendConversationMessage({ DB }, "owner-b", "owner-b", "conversation-owned-by-a", "unauthorized message"),
    /conversation_not_found/
  );
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["conversation-owned-by-a", "owner-b"]);
});

test("Knowledge update cannot read or mutate a document owned by another tenant", async () => {
  const service = await loadService("src/operations/knowledge-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateKnowledgeDocument({ DB }, "owner-b", "owner-b", "document-owned-by-a", { title: "Attempted change" });
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["document-owned-by-a", "owner-b"]);
});


test("AI Office membership status mutation cannot update a foreign-owner membership", async () => {
  const service = await loadService("src/operations/ai-office-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateAIOfficeMemberStatus({ DB }, "owner-b", "owner-b", "membership-owned-by-a", "removed");
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["membership-owned-by-a", "owner-b"]);
});

test("AI Office handoff status mutation cannot update a foreign-owner handoff", async () => {
  const service = await loadService("src/operations/ai-office-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateAIOfficeHandoffStatus({ DB }, "owner-b", "owner-b", "handoff-owned-by-a", "cancelled");
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["handoff-owned-by-a", "owner-b"]);
});

test("Messenger conversation status mutation cannot change a foreign-owner conversation", async () => {
  const service = await loadService("src/operations/messenger-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateConversationStatus({ DB }, "owner-b", "owner-b", "conversation-owned-by-a", "archived");
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["conversation-owned-by-a", "owner-b"]);
});

test("Messenger read marker update remains constrained to the authenticated owner", async () => {
  const service = await loadService("src/operations/messenger-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.markConversationRead({ DB }, "owner-b", "owner-b", "conversation-owned-by-a");
  assert.equal(result, false);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE owner_id = \? AND conversation_id = \?/);
  assert.match(DB.queries[0].sql, /EXISTS \(SELECT 1 FROM conversations c WHERE c\.id = conversation_id AND c\.owner_id = \?\)/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "conversation-owned-by-a", "owner-b", "owner-b"]);
});

test("Knowledge version history query is scoped to the authenticated owner", async () => {
  const service = await loadService("src/operations/knowledge-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listKnowledgeVersions({ DB }, "owner-b", "document-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE owner_id = \? AND document_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "document-owned-by-a"]);
});

test("Knowledge event history query is scoped to the authenticated owner", async () => {
  const service = await loadService("src/operations/knowledge-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listKnowledgeEvents({ DB }, "owner-b", "document-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE owner_id = \? AND document_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "document-owned-by-a"]);
});


test("Task update cannot change a task owned by another tenant", async () => {
  const service = await loadService("src/operations/task-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateTask({ DB }, "owner-b", "owner-b", "task-owned-by-a", { title: "Unauthorized update" });
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["task-owned-by-a", "owner-b"]);
});

test("Task dependency creation rejects a foreign-owner task before insert", async () => {
  const service = await loadService("src/operations/task-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.addTaskDependency({ DB }, "owner-b", "owner-b", "task-owned-by-a", "task-owned-by-b"),
    /task_not_found/
  );
  assert.equal(DB.queries.length, 2);
  for (const query of DB.queries) {
    assert.match(query.sql, /WHERE id = \? AND owner_id = \?/);
    assert.equal(query.values.at(-1), "owner-b");
  }
});

test("Task dependency listing filters both the parent and dependency by owner", async () => {
  const service = await loadService("src/operations/task-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listTaskDependencies({ DB }, "owner-b", "task-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /d\.owner_id = \? AND d\.task_id = \? AND t\.owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "task-owned-by-a", "owner-b"]);
});

test("Task event history joins the task owner before returning events", async () => {
  const service = await loadService("src/operations/task-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listTaskEvents({ DB }, "owner-b", "task-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /e\.owner_id = \? AND e\.task_id = \? AND t\.owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "task-owned-by-a", "owner-b"]);
});


test("Monitoring incident status mutation cannot update an incident owned by another tenant", async () => {
  const service = await loadService("src/operations/monitoring-incident-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateMonitoringIncident({ DB }, "owner-b", "owner-b", "incident-owned-by-a", "acknowledged");
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["incident-owned-by-a", "owner-b"]);
});

test("Monitoring incident listing is scoped to the requesting tenant", async () => {
  const service = await loadService("src/operations/monitoring-incident-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listMonitoringIncidents({ DB }, "owner-b");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /FROM monitoring_incidents WHERE owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b"]);
});


test("MCP tool preview cannot expose a tool owned by another tenant", async () => {
  const service = await loadService("src/operations/mcp-registry-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.previewMCPTool({ DB }, "owner-b", "tool-owned-by-a");
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE t\.id = \? AND t\.owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["tool-owned-by-a", "owner-b"]);
});

test("MCP server review cannot change a server owned by another tenant", async () => {
  const service = await loadService("src/operations/mcp-registry-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.updateMCPServerReview({ DB }, "owner-b", "owner-b", "server-owned-by-a", "reviewed");
  assert.equal(result, null);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["server-owned-by-a", "owner-b"]);
});

test("MCP credential storage rejects a foreign-owner server before encryption or write", async () => {
  const service = await loadService("src/operations/mcp-registry-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.storeMCPServerCredential({ DB }, "owner-b", "owner-b", "server-owned-by-a", "credential"),
    /mcp_server_not_found/
  );
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["server-owned-by-a", "owner-b"]);
});

test("MCP credential revocation rejects a foreign-owner server before deleting credentials", async () => {
  const service = await loadService("src/operations/mcp-registry-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.revokeMCPServerCredential({ DB }, "owner-b", "owner-b", "server-owned-by-a"),
    /mcp_server_not_found/
  );
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["server-owned-by-a", "owner-b"]);
});


test("Automation run listing is scoped to the authenticated owner and workflow", async () => {
  const service = await loadService("src/operations/automation-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listAutomationRuns({ DB }, "owner-b", "workflow-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /FROM automation_runs WHERE owner_id = \? AND workflow_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "workflow-owned-by-a"]);
});

test("Automation run-step listing is scoped to the authenticated owner and run", async () => {
  const service = await loadService("src/operations/automation-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listAutomationRunSteps({ DB }, "owner-b", "run-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /FROM automation_run_steps WHERE owner_id = \? AND run_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "run-owned-by-a"]);
});

test("Orchestration event history is scoped to the authenticated owner and plan", async () => {
  const service = await loadService("src/operations/orchestration-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listOrchestrationEvents({ DB }, "owner-b", "plan-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /FROM orchestration_events WHERE owner_id = \? AND plan_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "plan-owned-by-a"]);
});

test("AI Workforce assignment listing cannot return assignments for another tenant's task", async () => {
  const service = await loadService("src/operations/agent-service.ts");
  const DB = missingOwnerRecordDb();
  const result = await service.listAgentAssignments({ DB }, "owner-b", "task-owned-by-a");
  assert.deepEqual(result, []);
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /WHERE x\.owner_id = \? AND x\.task_id = \? AND t\.owner_id = \? AND a\.owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["owner-b", "task-owned-by-a", "owner-b", "owner-b"]);
});

test("organization tenant identity migration is additive, tenant-scoped, and protects owner continuity", async () => {
  const sql = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
  const database = new DatabaseSync(":memory:");
  try {
    database.exec("PRAGMA foreign_keys = ON;");
    database.exec(sql);
    database.prepare("INSERT INTO organizations (id, display_name, created_by_subject) VALUES (?, ?, ?)")
      .run("org-xuq-official-01", "XûQ", "access-sub-owner-a");
    database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status) VALUES (?, ?, 'owner', 'active')")
      .run("org-xuq-official-01", "access-sub-owner-a");
    database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, invited_by_subject) VALUES (?, ?, 'viewer', 'active', ?)")
      .run("org-xuq-official-01", "access-sub-viewer-b", "access-sub-owner-a");
    assert.throws(() => database.prepare("UPDATE organization_memberships SET status = 'suspended' WHERE organization_id = ? AND subject_id = ?").run("org-xuq-official-01", "access-sub-owner-a"), /organization must retain at least one active owner/);
    assert.throws(() => database.prepare("DELETE FROM organization_memberships WHERE organization_id = ? AND subject_id = ?").run("org-xuq-official-01", "access-sub-owner-a"), /organization must retain at least one active owner/);
    database.prepare("INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type) VALUES (?, ?, ?, ?)").run("org-audit-1", "org-xuq-official-01", "access-sub-owner-a", "organization.created");
    assert.throws(() => database.prepare("INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type) VALUES (?, ?, ?, ?)").run("org-audit-foreign", "org-xuq-official-01", "unrelated-subject", "organization.member.added"), /organization audit actor must be an active member/);
    assert.throws(() => database.prepare("UPDATE organization_audit_events SET event_type = ? WHERE id = ?").run("tampered", "org-audit-1"), /organization audit events are append-only/);
    database.prepare("INSERT INTO organization_invitations (id, organization_id, invitee_email_sha256, token_sha256, role, invited_by_subject, expires_at) VALUES (?, ?, ?, ?, 'viewer', ?, ?)").run("invite-1", "org-xuq-official-01", "a".repeat(64), "b".repeat(64), "access-sub-owner-a", "2026-12-14T00:00:00.000Z");
    assert.throws(() => database.prepare("UPDATE organization_invitations SET role = 'administrator' WHERE id = ?").run("invite-1"), /organization invitation identity is immutable/);
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { database.close(); }
});


test("Project dependency listing rejects a foreign-owner project before reading its edges", async () => {
  const service = await loadService("src/operations/project-dependency-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.listProjectDependencies({ DB }, "owner-b", "project-owned-by-a"),
    /project_not_found/
  );
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /SELECT id FROM projects WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["project-owned-by-a", "owner-b"]);
});

test("Project dependency replacement rejects a foreign-owner parent before any dependency lookup or write", async () => {
  const service = await loadService("src/operations/project-dependency-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.replaceProjectDependencies({ DB }, "owner-b", "owner-b", "project-owned-by-a", ["project-owned-by-b"]),
    /project_not_found/
  );
  assert.equal(DB.queries.length, 1);
  assert.match(DB.queries[0].sql, /SELECT id FROM projects WHERE id = \? AND owner_id = \?/);
  assert.deepEqual(DB.queries[0].values, ["project-owned-by-a", "owner-b"]);
});

test("Project impact report cannot include a foreign-owner project identifier", async () => {
  const service = await loadService("src/operations/project-dependency-service.ts");
  const DB = missingOwnerRecordDb();
  await assert.rejects(
    service.getProjectImpactReport({ DB }, "owner-b", "project-owned-by-a"),
    /project_not_found/
  );
  assert.equal(DB.queries.length, 2);
  assert.match(DB.queries[0].sql, /FROM projects WHERE owner_id = \?/);
  assert.match(DB.queries[1].sql, /FROM project_dependencies WHERE owner_id = \?/);
  assert.deepEqual(DB.queries.map((query) => query.values), [["owner-b"], ["owner-b"]]);
});
