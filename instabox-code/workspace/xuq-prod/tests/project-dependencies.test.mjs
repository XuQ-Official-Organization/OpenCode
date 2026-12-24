import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/project-dependency-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

test("project dependency graph accepts an acyclic dependency chain", async () => {
  const { projectDependencyGraphHasCycle } = await loadService();
  const edges = [
    { project_id: "project-a", depends_on_project_id: "project-b" },
    { project_id: "project-b", depends_on_project_id: "project-c" }
  ];
  assert.equal(projectDependencyGraphHasCycle(edges, "project-c", ["project-d"]), false);
});

test("project dependency graph rejects direct and transitive cycles", async () => {
  const { projectDependencyGraphHasCycle } = await loadService();
  const edges = [
    { project_id: "project-a", depends_on_project_id: "project-b" },
    { project_id: "project-b", depends_on_project_id: "project-c" }
  ];
  assert.equal(projectDependencyGraphHasCycle(edges, "project-c", ["project-a"]), true);
  assert.equal(projectDependencyGraphHasCycle([{ project_id: "project-b", depends_on_project_id: "project-a" }], "project-a", ["project-b"]), true);
});

test("replacing a project's dependencies ignores its old edges before checking the new graph", async () => {
  const { projectDependencyGraphHasCycle } = await loadService();
  const edges = [
    { project_id: "project-a", depends_on_project_id: "project-b" },
    { project_id: "project-b", depends_on_project_id: "project-c" }
  ];
  assert.equal(projectDependencyGraphHasCycle(edges, "project-a", ["project-c"]), false);
});

test("project dependency service uses owner-scoped project and edge queries with an atomic audit batch", async () => {
  const source = await readFile(new URL("../src/operations/project-dependency-service.ts", import.meta.url), "utf8");
  assert.match(source, /SELECT id FROM projects WHERE id = \? AND owner_id = \?/);
  assert.match(source, /SELECT id FROM projects WHERE owner_id = \? AND id IN/);
  assert.match(source, /SELECT project_id, depends_on_project_id FROM project_dependencies WHERE owner_id = \?/);
  assert.match(source, /await env\.DB\.batch\(statements\)/);
  assert.match(source, /project\.dependencies\.replaced/);
});

test("ecosystem impact analysis reports direct and transitive dependents in dependency order", async () => {
  const { buildProjectImpactReport } = await loadService();
  const projects = [
    { id: "core", name: "Core", kind: "system", status: "active" },
    { id: "site", name: "Website", kind: "project", status: "active" },
    { id: "store", name: "Storefront", kind: "project", status: "paused" },
    { id: "campaign", name: "Campaign", kind: "business", status: "active" },
    { id: "unrelated", name: "Unrelated", kind: "system", status: "active" }
  ];
  const edges = [
    { project_id: "site", depends_on_project_id: "core" },
    { project_id: "store", depends_on_project_id: "site" },
    { project_id: "campaign", depends_on_project_id: "store" }
  ];
  const report = buildProjectImpactReport(projects, edges, "core");
  assert.equal(report.direct_dependents, 1);
  assert.equal(report.transitive_dependents, 2);
  assert.equal(report.total_impacted_projects, 3);
  assert.deepEqual(report.impacted_projects.map((item) => [item.id, item.dependency_depth, item.impact_type]), [
    ["site", 1, "direct"], ["store", 2, "transitive"], ["campaign", 3, "transitive"]
  ]);
  assert.equal(report.impacted_projects.some((item) => item.id === "unrelated"), false);
});

test("ecosystem impact analysis rejects unknown projects and scopes every database query to the owner", async () => {
  const { buildProjectImpactReport, getProjectImpactReport } = await loadService();
  assert.throws(() => buildProjectImpactReport([], [], "missing"), /project_not_found/);
  const calls = [];
  const env = { DB: { prepare(sql) { return { sql, values: [], bind(...values) { this.values = values; return this; }, async all() {
    calls.push({ sql: this.sql, values: this.values });
    return { results: this.sql.includes("FROM projects")
      ? [{ id: "core", name: "Core", kind: "system", status: "active" }, { id: "site", name: "Site", kind: "project", status: "active" }]
      : [{ project_id: "site", depends_on_project_id: "core" }] };
  } }; } } };
  const report = await getProjectImpactReport(env, "owner-a", "core");
  assert.equal(report.total_impacted_projects, 1);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.values.length === 1 && call.values[0] === "owner-a"));
  assert.ok(calls.every((call) => call.sql.includes("WHERE owner_id = ?")));
});

test("ecosystem impact API and Analytics workspace expose the read-only report", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const browserSource = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(api, /projectImpactMatch = path\.match/);
  assert.match(api, /getProjectImpactReport\(env, ownerId/);
  assert.match(html, /id="impact-project-select"/);
  assert.match(html, /id="impact-project-results"/);
  assert.ok(app.includes('api("/api/projects/"+encodeURIComponent(projectId)+"/impact")'));
  assert.match(app, /renderProjectImpact/);
  assert.equal(browserSource, app);
});
