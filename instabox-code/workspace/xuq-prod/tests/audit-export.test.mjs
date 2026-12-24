import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

test("Audit CSV export quotes cells, escapes quotes and neutralizes spreadsheet formulas", async () => {
  const source = await readFile(new URL("../src/operations/audit-export.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const csv = service.serializeAuditEventsCsv([{
    created_at: "2026-12-07T00:00:00.000Z",
    action: 'owner "approved", request',
    target_type: "provider",
    target_id: "=HYPERLINK(1)",
    provider_key: null,
    result: "success\nverified",
    correlation_id: "corr-1",
    details_json: "{secret:never-export}"
  }]);
  assert.ok(csv.startsWith('"created_at","action","target_type"'));
  assert.ok(csv.includes('"owner ""approved"", request"'));
  assert.ok(csv.includes('"\'=HYPERLINK(1)"'));
  assert.ok(csv.includes('"success\nverified"'));
  assert.equal(csv.includes("details_json"), false);
  assert.equal(csv.includes("never-export"), false);
});

test("Audit export API is owner-scoped, bounded and excludes raw metadata", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.ok(api.includes('path === "/api/audit-events/export"'));
  assert.ok(api.includes("WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"));
  assert.ok(api.includes("Math.min(Math.max(Math.trunc(requestedLimit), 1), 5000)"));
  assert.ok(api.includes("serializeAuditEventsCsv(result.results)"));
  assert.equal(api.includes("details_json FROM audit_events WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"), false);
});

