import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";


test("integration read APIs expose provider catalog and owner-scoped connection metadata without credentials", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/providers"/);
  assert.match(api, /listProviderDefinitions\(\)/);
  assert.match(api, /path === "\/api\/provider-connections"/);
  assert.match(api, /FROM provider_connections WHERE owner_id = \?/);
  const publicConnectionRead = api.slice(api.indexOf('if (request.method === "GET" && path === "/api/provider-connections")'), api.indexOf('if (request.method === "POST" && path === "/api/provider-connections/verify")'));
  assert.doesNotMatch(publicConnectionRead, /credential_ref/);
  assert.doesNotMatch(api, /SELECT[^\n]*access_token|SELECT[^\n]*refresh_token/i);
});

test("resource inventory read API enforces owner scope, safe filters, and bounded pagination", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/resources"/);
  assert.match(api, /r\.owner_id = \?/);
  assert.match(api, /Math\.min\(Math\.max\(limitValue, 1\), 100\)/);
  assert.match(api, /next_offset/);
  assert.match(api, /workspace_id/);
});

test("provider sync and audit APIs are owner-scoped and do not return audit detail payloads", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/provider-sync-state"/);
  assert.match(api, /s\.owner_id = \?/);
  assert.match(api, /path === "\/api\/audit-events"/);
  assert.match(api, /FROM audit_events WHERE owner_id = \?/);
  assert.match(api, /LIMIT 50/);
  const auditRead = api.slice(api.indexOf('if (request.method === "GET" && path === "/api/audit-events")'), api.indexOf('if (request.method === "GET" && path === "/api/operations")'));
  assert.doesNotMatch(auditRead, /details_json/);
});


test("integrations view is reachable from desktop and mobile navigation", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /data-view="integrations"/);
  assert.match(html, /id="integrations-section"/);
  assert.match(html, /id="provider-catalog"/);
  assert.match(html, /id="resource-inventory"/);
  assert.match(app, /api\("\/api\/providers"\)/);
  assert.match(app, /api\("\/api\/provider-connections"\)/);
  assert.match(app, /api\("\/api\/resources\?limit=50&offset=/);
  assert.match(app, /api\("\/api\/provider-sync-state"\)/);
  assert.match(app, /api\("\/api\/audit-events"\)/);
  assert.match(app, /Promise\.allSettled\(\[/);
  assert.match(app, /const requiredResults = \[providersResult, connectionsResult, resourcesResult, syncResult\]/);
  assert.match(app, /auditRestricted/);
  assert.match(app, /Audit history is restricted to workspace administrators/);
  assert.doesNotMatch(app, /provider inventory migration has not been approved and applied/);
  assert.match(app, /view === "integrations"/);
});

test("integration inventory only opens validated HTTPS provider links and labels unimplemented providers honestly", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(app, /safeHttpUrl\(item\.canonical_url\)/);
  assert.match(app, /new URL\(resourceHref\)\.protocol === "https:"/);
  assert.match(app, /rel="noopener noreferrer"/);
  assert.match(app, /CATALOG ONLY/);
  assert.match(app, /Connect a supported provider to begin read-only resource discovery/);
  assert.match(app, /Connect Supabase/);
  assert.match(app, /Discover Projects/);
  assert.match(css, /grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
});


test("global search filters provider, connection, resource, sync, and audit inventory", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(app, /const filterIntegrations = \(\) =>/);
  assert.match(app, /if \(state\.view === "integrations"\) filterIntegrations\(\)/);
  assert.match(app, /#provider-catalog/);
  assert.match(app, /#resource-inventory/);
  assert.match(html, /Search, type >, or try/);
});


test("provider inventory omits raw metadata JSON and rejects unsafe provider URLs", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /const safeProviderUrl/);
  assert.match(api, /parsed\.protocol !== "https:"/);
  assert.match(api, /parsed\.username \|\| parsed\.password/);
  assert.match(api, /canonical_url: safeProviderUrl\(row\.canonical_url\)/);
  assert.match(api, /r\.metadata_json/);
  assert.match(api, /metadata: \(\(\) => \{/);
  assert.match(api, /token\|secret\|credential\|password\|private\|authorization\|access_key\|signing_key/);
  assert.doesNotMatch(api, /metadata_json:\s*row\.metadata_json/);
  assert.match(api, /Math\.min\(Math\.max\(offsetValue, 0\), 10000\)/);
});


test("Supabase connection routes use same-origin checks and the encrypted credential vault", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(api, /verifySupabaseToken\(body\.token\)/);
  assert.match(api, /createSupabaseAdapter/);
  assert.match(api, /storeProviderCredential\(env, ownerId, connectionId, JSON\.stringify\(\{ apiToken: token \}\)\)/);
  assert.match(api, /\["cloudflare", "github", "supabase", "vercel"\]\.includes\(connection\.provider_key\)/);
  assert.match(app, /data-connect-provider="supabase"/);
  assert.match(app, /data-discover="project"/);
  assert.match(app, /pendingProviderToken/);
  assert.doesNotMatch(app, /localStorage\.setItem\([^\n]*pendingProviderToken/);
});

test("Supabase adapter remains read-only and excludes secret project metadata", async () => {
  const adapter = await readFile(new URL("../src/integrations/supabase-adapter.ts", import.meta.url), "utf8");
  assert.match(adapter, /method: "GET"/);
  assert.match(adapter, /capabilities: \["read", "inspect"\]/);
  assert.doesNotMatch(adapter, /method:\s*"(?:POST|PATCH|DELETE)"|service_role|api_key|password/i);
});


test("all state-changing API routes share a same-origin JSON CSRF boundary", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const guard = api.indexOf('if (!["GET", "HEAD", "OPTIONS"].includes(request.method))');
  const workspaceBootstrap = api.indexOf('if (request.method === "POST" && path === "/api/organization/bootstrap")');
  assert.ok(guard >= 0, "global write guard must exist");
  assert.ok(workspaceBootstrap > guard, "guard must run before workspace bootstrap route handling");
  assert.doesNotMatch(api, /ensureOwnerData\s*\(/, "authenticated requests must not reseed default project inventories");
  const guardSource = await readFile(new URL("../src/security/request-guards.ts", import.meta.url), "utf8");
  assert.match(api, /import \{ hasBoundedJsonBody, isSameOriginJson \} from "\.\/security\/request-guards"/);
  assert.match(guardSource, /origin === url\.origin/);
  assert.ok(guardSource.includes("application") && guardSource.includes("json"));
  for (const route of [
    'path === "/api/projects"',
    'path === "/api/shortcuts"',
    'path === "/api/import"',
    'path === "/api/provider-connections"',
    'path === "/api/approvals"'
  ]) assert.ok(api.includes(route), "expected write route " + route);
});


test("same-origin JSON guard rejects cross-origin, missing-origin, and ambiguous media types", async () => {
  const source = await readFile(new URL("../src/security/request-guards.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const { isSameOriginJson } = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const url = new URL("https://command.example/api/projects");
  const request = (origin, contentType) => new Request(url, { method: "POST", headers: {
    ...(origin === null ? {} : { Origin: origin }),
    ...(contentType === null ? {} : { "Content-Type": contentType })
  }});
  assert.equal(isSameOriginJson(request(url.origin, "application/json"), url), true);
  assert.equal(isSameOriginJson(request(url.origin, "application/json; charset=utf-8"), url), true);
  assert.equal(isSameOriginJson(request("https://attacker.example", "application/json"), url), false);
  assert.equal(isSameOriginJson(request(null, "application/json"), url), false);
  assert.equal(isSameOriginJson(request(url.origin, "text/plain"), url), false);
  assert.equal(isSameOriginJson(request(url.origin, "application/jsonp"), url), false);
  assert.equal(isSameOriginJson(request(url.origin, "application/json-malformed"), url), false);
});


test("global request guard bounds all state-changing JSON bodies without consuming them", async () => {
  const source = await readFile(new URL("../src/security/request-guards.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const { hasBoundedJsonBody } = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const url = "https://command.example/api/projects";
  const small = new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Workspace" }) });
  assert.equal(await hasBoundedJsonBody(small, 1024), true);
  assert.equal(await small.text(), JSON.stringify({ name: "Workspace" }));
  const oversized = new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "x".repeat(1025) });
  assert.equal(await hasBoundedJsonBody(oversized, 1024), false);
  const invalidLength = new Request(url, { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": "NaN" }, body: "{}" });
  assert.equal(await hasBoundedJsonBody(invalidLength, 1024), false);
});

test("GitHub pull request API is owner-scoped, organization-bound and read-only", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const routeStart = api.indexOf('if (request.method === "GET" && path === "/api/github/pull-requests")');
  const routeEnd = api.indexOf('if (request.method === "GET" && path === "/api/provider-connections")', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, "GitHub pull request route must be registered before provider connection reads");
  const route = api.slice(routeStart, routeEnd);
  assert.match(route, /provider_key = 'github' AND status = 'connected'/);
  assert.match(route, /WHERE id = \? AND owner_id = \?/);
  assert.match(route, /repositoryOwner\.toLowerCase\(\) !== connection\.external_account_id\.toLowerCase\(\)/);
  assert.match(route, /loadProviderCredential\(env, ownerId, connection\.id\)/);
  assert.match(route, /createGitHubInstallationToken\(env, installationId\)/);
  assert.match(route, /listGitHubPullRequests\(installation\.token/);
  assert.match(route, /request\.method === "GET"/);
  assert.doesNotMatch(route, /POST|PUT|PATCH|DELETE/);
  assert.match(api, /import \{ createGitHubAdapter, listGitHubActionsArtifacts, listGitHubBranches, listGitHubCodeScanningAlerts, listGitHubCommits, listGitHubDependabotAlerts, getGitHubDefaultBranchProtection, getGitHubCodeOwners, listGitHubPullRequests, listGitHubWorkflowRuns, listGitHubWorkflows \}/);
});

test("GitHub pull request review is reachable from repository inventory and remains read-only", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(html, /id="github-pull-requests-panel"/);
  assert.match(html, /id="github-pull-request-state"/);
  assert.match(html, /id="github-pull-requests-load-more"/);
  assert.match(app, /data-github-pulls/);
  assert.match(app, /data-github-insight="branches"/);
  assert.match(app, /data-github-insight="commits"/);
  assert.match(app, /data-github-insight="workflow_runs"/);
  assert.match(app, /data-github-insight="workflows"/);
  assert.match(app, /data-github-insight="branch_protection"/);
  assert.match(app, /data-github-insight="artifacts"/);
  assert.match(app, /data-github-insight="codeowners"/);
  assert.match(app, /Code owners/);
  assert.match(app, /Build artifacts/);
  assert.match(app, /Default branch protection/);
  assert.match(app, /Workflow catalog/);
  assert.match(app, /GitHub CI\/CD workflow runs/);
  assert.match(app, /api\("\/api\/github\/repository-insights\?"/);
  assert.match(app, /api\("\/api\/github\/pull-requests\?"/);
  assert.match(app, /state\.githubPullRequests/);
  assert.match(app, /Read-only view; no GitHub changes can be made here/);
  assert.match(api, /const \[repositoryOwner, repositoryName/);
});

test("GitHub branch and commit insight API is read-only and bound to the connected organization", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = api.indexOf('if (request.method === "GET" && path === "/api/github/repository-insights")');
  const end = api.indexOf('if (request.method === "GET" && path === "/api/github/pull-requests")', start);
  assert.ok(start >= 0 && end > start, "GitHub repository insights route must be registered");
  const route = api.slice(start, end);
  assert.match(route, /provider_key = 'github' AND status = 'connected'/);
  assert.match(route, /WHERE id = \? AND owner_id = \?/);
  assert.match(route, /repositoryOwner\.toLowerCase\(\) !== connection\.external_account_id\.toLowerCase\(\)/);
  assert.match(route, /listGitHubBranches\(installation\.token/);
  assert.match(route, /listGitHubCommits\(installation\.token/);
  assert.match(route, /listGitHubWorkflowRuns\(installation\.token/);
  assert.match(route, /listGitHubDependabotAlerts\(installation\.token/);
  assert.match(route, /listGitHubCodeScanningAlerts\(installation\.token/);
  assert.match(route, /getGitHubCodeOwners\(installation\.token/);
  assert.match(route, /"codeowners"/);
  assert.doesNotMatch(route, /POST|PUT|PATCH|DELETE/);
  assert.match(route, /listGitHubWorkflowRuns\(installation\.token/);
  assert.match(route, /\["branches", "commits", "workflow_runs", "workflows", "branch_protection", "artifacts", "dependabot_alerts", "code_scanning_alerts", "codeowners"\]/);
  assert.match(route, /listGitHubActionsArtifacts\(installation\.token/);
  assert.match(route, /getGitHubDefaultBranchProtection\(installation\.token/);
  assert.match(route, /listGitHubWorkflows\(installation\.token/);
  assert.doesNotMatch(route, /POST|PUT|PATCH|DELETE/);
});

test("resource workspace assignment is owner-scoped, same-origin guarded and audited", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = api.indexOf("const resourceWorkspaceMatch = path.match");
  const end = api.indexOf('if (request.method === "GET" && path === "/api/resources")', start);
  assert.ok(start >= 0 && end > start, "Resource workspace assignment route must be registered");
  const route = api.slice(start, end);
  assert.match(route, /request\.method === "PATCH"/);
  assert.match(route, /isSameOriginJson\(request, url\)/);
  assert.match(route, /WHERE id = \? AND owner_id = \?/);
  assert.match(route, /ownsProject\(env, ownerId, workspaceId\)/);
  assert.match(route, /UPDATE resource_inventory SET workspace_id = \?, updated_at/);
  assert.match(route, /INSERT INTO audit_events/);
  assert.match(route, /resource\.workspace\.assigned/);
});

test("resource inventory exposes workspace assignment controls backed by the audited owner-scoped API", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(app, /data-resource-workspace/);
  assert.match(app, /data-assign-resource/);
  assert.match(app, /api\("\/api\/resources\/".*\/workspace/);
  assert.match(app, /workspace_id:workspace\.value\|\|null/);
  assert.match(api, /const resourceWorkspaceMatch = path\.match/);
  assert.match(api, /UPDATE resource_inventory SET workspace_id/);
  assert.match(api, /resource\.workspace\.assigned/);
});

test("resource lifecycle updates are owner-scoped, same-origin guarded and audited", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = api.indexOf("const resourceLifecycleMatch = path.match");
  const end = api.indexOf('if (request.method === "GET" && path === "/api/resources")', start);
  assert.ok(start >= 0 && end > start, "Resource lifecycle route must be registered");
  const route = api.slice(start, end);
  assert.match(route, /request\.method === "PATCH"/);
  assert.match(route, /isSameOriginJson\(request, url\)/);
  assert.match(route, /WHERE id = \? AND owner_id = \?/);
  assert.match(route, /\["active", "paused", "archived"\]/);
  assert.match(route, /UPDATE resource_inventory SET lifecycle = \?/);
  assert.match(route, /resource\.lifecycle\.updated/);
  assert.match(api, /\["lifecycle", "r\.lifecycle", 24\]/);
});

test("resource inventory lifecycle controls are connected to the audited update endpoint", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(app, /data-resource-lifecycle/);
  assert.match(app, /data-update-lifecycle/);
  assert.match(app, /api\("\/api\/resources\/".*\/lifecycle/);
  assert.match(app, /This does not change the resource at its provider/);
  assert.match(api, /resource\.lifecycle\.updated/);
});

test("project dependency API is owner-scoped, same-origin guarded and rejects cycles", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const service = await readFile(new URL("../src/operations/project-dependency-service.ts", import.meta.url), "utf8");
  assert.match(api, /projectDependenciesMatch = path\.match/);
  assert.match(api, /listProjectDependencies\(env, ownerId/);
  assert.match(api, /replaceProjectDependencies\(env, ownerId, actorSubject/);
  assert.match(api, /isSameOriginJson\(request, url\)/);
  assert.match(api, /project_dependency_cycle/);
  assert.match(service, /projectDependencyGraphHasCycle/);
  assert.match(service, /project_dependency_owner_mismatch|project_dependency_not_found/);
  assert.match(service, /project\.dependencies\.replaced/);
});

test("project dependency routes are registered for reads and same-origin replacement", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf("const projectDependenciesMatch = path.match"), api.indexOf('if (request.method === "GET" && path === "/api/projects")'));
  assert.match(route, /request\.method === "GET"/);
  assert.match(route, /request\.method === "PUT"/);
  assert.match(route, /isSameOriginJson\(request, url\)/);
  assert.match(route, /body\.dependency_ids/);
  assert.match(route, /project_dependency_cycle/);
  assert.match(route, /listProjectDependencies/);
  assert.match(route, /replaceProjectDependencies/);
});

test("resource lifecycle transitions are owner-scoped, same-origin guarded and audited", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = api.indexOf("const resourceLifecycleMatch = path.match");
  const end = api.indexOf('if (request.method === "GET" && path === "/api/resources")', start);
  assert.ok(start >= 0 && end > start, "Resource lifecycle route must be registered");
  const route = api.slice(start, end);
  assert.match(route, /request\.method === "PATCH"/);
  assert.match(route, /isSameOriginJson\(request, url\)/);
  assert.match(route, /\["active", "paused", "archived"\]/);
  assert.match(route, /WHERE id = \? AND owner_id = \?/);
  assert.match(route, /UPDATE resource_inventory SET lifecycle = \?/);
  assert.match(route, /INSERT INTO audit_events/);
  assert.match(route, /resource\.lifecycle\.updated/);
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /data-resource-lifecycle/);
  assert.match(app, /data-update-lifecycle/);
  assert.match(app, /\/api\/resources\/".*\/lifecycle/);
});
test("resource inventory search is parameterized and available in the UI", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = api.indexOf('if (request.method === "GET" && path === "/api/resources")');
  const end = api.indexOf('if (request.method === "GET" && path === "/api/provider-sync-state")', start);
  assert.ok(start >= 0 && end > start, "Resource inventory route must be registered");
  const route = api.slice(start, end);
  assert.match(route, /searchTerm = cleanText\(url\.searchParams\.get\("q"\), 120\)/);
  assert.match(route, /instr\(lower\(r\.display_name\), lower\(\?\)\)/);
  assert.match(route, /values\.push\(searchTerm, searchTerm, searchTerm, searchTerm\)/);
  assert.match(route, /\["provider", "r\.provider_key"/);
  assert.match(route, /\["status", "r\.status"/);
  assert.match(route, /\["environment", "r\.environment"/);
  assert.match(route, /\["lifecycle", "r\.lifecycle"/);
  assert.match(route, /r\.metadata_json/);
  assert.match(route, /metadata: \(\(\) => \{/);
  assert.match(route, /Object\.entries\(parsed as Record<string, unknown>\)/);
  assert.match(route, /value\.slice\(0, 240\)/);
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="resource-inventory-search"/);
  assert.match(html, /id="resource-provider-filter"/);
  assert.match(html, /id="resource-status-filter"/);
  assert.match(html, /id="resource-lifecycle-filter"/);
  assert.match(html, /id="resource-environment-filter"/);
  assert.match(app, /encodeURIComponent\(\$\("#resource-inventory-search"\)\?\.value \|\| ""\)/);
  assert.match(app, /resource-inventory-search.*addEventListener/);
  assert.match(app, /<details class="resource-metadata">/);
  assert.match(app, /Technical details/);
  assert.match(app, /escapeHtml\(String\(value\)\)/);
});

test("Cloudflare R2 and Workers KV discovery controls are accepted by the authenticated API dispatcher", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const discover = api.slice(api.indexOf('const discoverMatch = path.match'), api.indexOf('const resourceWorkspaceMatch = path.match'));
  assert.match(discover, /connection\.provider_key === "cloudflare" && \["worker", "d1_database", "r2_bucket", "kv_namespace"\]\.includes\(requestedType\)/);
  assert.match(discover, /createCloudflareAdapter/);
  assert.match(discover, /adapter\.discoverResources\(context, requestedType, effectiveCursor\)/);
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  for (const type of ["worker", "d1_database", "r2_bucket", "kv_namespace"]) {
    assert.match(app, new RegExp('data-discover="' + type + '"'));
  }
});
