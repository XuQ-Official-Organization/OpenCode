import type { NormalizedResource, ProviderAdapter, ProviderConnectionContext, ProviderDefinition } from "./contracts";

const API = "https://api.github.com";
const PAGE_SIZE = 50;
const ACCEPT = "application/vnd.github+json";

interface GitHubUser {
  id: number;
  login: string;
  name?: string | null;
  html_url?: string;
  description?: string | null;
  public_repos?: number;
  updated_at?: string;
}
interface GitHubRepository {
  id: number;
  name: string;
  full_name: string;
  description?: string | null;
  html_url?: string;
  private?: boolean;
  archived?: boolean;
  disabled?: boolean;
  default_branch?: string;
  language?: string | null;
  updated_at?: string;
  pushed_at?: string | null;
  visibility?: string;
}

const validOwner = (value: string): boolean => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37})$/.test(value);
const pageFromCursor = (cursor: string | null): number => {
  if (cursor === null) return 1;
  if (!/^\d{1,6}$/.test(cursor)) throw new Error("github_cursor_invalid");
  const page = Number(cursor);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  return page;
};

const githubRequest = async <T>(token: string, path: string, fetcher: typeof fetch): Promise<{ data: T; nextPage: number | null }> => {
  const response = await fetcher(API + path, {
    method: "GET",
    headers: {
      Authorization: "Bearer " + token,
      Accept: ACCEPT,
      "X-GitHub-Api-Version": "2022-11-28"
    },
    signal: AbortSignal.timeout(12_000)
  });
  if (response.status === 401 || response.status === 403) throw new Error("github_authorization_failed");
  if (response.status === 404) throw new Error("github_resource_not_found");
  if (response.status === 429 || response.status >= 500) throw new Error("github_provider_unavailable");
  if (!response.ok) throw new Error("github_request_failed");
  const data = await response.json() as T;
  const link = response.headers.get("Link") ?? "";
  const next = link.match(/<https:\/\/api\.github\.com\/[^>]*[?&]page=(\d+)[^>]*>;\s*rel="next"/);
  return { data, nextPage: next ? Number(next[1]) : null };
};

export function createGitHubAdapter(
  resolveInstallationToken: (context: ProviderConnectionContext) => Promise<string | null>,
  definition: ProviderDefinition,
  fetcher: typeof fetch = fetch
): ProviderAdapter {
  if (definition.key !== "github") throw new Error("GitHub provider definition is invalid.");
  return {
    definition,
    async checkHealth(context) {
      const checkedAt = new Date().toISOString();
      try {
        const token = await resolveInstallationToken(context);
        if (!token) return { status: "needs_reauthorization", checkedAt, messageCode: "credential_unavailable" };
        const { data } = await githubRequest<GitHubUser>(token, "/orgs/" + encodeURIComponent(context.externalAccountId), fetcher);
        if (!data?.id || !data.login) return { status: "degraded", checkedAt, messageCode: "provider_response_invalid" };
        return { status: "connected", checkedAt };
      } catch (error) {
        const code = error instanceof Error ? error.message : "";
        return {
          status: code === "github_authorization_failed" ? "needs_reauthorization" : "degraded",
          checkedAt,
          messageCode: code === "github_authorization_failed" ? code : "provider_verification_failed"
        };
      }
    },
    async discoverResources(context, resourceType, cursor) {
      const token = await resolveInstallationToken(context);
      if (!token) throw new Error("github_credential_unavailable");
      if (!validOwner(context.externalAccountId)) throw new Error("github_connection_invalid");
      const page = pageFromCursor(cursor);
      if (resourceType === "organization") {
        if (page !== 1) return { resources: [], nextCursor: null, complete: true };
        const { data } = await githubRequest<GitHubUser>(
          token,
          "/orgs/" + encodeURIComponent(context.externalAccountId),
          fetcher
        );
        if (!data?.id || !data.login) throw new Error("github_response_invalid");
        const resource: NormalizedResource = {
          providerKey: "github",
          resourceType: "organization",
          externalResourceId: String(data.id),
          displayName: data.name?.slice(0, 160) || data.login,
          description: (data.description ?? "GitHub organization").slice(0, 500),
          canonicalUrl: typeof data.html_url === "string" && data.html_url.startsWith("https://github.com/") ? data.html_url : null,
          environment: "administration",
          status: "healthy",
          capabilities: ["read", "inspect"],
          metadata: {
            login: data.login.slice(0, 80),
            ...(typeof data.public_repos === "number" ? { public_repos: data.public_repos } : {}),
            ...(typeof data.updated_at === "string" ? { updated_at: data.updated_at.slice(0, 40) } : {})
          }
        };
        return { resources: [resource], nextCursor: null, complete: true };
      }
      if (resourceType !== "repository") throw new Error("github_resource_type_unsupported");
      const result = await githubRequest<GitHubRepository[]>(
        token,
        "/orgs/" + encodeURIComponent(context.externalAccountId) + "/repos?per_page=" + PAGE_SIZE + "&page=" + page + "&type=all&sort=updated",
        fetcher
      );
      if (!Array.isArray(result.data)) throw new Error("github_response_invalid");
      const resources: NormalizedResource[] = result.data.slice(0, PAGE_SIZE).flatMap((repo): NormalizedResource[] => {
        if (!Number.isSafeInteger(repo.id) || !repo.id || !repo.name || !repo.full_name) return [];
        const visibility = repo.visibility === "private" || repo.private ? "private" : "public";
        return [{
          providerKey: "github",
          resourceType: "repository",
          externalResourceId: String(repo.id),
          displayName: repo.name.slice(0, 160),
          description: (repo.description ?? "").slice(0, 500),
          canonicalUrl: typeof repo.html_url === "string" && repo.html_url.startsWith("https://github.com/") ? repo.html_url : null,
          environment: "development",
          status: repo.disabled ? "down" : repo.archived ? "attention" : "unknown",
          capabilities: ["read", "inspect"],
          metadata: {
            full_name: repo.full_name.slice(0, 200),
            visibility,
            archived: Boolean(repo.archived),
            ...(typeof repo.default_branch === "string" ? { default_branch: repo.default_branch.slice(0, 100) } : {}),
            ...(typeof repo.language === "string" ? { language: repo.language.slice(0, 80) } : {}),
            ...(typeof repo.updated_at === "string" ? { updated_at: repo.updated_at.slice(0, 40) } : {}),
            ...(typeof repo.pushed_at === "string" ? { pushed_at: repo.pushed_at.slice(0, 40) } : {})
          }
        }];
      });
      const nextCursor = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? String(result.nextPage) : null;
      return { resources, nextCursor, complete: nextCursor === null };
    }
  };
}

export interface GitHubPullRequest {
  id: number;
  number: number;
  title: string;
  state: "open" | "closed";
  draft: boolean;
  htmlUrl: string | null;
  author: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  mergedAt: string | null;
  headBranch: string | null;
  baseBranch: string | null;
}

interface GitHubPullRequestResponse {
  id: number;
  number: number;
  title: string;
  state: string;
  draft?: boolean;
  html_url?: string;
  user?: { login?: string | null } | null;
  created_at?: string;
  updated_at?: string;
  merged_at?: string | null;
  head?: { ref?: string };
  base?: { ref?: string };
}

export async function listGitHubPullRequests(
  token: string,
  owner: string,
  repository: string,
  state: "open" | "closed" | "all",
  page: number,
  fetcher: typeof fetch = fetch
): Promise<{ pullRequests: GitHubPullRequest[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") {
    throw new Error("github_repository_invalid");
  }
  if (!["open", "closed", "all"].includes(state)) throw new Error("github_pull_request_state_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<GitHubPullRequestResponse[]>(
    token,
    "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/pulls?state=" + state + "&per_page=" + PAGE_SIZE + "&page=" + page,
    fetcher
  );
  if (!Array.isArray(result.data)) throw new Error("github_response_invalid");
  const pullRequests = result.data.slice(0, PAGE_SIZE).flatMap((item): GitHubPullRequest[] => {
    if (!Number.isSafeInteger(item.id) || !item.id || !Number.isSafeInteger(item.number) || !item.number || typeof item.title !== "string") return [];
    const htmlUrl = typeof item.html_url === "string" && item.html_url.startsWith("https://github.com/") ? item.html_url : null;
    return [{
      id: item.id,
      number: item.number,
      title: item.title.slice(0, 500),
      state: item.state === "closed" ? "closed" : "open",
      draft: Boolean(item.draft),
      htmlUrl,
      author: typeof item.user?.login === "string" ? item.user.login.slice(0, 80) : null,
      createdAt: typeof item.created_at === "string" ? item.created_at.slice(0, 40) : null,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at.slice(0, 40) : null,
      mergedAt: typeof item.merged_at === "string" ? item.merged_at.slice(0, 40) : null,
      headBranch: typeof item.head?.ref === "string" ? item.head.ref.slice(0, 120) : null,
      baseBranch: typeof item.base?.ref === "string" ? item.base.ref.slice(0, 120) : null
    }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { pullRequests, nextPage };
}

export interface GitHubBranch {
  name: string;
  protected: boolean;
  commitSha: string;
  htmlUrl: string;
}
export interface GitHubCommit {
  sha: string;
  message: string;
  authorName: string | null;
  authorLogin: string | null;
  committedAt: string | null;
  htmlUrl: string | null;
}
export async function listGitHubBranches(
  token: string, owner: string, repository: string, page: number, fetcher: typeof fetch = fetch
): Promise<{ branches: GitHubBranch[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<Array<{ name: string; protected?: boolean; commit?: { sha?: string } }>>(
    token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/branches?per_page=" + PAGE_SIZE + "&page=" + page, fetcher
  );
  if (!Array.isArray(result.data)) throw new Error("github_response_invalid");
  const branches = result.data.slice(0, PAGE_SIZE).flatMap((item): GitHubBranch[] => {
    if (typeof item.name !== "string" || !item.name || typeof item.commit?.sha !== "string" || !/^[a-f0-9]{7,64}$/i.test(item.commit.sha)) return [];
    return [{ name: item.name.slice(0, 200), protected: Boolean(item.protected), commitSha: item.commit.sha, htmlUrl: "https://github.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/tree/" + item.name.split("/").map(encodeURIComponent).join("/") }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { branches, nextPage };
}

export async function listGitHubCommits(
  token: string, owner: string, repository: string, page: number, fetcher: typeof fetch = fetch
): Promise<{ commits: GitHubCommit[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<Array<{
    sha: string; html_url?: string; commit?: { message?: string; author?: { name?: string; date?: string } };
    author?: { login?: string | null } | null;
  }>>(
    token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/commits?per_page=" + PAGE_SIZE + "&page=" + page, fetcher
  );
  if (!Array.isArray(result.data)) throw new Error("github_response_invalid");
  const commits = result.data.slice(0, PAGE_SIZE).flatMap((item): GitHubCommit[] => {
    if (typeof item.sha !== "string" || !/^[a-f0-9]{7,64}$/i.test(item.sha)) return [];
    const htmlUrl = typeof item.html_url === "string" && item.html_url.startsWith("https://github.com/") ? item.html_url : null;
    return [{
      sha: item.sha,
      message: typeof item.commit?.message === "string" ? item.commit.message.slice(0, 1000) : "",
      authorName: typeof item.commit?.author?.name === "string" ? item.commit.author.name.slice(0, 120) : null,
      authorLogin: typeof item.author?.login === "string" ? item.author.login.slice(0, 80) : null,
      committedAt: typeof item.commit?.author?.date === "string" ? item.commit.author.date.slice(0, 40) : null,
      htmlUrl
    }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { commits, nextPage };
}

export interface GitHubWorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  branch: string | null;
  event: string | null;
  actor: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  htmlUrl: string | null;
}
export async function listGitHubWorkflowRuns(
  token: string, owner: string, repository: string, page: number, fetcher: typeof fetch = fetch
): Promise<{ workflowRuns: GitHubWorkflowRun[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<{ workflow_runs?: Array<{
    id: number; name?: string; display_title?: string; status?: string; conclusion?: string | null;
    head_branch?: string | null; event?: string; actor?: { login?: string | null } | null;
    created_at?: string; updated_at?: string; html_url?: string;
  }> }>(
    token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/actions/runs?per_page=" + PAGE_SIZE + "&page=" + page, fetcher
  );
  if (!Array.isArray(result.data?.workflow_runs)) throw new Error("github_response_invalid");
  const workflowRuns = result.data.workflow_runs.slice(0, PAGE_SIZE).flatMap((item): GitHubWorkflowRun[] => {
    if (!Number.isSafeInteger(item.id) || !item.id) return [];
    const htmlUrl = typeof item.html_url === "string" && item.html_url.startsWith("https://github.com/") ? item.html_url : null;
    return [{
      id: item.id,
      name: (item.display_title || item.name || "Workflow run").slice(0, 200),
      status: typeof item.status === "string" ? item.status.slice(0, 40) : "unknown",
      conclusion: typeof item.conclusion === "string" ? item.conclusion.slice(0, 40) : null,
      branch: typeof item.head_branch === "string" ? item.head_branch.slice(0, 160) : null,
      event: typeof item.event === "string" ? item.event.slice(0, 80) : null,
      actor: typeof item.actor?.login === "string" ? item.actor.login.slice(0, 80) : null,
      createdAt: typeof item.created_at === "string" ? item.created_at.slice(0, 40) : null,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at.slice(0, 40) : null,
      htmlUrl
    }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { workflowRuns, nextPage };
}

export interface GitHubWorkflow {
  id: number;
  name: string;
  path: string;
  state: string;
  htmlUrl: string | null;
  badgeUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}
export async function listGitHubWorkflows(
  token: string, owner: string, repository: string, page: number, fetcher: typeof fetch = fetch
): Promise<{ workflows: GitHubWorkflow[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<{ total_count?: number; workflows?: Array<{
    id: number; name?: string; path?: string; state?: string; html_url?: string; badge_url?: string;
    created_at?: string; updated_at?: string;
  }> }>(
    token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/actions/workflows?per_page=" + PAGE_SIZE + "&page=" + page, fetcher
  );
  if (!Array.isArray(result.data?.workflows)) throw new Error("github_response_invalid");
  const workflows = result.data.workflows.slice(0, PAGE_SIZE).flatMap((item): GitHubWorkflow[] => {
    if (!Number.isSafeInteger(item.id) || !item.id || typeof item.name !== "string" || typeof item.path !== "string") return [];
    const htmlUrl = typeof item.html_url === "string" && item.html_url.startsWith("https://github.com/") ? item.html_url : null;
    const badgeUrl = typeof item.badge_url === "string" && item.badge_url.startsWith("https://github.com/") ? item.badge_url : null;
    return [{
      id: item.id, name: item.name.slice(0, 200), path: item.path.slice(0, 240),
      state: typeof item.state === "string" ? item.state.slice(0, 40) : "unknown",
      htmlUrl, badgeUrl,
      createdAt: typeof item.created_at === "string" ? item.created_at.slice(0, 40) : null,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at.slice(0, 40) : null
    }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { workflows, nextPage };
}

export interface GitHubActionsArtifact {
  id: number;
  name: string;
  sizeInBytes: number;
  expired: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  workflowRunId: number | null;
  htmlUrl: string | null;
}
export async function listGitHubActionsArtifacts(
  token: string, owner: string, repository: string, page: number, fetcher: typeof fetch = fetch
): Promise<{ artifacts: GitHubActionsArtifact[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<{ artifacts?: Array<{
    id: number; name?: string; size_in_bytes?: number; expired?: boolean; created_at?: string; expires_at?: string;
    workflow_run?: { id?: number }; archive_download_url?: string;
  }> }>(
    token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/actions/artifacts?per_page=" + PAGE_SIZE + "&page=" + page, fetcher
  );
  if (!Array.isArray(result.data?.artifacts)) throw new Error("github_response_invalid");
  const artifacts = result.data.artifacts.slice(0, PAGE_SIZE).flatMap((item): GitHubActionsArtifact[] => {
    if (!Number.isSafeInteger(item.id) || !item.id || typeof item.name !== "string" || !Number.isSafeInteger(item.size_in_bytes) || item.size_in_bytes! < 0) return [];
    const workflowRunId = Number.isSafeInteger(item.workflow_run?.id) ? item.workflow_run!.id! : null;
    const htmlUrl = workflowRunId ? "https://github.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/actions/runs/" + workflowRunId : null;
    return [{
      id: item.id, name: item.name.slice(0, 200), sizeInBytes: item.size_in_bytes!,
      expired: Boolean(item.expired),
      createdAt: typeof item.created_at === "string" ? item.created_at.slice(0, 40) : null,
      expiresAt: typeof item.expires_at === "string" ? item.expires_at.slice(0, 40) : null,
      workflowRunId, htmlUrl
    }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { artifacts, nextPage };
}

export interface GitHubBranchProtection {
  branch: string;
  protected: boolean;
  requiredApprovingReviewCount: number | null;
  dismissStaleReviews: boolean | null;
  requireCodeOwnerReviews: boolean | null;
  requiredStatusChecks: string[] | null;
  strictStatusChecks: boolean | null;
  enforceAdmins: boolean | null;
  allowForcePushes: boolean | null;
  allowDeletions: boolean | null;
  requiredConversationResolution: boolean | null;
  message: string;
}
export async function getGitHubDefaultBranchProtection(
  token: string, owner: string, repository: string, fetcher: typeof fetch = fetch
): Promise<GitHubBranchProtection> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  const repoResult = await githubRequest<{ default_branch?: string }>(
    token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository), fetcher
  );
  const branch = typeof repoResult.data?.default_branch === "string" ? repoResult.data.default_branch.slice(0, 200) : "";
  if (!branch) throw new Error("github_response_invalid");
  try {
    const result = await githubRequest<{
      required_pull_request_reviews?: { required_approving_review_count?: number; dismiss_stale_reviews?: boolean; require_code_owner_reviews?: boolean };
      required_status_checks?: { contexts?: string[]; strict?: boolean; checks?: Array<{ context?: string }> };
      enforce_admins?: { enabled?: boolean };
      allow_force_pushes?: { enabled?: boolean };
      allow_deletions?: { enabled?: boolean };
      required_conversation_resolution?: { enabled?: boolean };
    }>(
      token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/branches/" + encodeURIComponent(branch) + "/protection", fetcher
    );
    const data = result.data;
    const contexts = Array.isArray(data.required_status_checks?.checks)
      ? data.required_status_checks.checks.flatMap((check) => typeof check.context === "string" ? [check.context.slice(0, 160)] : [])
      : Array.isArray(data.required_status_checks?.contexts)
        ? data.required_status_checks.contexts.filter((item): item is string => typeof item === "string").slice(0, 100).map((item) => item.slice(0, 160))
        : [];
    return {
      branch, protected: true,
      requiredApprovingReviewCount: Number.isSafeInteger(data.required_pull_request_reviews?.required_approving_review_count) ? data.required_pull_request_reviews!.required_approving_review_count! : null,
      dismissStaleReviews: typeof data.required_pull_request_reviews?.dismiss_stale_reviews === "boolean" ? data.required_pull_request_reviews.dismiss_stale_reviews : null,
      requireCodeOwnerReviews: typeof data.required_pull_request_reviews?.require_code_owner_reviews === "boolean" ? data.required_pull_request_reviews.require_code_owner_reviews : null,
      requiredStatusChecks: data.required_status_checks ? contexts : null,
      strictStatusChecks: typeof data.required_status_checks?.strict === "boolean" ? data.required_status_checks.strict : null,
      enforceAdmins: typeof data.enforce_admins?.enabled === "boolean" ? data.enforce_admins.enabled : null,
      allowForcePushes: typeof data.allow_force_pushes?.enabled === "boolean" ? data.allow_force_pushes.enabled : null,
      allowDeletions: typeof data.allow_deletions?.enabled === "boolean" ? data.allow_deletions.enabled : null,
      requiredConversationResolution: typeof data.required_conversation_resolution?.enabled === "boolean" ? data.required_conversation_resolution.enabled : null,
      message: "Protection settings are read-only. No repository settings were changed."
    };
  } catch (error) {
    if (error instanceof Error && error.message === "github_resource_not_found") {
      return {
        branch, protected: false, requiredApprovingReviewCount: null, dismissStaleReviews: null,
        requireCodeOwnerReviews: null, requiredStatusChecks: null, strictStatusChecks: null,
        enforceAdmins: null, allowForcePushes: null, allowDeletions: null,
        requiredConversationResolution: null,
        message: "No branch protection configuration was found for the default branch."
      };
    }
    throw error;
  }
}

export interface GitHubDependabotAlert {
  number: number;
  state: string;
  severity: string | null;
  advisoryId: string | null;
  summary: string;
  packageName: string | null;
  ecosystem: string | null;
  manifestPath: string | null;
  vulnerableVersionRange: string | null;
  firstPatchedVersion: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  htmlUrl: string | null;
}
export async function listGitHubDependabotAlerts(
  token: string, owner: string, repository: string, page: number, fetcher: typeof fetch = fetch
): Promise<{ alerts: GitHubDependabotAlert[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<Array<{
    number: number; state?: string; html_url?: string; created_at?: string; updated_at?: string;
    dependency?: { package?: { name?: string; ecosystem?: string }; manifest_path?: string };
    security_advisory?: { ghsa_id?: string; summary?: string; severity?: string };
    security_vulnerability?: { vulnerable_version_range?: string; first_patched_version?: { identifier?: string } | null };
  }>>(
    token, "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/dependabot/alerts?per_page=" + PAGE_SIZE + "&page=" + page + "&state=open", fetcher
  );
  if (!Array.isArray(result.data)) throw new Error("github_response_invalid");
  const alerts = result.data.slice(0, PAGE_SIZE).flatMap((item): GitHubDependabotAlert[] => {
    if (!Number.isSafeInteger(item.number) || !item.number) return [];
    const htmlUrl = typeof item.html_url === "string" && item.html_url.startsWith("https://github.com/") ? item.html_url : null;
    return [{
      number: item.number,
      state: typeof item.state === "string" ? item.state.slice(0, 40) : "open",
      severity: typeof item.security_advisory?.severity === "string" ? item.security_advisory.severity.slice(0, 30) : null,
      advisoryId: typeof item.security_advisory?.ghsa_id === "string" ? item.security_advisory.ghsa_id.slice(0, 40) : null,
      summary: typeof item.security_advisory?.summary === "string" ? item.security_advisory.summary.slice(0, 500) : "Security advisory details unavailable.",
      packageName: typeof item.dependency?.package?.name === "string" ? item.dependency.package.name.slice(0, 160) : null,
      ecosystem: typeof item.dependency?.package?.ecosystem === "string" ? item.dependency.package.ecosystem.slice(0, 80) : null,
      manifestPath: typeof item.dependency?.manifest_path === "string" ? item.dependency.manifest_path.slice(0, 240) : null,
      vulnerableVersionRange: typeof item.security_vulnerability?.vulnerable_version_range === "string" ? item.security_vulnerability.vulnerable_version_range.slice(0, 160) : null,
      firstPatchedVersion: typeof item.security_vulnerability?.first_patched_version?.identifier === "string" ? item.security_vulnerability.first_patched_version.identifier.slice(0, 80) : null,
      createdAt: typeof item.created_at === "string" ? item.created_at.slice(0, 40) : null,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at.slice(0, 40) : null,
      htmlUrl
    }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { alerts, nextPage };
}


export interface GitHubCodeScanningAlert {
  number: number;
  state: string;
  severity: string | null;
  ruleId: string | null;
  ruleName: string | null;
  ruleDescription: string | null;
  toolName: string | null;
  toolVersion: string | null;
  path: string | null;
  startLine: number | null;
  endLine: number | null;
  ref: string | null;
  commitSha: string | null;
  message: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  htmlUrl: string | null;
}

export async function listGitHubCodeScanningAlerts(
  token: string, owner: string, repository: string, page: number, fetcher: typeof fetch = fetch
): Promise<{ alerts: GitHubCodeScanningAlert[]; nextPage: number | null }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") throw new Error("github_repository_invalid");
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error("github_cursor_invalid");
  const result = await githubRequest<Array<{
    number: number; state?: string; html_url?: string; created_at?: string; updated_at?: string;
    rule?: { id?: string; name?: string; description?: string; severity?: string };
    tool?: { name?: string; version?: string };
    most_recent_instance?: {
      ref?: string; commit_sha?: string; message?: { text?: string };
      location?: { path?: string; start_line?: number; end_line?: number };
    };
  }>>(
    token,
    "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) + "/code-scanning/alerts?per_page=" + PAGE_SIZE + "&page=" + page + "&state=open",
    fetcher
  );
  if (!Array.isArray(result.data)) throw new Error("github_response_invalid");
  const alerts = result.data.slice(0, PAGE_SIZE).flatMap((item): GitHubCodeScanningAlert[] => {
    if (!Number.isSafeInteger(item.number) || !item.number) return [];
    const instance = item.most_recent_instance;
    const htmlUrl = typeof item.html_url === "string" && item.html_url.startsWith("https://github.com/") ? item.html_url : null;
    const startLine = typeof instance?.location?.start_line === "number" && Number.isSafeInteger(instance.location.start_line) ? instance.location.start_line : null;
    const endLine = typeof instance?.location?.end_line === "number" && Number.isSafeInteger(instance.location.end_line) ? instance.location.end_line : null;
    return [{
      number: item.number,
      state: typeof item.state === "string" ? item.state.slice(0, 40) : "open",
      severity: typeof item.rule?.severity === "string" ? item.rule.severity.slice(0, 30) : null,
      ruleId: typeof item.rule?.id === "string" ? item.rule.id.slice(0, 160) : null,
      ruleName: typeof item.rule?.name === "string" ? item.rule.name.slice(0, 160) : null,
      ruleDescription: typeof item.rule?.description === "string" ? item.rule.description.slice(0, 500) : null,
      toolName: typeof item.tool?.name === "string" ? item.tool.name.slice(0, 80) : null,
      toolVersion: typeof item.tool?.version === "string" ? item.tool.version.slice(0, 60) : null,
      path: typeof instance?.location?.path === "string" ? instance.location.path.slice(0, 500) : null,
      startLine,
      endLine,
      ref: typeof instance?.ref === "string" ? instance.ref.slice(0, 240) : null,
      commitSha: typeof instance?.commit_sha === "string" ? instance.commit_sha.slice(0, 64) : null,
      message: typeof instance?.message?.text === "string" ? instance.message.text.slice(0, 500) : null,
      createdAt: typeof item.created_at === "string" ? item.created_at.slice(0, 40) : null,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at.slice(0, 40) : null,
      htmlUrl
    }];
  });
  const nextPage = result.nextPage && result.nextPage > page && result.nextPage <= 10000 ? result.nextPage : null;
  return { alerts, nextPage };
}


export interface GitHubCodeOwnerRule {
  pattern: string;
  owners: string[];
  line: number;
}

export function parseGitHubCodeOwners(content: string): GitHubCodeOwnerRule[] {
  if (typeof content !== "string" || content.length > 100_000) throw new Error("github_codeowners_content_invalid");
  const rules: GitHubCodeOwnerRule[] = [];
  const ownerPattern = /^@[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?$/;
  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.length > 512) continue;
    const tokens = line.split(/\s+/);
    const pattern = tokens.shift() ?? "";
    const owners = [...new Set(tokens.filter((value) => ownerPattern.test(value)))].slice(0, 20);
    if (!pattern || pattern.startsWith("#") || !owners.length) continue;
    rules.push({ pattern: pattern.slice(0, 240), owners, line: index + 1 });
    if (rules.length >= 200) break;
  }
  return rules;
}

export async function getGitHubCodeOwners(
  token: string,
  owner: string,
  repository: string,
  fetcher: typeof fetch = fetch
): Promise<{ defaultBranch: string; path: string | null; rules: GitHubCodeOwnerRule[]; message: string }> {
  if (!token) throw new Error("github_credential_unavailable");
  if (!validOwner(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository === "." || repository === "..") {
    throw new Error("github_repository_invalid");
  }
  const repoResult = await githubRequest<{ default_branch?: string }>(
    token,
    "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository),
    fetcher
  );
  const defaultBranch = typeof repoResult.data?.default_branch === "string" ? repoResult.data.default_branch.slice(0, 200) : "";
  if (!defaultBranch) throw new Error("github_response_invalid");
  const candidates = [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"];
  for (const candidate of candidates) {
    try {
      const encodedPath = candidate.split("/").map(encodeURIComponent).join("/");
      const result = await githubRequest<{
        type?: string; encoding?: string; size?: number; content?: string; path?: string;
      }>(
        token,
        "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository) +
          "/contents/" + encodedPath + "?ref=" + encodeURIComponent(defaultBranch),
        fetcher
      );
      const file = result.data;
      if (file.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string") {
        throw new Error("github_codeowners_content_invalid");
      }
      if (Number.isSafeInteger(file.size) && file.size! > 100_000) throw new Error("github_codeowners_too_large");
      const encoded = file.content.replace(/\s/g, "");
      if (encoded.length > 140_000 || encoded.length % 4 !== 0) throw new Error("github_codeowners_content_invalid");
      const binary = atob(encoded);
      if (binary.length > 100_000) throw new Error("github_codeowners_too_large");
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return {
        defaultBranch,
        path: candidate,
        rules: parseGitHubCodeOwners(decoded),
        message: "CODEOWNERS loaded from the repository default branch using read-only GitHub contents access."
      };
    } catch (error) {
      if (error instanceof Error && error.message === "github_resource_not_found") continue;
      throw error;
    }
  }
  return {
    defaultBranch,
    path: null,
    rules: [],
    message: "No CODEOWNERS file was found in .github/CODEOWNERS, CODEOWNERS, or docs/CODEOWNERS on the default branch."
  };
}
