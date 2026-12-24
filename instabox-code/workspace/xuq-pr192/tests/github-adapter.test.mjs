import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadAdapter = async () => {
  const source = await readFile(new URL("../src/integrations/github-adapter.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText.replace(/from\s+["']\.\/contracts["']/g, 'from "data:text/javascript,export{}"');
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const definition = {
  key: "github", name: "GitHub", description: "Source control",
  resourceTypes: ["organization", "repository"], connectionMode: "installation",
  implementationStatus: "read_only"
};
const context = {
  ownerId: "owner-1", connectionId: "connection-1", providerKey: "github",
  externalAccountId: "xuq-official", grantedScopes: ["read:org", "repo:read"],
  credentialRef: "opaque-credential-ref"
};
const response = (body, headers = {}, status = 200) => new Response(JSON.stringify(body), { status, headers });

test("GitHub adapter verifies organization health without exposing installation tokens", async () => {
  const { createGitHubAdapter } = await loadAdapter();
  const requests = [];
  const adapter = createGitHubAdapter(async () => "short-lived-installation-token", definition, async (url, init) => {
    requests.push({ url: String(url), headers: init.headers });
    return response({ id: 123, login: "xuq-official", name: "XûQ Official", html_url: "https://github.com/xuq-official" });
  });
  const health = await adapter.checkHealth(context);
  assert.equal(health.status, "connected");
  assert.match(requests[0].url, /\/orgs\/xuq-official$/);
  assert.equal(requests[0].headers.Authorization, "Bearer short-lived-installation-token");
  assert.equal(JSON.stringify(health).includes("short-lived-installation-token"), false);
});

test("GitHub organization discovery normalizes safe organization metadata", async () => {
  const { createGitHubAdapter } = await loadAdapter();
  const adapter = createGitHubAdapter(async () => "token", definition, async () => response({
    id: 123, login: "xuq-official", name: "XûQ Official", description: "Organization",
    html_url: "https://github.com/xuq-official", public_repos: 8, updated_at: "2026-12-04T10:00:00Z"
  }));
  const result = await adapter.discoverResources(context, "organization", null);
  assert.equal(result.complete, true);
  assert.equal(result.resources.length, 1);
  assert.equal(result.resources[0].externalResourceId, "123");
  assert.equal(result.resources[0].capabilities.includes("read"), true);
  assert.equal(JSON.stringify(result).includes("token"), false);
});

test("GitHub repository discovery paginates and normalizes private and archived status safely", async () => {
  const { createGitHubAdapter } = await loadAdapter();
  const requests = [];
  const adapter = createGitHubAdapter(async () => "token", definition, async (url) => {
    requests.push(String(url));
    if (String(url).includes("page=1")) return response([{
      id: 10, name: "Central-Command-Center", full_name: "xuq-official/Central-Command-Center",
      html_url: "https://github.com/xuq-official/Central-Command-Center",
      private: true, default_branch: "main", language: "TypeScript", updated_at: "2026-12-04T10:00:00Z"
    }], { Link: '<https://api.github.com/orgs/xuq-official/repos?per_page=50&page=2>; rel="next"' });
    return response([{
      id: 11, name: "Archive", full_name: "xuq-official/Archive",
      html_url: "https://github.com/xuq-official/Archive", archived: true
    }]);
  });
  const first = await adapter.discoverResources(context, "repository", null);
  assert.equal(first.resources.length, 1);
  assert.equal(first.nextCursor, "2");
  assert.equal(first.complete, false);
  assert.equal(first.resources[0].metadata.visibility, "private");
  assert.deepEqual(first.resources[0].capabilities, ["read", "inspect"]);
  const second = await adapter.discoverResources(context, "repository", first.nextCursor);
  assert.equal(second.resources[0].status, "attention");
  assert.equal(second.complete, true);
  assert.equal(requests.length, 2);
});

test("GitHub adapter rejects invalid cursors, unsupported types and malformed owner IDs", async () => {
  const { createGitHubAdapter } = await loadAdapter();
  const adapter = createGitHubAdapter(async () => "token", definition, async () => response([]));
  await assert.rejects(() => adapter.discoverResources(context, "repository", "../1"), /github_cursor_invalid/);
  await assert.rejects(() => adapter.discoverResources(context, "workflow", null), /github_resource_type_unsupported/);
  await assert.rejects(() => adapter.discoverResources({ ...context, externalAccountId: "bad/owner" }, "repository", null), /github_connection_invalid/);
});

test("GitHub adapter maps authorization and provider failures to safe health states", async () => {
  const { createGitHubAdapter } = await loadAdapter();
  const unauthorized = createGitHubAdapter(async () => "token", definition, async () => response({}, {}, 401));
  assert.equal((await unauthorized.checkHealth(context)).status, "needs_reauthorization");
  const unavailable = createGitHubAdapter(async () => "token", definition, async () => response({}, {}, 503));
  assert.equal((await unavailable.checkHealth(context)).status, "degraded");
  const missing = createGitHubAdapter(async () => null, definition, async () => response({}));
  assert.equal((await missing.checkHealth(context)).messageCode, "credential_unavailable");
});

test("GitHub provider catalog reports read-only adapter while live owner authorization remains pending", async () => {
  const registry = await readFile(new URL("../src/integrations/registry.ts", import.meta.url), "utf8");
  assert.match(registry, /key: "github"[\s\S]*?implementationStatus: "read_only"/);
  const adapter = await readFile(new URL("../src/integrations/github-adapter.ts", import.meta.url), "utf8");
  assert.match(adapter, /createGitHubAdapter/);
  assert.match(adapter, /resolveInstallationToken/);
  assert.match(adapter, /resourceType !== "repository"/);
});

test("GitHub pull request reader returns safe normalized metadata and pagination without mutating upstream state", async () => {
  const { listGitHubPullRequests } = await loadAdapter();
  const requests = [];
  const result = await listGitHubPullRequests("installation-token", "xuq-official", "Agent-auXQent", "open", 1, async (url, init) => {
    requests.push({ url: String(url), method: init.method, authorization: init.headers.Authorization });
    return response([{
      id: 501, number: 42, title: "Review platform changes", state: "open", draft: true,
      html_url: "https://github.com/xuq-official/Agent-auXQent/pull/42",
      user: { login: "reviewer" }, created_at: "2026-12-07T06:00:00Z",
      updated_at: "2026-12-07T06:10:00Z", head: { ref: "feature/review" }, base: { ref: "main" }
    }], { Link: '<https://api.github.com/repos/xuq-official/Agent-auXQent/pulls?state=open&per_page=50&page=2>; rel="next"' });
  });
  assert.equal(result.pullRequests.length, 1);
  assert.equal(result.pullRequests[0].number, 42);
  assert.equal(result.pullRequests[0].draft, true);
  assert.equal(result.pullRequests[0].author, "reviewer");
  assert.equal(result.pullRequests[0].htmlUrl, "https://github.com/xuq-official/Agent-auXQent/pull/42");
  assert.equal(result.nextPage, 2);
  assert.equal(requests[0].method, "GET");
  assert.equal(requests[0].authorization, "Bearer installation-token");
  assert.equal(JSON.stringify(result).includes("installation-token"), false);
});

test("GitHub pull request reader validates repository, state and page inputs", async () => {
  const { listGitHubPullRequests } = await loadAdapter();
  const fetcher = async () => response([]);
  await assert.rejects(() => listGitHubPullRequests("token", "xuq-official", "../repo", "open", 1, fetcher), /github_repository_invalid/);
  await assert.rejects(() => listGitHubPullRequests("token", "xuq-official", "repo", "pending", 1, fetcher), /github_pull_request_state_invalid/);
  await assert.rejects(() => listGitHubPullRequests("token", "xuq-official", "repo", "open", 0, fetcher), /github_cursor_invalid/);
  await assert.rejects(() => listGitHubPullRequests("", "xuq-official", "repo", "open", 1, fetcher), /github_credential_unavailable/);
});

test("GitHub pull request reader maps provider authorization and availability failures safely", async () => {
  const { listGitHubPullRequests } = await loadAdapter();
  await assert.rejects(() => listGitHubPullRequests("token", "xuq-official", "repo", "open", 1, async () => response({}, {}, 403)), /github_authorization_failed/);
  await assert.rejects(() => listGitHubPullRequests("token", "xuq-official", "repo", "open", 1, async () => response({}, {}, 503)), /github_provider_unavailable/);
});

test("GitHub branch discovery returns protected status and paginated safe branch links", async () => {
  const { listGitHubBranches } = await loadAdapter();
  const requests = [];
  const result = await listGitHubBranches("token", "xuq-official", "Agent-auXQent", 1, async (url, init) => {
    requests.push({ url: String(url), method: init.method });
    return response([{ name: "feature/review", protected: true, commit: { sha: "abcdef1234567890" } }], {
      Link: '<https://api.github.com/repos/xuq-official/Agent-auXQent/branches?per_page=50&page=2>; rel="next"'
    });
  });
  assert.equal(result.branches[0].name, "feature/review");
  assert.equal(result.branches[0].protected, true);
  assert.equal(result.branches[0].commitSha, "abcdef1234567890");
  assert.match(result.branches[0].htmlUrl, /tree\/feature\/review$/);
  assert.equal(result.nextPage, 2);
  assert.equal(requests[0].method, "GET");
});

test("GitHub commit discovery normalizes message, author, date and safe provider link", async () => {
  const { listGitHubCommits } = await loadAdapter();
  const result = await listGitHubCommits("token", "xuq-official", "Agent-auXQent", 1, async () => response([{
    sha: "abcdef1234567890",
    html_url: "https://github.com/xuq-official/Agent-auXQent/commit/abcdef1234567890",
    commit: { message: "Fix navigation\n\nKeep the destination filter.", author: { name: "Contributor", date: "2026-12-07T06:00:00Z" } },
    author: { login: "contributor" }
  }]));
  assert.equal(result.commits[0].sha, "abcdef1234567890");
  assert.equal(result.commits[0].authorName, "Contributor");
  assert.equal(result.commits[0].authorLogin, "contributor");
  assert.equal(result.commits[0].committedAt, "2026-12-07T06:00:00Z");
  assert.equal(result.commits[0].htmlUrl, "https://github.com/xuq-official/Agent-auXQent/commit/abcdef1234567890");
  assert.equal(JSON.stringify(result).includes("token"), false);
});

test("GitHub branch and commit readers reject invalid repositories and page cursors", async () => {
  const { listGitHubBranches, listGitHubCommits } = await loadAdapter();
  const fetcher = async () => response([]);
  await assert.rejects(() => listGitHubBranches("token", "xuq-official", "../repo", 1, fetcher), /github_repository_invalid/);
  await assert.rejects(() => listGitHubBranches("token", "xuq-official", "repo", 0, fetcher), /github_cursor_invalid/);
  await assert.rejects(() => listGitHubCommits("token", "xuq-official", "repo", 10001, fetcher), /github_cursor_invalid/);
});

test("GitHub workflow run reader returns safe CI status metadata with pagination", async () => {
  const { listGitHubWorkflowRuns } = await loadAdapter();
  const requests = [];
  const result = await listGitHubWorkflowRuns("token", "xuq-official", "Agent-auXQent", 1, async (url, init) => {
    requests.push({ url: String(url), method: init.method });
    return response({ workflow_runs: [{
      id: 7001, name: "CI", display_title: "Validate pull request", status: "completed", conclusion: "success",
      head_branch: "feature/review", event: "pull_request", actor: { login: "reviewer" },
      created_at: "2026-12-07T06:00:00Z", updated_at: "2026-12-07T06:05:00Z",
      html_url: "https://github.com/xuq-official/Agent-auXQent/actions/runs/7001"
    }] }, { Link: '<https://api.github.com/repos/xuq-official/Agent-auXQent/actions/runs?per_page=50&page=2>; rel="next"' });
  });
  assert.equal(result.workflowRuns[0].id, 7001);
  assert.equal(result.workflowRuns[0].conclusion, "success");
  assert.equal(result.workflowRuns[0].branch, "feature/review");
  assert.equal(result.workflowRuns[0].actor, "reviewer");
  assert.equal(result.nextPage, 2);
  assert.equal(requests[0].method, "GET");
});

test("GitHub workflow catalog reader returns bounded read-only workflow metadata and pagination", async () => {
  const { listGitHubWorkflows } = await loadAdapter();
  const requests = [];
  const result = await listGitHubWorkflows("token", "xuq-official", "Agent-auXQent", 1, async (url, init) => {
    requests.push({ url: String(url), method: init.method, authorization: init.headers.Authorization });
    return response({ total_count: 1, workflows: [{
      id: 812, name: "Continuous Integration", path: ".github/workflows/ci.yml", state: "active",
      html_url: "https://github.com/xuq-official/Agent-auXQent/actions/workflows/ci.yml",
      badge_url: "https://github.com/xuq-official/Agent-auXQent/actions/workflows/ci.yml/badge.svg",
      created_at: "2026-12-07T06:00:00Z", updated_at: "2026-12-07T06:05:00Z"
    }] }, { Link: '<https://api.github.com/repos/xuq-official/Agent-auXQent/actions/workflows?per_page=50&page=2>; rel="next"' });
  });
  assert.equal(result.workflows.length, 1);
  assert.equal(result.workflows[0].id, 812);
  assert.equal(result.workflows[0].path, ".github/workflows/ci.yml");
  assert.equal(result.workflows[0].state, "active");
  assert.match(result.workflows[0].badgeUrl, /^https:\/\/github\.com\//);
  assert.equal(result.nextPage, 2);
  assert.equal(requests[0].method, "GET");
  assert.match(requests[0].url, /\/actions\/workflows\?/);
  assert.equal(requests[0].authorization, "Bearer token");
});

test("GitHub Actions artifact reader returns safe metadata and pagination", async () => {
  const { listGitHubActionsArtifacts } = await loadAdapter();
  const requests = [];
  const result = await listGitHubActionsArtifacts("token", "xuq-official", "Agent-auXQent", 1, async (url, init) => {
    requests.push({ url: String(url), method: init.method });
    return response({ artifacts: [{
      id: 9001, name: "worker-build", size_in_bytes: 5242880, expired: false,
      created_at: "2026-12-07T09:00:00Z", expires_at: "2026-12-14T09:00:00Z",
      workflow_run: { id: 812 }
    }] }, {
      Link: '<https://api.github.com/repos/xuq-official/Agent-auXQent/actions/artifacts?per_page=50&page=2>; rel="next"'
    });
  });
  assert.equal(result.artifacts.length, 1);
  assert.equal(result.artifacts[0].id, 9001);
  assert.equal(result.artifacts[0].name, "worker-build");
  assert.equal(result.artifacts[0].sizeInBytes, 5242880);
  assert.equal(result.artifacts[0].workflowRunId, 812);
  assert.equal(result.artifacts[0].htmlUrl, "https://github.com/xuq-official/Agent-auXQent/actions/runs/812");
  assert.equal(result.nextPage, 2);
  assert.equal(requests[0].method, "GET");
  assert.match(requests[0].url, /\/actions\/artifacts\?/);
});

test("GitHub Actions artifact reader rejects invalid repository and page cursor", async () => {
  const { listGitHubActionsArtifacts } = await loadAdapter();
  await assert.rejects(() => listGitHubActionsArtifacts("token", "bad owner", "repo", 1, async () => response({ artifacts: [] })), /github_repository_invalid/);
  await assert.rejects(() => listGitHubActionsArtifacts("token", "xuq-official", "repo", 0, async () => response({ artifacts: [] })), /github_cursor_invalid/);
});

test("GitHub default branch protection reader returns normalized read-only controls", async () => {
  const { getGitHubDefaultBranchProtection } = await loadAdapter();
  const requests = [];
  const result = await getGitHubDefaultBranchProtection("token", "xuq-official", "Agent-auXQent", async (url, init) => {
    requests.push({ url: String(url), method: init.method });
    if (String(url).endsWith("/repos/xuq-official/Agent-auXQent")) {
      return response({ default_branch: "main" });
    }
    return response({
      required_pull_request_reviews: { required_approving_review_count: 2, dismiss_stale_reviews: true, require_code_owner_reviews: true },
      required_status_checks: { contexts: ["CI / test", "Security"], strict: true },
      enforce_admins: { enabled: true }, allow_force_pushes: { enabled: false },
      allow_deletions: { enabled: false }, required_conversation_resolution: { enabled: true }
    });
  });
  assert.equal(result.branch, "main");
  assert.equal(result.protected, true);
  assert.equal(result.requiredApprovingReviewCount, 2);
  assert.equal(result.requireCodeOwnerReviews, true);
  assert.deepEqual(result.requiredStatusChecks, ["CI / test", "Security"]);
  assert.equal(result.enforceAdmins, true);
  assert.equal(result.allowForcePushes, false);
  assert.equal(result.requiredConversationResolution, true);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((item) => item.method === "GET"));
});

test("GitHub default branch protection reader distinguishes an unprotected default branch", async () => {
  const { getGitHubDefaultBranchProtection } = await loadAdapter();
  const result = await getGitHubDefaultBranchProtection("token", "xuq-official", "Agent-auXQent", async (url) => {
    if (String(url).endsWith("/repos/xuq-official/Agent-auXQent")) return response({ default_branch: "main" });
    return response({ message: "Branch not protected" }, {}, 404);
  });
  assert.equal(result.branch, "main");
  assert.equal(result.protected, false);
  assert.match(result.message, /no branch protection/i);
});

test("GitHub Dependabot alert reader returns normalized open vulnerability metadata and pagination", async () => {
  const { listGitHubDependabotAlerts } = await loadAdapter();
  const requests = [];
  const result = await listGitHubDependabotAlerts("token", "xuq-official", "Agent-auXQent", 1, async (url, init) => {
    requests.push({ url: String(url), method: init.method });
    return response([{
      number: 17, state: "open", html_url: "https://github.com/xuq-official/Agent-auXQent/security/dependabot/17",
      created_at: "2026-12-07T06:00:00Z", updated_at: "2026-12-07T06:05:00Z",
      dependency: { package: { name: "example-package", ecosystem: "npm" }, manifest_path: "package-lock.json" },
      security_advisory: { ghsa_id: "GHSA-abcd-1234-efgh", summary: "A security update is available.", severity: "high" },
      security_vulnerability: { vulnerable_version_range: "< 2.0.0", first_patched_version: { identifier: "2.0.0" } }
    }], { Link: '<https://api.github.com/repos/xuq-official/Agent-auXQent/dependabot/alerts?per_page=50&page=2&state=open>; rel="next"' });
  });
  assert.equal(result.alerts[0].number, 17);
  assert.equal(result.alerts[0].severity, "high");
  assert.equal(result.alerts[0].packageName, "example-package");
  assert.equal(result.alerts[0].firstPatchedVersion, "2.0.0");
  assert.equal(result.nextPage, 2);
  assert.match(requests[0].url, /state=open/);
  assert.equal(requests[0].method, "GET");
});


test("GitHub code scanning alert reader returns safe normalized vulnerability locations and pagination", async () => {
  const { listGitHubCodeScanningAlerts } = await loadAdapter();
  const requests = [];
  const result = await listGitHubCodeScanningAlerts("token", "xuq-official", "Agent-auXQent", 1, async (url, init) => {
    requests.push({ url: String(url), method: init.method, authorization: init.headers.Authorization });
    return response([{
      number: 23,
      state: "open",
      html_url: "https://github.com/xuq-official/Agent-auXQent/code-scanning/23",
      created_at: "2026-12-07T07:00:00Z",
      updated_at: "2026-12-07T07:05:00Z",
      rule: { id: "js/sql-injection", name: "SQL injection", description: "Untrusted input reaches a query.", severity: "high" },
      tool: { name: "CodeQL", version: "2.20.0" },
      most_recent_instance: {
        ref: "refs/heads/main",
        commit_sha: "a".repeat(40),
        message: { text: "A user-controlled value reaches this query." },
        location: { path: "src/db.ts", start_line: 42, end_line: 44 }
      }
    }], { Link: '<https://api.github.com/repos/xuq-official/Agent-auXQent/code-scanning/alerts?per_page=50&page=2&state=open>; rel="next"' });
  });
  assert.equal(result.alerts[0].number, 23);
  assert.equal(result.alerts[0].severity, "high");
  assert.equal(result.alerts[0].ruleId, "js/sql-injection");
  assert.equal(result.alerts[0].toolName, "CodeQL");
  assert.equal(result.alerts[0].path, "src/db.ts");
  assert.equal(result.alerts[0].startLine, 42);
  assert.equal(result.alerts[0].endLine, 44);
  assert.equal(result.alerts[0].commitSha, "a".repeat(40));
  assert.equal(result.nextPage, 2);
  assert.match(requests[0].url, /code-scanning\/alerts\?per_page=50&page=1&state=open/);
  assert.equal(requests[0].method, "GET");
  assert.equal(requests[0].authorization, "Bearer token");
});

test("GitHub CODEOWNERS parser normalizes rules, multiple owners and source line numbers", async () => {
  const { parseGitHubCodeOwners } = await loadAdapter();
  const rules = parseGitHubCodeOwners([
    "# repository ownership",
    "",
    "/src/ @xuq-official/backend",
    "*.md @xuq-official/docs @reviewer",
    "/unsafe/ owner-without-at-sign"
  ].join("\n"));
  assert.equal(rules.length, 2);
  assert.deepEqual(rules[0], { pattern: "/src/", owners: ["@xuq-official/backend"], line: 3 });
  assert.deepEqual(rules[1].owners, ["@xuq-official/docs", "@reviewer"]);
  assert.equal(rules[1].line, 4);
  assert.throws(() => parseGitHubCodeOwners("x".repeat(100_001)), /github_codeowners_content_invalid/);
});

test("GitHub CODEOWNERS reader searches supported paths on the default branch and returns safe rules", async () => {
  const { getGitHubCodeOwners } = await loadAdapter();
  const calls = [];
  const encoded = Buffer.from("# owners\n/src/ @xuq-official/engineering\n*.md @xuq-official/docs", "utf8").toString("base64");
  const result = await getGitHubCodeOwners("installation-token", "xuq-official", "Agent-auXQent", async (url, init) => {
    calls.push({ url: String(url), method: init.method, authorization: init.headers.Authorization });
    if (String(url).endsWith("/repos/xuq-official/Agent-auXQent")) return response({ default_branch: "main" });
    if (String(url).includes("/contents/.github/CODEOWNERS?")) return response({}, {}, 404);
    if (String(url).includes("/contents/CODEOWNERS?")) return response({ type: "file", encoding: "base64", size: encoded.length, content: encoded, path: "CODEOWNERS" });
    throw new Error("unexpected_github_request");
  });
  assert.equal(result.defaultBranch, "main");
  assert.equal(result.path, "CODEOWNERS");
  assert.equal(result.rules.length, 2);
  assert.deepEqual(result.rules[0].owners, ["@xuq-official/engineering"]);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.method === "GET" && call.authorization === "Bearer installation-token"));
  assert.equal(JSON.stringify(result).includes("installation-token"), false);
});

test("GitHub CODEOWNERS reader reports missing files and enforces content size and permission errors", async () => {
  const { getGitHubCodeOwners } = await loadAdapter();
  const missing = await getGitHubCodeOwners("token", "xuq-official", "repo", async (url) => {
    if (String(url).endsWith("/repos/xuq-official/repo")) return response({ default_branch: "main" });
    return response({}, {}, 404);
  });
  assert.equal(missing.path, null);
  assert.equal(missing.rules.length, 0);
  assert.match(missing.message, /No CODEOWNERS file/);

  await assert.rejects(() => getGitHubCodeOwners("token", "xuq-official", "repo", async (url) => {
    if (String(url).endsWith("/repos/xuq-official/repo")) return response({ default_branch: "main" });
    return response({ type: "file", encoding: "base64", size: 100_001, content: "" });
  }), /github_codeowners_too_large/);

  await assert.rejects(() => getGitHubCodeOwners("token", "xuq-official", "repo", async () => response({}, {}, 403)), /github_authorization_failed/);
  await assert.rejects(() => getGitHubCodeOwners("", "xuq-official", "repo", async () => response({})), /github_credential_unavailable/);
});
