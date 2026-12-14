const API_BASE = "https://api.github.com";
const API_VERSION = "2022-11-28";
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_COMMENT_LENGTH = 5000;

export class GitHubApiError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = "GitHubApiError";
    this.code = code;
    this.retryAfterSeconds = details.retryAfterSeconds;
    this.httpStatus = details.httpStatus;
  }
}

function validateRepository(repository) {
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new GitHubApiError("invalid_repository");
  }
}

function validatePage(page) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 100) {
    throw new GitHubApiError("invalid_page");
  }
}

async function readJsonBounded(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new GitHubApiError("github_empty_response");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new GitHubApiError("github_response_too_large");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new GitHubApiError("github_invalid_json");
  }
}

export class GitHubApiClient {
  constructor({ tokenProvider, allowedRepositories, fetchImpl = fetch }) {
    if (typeof tokenProvider !== "function") throw new GitHubApiError("github_token_provider_required");
    if (!Array.isArray(allowedRepositories) || allowedRepositories.length === 0) {
      throw new GitHubApiError("github_repository_allowlist_required");
    }
    for (const repository of allowedRepositories) validateRepository(repository);
    this.tokenProvider = tokenProvider;
    this.allowedRepositories = new Set(allowedRepositories);
    this.fetchImpl = fetchImpl;
  }

  #assertAllowed(repository) {
    validateRepository(repository);
    if (!this.allowedRepositories.has(repository)) {
      throw new GitHubApiError("repository_not_allowlisted");
    }
  }

  async #request(repository, resourcePath, { method = "GET", body } = {}) {
    this.#assertAllowed(repository);
    const token = await this.tokenProvider();
    if (typeof token !== "string" || !token) throw new GitHubApiError("github_authentication_required");

    let response;
    try {
      response = await this.fetchImpl(new URL(resourcePath, API_BASE), {
        method,
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + token,
          "x-github-api-version": API_VERSION,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new GitHubApiError("github_api_unreachable");
    }

    if (response.status === 401) throw new GitHubApiError("github_authentication_required", { httpStatus: 401 });
    if (response.status === 403 || response.status === 429) {
      const retryHeader = Number(response.headers.get("retry-after"));
      const reset = Number(response.headers.get("x-ratelimit-reset"));
      const retryAfterSeconds = Number.isFinite(retryHeader) && retryHeader > 0
        ? retryHeader
        : Number.isFinite(reset) && reset > 0
          ? Math.max(1, reset - Math.floor(Date.now() / 1000))
          : undefined;
      throw new GitHubApiError("github_rate_limited_or_forbidden", { httpStatus: response.status, retryAfterSeconds });
    }
    if (response.status === 404) throw new GitHubApiError("github_resource_not_found", { httpStatus: 404 });
    if (response.status === 422) throw new GitHubApiError("github_validation_failed", { httpStatus: 422 });
    if (!response.ok) throw new GitHubApiError("github_api_request_failed", { httpStatus: response.status });
    return readJsonBounded(response);
  }

  async getRepositoryInfo() {
    const repository = this.allowedRepositories.values().next().value;
    const result = await this.#request(repository, "/repos/" + repository);
    if (!result || !Number.isSafeInteger(result.id) || typeof result.full_name !== "string") {
      throw new GitHubApiError("github_repository_info_invalid");
    }
    return { id: result.id, fullName: result.full_name, private: result.private === true };
  }

  async getAuthenticatedUser() {
    const repository = this.allowedRepositories.values().next().value;
    const result = await this.#request(repository, "/user");
    if (!result || !Number.isSafeInteger(result.id) || typeof result.login !== "string") {
      throw new GitHubApiError("github_authenticated_user_invalid");
    }
    return { id: result.id, login: result.login };
  }

  async getLabel(repository, label) {
    this.#assertAllowed(repository);
    if (typeof label !== "string" || !/^[A-Za-z0-9_.-]{1,50}$/.test(label)) {
      throw new GitHubApiError("invalid_label_name");
    }
    const path = `/repos/${repository}/labels/${encodeURIComponent(label)}`;
    const result = await this.#request(repository, path);
    if (!result || result.name !== label) throw new GitHubApiError("github_label_not_found");
    return { name: result.name };
  }

  async createLabel(repository, label) {
    this.#assertAllowed(repository);
    if (typeof label !== "string" || !/^[A-Za-z0-9_.-]{1,50}$/.test(label)) {
      throw new GitHubApiError("invalid_label_name");
    }
    const path = `/repos/${repository}/labels`;
    const result = await this.#request(repository, path, {
      method: "POST",
      body: {
        name: label,
        color: "1D76DB",
        description: "Encrypted AûXQént bridge task inbox; task content must remain encrypted.",
      },
    });
    if (!result || result.name !== label) throw new GitHubApiError("github_invalid_label_response");
    return { name: result.name };
  }

  async listTaskIssues(repository, page = 1) {
    this.#assertAllowed(repository);
    validatePage(page);
    const path = `/repos/${repository}/issues?state=open&labels=auxqent-task&per_page=100&page=${page}`;
    const result = await this.#request(repository, path);
    if (!Array.isArray(result)) throw new GitHubApiError("github_invalid_issue_list");
    return result.filter((issue) => issue && !issue.pull_request && Number.isSafeInteger(issue.number));
  }

  async listIssueComments(repository, issueNumber, page = 1) {
    this.#assertAllowed(repository);
    if (!Number.isSafeInteger(issueNumber) || issueNumber < 1) throw new GitHubApiError("invalid_issue_number");
    validatePage(page);
    const path = `/repos/${repository}/issues/${issueNumber}/comments?per_page=100&page=${page}`;
    const result = await this.#request(repository, path);
    if (!Array.isArray(result)) throw new GitHubApiError("github_invalid_comment_list");
    return result;
  }

  async createIssue(repository, title, body) {
    this.#assertAllowed(repository);
    if (typeof title !== "string" || title.length < 1 || title.length > 200 ||
        typeof body !== "string" || body.length < 1 || body.length > 10_000) {
      throw new GitHubApiError("invalid_issue_content");
    }
    const path = `/repos/${repository}/issues`;
    const result = await this.#request(repository, path, {
      method: "POST",
      body: { title, body },
    });
    if (!result || !Number.isSafeInteger(result.number) || typeof result.html_url !== "string") {
      throw new GitHubApiError("github_invalid_issue_response");
    }
    return { number: result.number, url: result.html_url };
  }

  async createIssueComment(repository, issueNumber, body) {
    this.#assertAllowed(repository);
    if (!Number.isSafeInteger(issueNumber) || issueNumber < 1) throw new GitHubApiError("invalid_issue_number");
    if (typeof body !== "string" || body.length < 1 || body.length > MAX_COMMENT_LENGTH) {
      throw new GitHubApiError("invalid_comment_body");
    }
    const path = `/repos/${repository}/issues/${issueNumber}/comments`;
    const result = await this.#request(repository, path, { method: "POST", body: { body } });
    if (!result || !Number.isSafeInteger(result.id)) throw new GitHubApiError("github_invalid_comment_response");
    return { id: result.id, createdAt: result.created_at || null };
  }
}
