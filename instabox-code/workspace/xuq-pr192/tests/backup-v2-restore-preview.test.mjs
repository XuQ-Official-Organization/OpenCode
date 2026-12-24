import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import ts from "typescript";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const source = await readFile(new URL("../src/operations/backup-v2-validation.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 }
}).outputText;
const moduleUrl = "data:text/javascript;base64," + Buffer.from(javascript).toString("base64");
const { createBackupV2RestorePreview, fingerprintBackupV2Envelope, BACKUP_V2_FORMAT } = await import(moduleUrl);

function canonicalize(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
}

async function makeEnvelope() {
  const datasets = {
    projects: [
      { id: "p-1", name: "Parent", parent_id: null },
      { id: "p-2", name: "Child", parent_id: "p-1" }
    ],
    shortcuts: [{ id: "s-1", project_id: "p-2", title: "Docs", url: "https://example.com" }],
    tasks: [{ id: "t-1", workspace_id: "p-2", title: "Task", status: "inbox" }],
    agent_profiles: [{ id: "a-1", display_name: "Agent", role: "reviewer", status: "draft", operating_mode: "manual_only" }],
    knowledge_documents: [{ id: "k-1", title: "Note", content: "", status: "draft", current_version: 1 }],
    task_templates: [{ id: "tt-1", title: "Template", priority: "normal" }],
    admin_account_profiles: [{ organization_display_name: "XûQ", contact_label: "", timezone: "UTC" }],
    admin_preferences: [{ theme: "system", density: "comfortable", date_format: "YYYY-MM-DD", default_landing_view: "all" }],
    admin_notification_preferences: [{ in_app_tasks: 1, in_app_approvals: 1, in_app_security: 1, in_app_automation: 1 }]
  };
  const manifest = {};
  for (const [name, rows] of Object.entries(datasets)) {
    const canonical = canonicalize(rows);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
    manifest[name] = {
      record_count: rows.length,
      byte_count: new TextEncoder().encode(canonical).byteLength,
      sha256: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
    };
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

test("creates an informational preview with new-ID and relationship counts only", async () => {
  const envelope = await makeEnvelope();
  const preview = await createBackupV2RestorePreview(envelope, 23);
  assert.equal(preview.valid, true, preview.errors.join(", "));
  assert.equal(preview.preview_only, true);
  assert.equal(preview.restore_ready, false);
  assert.equal(preview.execution_enabled, false);
  assert.equal(preview.source_sha256, await fingerprintBackupV2Envelope(envelope));
  assert.equal(preview.total_records, 10);
  assert.equal(preview.restore_capacity.max_records, 900);
  assert.equal(preview.restore_capacity.within_limit, true);
  assert.ok(preview.restore_capacity.estimated_batch_statements >= 2);
  assert.equal(preview.new_ids_required.projects, 2);
  assert.equal(preview.new_ids_required.shortcuts, 1);
  assert.equal(preview.new_ids_required.tasks, 1);
  assert.equal(preview.owner_bound_records.admin_preferences, 1);
  assert.equal(preview.relationships.project_parent_links, 1);
  assert.equal(preview.relationships.shortcut_project_links, 1);
  assert.equal(preview.relationships.task_workspace_links, 1);
  assert.ok(preview.transformations.some((item) => item.includes("authenticated destination owner")));
});

test("rejects an incompatible target schema and invalid backup without side effects", async () => {
  const envelope = await makeEnvelope();
  const incompatible = await createBackupV2RestorePreview(envelope, 24);
  assert.equal(incompatible.valid, false);
  assert.ok(incompatible.errors.includes("backup_target_schema_incompatible"));

  envelope.datasets.projects[0].name = "tampered";
  const invalid = await createBackupV2RestorePreview(envelope, 23);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.some((error) => error.startsWith("backup_checksum_mismatch:")));
});

test("preview planner has no database, network, ID allocation, or restore writes", async () => {
  assert.doesNotMatch(source, /D1Database|\.prepare\(|fetch\(|crypto\.randomUUID|INSERT INTO|UPDATE |DELETE FROM/);
  assert.match(source, /createBackupV2RestorePreview/);
});
