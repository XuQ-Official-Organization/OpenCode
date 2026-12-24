import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import ts from "typescript";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const validatorSource = await readFile(new URL("../src/operations/backup-v2-validation.ts", import.meta.url), "utf8");
const restoreSource = await readFile(new URL("../src/operations/backup-v2-restore.ts", import.meta.url), "utf8");
const compilerOptions = { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 };
const validatorJavascript = ts.transpileModule(validatorSource, { compilerOptions }).outputText;
const validatorUrl = "data:text/javascript;base64," + Buffer.from(validatorJavascript).toString("base64");
const approvalSource = await readFile(new URL("../src/operations/approval-service.ts", import.meta.url), "utf8");
const approvalJavascript = ts.transpileModule(approvalSource, { compilerOptions }).outputText;
const approvalUrl = "data:text/javascript;base64," + Buffer.from(approvalJavascript).toString("base64");
const restoreJavascript = ts.transpileModule(restoreSource, { compilerOptions }).outputText
  .replace(/from ["']\.\/backup-v2-validation["']/, "from " + JSON.stringify(validatorUrl))
  .replace(/from ["']\.\/approval-service["']/, "from " + JSON.stringify(approvalUrl));
const restoreUrl = "data:text/javascript;base64," + Buffer.from(restoreJavascript).toString("base64");
const { restoreBackupV2 } = await import(restoreUrl);
const { createBackupV2ManifestEntry, fingerprintBackupV2Envelope, BACKUP_V2_FORMAT } = await import(validatorUrl);

async function makeEnvelope(taskCount = 1) {
  const datasets = {
    projects: [
      { id: "project-source-1", name: "Parent", description: "", notes: "", icon: "◇", color: "#8b7cf6", sort_order: 0, kind: "project", parent_id: null, status: "active" },
      { id: "project-source-2", name: "Child", description: "", notes: "", icon: "◇", color: "#8b7cf6", sort_order: 1, kind: "project", parent_id: "project-source-1", status: "active" }
    ],
    shortcuts: [{ id: "shortcut-source-1", project_id: "project-source-2", title: "Docs", url: "https://example.com", category: "Docs", description: "", favorite: 1, sort_order: 0, environment: "other", provider: "" }],
    tasks: Array.from({ length: taskCount }, (_, index) => ({
      id: "task-source-" + index, workspace_id: "project-source-2", title: "Inbox task " + index,
      description: "", priority: "normal", due_at: null, sort_order: index, status: "inbox"
    })),
    agent_profiles: [{ id: "agent-source-1", display_name: "Draft Agent", role: "reviewer", description: "", agent_type: "ai", status: "draft", provider_key: null, model_key: null, capabilities_json: "[]", operating_mode: "manual_only" }],
    knowledge_documents: [{ id: "knowledge-source-1", title: "Draft", description: "", content: "Notes", source_type: "note", source_url: null, status: "draft", tags_json: "[]", current_version: 1 }],
    task_templates: [{ id: "template-source-1", title: "Template", description: "", priority: "normal", due_offset_days: null }],
    admin_account_profiles: [{ organization_display_name: "XûQ", contact_label: "", timezone: "UTC" }],
    admin_preferences: [{ theme: "system", density: "comfortable", date_format: "YYYY-MM-DD", default_landing_view: "all" }],
    admin_notification_preferences: [{ in_app_tasks: 1, in_app_approvals: 1, in_app_security: 1, in_app_automation: 1 }]
  };
  const manifest = {};
  for (const [name, rows] of Object.entries(datasets)) {
    manifest[name] = await createBackupV2ManifestEntry(rows);
  }
  return {
    format: BACKUP_V2_FORMAT,
    version: 2,
    created_at: "2026-12-07T00:00:00.000Z",
    source_app: "XûQ Central Command Center",
    schema_version: 23,
    manifest,
    datasets,
    excluded: [{ category: "credentials", reason: "Never exported." }],
    compatibility: { minimum_schema_version: 23, maximum_schema_version: 23 }
  };
}

function createEnv({ receipt = null, failBatch = false, receiptAfterBatch = null, approval = true, consumeApproval = true } = {}) {
  const prepared = [];
  let batchCalls = 0;
  let receiptReads = 0;
  let currentReceipt = receipt;
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...values) {
            const statement = { sql, values };
            prepared.push(statement);
            return {
              ...statement,
              async first() {
                if (sql.startsWith("SELECT 1 AS allowed FROM organization_memberships")) {
                  return values[1] === "approval-owner" || values[0] === values[1] ? { allowed: 1 } : null;
                }
                if (sql.includes("FROM action_approvals")) {
                  return approval && values[2] === "destination-owner" ? {
                    id: values[0], owner_id: values[1], requester_id: values[2], approver_id: "approval-owner",
                    action: values[3], target_type: values[4], target_id: values[5],
                    risk_level: values[6], environment: values[7],
                    decided_at: "2026-12-07T00:00:00.000Z",
                    expires_at: "2026-12-08T00:00:00.000Z",
                    consumed_at: null
                  } : null;
                }
                if (!sql.includes("SELECT source_sha256, result_json FROM backup_restore_receipts")) return null;
                receiptReads += 1;
                if (receiptReads === 1) return currentReceipt;
                return receiptAfterBatch ?? currentReceipt;
              },
              async run() {
                if (sql.includes("UPDATE action_approvals SET status = 'consumed'")) {
                  return { meta: { changes: approval ? 1 : 0 } };
                }
                throw new Error("Unexpected D1 write: " + sql);
              }
            };
          }
        };
      },
      async batch(statements) {
        batchCalls += 1;
        if (failBatch) throw new Error("simulated_atomic_batch_failure");
        env.lastBatch = statements;
        if (consumeApproval && approval) {
          const receiptStatement = statements[1];
          currentReceipt = {
            source_sha256: receiptStatement.values[3],
            result_json: receiptStatement.values[4]
          };
        }
        return statements.map(() => ({ success: true, meta: { changes: 1 } }));
      }
    },
    get batchCalls() { return batchCalls; },
    get receiptReads() { return receiptReads; },
    get prepared() { return prepared; }
  };
  return env;
}

test("restores valid records in one atomic owner-scoped batch with fresh ID remapping", async () => {
  const backup = await makeEnvelope(1);
  const env = createEnv();
  const result = await restoreBackupV2(env, "destination-owner", "destination-owner", "restore-request-0001", "approval-request-0001", backup);

  assert.equal(env.batchCalls, 1);
  assert.equal(result.replayed, false);
  assert.equal(result.total_records, 10);
  assert.equal(result.new_ids_generated, 7);
  assert.equal(result.restored.projects, 2);
  assert.equal(result.restored.shortcuts, 1);
  assert.equal(result.restored.tasks, 1);
  assert.equal(result.owner_settings_considered.admin_preferences, 1);
  assert.ok(env.lastBatch.length <= 100);
  assert.match(env.lastBatch[0].sql, /UPDATE action_approvals SET status = 'consumed'/);
  assert.match(env.lastBatch[0].sql, /EXISTS \(SELECT 1 FROM organization_memberships/);
  assert.match(env.lastBatch[1].sql, /INSERT INTO backup_restore_receipts .* SELECT/);
  assert.match(env.lastBatch[1].sql, /WHERE changes\(\) = 1 AND EXISTS/);
  assert.match(env.lastBatch.at(-1).sql, /INSERT INTO admin_audit_events/);

  const projectStatement = env.lastBatch.find((statement) => /INSERT INTO projects/.test(statement.sql));
  const shortcutStatement = env.lastBatch.find((statement) => /INSERT INTO shortcuts/.test(statement.sql));
  const taskStatement = env.lastBatch.find((statement) => /INSERT INTO tasks/.test(statement.sql));
  assert.ok(projectStatement);
  assert.ok(shortcutStatement);
  assert.ok(taskStatement);
  for (const statement of env.lastBatch.slice(2)) {
    assert.match(statement.sql, /WHERE EXISTS \(SELECT 1 FROM backup_restore_receipts/);
  }

  const remappedProjectIds = projectStatement.values.slice(0, 22).filter((value, index) => index % 11 === 0);
  assert.equal(remappedProjectIds.length, 2);
  assert.ok(remappedProjectIds.every((id) => typeof id === "string" && !String(id).startsWith("project-source-")));
  const parentId = projectStatement.values[20];
  assert.equal(parentId, remappedProjectIds[0]);
  assert.equal(shortcutStatement.values[1], remappedProjectIds[1]);
  assert.equal(taskStatement.values[2], remappedProjectIds[1]);
  assert.ok(env.lastBatch.every((statement) => !statement.values.includes("source-owner")));
  assert.ok(env.lastBatch.some((statement) => statement.values.includes("destination-owner")));
  const approvalLookup = env.prepared.find((statement) => statement.sql.includes("FROM action_approvals"));
  assert.ok(approvalLookup);
  assert.equal(approvalLookup.values[3], "backup.restore");
  assert.equal(approvalLookup.values[4], "backup");
  assert.equal(approvalLookup.values[5], result.source_sha256);
  assert.equal(approvalLookup.values[6], "production");
  assert.equal(approvalLookup.values[7], "production");
  assert.ok(env.prepared.some((statement) => statement.sql.includes("UPDATE action_approvals SET status = 'consumed'")));
  const membershipIndex = env.lastBatch.findIndex((statement) => /INSERT OR IGNORE INTO admin_memberships/.test(statement.sql));
  const auditIndex = env.lastBatch.findIndex((statement) => /INSERT INTO admin_audit_events/.test(statement.sql));
  assert.ok(membershipIndex >= 0 && auditIndex > membershipIndex);
});

test("returns the prior receipt without another write for an identical idempotent retry", async () => {
  const backup = await makeEnvelope(1);
  const fingerprint = await fingerprintBackupV2Envelope(backup);
  const stored = {
    source_sha256: fingerprint,
    result_json: JSON.stringify({
      source_sha256: fingerprint, idempotency_key: "restore-request-0002",
      total_records: 10, restored: { projects: 2 }, owner_settings_considered: {},
      new_ids_generated: 7, replayed: false
    })
  };
  const env = createEnv({ receipt: stored });
  const result = await restoreBackupV2(env, "destination-owner", "destination-owner", "restore-request-0002", "approval-request-0002", backup);
  assert.equal(env.batchCalls, 0);
  assert.equal(result.replayed, true);
});

test("rejects idempotency-key reuse for a different backup", async () => {
  const backup = await makeEnvelope(1);
  const otherBackup = await makeEnvelope(2);
  const stored = {
    source_sha256: await fingerprintBackupV2Envelope(otherBackup),
    result_json: JSON.stringify({ source_sha256: "different", idempotency_key: "restore-request-0003" })
  };
  const env = createEnv({ receipt: stored });
  await assert.rejects(
    () => restoreBackupV2(env, "destination-owner", "destination-owner", "restore-request-0003", "approval-request-0003", backup),
    /backup_idempotency_conflict/
  );
  assert.equal(env.batchCalls, 0);
});

test("fails closed before D1 writes for invalid or oversized restore payloads", async () => {
  const invalid = await makeEnvelope(1);
  invalid.datasets.projects[0].name = "tampered";
  const invalidEnv = createEnv();
  await assert.rejects(
    () => restoreBackupV2(invalidEnv, "destination-owner", "destination-owner", "restore-request-0004", "approval-request-0004", invalid),
    /backup_validation_failed/
  );
  assert.equal(invalidEnv.batchCalls, 0);

  const oversized = await makeEnvelope(901);
  const oversizedEnv = createEnv();
  await assert.rejects(
    () => restoreBackupV2(oversizedEnv, "destination-owner", "destination-owner", "restore-request-0005", "approval-request-0005", oversized),
    /backup_restore_record_limit_exceeded/
  );
  assert.equal(oversizedEnv.batchCalls, 0);
});

test("a failed D1 batch rolls back approval consumption and all restore writes", async () => {
  const backup = await makeEnvelope(1);
  const env = createEnv({ failBatch: true });
  await assert.rejects(
    () => restoreBackupV2(env, "destination-owner", "destination-owner", "restore-request-0006", "approval-request-0006", backup),
    /simulated_atomic_batch_failure/
  );
  assert.equal(env.batchCalls, 1);
  assert.match(env.prepared.find((statement) => statement.sql.includes("UPDATE action_approvals SET status = 'consumed'")).sql,
    /WHERE id = \? AND owner_id = \? AND requester_id = \? AND approver_id = \?/);
  assert.equal(env.receiptReads, 2);
});

test("a concurrently consumed approval gates the receipt and every restore write", async () => {
  const backup = await makeEnvelope(1);
  const env = createEnv({ consumeApproval: false });
  await assert.rejects(
    () => restoreBackupV2(env, "destination-owner", "destination-owner", "restore-request-0010", "approval-request-0010", backup),
    /backup_restore_approval_consumed/
  );
  assert.equal(env.batchCalls, 1);
  assert.equal(env.receiptReads, 2);
  assert.ok(env.lastBatch.slice(2).every((statement) =>
    statement.sql.includes("WHERE EXISTS (SELECT 1 FROM backup_restore_receipts")
  ));
});

test("resolves a concurrent same-key batch race by returning the committed receipt", async () => {
  const backup = await makeEnvelope(1);
  const fingerprint = await fingerprintBackupV2Envelope(backup);
  const receipt = {
    source_sha256: fingerprint,
    result_json: JSON.stringify({
      source_sha256: fingerprint, idempotency_key: "restore-request-0007",
      total_records: 10, restored: { projects: 2 }, owner_settings_considered: {},
      new_ids_generated: 7, replayed: false
    })
  };
  const env = createEnv({ failBatch: true, receiptAfterBatch: receipt });
  const originalBatch = env.DB.batch;
  env.DB.batch = async () => {
    throw new Error("unique constraint failed");
  };
  const result = await restoreBackupV2(env, "destination-owner", "destination-owner", "restore-request-0007", "approval-request-0007", backup);
  assert.equal(result.replayed, true);
  assert.equal(env.receiptReads, 2);
  assert.equal(env.batchCalls, 0);
  void originalBatch;
});

test("requires a valid owner-approved production approval bound to the exact fingerprint", async () => {
  const backup = await makeEnvelope(1);
  const noApprovalEnv = createEnv({ approval: false });
  await assert.rejects(
    () => restoreBackupV2(noApprovalEnv, "destination-owner", "destination-owner", "restore-request-0008", "approval-request-0008", backup),
    /backup_restore_approval_required/
  );
  assert.equal(noApprovalEnv.batchCalls, 0);

  const wrongActorEnv = createEnv();
  await assert.rejects(
    () => restoreBackupV2(wrongActorEnv, "destination-owner", "other-actor", "restore-request-0009", "approval-request-0009", backup),
    /backup_restore_approval_required/
  );
  assert.equal(wrongActorEnv.batchCalls, 0);
});

test("restore HTTP route is default-off and requires exact owner approval", async () => {
  const [api, types] = await Promise.all([
    readFile(new URL("../src/api.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/types.ts", import.meta.url), "utf8")
  ]);
  assert.match(types, /BACKUP_V2_RESTORE_ENABLED\?: string/);
  assert.match(api, /if \(env\.BACKUP_V2_RESTORE_ENABLED !== "true"\)/);
  assert.match(api, /backupRestoreSchemaReady\(env\)/);
  assert.match(api, /backup_restore_migration_required/);
  assert.match(api, /path === "\/api\/import\/restore\/status"/);
  assert.match(api, /WHERE owner_id = \? AND idempotency_key = \? AND source_sha256 = \?/);
  assert.match(api, /path === "\/api\/import\/restore"/);
  assert.match(api, /restoreBackupV2\(\s*env,\s*ownerId,\s*actorSubject/);
  assert.match(api, /path === "\/api\/import\/restore" \? 6 \* 1024 \* 1024/);
  assert.match(api, /execution_available: env\.BACKUP_V2_RESTORE_ENABLED === "true"/);
  assert.match(restoreSource, /backup\.restore/);
  assert.doesNotMatch(restoreSource, /fetch\(|providerAdapter|MCP|automation\.run/);
});

test("restore UI requires preview, explicit approval request, approval check, and separate execution click", async () => {
  const [html, app, publicApp] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8")
  ]);
  assert.match(html, /id="request-v2-restore-approval"/);
  assert.match(html, /id="check-v2-restore-approval"/);
  assert.match(html, /id="execute-v2-restore"/);
  assert.match(app, /execution_available === true/);
  assert.match(app, /action: "backup\.restore"/);
  assert.match(app, /target_id: pending\.sourceSha256/);
  assert.match(app, /source_sha256/);
  assert.match(app, /risk_level: "production"/);
  assert.match(app, /api\("\/api\/import\/restore"/);
  assert.match(app, /idempotencyKey: "backup-v2-" \+ preview\.source_sha256/);
  assert.match(app, /api\("\/api\/import\/restore\/status\?source_sha256="/);
  assert.match(app, /receiptStatus\.restored/);
  assert.match(app, /file\.size > 5 \* 1024 \* 1024/);
  assert.match(app, /Date\.parse\(approval\.expires_at\) > Date\.now\(\)/);
  assert.equal(publicApp, app);
});
