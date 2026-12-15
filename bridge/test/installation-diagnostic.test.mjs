import test from "node:test";
import assert from "node:assert/strict";
import { diagnoseGitHubInstallations } from "../src/installation-diagnostic.mjs";

const TOKEN = "saved-access-secret-value";
const orgInstallation = {
  id: 555, app_id: 6218615,
  account: { id: 354809144, login: "XuQ-Official-Organization", type: "Organization" },
  repository_selection: "selected",
};
const personalInstallation = {
  id: 556, app_id: 6218615,
  account: { id: 342948820, login: "elianssotero", type: "User" },
  repository_selection: "selected",
};
const targetRepository = {
  id: 1496304845, full_name: "XuQ-Official-Organization/OpenCode",
  owner: { login: "XuQ-Official-Organization", type: "Organization" },
};

function mockFetch({ user = { id: 342948820, login: "elianssotero" }, installations = [orgInstallation], repositoriesById = {}, failures = {} }) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url);
    calls.push({ path: parsed.pathname, authorization: options.headers.authorization });
    if (parsed.hostname === "github.com") throw new Error("Device Flow must never be called");
    if (failures[parsed.pathname]) {
      const { status, message } = failures[parsed.pathname];
      return new Response(JSON.stringify({ message }), { status });
    }
    if (parsed.pathname === "/user") return new Response(JSON.stringify(user));
    if (parsed.pathname === "/user/installations") {
      return new Response(JSON.stringify({ total_count: installations.length, installations }));
    }
    const reposMatch = parsed.pathname.match(/^\/user\/installations\/(\d+)\/repositories$/);
    if (reposMatch) {
      const repositories = repositoriesById[reposMatch[1]] || [];
      return new Response(JSON.stringify({ total_count: repositories.length, repositories }));
    }
    throw new Error("unexpected endpoint " + parsed.pathname);
  };
  return { fetchImpl, calls };
}

async function diagnose(options) {
  const { fetchImpl, calls } = mockFetch(options);
  const report = await diagnoseGitHubInstallations({
    accessToken: TOKEN,
    accessTokenExpiresAt: 1_800_000_100_000,
    refreshTokenExpiresAt: 1_900_000_000_000,
    fetchImpl,
    nowImpl: () => 1_800_000_000_000,
  });
  // The token is used for authorization but must never appear in output.
  assert.equal(JSON.stringify(report).includes(TOKEN), false);
  assert.equal(calls.every((call) => call.authorization === "Bearer " + TOKEN), true);
  return report;
}

test("reports reachable target organization installation and repository", async () => {
  const report = await diagnose({
    installations: [orgInstallation, personalInstallation],
    repositoriesById: {
      555: [targetRepository, { id: 444, full_name: "XuQ-Official-Organization/tools", owner: { login: "XuQ-Official-Organization", type: "Organization" } }],
      556: [],
    },
  });
  assert.deepEqual(report.authenticatedUser, {
    status: 200, id: 342948820, login: "elianssotero", identityMatchesTargetUser: true,
  });
  assert.equal(report.savedAccessTokenExpired, false);
  assert.equal(report.installations.status, 200);
  assert.deepEqual(report.installations.entries.map((entry) => entry.isTargetOrganization), [true, false]);
  const target = report.targetOrganizationInstallation;
  assert.equal(target.installationId, 555);
  assert.equal(target.status, 200);
  assert.equal(target.repositoryCount, 2);
  assert.equal(target.containsTargetRepository, true);
  assert.deepEqual(target.repositories.map((repo) => repo.fullName), [
    "XuQ-Official-Organization/OpenCode", "XuQ-Official-Organization/tools",
  ]);
  assert.deepEqual(target.pages, [{ page: 1, status: 200, reportedTotalCount: 2, count: 2 }]);
  // Non-target installations are summarized by count only.
  const personal = report.perInstallation.find((item) => item.installationId === 556);
  assert.equal(personal.repositories, undefined);
  assert.equal(personal.repositoryCount, 0);
  assert.deepEqual(report.conclusions, ["target_repository_discoverable"]);
});

test("distinguishes an organization installation that grants zero repositories", async () => {
  const report = await diagnose({
    installations: [orgInstallation],
    repositoriesById: { 555: [] },
  });
  assert.equal(report.targetOrganizationInstallation.repositoryCount, 0);
  assert.equal(report.targetOrganizationInstallation.containsTargetRepository, false);
  assert.equal(report.targetOrganizationInstallation.repositorySelection, "selected");
  assert.deepEqual(report.conclusions, ["target_organization_installation_grants_zero_repositories"]);
});

test("distinguishes a missing organization installation from a wrong identity", async () => {
  const missing = await diagnose({
    installations: [personalInstallation],
    repositoriesById: { 556: [] },
  });
  assert.equal(missing.authenticatedUser.identityMatchesTargetUser, true);
  assert.equal(missing.targetOrganizationInstallation, null);
  assert.deepEqual(missing.conclusions, ["target_organization_installation_not_visible"]);

  const wrongIdentity = await diagnose({
    user: { id: 999, login: "someone-else" },
    installations: [orgInstallation],
    repositoriesById: { 555: [targetRepository] },
  });
  assert.equal(wrongIdentity.authenticatedUser.identityMatchesTargetUser, false);
  assert.ok(wrongIdentity.conclusions.includes("wrong_authenticated_identity"));
});

test("records sanitized HTTP failures instead of reporting them as empty", async () => {
  const report = await diagnose({
    installations: [orgInstallation],
    failures: {
      "/user/installations/555/repositories": { status: 403, message: "Resource not accessible by integration" },
    },
  });
  const target = report.targetOrganizationInstallation;
  assert.equal(target.status, 403);
  assert.equal(target.errorMessage, "Resource not accessible by integration");
  assert.deepEqual(target.pages, [{ page: 1, status: 403, errorMessage: "Resource not accessible by integration" }]);
  assert.deepEqual(report.conclusions, ["target_organization_repositories_request_failed"]);
});

test("flags repository-selection gaps when the target repository is absent", async () => {
  const report = await diagnose({
    installations: [orgInstallation],
    repositoriesById: {
      555: [{ id: 444, full_name: "XuQ-Official-Organization/tools", owner: { login: "XuQ-Official-Organization", type: "Organization" } }],
    },
  });
  assert.equal(report.targetOrganizationInstallation.repositoryCount, 1);
  assert.equal(report.targetOrganizationInstallation.containsTargetRepository, false);
  assert.deepEqual(report.conclusions, ["target_repository_not_selected_in_organization_installation"]);
});
