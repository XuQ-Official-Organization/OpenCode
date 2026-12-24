import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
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


const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const tables = [
  "action_approval_events","action_approvals","admin_account_profiles","admin_audit_events","admin_memberships",
  "admin_notification_preferences","admin_preferences","agent_assignments","agent_events","agent_permission_grants","agent_profiles","agent_recovery_cases","agent_trust_assessments","agent_versions",
  "ai_model_profiles","ai_office_events","ai_office_handoffs","ai_office_memberships","ai_office_resources",
  "ai_offices","ai_provider_connections","ai_provider_credentials","ai_provider_events","ai_provider_policy",
  "ai_routing_profiles","analytics_snapshots","audit_events","automation_events",
  "automation_run_steps","automation_runs","automation_triggers","automation_versions","automation_workflows",
  "backup_restore_receipts","central_agent_events","central_agent_intakes","central_agent_profiles",
  "conversation_events","conversation_participants","conversations","github_installation_states",
  "knowledge_documents","knowledge_events","knowledge_search_index_documents","knowledge_search_tokens",
  "knowledge_versions","mcp_events","mcp_policy","mcp_server_credentials","mcp_servers","mcp_tools","messages",
  "monitoring_incident_events","monitoring_incidents","orchestration_events","orchestration_plan_steps",
  "orchestration_plans","project_dependencies","projects","provider_connections","provider_credentials","provider_sync_state",
  "resource_inventory","task_comments","task_dependencies","task_events","task_run_events","task_runs",
  "task_templates","tasks"
];
const legacyA = "7752c0c5-b541-5312-8390-12f1fbeec116";
const legacyB = "cefa0d78-f9f8-55a4-a036-a011064e4502";
const workspace = "xuq-central-command-center";
const actor = "github:12345";
let moduleSequence = 0;

class D1Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.database.prepare(this.sql).get(...this.values) ?? null; }
  async run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}

function d1(database) {
  return {
    prepare(sql) { return new D1Statement(database, sql); },
    async batch(statements) {
      database.exec("BEGIN");
      try {
        const results = statements.map((statement) => {
          if (/^\s*SELECT\b/i.test(statement.sql)) {
            return { results: database.prepare(statement.sql).all(...statement.values) };
          }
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
}

async function loadMigrationService() {
  const source = await read("src/operations/shared-workspace-migration-service.ts");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("shared-workspace-migration", moduleSequence, compiled);
}

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE shortcuts (id TEXT PRIMARY KEY);
    CREATE TABLE organizations (
      id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 16 AND 80),
      display_name TEXT NOT NULL,
      status TEXT NOT NULL,
      created_by_subject TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE admin_audit_events (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, actor_id TEXT NOT NULL,
      event_type TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  for (const name of tables) {
    if (name === "projects") {
      database.exec("CREATE TABLE projects (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, parent_id TEXT, status TEXT NOT NULL, sort_order INTEGER NOT NULL)");
    } else if (name === "admin_account_profiles") {
      database.exec("CREATE TABLE admin_account_profiles (owner_id TEXT PRIMARY KEY)");
    } else if (name === "admin_memberships") {
      database.exec("CREATE TABLE admin_memberships (owner_id TEXT NOT NULL, subject_id TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT 'fixture', PRIMARY KEY(owner_id, subject_id))");
    } else if (name === "admin_audit_events") {
      continue;
    } else {
      database.exec(`CREATE TABLE ${name} (owner_id TEXT NOT NULL)`);
    }
  }
  database.exec("CREATE TABLE api_rate_limit_buckets (owner_id TEXT NOT NULL, route_key TEXT NOT NULL, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL DEFAULT 1, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)");
  return { database, DB: d1(database) };
}

async function applyBaseSchema(database, withWorkspace = true) {
  database.exec(await read("migrations/0027_organization_tenant_identity.sql"));
  database.exec(await read("migrations/0028_external_identity_and_sessions.sql"));
  database.exec(await read("migrations/0029_shared_workspace_owner_partition.sql"));
  database.exec(await read("migrations/0030_shared_workspace_admin_audit_actor.sql"));
  database.exec(`
    CREATE TRIGGER admin_memberships_owner_identity_immutable
    BEFORE UPDATE OF owner_id, subject_id, created_by ON admin_memberships
    WHEN NEW.owner_id <> OLD.owner_id OR NEW.subject_id <> OLD.subject_id OR NEW.created_by <> OLD.created_by
    BEGIN
      SELECT RAISE(ABORT, 'administrative membership identity is immutable');
    END;
  `);
  if (withWorkspace) {
    database.prepare("INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, ?, 'active', ?)")
      .run(workspace, "XûQ Central Command Center", actor);
  }
}

function seedReviewedProductionBaseline(database) {
  const insert = database.prepare("INSERT INTO projects (id, owner_id, name, kind, parent_id, status, sort_order) VALUES (?, ?, ?, ?, ?, 'active', ?)");
  const legacyNames = ["XûQ","aûXQént","CheckmaîtréX App","CheckmaîtréX Chess Academy","CheckmaîtréX Chess Club","CheckmaîtréX Media","CheckmaîtréX Official Store","StickX"];
  legacyNames.forEach((name, index) => insert.run("legacy-" + index, legacyA, name, "project", null, index));
  const current = [
    ["current-0","XûQ","business",null],["current-1","aûXQént","system","current-0"],
    ["current-2","CheckmaîtréX","business","current-0"],["current-3","CheckmaîtréX App","project","current-2"],
    ["current-4","CheckmaîtréX Chess Academy","project","current-2"],["current-5","CheckmaîtréX Chess Club","project","current-2"],
    ["current-6","CheckmaîtréX Media","project","current-2"],["current-7","CheckmaîtréX Official Store","project","current-2"],
    ["current-8","StickX","business","current-0"]
  ];
  current.forEach(([id,name,kind,parent], index) => insert.run(id, legacyB, name, kind, parent, index));

  database.prepare("INSERT INTO admin_account_profiles (owner_id) VALUES (?)").run(legacyB);
  database.prepare("INSERT INTO admin_memberships (owner_id, subject_id, role, status) VALUES (?, ?, 'owner', 'active')").run(legacyB, legacyB);
  for (const table of [
    "admin_notification_preferences","admin_preferences","ai_provider_policy",
    "central_agent_profiles","mcp_policy"
  ]) {
    database.prepare(`INSERT INTO ${table} (owner_id) VALUES (?)`).run(legacyB);
  }
}

test("dry run matches the audited 17-project, 7-control-plane baseline and apply preserves all records", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(before.status, "ready", JSON.stringify({
      notes: before.notes,
      projectCount: before.projectCount,
      legacyRows: before.legacyRows,
      canonicalRows: before.canonicalRows,
      unexpectedRows: before.unexpectedRows,
      controlPlaneRows: before.controlPlaneRows,
      duplicateNameGroups: before.duplicateNameGroups.length,
      tableCounts: before.tableCounts.filter((item) => item.legacyRows || item.partitionARows || item.partitionBRows || item.unexpectedRows)
    }));
    assert.equal(before.safeToApply, true);
    assert.equal(before.projectCount, 17);
    assert.equal(before.controlPlaneRows, 7);
    assert.equal(before.duplicateNameGroups.length, 8);
    assert.equal(before.legacyRows, 24);
    assert.equal(before.canonicalRows, 0);
    assert.equal(before.unexpectedRows, 0);
    assert.equal(before.shortcutCount, 0);
    assert.equal(before.resourceInventoryRows, 0);
    assert.equal(before.tableCounts.length, 70);

    const result = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(result.applied, true);
    assert.equal(result.preview.status, "complete");
    assert.equal(result.preview.legacyRows, 0);
    assert.equal(result.preview.canonicalRows, 24);

    database.prepare("INSERT INTO admin_audit_events (id, owner_id, actor_id, event_type, target_type, target_id) VALUES ('audit-ok', ?, ?, 'profile.updated', 'profile', ?)")
      .run(workspace, actor, workspace);
    assert.throws(() => database.prepare("INSERT INTO admin_audit_events (id, owner_id, actor_id, event_type, target_type, target_id) VALUES ('audit-denied', ?, 'unverified-actor', 'profile.updated', 'profile', ?)")
      .run(workspace, workspace), /administrative audit actor must be an active workspace member/);

    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").get(workspace).n, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id IN (?, ?)").get(legacyA, legacyB).n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ? AND status = 'active'").get(workspace).n, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ? AND name = 'CheckmaîtréX App'").get(workspace).n, 2);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM organization_legacy_owner_partitions WHERE organization_id = ?").get(workspace).n, 2);
    assert.equal(database.prepare("SELECT owner_id, subject_id FROM admin_memberships").get().owner_id, workspace);
    assert.equal(database.prepare("SELECT subject_id FROM admin_memberships").get().subject_id, legacyB);
    assert.throws(
      () => database.prepare("UPDATE admin_memberships SET owner_id = ? WHERE subject_id = ?").run(legacyA, legacyB),
      /administrative membership identity is immutable/
    );
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name = 'admin_memberships_owner_identity_immutable'").get().n, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM organization_audit_events WHERE organization_id = ? AND event_type = 'organization.legacy_owner_partitions.consolidated'").get(workspace).n, 1);

    const replay = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(replay.applied, false);
    assert.equal(replay.preview.status, "complete");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").get(workspace).n, 17);
  } finally {
    database.close();
  }
});


test("completed consolidation remains complete after an authorized project deletion", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB });
    const applied = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(applied.applied, true);
    assert.equal(applied.preview.status, "complete");

    database.prepare("DELETE FROM projects WHERE id = 'legacy-0' AND owner_id = ?").run(workspace);
    const unaudited = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(unaudited.status, "blocked", JSON.stringify(unaudited.notes));
    assert.match(unaudited.notes.join(" "), /without matching project-deletion audit evidence/);
    assert.equal(unaudited.historicalProjectBaselineCount, 17);
    assert.equal(unaudited.projectDeletionAuditCount, 0);

    database.prepare(
      "INSERT INTO admin_audit_events (id, owner_id, actor_id, event_type, target_type, target_id, details_json) VALUES ('project-delete-audit', ?, ?, 'project.deleted', 'project', 'legacy-0', '{}')"
    ).run(workspace, actor);
    database.prepare(
      "INSERT INTO admin_audit_events (id, owner_id, actor_id, event_type, target_type, target_id, details_json) VALUES ('project-delete-audit-duplicate', ?, ?, 'project.deleted', 'project', 'legacy-0', '{}')"
    ).run(workspace, actor);
    const after = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(after.status, "complete", JSON.stringify(after.notes));
    assert.equal(after.projectCount, 16);
    assert.equal(after.projects.length, 16);
    assert.equal(after.duplicateNameGroups.length, 7);
    assert.equal(after.projectDeletionAuditCount, 1);
    assert.equal(after.legacyRows, 0);
    assert.equal(after.unexpectedRows, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM organization_legacy_owner_partitions WHERE organization_id = ?").get(workspace).n, 2);
  } finally {
    database.close();
  }
});

test("completed consolidation blocks when a historical partition project baseline is missing", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB });
    const applied = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(applied.applied, true);
    assert.equal(applied.preview.status, "complete");

    database.prepare(
      "UPDATE organization_legacy_owner_partitions SET row_counts_json = ? WHERE legacy_owner_id = ?"
    ).run(JSON.stringify({ admin_account_profiles: 1 }), legacyA);

    const after = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(after.status, "blocked");
    assert.equal(after.historicalProjectBaselineValid, false);
    assert.match(after.notes.join(" "), /historical project baseline metadata is incomplete or invalid/i);
    assert.equal(after.projectCount, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").get(workspace).n, 17);
  } finally {
    database.close();
  }
});


test("completed consolidation accepts new projects and recalculates duplicate-name groups dynamically", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB });
    const applied = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(applied.applied, true);
    assert.equal(applied.preview.status, "complete");

    const insert = database.prepare(
      "INSERT INTO projects (id, owner_id, name, kind, parent_id, status, sort_order) VALUES (?, ?, ?, 'project', NULL, 'active', ?)"
    );
    insert.run("added-1", workspace, "Added project", 18);
    insert.run("added-2", workspace, "Added project", 19);

    const after = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(after.status, "complete", JSON.stringify(after.notes));
    assert.equal(after.projectCount, 19);
    assert.equal(after.projects.length, 19);
    assert.equal(after.duplicateNameGroups.length, 9);
    assert.equal(after.duplicateNameGroups.find((group) => group.name === "Added project").count, 2);
    assert.equal(after.legacyRows, 0);
    assert.equal(after.unexpectedRows, 0);
  } finally {
    database.close();
  }
});

test("canonical workspace rate-limit buckets do not block legacy consolidation, but legacy buckets do", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    database.prepare("INSERT INTO api_rate_limit_buckets (owner_id, route_key, window_start) VALUES (?, 'mutation', 1796800000)")
      .run(workspace);
    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(before.status, "ready", JSON.stringify({ notes: before.notes, canonicalRows: before.canonicalRows }));
    assert.equal(before.safeToApply, true);
    assert.equal(before.canonicalRows, 0);
    assert.equal(before.tableCounts.length, 70);

    const result = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(result.applied, true);
    assert.equal(result.preview.status, "complete");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM api_rate_limit_buckets WHERE owner_id = ?").get(workspace).n, 1);

    const blocked = fixture();
    try {
      await applyBaseSchema(blocked.database);
      seedReviewedProductionBaseline(blocked.database);
      blocked.database.prepare("INSERT INTO api_rate_limit_buckets (owner_id, route_key, window_start) VALUES (?, 'mutation', 1796800000)")
        .run(legacyA);
      const blockedPreview = await service.getSharedWorkspaceMigrationPreview({ DB: blocked.DB });
      assert.equal(blockedPreview.status, "blocked");
      assert.equal(blockedPreview.safeToApply, false);
      assert.ok(blockedPreview.notes.some((note) => note.includes("API rate-limit buckets")));
    } finally {
      blocked.database.close();
    }
  } finally {
    database.close();
  }
});

test("migration schema can be installed without a workspace, but dry-run and data writes remain blocked", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database, false);
    seedReviewedProductionBaseline(database);
    const service = await loadMigrationService();
    const preview = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(preview.status, "blocked");
    assert.equal(preview.safeToApply, false);
    assert.equal(preview.projectCount, 17, JSON.stringify({ status: preview.status, notes: preview.notes, tables: preview.tableCounts.filter((item) => item.legacyRows) }));
    const result = await service.applySharedWorkspaceMigration(
      { DB }, actor, preview.fingerprint ?? "", "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(result.applied, false);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id IN (?, ?)").get(legacyA, legacyB).n, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM organization_legacy_owner_partitions").get().n, 0);
  } finally {
    database.close();
  }
});


test("migration transaction aborts when reviewed project rows change after preview", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    let migrationBatchReached = false;
    const racingDB = {
      prepare: (sql) => DB.prepare(sql),
      async batch(statements) {
        if (!migrationBatchReached && /^\s*WITH expected_projects/i.test(statements[0]?.sql ?? "")) {
          migrationBatchReached = true;
          assert.ok(statements[0].values.length <= 100, "atomic guard must respect Cloudflare D1's 100-binding limit");
          database.prepare("UPDATE projects SET name = ? WHERE id = ?")
            .run("Changed after preview", "current-0");
        }
        return DB.batch(statements);
      }
    };
    const service = await loadMigrationService();
    const auditEventsBefore = database.prepare("SELECT COUNT(*) AS n FROM organization_audit_events").get().n;
    const before = await service.getSharedWorkspaceMigrationPreview({ DB: racingDB });
    assert.equal(before.safeToApply, true);

    const result = await service.applySharedWorkspaceMigration(
      { DB: racingDB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );

    assert.equal(migrationBatchReached, true);
    assert.equal(result.applied, false);
    assert.equal(result.error, "migration_transaction_failed_no_rows_were_committed");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id IN (?, ?)").get(legacyA, legacyB).n, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").get(workspace).n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM organization_legacy_owner_partitions").get().n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM organization_audit_events").get().n, auditEventsBefore);
    assert.equal(database.prepare("SELECT name FROM projects WHERE id = ?").get("current-0").name, "Changed after preview");
  } finally {
    database.close();
  }
});


test("migration transaction aborts when the authenticated actor loses owner status after preview", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    database.prepare(
      "INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, 'owner', 'active', CURRENT_TIMESTAMP)"
    ).run(workspace, "second-active-owner");

    let membershipChanged = false;
    const racingDB = {
      prepare: (sql) => DB.prepare(sql),
      async batch(statements) {
        if (!membershipChanged && /^\s*WITH expected_projects/i.test(statements[0]?.sql ?? "")) {
          membershipChanged = true;
          database.prepare(
            "UPDATE organization_memberships SET role = 'operator' WHERE organization_id = ? AND subject_id = ?"
          ).run(workspace, actor);
        }
        return DB.batch(statements);
      }
    };

    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB: racingDB });
    assert.equal(before.safeToApply, true);

    const result = await service.applySharedWorkspaceMigration(
      { DB: racingDB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );

    assert.equal(membershipChanged, true);
    assert.equal(result.applied, false);
    assert.equal(result.error, "migration_transaction_failed_no_rows_were_committed");
    assert.equal(
      database.prepare("SELECT role FROM organization_memberships WHERE organization_id = ? AND subject_id = ?")
        .get(workspace, actor).role,
      "operator"
    );
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id IN (?, ?)").get(legacyA, legacyB).n, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").get(workspace).n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM organization_legacy_owner_partitions").get().n, 0);
    assert.equal(
      database.prepare("SELECT COUNT(*) AS n FROM organization_audit_events WHERE event_type = 'organization.legacy_owner_partitions.consolidated'").get().n,
      0
    );
  } finally {
    database.close();
  }
});

test("completed consolidation blocks when a historical partition baseline has an invalid project count type", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB });
    const applied = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(applied.applied, true);
    assert.equal(applied.preview.status, "complete");

    database.prepare(
      "UPDATE organization_legacy_owner_partitions SET row_counts_json = ? WHERE legacy_owner_id = ?"
    ).run(JSON.stringify({ projects: "17" }), legacyB);

    const after = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(after.status, "blocked");
    assert.equal(after.historicalProjectBaselineValid, false);
    assert.match(after.notes.join(" "), /historical project baseline metadata is incomplete or invalid/i);
    assert.equal(after.projectCount, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").get(workspace).n, 17);
  } finally {
    database.close();
  }
});

test("completed consolidation blocks when an expected legacy partition marker is absent", async () => {
  const { database, DB } = fixture();
  try {
    await applyBaseSchema(database);
    seedReviewedProductionBaseline(database);
    const service = await loadMigrationService();
    const before = await service.getSharedWorkspaceMigrationPreview({ DB });
    const applied = await service.applySharedWorkspaceMigration(
      { DB }, actor, before.fingerprint, "CONSOLIDATE_SHARED_WORKSPACE_DATA"
    );
    assert.equal(applied.applied, true);
    assert.equal(applied.preview.status, "complete");

    database.prepare(
      "DELETE FROM organization_legacy_owner_partitions WHERE organization_id = ? AND legacy_owner_id = ?"
    ).run(workspace, legacyB);

    const after = await service.getSharedWorkspaceMigrationPreview({ DB });
    assert.equal(after.status, "blocked");
    assert.equal(after.historicalProjectBaselineValid, false);
    assert.match(after.notes.join(" "), /partial migration marker exists/i);
    assert.equal(after.projectCount, 17);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").get(workspace).n, 17);
  } finally {
    database.close();
  }
});

