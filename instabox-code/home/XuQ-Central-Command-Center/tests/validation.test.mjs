import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("database migration scopes projects, stores personal notes, and cascades shortcuts", async () => {
  const sql = await readFile(new URL("../migrations/0001_init.sql", import.meta.url), "utf8");
  assert.match(sql, /owner_id TEXT NOT NULL/);
  assert.match(sql, /notes TEXT NOT NULL DEFAULT ''/);
  assert.match(sql, /REFERENCES projects\(id\) ON DELETE CASCADE/);
  assert.match(sql, /favorite IN \(0, 1\)/);
  assert.match(sql, /sort_order INTEGER NOT NULL DEFAULT 0/);
});

test("worker provides anonymous fallback identity when no auth session is present", async () => {
  const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(source, /workspaceId: "xuq-central-command-center"/);
  assert.match(source, /actorSubject: "xuq-central-command-center"/);
});

test("public UI uses safe external link attributes and restrictive CSP", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const worker = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  const browser = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /name="viewport"/);
  assert.match(worker, /frame-ancestors 'none'/);
  assert.match(worker, /X-Content-Type-Options/);
  assert.match(browser, /noopener noreferrer/);
  assert.match(browser, /move-project-up/);
  assert.match(browser, /move-shortcut-up/);
});


test("business hierarchy migration adds typed workspaces, parent links, and lifecycle status", async () => {
  const sql = await readFile(new URL("../migrations/0002_business_hierarchy.sql", import.meta.url), "utf8");
  assert.match(sql, /kind TEXT NOT NULL DEFAULT 'project'/);
  assert.match(sql, /parent_id TEXT REFERENCES projects\(id\) ON DELETE SET NULL/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active'/);
  assert.match(sql, /idx_projects_parent/);
});

test("project API validates parent ownership and prevents hierarchy loops", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /Choose a parent in your workspace/);
  assert.match(api, /A project cannot be its own parent/);
  assert.match(api, /create a hierarchy loop/);
});

test("workspace API accepts typed hierarchy and guards owner boundaries and cycles", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /\["business", "project", "system"\]/);
  assert.match(api, /Choose a parent in your workspace/);
  assert.match(api, /A project cannot be its own parent/);
  assert.match(api, /create a hierarchy loop/);
  assert.match(api, /parentUpdates/);
});

test("workspace form exposes type, parent, and lifecycle status", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /name="kind"/);
  assert.match(html, /name="parent_id"/);
  assert.match(html, /name="status"/);
  assert.match(app, /collapse-project/);
  assert.match(app, /xuq-central-command-center-collapsed/);
});

test("resource registry can be filtered by destination category", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="category-filter"/);
  assert.match(app, /state\.category/);
  assert.match(app, /item\.category !== state\.category/);
});

test("workspace browser renders recursive nested trees and ancestor paths for matches", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /childrenByParent/);
  assert.match(app, /const renderNode = \(project, depth = 0\)/);
  assert.match(app, /project-children/);
  assert.match(app, /aria-expanded=/);
  assert.match(app, /while \(parentId && projectById\.has\(parentId\)/);
});

test("compiled browser asset remains identical to its source module", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const asset = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(asset, app);
});

test("workspace reorder operations are scoped to siblings", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /state\.projects\.filter\(\(item\)=>item\.parent_id===project\.parent_id\)/);
});

test("portfolio supports workspace kind and lifecycle filters", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="kind-filter"/);
  assert.match(html, /id="status-filter"/);
  assert.match(app, /state\.kind/);
  assert.match(app, /state\.status/);
  assert.match(app, /workspaceAllowed/);
});

test("overview reports workspace composition and lifecycle totals", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  for (const id of ["count-businesses", "count-workspaces", "count-systems", "count-active", "count-paused", "count-archived"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
    assert.match(app, new RegExp("#" + id));
  }
});

test("Operations Center diagnostics are authenticated and owner-scoped", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/operations"/);
  assert.match(api, /WHERE owner_id = \?/);
  assert.match(api, /ownership_violations/);
  assert.match(api, /hierarchy_cycles/);
  assert.match(html, /id="operations-panel"/);
  assert.match(html, /id="refresh-operations"/);
  assert.match(app, /api\("\/api\/operations"\)/);
  assert.match(app, /loadOperations/);
});

test("Operations Center browser asset is synchronized", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const asset = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(asset, app);
});

test("workspace deletion is blocked by linked records and uses independent Owner approval with atomic audit", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const service = await readFile(new URL("../src/operations/project-deletion-service.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(api, /deleteProjectWithApproval\(env/);
  assert.match(api, /X-Action-Approval-Id/);
  assert.match(api, /project_delete_relationship_conflict/);
  assert.match(service, /FROM resource_inventory WHERE workspace_id = \? AND owner_id = \?/);
  assert.match(service, /FROM tasks WHERE workspace_id = \? AND owner_id = \?/);
  assert.match(service, /approver\.role = 'owner' AND approver\.status = 'active'/);
  assert.match(service, /INSERT INTO audit_events/);
  assert.match(app, /direct child workspace/);
  assert.match(app, /approvalHeadersFor\(\s*"project\.delete"/);
  assert.match(app, /riskLevel: "destructive"/);
  assert.match(app, /headers:approvalHeaders/);
  assert.match(app, /No project data was deleted/);
});

test("project deletion is guarded by SQLite against concurrent linked-record creation", async () => {
  const migration = await readFile(new URL("../migrations/0034_project_delete_relationship_guards.sql", import.meta.url), "utf8");
  assert.match(migration, /BEFORE DELETE ON projects/);
  for (const table of ["projects child", "shortcuts shortcut", "project_dependencies dependency", "resource_inventory resource", "tasks task"]) {
    assert.ok(migration.includes(table), "delete guard is missing " + table);
  }
  assert.match(migration, /RAISE\(ABORT, 'project_delete_relationships_present'\)/);
});

test("workspace parent picker excludes descendants to prevent invalid hierarchy edits", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /const blocked = new Set\(exclude \? \[exclude\] : \[\]\)/);
  assert.match(app, /blocked\.has\(item\.parent_id\)/);
});

test("workspace filters do not expose resources belonging to excluded ancestor workspaces", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /const workspaceAllowed = \(!state\.kind/);
  assert.match(app, /if \(!workspaceAllowed\) return false/);
});



test("project registry remains database-driven and never reseeds a fixed starter portfolio", async () => {
  const db = await readFile(new URL("../src/db.ts", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(db, /FROM projects WHERE owner_id = \?/);
  assert.doesNotMatch(db, /ownerScopedSeedId|DEFAULT_PROJECTS|ensureOwnerData/);
  assert.doesNotMatch(api, /ensureOwnerData\s*\(/);
  assert.doesNotMatch(db, /CheckmaîtréX|aûXQént/);
});

test("resource registry stores and filters environment and provider metadata", async () => {
  const migration = await readFile(new URL("../migrations/0003_resource_metadata.sql", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const db = await readFile(new URL("../src/db.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(migration, /environment TEXT NOT NULL DEFAULT 'other'/);
  assert.match(migration, /provider TEXT NOT NULL DEFAULT ''/);
  assert.match(api, /body\.environment/);
  assert.match(api, /cleanText\(body\.provider, 80\)/);
  assert.match(api, /shortcut\.provider, 80/);
  assert.match(db, /s\.environment, s\.provider/);
  assert.match(html, /id="environment-filter"/);
  assert.match(html, /name="environment"/);
  assert.match(html, /name="provider"/);
  assert.match(app, /state\.environment/);
  assert.match(app, /s\.provider/);
});
