import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("project inventory is database-driven and never reseeded from a fixed list on ordinary API requests", async () => {
  const [db, api] = await Promise.all([
    readFile(new URL("../src/db.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/api.ts", import.meta.url), "utf8")
  ]);

  assert.doesNotMatch(db, /DEFAULT_PROJECTS|ownerScopedSeedId|ensureOwnerData/);
  assert.match(db, /FROM projects WHERE owner_id = \?/);
  assert.match(api, /if \(request\.method === "GET" && path === "\/api\/projects"\)\s*\{\s*return json\(\{ projects: await listProjects\(env, ownerId\) \}\);/);
  assert.match(api, /INSERT INTO projects \(id, owner_id, name/);
  assert.doesNotMatch(api, /ensureOwnerData/);
});

test("deleting the last project does not cause a later request to recreate the legacy default inventory", async () => {
  const [db, api] = await Promise.all([
    readFile(new URL("../src/db.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/api.ts", import.meta.url), "utf8")
  ]);

  const projectReads = api.match(/listProjects\(env, ownerId\)/g) || [];
  assert.ok(projectReads.length >= 2, "project reads remain backed by the live database");
  assert.doesNotMatch(db, /INSERT OR IGNORE INTO projects/);
  assert.doesNotMatch(api, /await ensureOwnerData\(env, ownerId\)/);
});
