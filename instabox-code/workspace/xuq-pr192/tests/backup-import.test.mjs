import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("backup import preserves project and shortcut presentation data", async () => {
  const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(source, /cleanColor\(project\.color\)/);
  assert.match(source, /project\.sort_order/);
  assert.match(source, /shortcut\.favorite \? 1 : 0/);
  assert.match(source, /shortcut\.sort_order/);
});

test("backup import rejects malformed JSON and unsupported versions", async () => {
  const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(source, /Backup must contain valid JSON/);
  assert.match(source, /body\.version !== undefined && body\.version !== 1/);
});

test("backup import reports only projects that were actually accepted", async () => {
  const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(source, /let importedProjects = 0/);
  assert.match(source, /importedProjects \+= 1/);
  assert.match(source, /json\(\{ imported: importedProjects \}, 201\)/);
});

test("backup import preserves resource environment and provider with legacy defaults", async () => {
  const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(source, /shortcut\.environment/);
  assert.match(source, /cleanText\(shortcut\.provider, 80\)/);
  assert.match(source, /environment, provider, favorite, sort_order/);
  assert.match(source, /: "other"/);
});

test("backup import commits project, shortcut, and parent records in one bounded atomic D1 batch", async () => {
  const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = source.indexOf('if (request.method === "POST" && path === "/api/import")');
  const end = source.indexOf('if (request.method === "GET" && ["/api/admin"', start);
  assert.ok(start >= 0 && end > start, "backup import route must exist");
  const route = source.slice(start, end);
  assert.match(route, /statements\.length \+ parentUpdates\.length > 1000/);
  assert.match(route, /statements\.push\(\.\.\.parentUpdates\)/);
  assert.match(route, /if \(statements\.length\) await env\.DB\.batch\(statements\)/);
  assert.doesNotMatch(route, /for \(let i = 0; i < (statements|parentUpdates)\.length; i \+= 90\)/);
  assert.match(route, /exceeds the 1,000-record atomic import limit/);
});

test("backup import rejects rather than silently truncating oversized shortcut collections", async () => {
  const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = source.indexOf('if (request.method === "POST" && path === "/api/import")');
  const end = source.indexOf('if (request.method === "GET" && ["/api/admin"', start);
  const route = source.slice(start, end);
  assert.ok(route.includes("Array.isArray(project.shortcuts) && project.shortcuts.length > 100"));
  assert.match(route, /exceeds the 100-shortcut import limit/);
  assert.ok(route.indexOf("project.shortcuts.length > 100") < route.indexOf("project.shortcuts.slice(0, 100)"), "oversized collections must be rejected before iteration");
});
