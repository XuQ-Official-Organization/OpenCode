import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import ts from "typescript";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const source = await readFile(new URL("../src/operations/backup-v2-export.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 }
}).outputText;
const validationSource = await readFile(new URL("../src/operations/backup-v2-validation.ts", import.meta.url), "utf8");
const validationJavascript = ts.transpileModule(validationSource, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 }
}).outputText;
const validationUrl = "data:text/javascript;base64," + Buffer.from(validationJavascript).toString("base64");
const javascriptWithResolvedImport = javascript.replace(
  /from ["']\.\/backup-v2-validation["']/,
  "from " + JSON.stringify(validationUrl)
);
const moduleUrl = "data:text/javascript;base64," + Buffer.from(javascriptWithResolvedImport).toString("base64");
const { buildBackupV2Envelope } = await import(moduleUrl);
const { validateBackupV2Envelope } = await import(validationUrl);

const rowsByTable = {
  projects: [{
    id: "p-1", name: "Project One", description: "", notes: "", icon: "◇",
    color: "#8b7cf6", sort_order: 0, kind: "project", parent_id: null, status: "active"
  }],
  shortcuts: [{
    id: "s-1", project_id: "p-1", title: "Docs", url: "https://example.com",
    category: "Docs", description: "", favorite: 1, sort_order: 0, environment: "other", provider: ""
  }],
  tasks: [
    { id: "t-1", workspace_id: "p-1", title: "Inbox task", description: "", priority: "normal", due_at: null, sort_order: 0, status: "inbox" },
    { id: "t-2", workspace_id: null, title: "Completed task", description: "", priority: "normal", due_at: null, sort_order: 1, status: "completed" }
  ],
  agent_profiles: [
    { id: "a-1", display_name: "Draft Agent", role: "reviewer", description: "", agent_type: "ai", status: "draft", provider_key: null, model_key: null, capabilities_json: "[]", operating_mode: "manual_only" },
    { id: "a-2", display_name: "Active Agent", role: "reviewer", description: "", agent_type: "ai", status: "available", provider_key: null, model_key: null, capabilities_json: "[]", operating_mode: "manual_only" }
  ],
  knowledge_documents: [
    { id: "k-1", title: "Draft", description: "", content: "Notes", source_type: "note", source_url: null, status: "draft", tags_json: "[]", current_version: 1 },
    { id: "k-2", title: "Published", description: "", content: "Published", source_type: "note", source_url: null, status: "published", tags_json: "[]", current_version: 2 }
  ],
  task_templates: [{ id: "tt-1", title: "Template", description: "", priority: "normal", due_offset_days: null }],
  admin_account_profiles: [{ organization_display_name: "XûQ", contact_label: "", timezone: "UTC" }],
  admin_preferences: [{ theme: "system", density: "comfortable", date_format: "YYYY-MM-DD", default_landing_view: "all" }],
  admin_notification_preferences: [{ in_app_tasks: 1, in_app_approvals: 1, in_app_security: 1, in_app_automation: 1 }]
};

function createEnv() {
  const queries = [];
  const env = {
    DB: {
      prepare(sql) {
        queries.push(sql);
        return {
          bind(ownerId) {
            assert.equal(ownerId, "owner-current");
            return {
              async all() {
                const table = Object.keys(rowsByTable).find((name) =>
                  new RegExp("\\bFROM\\s+" + name + "\\b", "i").test(sql)
                );
                if (!table) throw new Error("Unexpected query: " + sql);
                return { results: rowsByTable[table] };
              },
              async run() { throw new Error("Export must never write."); }
            };
          }
        };
      },
      async batch() { throw new Error("Export must never batch writes."); }
    }
  };
  return { env, queries };
}

test("builds a valid owner-scoped v2 export and explicitly reports filtered records", async () => {
  const { env, queries } = createEnv();
  const envelope = await buildBackupV2Envelope(env, "owner-current");
  const validation = await validateBackupV2Envelope(envelope);

  assert.equal(validation.valid, true, validation.errors.join(", "));
  assert.equal(envelope.version, 2);
  assert.equal(envelope.source_app, "XûQ Central Command Center");
  assert.equal(Object.keys(envelope.datasets).length, 9);
  assert.equal(envelope.datasets.tasks.length, 1);
  assert.equal(envelope.datasets.agent_profiles.length, 1);
  assert.equal(envelope.datasets.knowledge_documents.length, 1);
  assert.ok(envelope.excluded.some((item) => item.category === "task_lifecycle" && item.reason.includes("1 record")));
  assert.ok(envelope.excluded.some((item) => item.category === "agent_lifecycle" && item.reason.includes("1 record")));
  assert.ok(envelope.excluded.some((item) => item.category === "knowledge_lifecycle" && item.reason.includes("1 record")));
  assert.ok(queries.every((sql) => /WHERE (?:[a-z]+\.)?owner_id = \?/i.test(sql)));
  assert.ok(queries.some((sql) => /JOIN projects p ON p.id = s.project_id/i.test(sql)));
});

test("fails closed when exported records violate the portable relationship contract", async () => {
  const { env } = createEnv();
  rowsByTable.shortcuts[0].project_id = "missing-project";
  await assert.rejects(
    () => buildBackupV2Envelope(env, "owner-current"),
    /backup_export_validation_failed/
  );
  rowsByTable.shortcuts[0].project_id = "p-1";
});

test("export source is read-only and contains no provider or external network execution", async () => {
  assert.doesNotMatch(source, /\.run\(|\.batch\(|fetch\(|INSERT INTO|UPDATE |DELETE FROM/);
  assert.match(source, /WHERE owner_id = \?/);
});
