import test from "node:test";
import assert from "node:assert/strict";
import { GitHubApiClient, GitHubApiError } from "../src/github-api-client.mjs";

const repository = "XuQ-Official-Organization/OpenCode";
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers });

test("lists only open task issues and filters pull requests", async () => {
  let requestedUrl;
  let requestedHeaders;
  const client = new GitHubApiClient({
    tokenProvider: async () => "test-access-token",
    allowedRepositories: [repository],
    fetchImpl: async (url, options) => {
      requestedUrl = new URL(url);
      requestedHeaders = options.headers;
      return json([
        { number: 1, title: "task", user: { id: 10 } },
        { number: 2, title: "pull request", pull_request: { url: "https://api.github.com/..." } },
      ]);
    },
  });
  const issues = await client.listTaskIssues(repository);
  assert.equal(issues.length, 1);
  assert.equal(requestedUrl.searchParams.get("labels"), "auxqent-task");
  assert.equal(requestedUrl.searchParams.get("state"), "open");
  assert.equal(requestedHeaders.authorization, "Bearer test-access-token");
  assert.equal(requestedHeaders["x-github-api-version"], "2022-11-28");
});

test("refuses repositories outside the local allowlist before network access", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async () => { throw Error("network must not run"); },
  });
  await assert.rejects(() => client.listTaskIssues("other-org/other-repo"),
    (error) => error.code === "repository_not_allowlisted");
});

test("reads issue comments with bounded pagination", async () => {
  let url;
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async (value) => {
      url = new URL(value);
      return json([{ id: 8, body: "ack" }]);
    },
  });
  const comments = await client.listIssueComments(repository, 9, 2);
  assert.equal(comments[0].body, "ack");
  assert.equal(url.pathname.endsWith("/issues/9/comments"), true);
  assert.equal(url.searchParams.get("page"), "2");
});

test("creates only bounded issue comments", async () => {
  let request;
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return json({ id: 12, created_at: "2026-12-15T00:00:00Z" });
    },
  });
  const result = await client.createIssueComment(repository, 9, "Bridge accepted task.");
  assert.equal(result.id, 12);
  assert.equal(request.options.method, "POST");
  assert.deepEqual(JSON.parse(request.options.body), { body: "Bridge accepted task." });
  await assert.rejects(() => client.createIssueComment(repository, 9, "x".repeat(6000)),
    (error) => error.code === "invalid_comment_body");
});

test("maps expired GitHub authorization to a safe error", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async () => json({ message: "private detail" }, 401),
  });
  await assert.rejects(() => client.listTaskIssues(repository),
    (error) => error.code === "github_authentication_required" && !error.message.includes("private detail"));
});

test("surfaces rate-limit retry timing without exposing response bodies", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async () => json({ message: "private detail" }, 429, { "retry-after": "30" }),
  });
  await assert.rejects(() => client.listTaskIssues(repository),
    (error) => error.code === "github_rate_limited_or_forbidden" && error.retryAfterSeconds === 30);
});

test("rejects oversized GitHub responses", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async () => new Response(JSON.stringify({ data: "x".repeat(1024 * 1024 + 10) }), { status: 200 }),
  });
  await assert.rejects(() => client.listTaskIssues(repository),
    (error) => error.code === "github_response_too_large");
});

test("validates pagination and issue identifiers", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async () => json([]),
  });
  await assert.rejects(() => client.listTaskIssues(repository, 0), (error) => error.code === "invalid_page");
  await assert.rejects(() => client.listIssueComments(repository, 0), (error) => error.code === "invalid_issue_number");
});

test("resolves the authenticated GitHub numeric actor ID for local allowlisting", async () => {
  let url;
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async (value) => {
      url = new URL(value);
      return json({ id: 342948820, login: "bridge-owner" });
    },
  });
  assert.deepEqual(await client.getAuthenticatedUser(), { id: 342948820, login: "bridge-owner" });
  assert.equal(url.pathname, "/user");
});

test("verifies access to the exact configured repository", async () => {
  let url;
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async (value) => {
      url = new URL(value);
      return json({ id: 1496304845, full_name: repository, private: false });
    },
  });
  assert.deepEqual(await client.getRepositoryInfo(repository), { id: 1496304845, fullName: repository, private: false });
  assert.equal(url.pathname, "/repos/" + repository);
});

test("creates a bounded public issue for a user-approved public key", async () => {
  let request;
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return json({ number: 77, html_url: "https://github.com/XuQ-Official-Organization/OpenCode/issues/77" });
    },
  });
  const result = await client.createIssue(repository, "AûXQént Bridge Task Encryption Key", "Public key only.");
  assert.equal(result.number, 77);
  assert.equal(request.options.method, "POST");
  assert.equal(request.url.pathname, "/repos/" + repository + "/issues");
  await assert.rejects(() => client.createIssue(repository, "x".repeat(201), "body"),
    (error) => error.code === "invalid_issue_content");
});

test("verifies the exact task label exists in the allowlisted repository", async () => {
  let requestedPath;
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async (url) => {
      requestedPath = new URL(url).pathname;
      return json({ name: "auxqent-task" });
    },
  });
  assert.deepEqual(await client.getLabel(repository, "auxqent-task"), { name: "auxqent-task" });
  assert.equal(requestedPath, "/repos/" + repository + "/labels/auxqent-task");
  await assert.rejects(() => client.getLabel(repository, "../issues"),
    (error) => error.code === "invalid_label_name");
});

test("creates only the requested bounded task label", async () => {
  let request;
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [repository],
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options, body: JSON.parse(options.body) };
      return json({ name: "auxqent-task" });
    },
  });
  assert.deepEqual(await client.createLabel(repository, "auxqent-task"), { name: "auxqent-task" });
  assert.equal(request.options.method, "POST");
  assert.equal(request.url.pathname, "/repos/" + repository + "/labels");
  assert.equal(request.body.name, "auxqent-task");
  assert.match(request.body.description, /encrypted/);
  await assert.rejects(() => client.createLabel(repository, "../issues"),
    (error) => error.code === "invalid_label_name");
});

test("discovers repositories across organization and personal installations", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [],
    fetchImpl: async (value) => {
      const url = new URL(value);
      if (url.pathname === "/user/installations") {
        return json({
          total_count: 2,
          installations: [
            { id: 11, app_id: 6218615, account: { login: "XuQ-Official-Organization", type: "Organization" }, repository_selection: "selected" },
            { id: 12, app_id: 6218615, account: { login: "elianssotero", type: "User" }, repository_selection: "selected" },
          ],
        });
      }
      if (url.pathname === "/user/installations/11/repositories") {
        return json({
          total_count: 2,
          repositories: [
            { id: 1496304845, full_name: "XuQ-Official-Organization/OpenCode", owner: { login: "XuQ-Official-Organization", type: "Organization" } },
            { id: 444, full_name: "XuQ-Official-Organization/tools", owner: { login: "XuQ-Official-Organization", type: "Organization" } },
          ],
        });
      }
      if (url.pathname === "/user/installations/12/repositories") {
        return json({
          total_count: 2,
          repositories: [
            { id: 333, full_name: "elianssotero/scripts", owner: { login: "elianssotero", type: "User" } },
            // Duplicate listing of the same repository must de-duplicate by ID.
            { id: 1496304845, full_name: "XuQ-Official-Organization/OpenCode", owner: { login: "XuQ-Official-Organization", type: "Organization" } },
          ],
        });
      }
      throw new Error("unexpected endpoint " + url.pathname);
    },
  });
  // Empty allowlist: repository-scoped access fails closed before enrollment.
  await assert.rejects(() => client.listTaskIssues(repository),
    (error) => error.code === "repository_not_allowlisted");

  const discovery = await client.discoverAccessibleRepositories();
  assert.equal(discovery.installations.length, 2);
  assert.deepEqual(discovery.repositories, [
    { id: 333, fullName: "elianssotero/scripts", ownerType: "User" },
    { id: 1496304845, fullName: "XuQ-Official-Organization/OpenCode", ownerType: "Organization" },
    { id: 444, fullName: "XuQ-Official-Organization/tools", ownerType: "Organization" },
  ]);

  client.setAllowedRepositories(discovery.repositories.map((entry) => entry.fullName));
  assert.equal(client.allowedRepositories.has("elianssotero/scripts"), true);
});

test("discovery with no installations fails distinctly, never invented access", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [],
    fetchImpl: async () => json({ total_count: 0, installations: [] }),
  });
  await assert.rejects(() => client.discoverAccessibleRepositories(),
    (error) => error.code === "github_repository_discovery_no_installations");
});

test("discovery with installations but no repositories fails distinctly", async () => {
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [],
    fetchImpl: async (value) => {
      const url = new URL(value);
      if (url.pathname === "/user/installations") {
        return json({
          total_count: 1,
          installations: [{
            id: 11, app_id: 6218615,
            account: { login: "XuQ-Official-Organization", type: "Organization" },
            repository_selection: "selected",
          }],
        });
      }
      return json({ total_count: 0, repositories: [] });
    },
  });
  await assert.rejects(() => client.discoverAccessibleRepositories(),
    (error) => error.code === "github_repository_discovery_no_repositories");
});

test("discovery API and permission failures are not reported as empty results", async () => {
  for (const [status, code] of [
    [401, "github_authentication_required"],
    [403, "github_rate_limited_or_forbidden"],
    [500, "github_api_request_failed"],
  ]) {
    const client = new GitHubApiClient({
      tokenProvider: async () => "token",
      allowedRepositories: [],
      fetchImpl: async () => new Response(JSON.stringify({ message: "nope" }), { status }),
    });
    await assert.rejects(() => client.discoverAccessibleRepositories(),
      (error) => error.code === code);
  }
});

test("discovery pagination overflow fails distinctly instead of truncating", async () => {
  const installations = Array.from({ length: 100 }, (_unused, index) => ({
    id: index + 1, app_id: 6218615,
    account: { login: "Some-Org", type: "Organization" },
    repository_selection: "all",
  }));
  const client = new GitHubApiClient({
    tokenProvider: async () => "token",
    allowedRepositories: [],
    fetchImpl: async () => json({ total_count: 10000, installations }),
  });
  await assert.rejects(() => client.discoverAccessibleRepositories(),
    (error) => error.code === "github_installations_too_large");
});
