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
const validatorModule = await import("data:text/javascript;base64," + Buffer.from(javascript).toString("base64"));
const { validateBackupV2Envelope, BACKUP_V2_FORMAT } = validatorModule;

function canonicalize(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
}

async function makeEnvelope(datasets = { projects: [{ id: "p-1", name: "Project One" }] }) {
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
    excluded: [{ category: "credentials", reason: "Secrets are never exported." }],
    compatibility: { minimum_schema_version: 23, maximum_schema_version: 23 }
  };
}

test("accepts a valid envelope and verifies its canonical SHA-256 manifest", async () => {
  const envelope = await makeEnvelope();
  const result = await validateBackupV2Envelope(envelope);
  assert.equal(result.valid, true, result.errors.join(", "));
  assert.equal(result.datasetCount, 1);
  assert.equal(result.recordCount, 1);
  assert.ok(result.canonicalByteCount > 0);
});

test("rejects checksum tampering and incorrect manifest counts", async () => {
  const envelope = await makeEnvelope();
  envelope.datasets.projects[0].name = "Tampered";
  const result = await validateBackupV2Envelope(envelope);
  assert.ok(result.errors.includes("backup_checksum_mismatch:projects"));

  const countMismatch = await makeEnvelope();
  countMismatch.manifest.projects.record_count = 2;
  const countResult = await validateBackupV2Envelope(countMismatch);
  assert.ok(countResult.errors.includes("backup_record_count_mismatch:projects"));
});

test("rejects unapproved datasets, secret fields, and owner authority", async () => {
  const unknown = await makeEnvelope({ admin_memberships: [{ role: "owner" }] });
  assert.ok((await validateBackupV2Envelope(unknown)).errors.some((error) => error.startsWith("backup_dataset_not_allowlisted:")));

  const secret = await makeEnvelope({ projects: [{ id: "p-1", credential_ciphertext: "not-exportable" }] });
  assert.ok((await validateBackupV2Envelope(secret)).errors.includes("backup_forbidden_field:projects"));

  const owner = await makeEnvelope({ projects: [{ id: "p-1", owner_id: "owner-1" }] });
  assert.ok((await validateBackupV2Envelope(owner)).errors.includes("backup_forbidden_field:projects"));
});

test("rejects malformed envelope metadata and unsupported schema compatibility", async () => {
  const extra = await makeEnvelope();
  extra.unexpected = true;
  assert.ok((await validateBackupV2Envelope(extra)).errors.includes("backup_envelope_fields_invalid"));

  const incompatible = await makeEnvelope();
  incompatible.compatibility.minimum_schema_version = 0;
  incompatible.compatibility.maximum_schema_version = 22;
  assert.ok((await validateBackupV2Envelope(incompatible)).errors.includes("backup_schema_outside_compatibility"));

  const badManifest = await makeEnvelope();
  badManifest.manifest.projects.unexpected = "field";
  assert.ok((await validateBackupV2Envelope(badManifest)).errors.includes("backup_manifest_entry_invalid:projects"));
});

test("rejects non-object rows and invalid numeric values", async () => {
  const invalidRows = await makeEnvelope({ projects: ["not-an-object"] });
  assert.ok((await validateBackupV2Envelope(invalidRows)).errors.includes("backup_record_invalid:projects"));

  const invalidNumber = await makeEnvelope({ projects: [{ id: "p-1", name: "Project One", sort_order: Number.NaN }] });
  assert.ok((await validateBackupV2Envelope(invalidNumber)).errors.includes("backup_record_value_invalid:projects"));
});

test("rejects oversized aggregate record counts before checksum work", async () => {
  const oversized = await makeEnvelope({
    projects: Array.from({ length: 20_001 }, (_, index) => ({ id: `p-${index}` }))
  });
  const result = await validateBackupV2Envelope(oversized);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("backup_record_limit_exceeded"));
});

test("rejects formerly broad datasets and unsafe per-table fields or states", async () => {
  const workflow = await makeEnvelope({ automation_workflows: [{ id: "w-1", name: "Workflow" }] });
  assert.ok((await validateBackupV2Envelope(workflow)).errors.some((error) => error.startsWith("backup_dataset_not_allowlisted:")));

  const taskState = await makeEnvelope({ projects: [{ id: "p-1", name: "Project One" }], tasks: [{ id: "t-1", title: "Task", status: "ready" }] });
  assert.ok((await validateBackupV2Envelope(taskState)).errors.includes("backup_record_state_unsafe:tasks"));

  const unknownColumn = await makeEnvelope({ projects: [{ id: "p-1", name: "Project One", unexpected_column: "value" }] });
  assert.ok((await validateBackupV2Envelope(unknownColumn)).errors.includes("backup_record_fields_invalid:projects"));

  const activeAgent = await makeEnvelope({ agent_profiles: [{
    id: "a-1", display_name: "Agent", role: "reviewer", status: "available", operating_mode: "approval_required"
  }] });
  assert.ok((await validateBackupV2Envelope(activeAgent)).errors.includes("backup_record_state_unsafe:agent_profiles"));
});

test("rejects credential-like values embedded in portable text", async () => {
  const embedded = await makeEnvelope({ projects: [{ id: "p-1", name: "Project", notes: "credential api_key=abcdefghijklmno" }] });
  assert.ok((await validateBackupV2Envelope(embedded)).errors.includes("backup_forbidden_value:projects"));

  const nestedJson = await makeEnvelope({ agent_profiles: [{
    id: "a-1", display_name: "Agent", role: "reviewer", status: "draft",
    operating_mode: "manual_only", capabilities_json: JSON.stringify(["api_key=abcdefghijklmno"])
  }] });
  assert.ok((await validateBackupV2Envelope(nestedJson)).errors.includes("backup_forbidden_value:agent_profiles"));
});

test("rejects duplicate IDs, missing references, and cyclic project hierarchies", async () => {
  const duplicate = await makeEnvelope({ projects: [
    { id: "p-1", name: "Project One" },
    { id: "p-1", name: "Project Two" }
  ] });
  assert.ok((await validateBackupV2Envelope(duplicate)).errors.includes("backup_duplicate_id:projects"));

  const orphanShortcut = await makeEnvelope({
    projects: [{ id: "p-1", name: "Project One" }],
    shortcuts: [{ id: "s-1", project_id: "missing", title: "Shortcut", url: "https://example.com" }]
  });
  assert.ok((await validateBackupV2Envelope(orphanShortcut)).errors.includes("backup_reference_missing:shortcuts.project_id"));

  const cycle = await makeEnvelope({ projects: [
    { id: "p-1", name: "Project One", parent_id: "p-2" },
    { id: "p-2", name: "Project Two", parent_id: "p-1" }
  ] });
  assert.ok((await validateBackupV2Envelope(cycle)).errors.includes("backup_hierarchy_cycle:projects"));
});

test("enforces strict HTTPS knowledge source URLs and provider/model key formats", async () => {
  const insecureLink = await makeEnvelope({ knowledge_documents: [{
    id: "k-1", title: "Link", content: "", source_type: "link", source_url: "http://example.com",
    status: "draft", current_version: 1
  }] });
  assert.ok((await validateBackupV2Envelope(insecureLink)).errors.includes("backup_record_value_invalid:knowledge_documents"));

  const invalidAgent = await makeEnvelope({ agent_profiles: [{
    id: "a-1", display_name: "Agent", role: "reviewer", status: "draft",
    operating_mode: "manual_only", provider_key: "bad provider!"
  }] });
  assert.ok((await validateBackupV2Envelope(invalidAgent)).errors.includes("backup_record_value_invalid:agent_profiles"));
});

test("validator source has no database, network, or restore side effects", async () => {
  assert.doesNotMatch(source, /D1Database|\.prepare\(|fetch\(|INSERT INTO|UPDATE |DELETE FROM|wrangler/);
  assert.match(source, /export async function validateBackupV2Envelope/);
});
