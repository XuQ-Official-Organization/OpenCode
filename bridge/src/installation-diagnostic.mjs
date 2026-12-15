/**
 * Read-only diagnosis of GitHub App installation visibility through the
 * ALREADY-SAVED Bridge authorization.
 *
 * This module deliberately bypasses GitHubAuthManager.getAccessToken():
 * credentials are loaded with EncryptedCredentialStore.load() only, so no
 * token refresh is written back, nothing is persisted, and no Device Flow
 * endpoint is ever called. The access token is used in-memory for the API
 * calls and is never included in the returned report.
 *
 * The report answers, with HTTP statuses and sanitized GitHub error
 * messages only: who the saved authorization authenticates as, which app
 * installations it can see, what each installation grants, and whether the
 * intended organization installation / repository are visible to it.
 */

export const INSTALLATION_DIAGNOSTIC_TARGET = {
  userId: 342948820,
  userLogin: "elianssotero",
  organizationId: 354809144,
  organizationLogin: "XuQ-Official-Organization",
  repositoryId: 1496304845,
  repositoryFullName: "XuQ-Official-Organization/OpenCode",
  appId: 6218615,
};

const API_BASE = "https://api.github.com";
const MAX_PAGES = 10;
const PAGE_SIZE = 100;

async function requestJson(fetchImpl, accessToken, path) {
  let response;
  try {
    response = await fetchImpl(new URL(path, API_BASE), {
      method: "GET",
      headers: {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + accessToken,
        "x-github-api-version": "2022-11-28",
      },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { status: 0, body: null, errorMessage: "github_api_unreachable" };
  }
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  // Sanitized error detail: GitHub's human-readable `message` field only.
  // Response headers, sibling fields, and the token itself never surface.
  const errorMessage = response.ok
    ? null
    : (typeof body?.message === "string" ? body.message.slice(0, 200) : null);
  return { status: response.status, body: response.ok ? body : null, errorMessage };
}

function paginate(result, items) {
  // Returns false when the page was not a well-formed 200 list response.
  return result.status === 200 && Array.isArray(items);
}

export async function diagnoseGitHubInstallations({
  accessToken,
  accessTokenExpiresAt = 0,
  refreshTokenExpiresAt = 0,
  fetchImpl = fetch,
  nowImpl = () => Date.now(),
  target = INSTALLATION_DIAGNOSTIC_TARGET,
}) {
  const now = nowImpl();
  const conclusions = [];

  // --- 1. Authenticated identity (GET /user) ---
  const userResult = await requestJson(fetchImpl, accessToken, "/user");
  const authenticatedUser = { status: userResult.status };
  if (userResult.body && Number.isSafeInteger(userResult.body.id)) {
    authenticatedUser.id = userResult.body.id;
    authenticatedUser.login = typeof userResult.body.login === "string" ? userResult.body.login : null;
  }
  if (userResult.errorMessage) authenticatedUser.errorMessage = userResult.errorMessage;
  const identityMatchesTargetUser =
    authenticatedUser.id === target.userId && authenticatedUser.login === target.userLogin;
  if (userResult.status !== 200) conclusions.push("authenticated_user_request_failed");
  else if (!identityMatchesTargetUser) conclusions.push("wrong_authenticated_identity");

  // --- 2. Visible installations (GET /user/installations, paginated) ---
  const installationPages = [];
  const installationEntries = [];
  let installationsErrorMessage = null;
  let installationsPaginationTruncated = false;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await requestJson(
      fetchImpl, accessToken,
      `/user/installations?per_page=${PAGE_SIZE}&page=${page}`,
    );
    const items = result.body?.installations;
    const ok = paginate(result, items);
    installationPages.push({
      page,
      status: result.status,
      ...(ok ? { count: items.length } : {}),
      ...(result.errorMessage ? { errorMessage: result.errorMessage } : {}),
    });
    if (!ok) {
      installationsErrorMessage = result.errorMessage;
      break;
    }
    for (const item of items) {
      const entry = {
        id: item?.id ?? null,
        appId: item?.app_id ?? null,
        accountId: item?.account?.id ?? null,
        accountLogin: item?.account?.login ?? null,
        accountType: item?.account?.type ?? null,
        repositorySelection: item?.repository_selection ?? null,
        isTargetApp: item?.app_id === target.appId,
        isTargetOrganization:
          item?.account?.id === target.organizationId ||
          (typeof item?.account?.login === "string" &&
            item.account.login.toLowerCase() === target.organizationLogin.toLowerCase()),
      };
      installationEntries.push(entry);
    }
    if (items.length < PAGE_SIZE) break;
    if (page === MAX_PAGES) installationsPaginationTruncated = true;
  }
  const installationsStatus = installationPages[0]?.status ?? 0;
  if (installationsStatus !== 200) conclusions.push("installations_request_failed");
  else if (!installationEntries.some((entry) => entry.isTargetApp)) {
    conclusions.push("no_installation_for_target_app_visible");
  }

  // --- 3. Repositories per visible installation (paginated) ---
  const perInstallation = [];
  for (const entry of installationEntries) {
    const summary = {
      installationId: entry.id,
      accountLogin: entry.accountLogin,
      accountType: entry.accountType,
      repositorySelection: entry.repositorySelection,
      isTargetApp: entry.isTargetApp,
      isTargetOrganization: entry.isTargetOrganization,
      pages: [],
      repositoryCount: 0,
      containsTargetRepository: false,
    };
    if (!Number.isSafeInteger(entry.id) || entry.id <= 0) {
      summary.status = 0;
      summary.errorMessage = "invalid_installation_id";
      perInstallation.push(summary);
      continue;
    }
    const repositories = [];
    let failed = false;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await requestJson(
        fetchImpl, accessToken,
        `/user/installations/${entry.id}/repositories?per_page=${PAGE_SIZE}&page=${page}`,
      );
      const items = result.body?.repositories;
      const ok = paginate(result, items);
      summary.pages.push({
        page,
        status: result.status,
        ...(Number.isSafeInteger(result.body?.total_count) ? { reportedTotalCount: result.body.total_count } : {}),
        ...(ok ? { count: items.length } : {}),
        ...(result.errorMessage ? { errorMessage: result.errorMessage } : {}),
      });
      if (!ok) {
        failed = true;
        break;
      }
      for (const item of items) {
        if (item && Number.isSafeInteger(item.id) && typeof item.full_name === "string") {
          repositories.push({ id: item.id, fullName: item.full_name });
        }
      }
      if (items.length < PAGE_SIZE) break;
      if (page === MAX_PAGES) summary.paginationTruncated = true;
    }
    summary.status = summary.pages[0]?.status ?? 0;
    summary.repositoryCount = repositories.length;
    summary.containsTargetRepository = repositories.some((repo) => repo.id === target.repositoryId);
    if (failed) summary.errorMessage = summary.pages.at(-1)?.errorMessage ?? "request_failed";
    // Full names are listed only for the intended organization installation;
    // other installations are summarized by count to keep output bounded.
    if (entry.isTargetOrganization) summary.repositories = repositories;
    perInstallation.push(summary);
  }

  const targetOrganization = perInstallation.find((summary) => summary.isTargetOrganization) || null;
  if (installationsStatus === 200) {
    if (!targetOrganization) {
      conclusions.push("target_organization_installation_not_visible");
    } else if (targetOrganization.status !== 200) {
      conclusions.push("target_organization_repositories_request_failed");
    } else if (targetOrganization.repositoryCount === 0) {
      conclusions.push("target_organization_installation_grants_zero_repositories");
    } else if (!targetOrganization.containsTargetRepository) {
      conclusions.push("target_repository_not_selected_in_organization_installation");
    } else if (identityMatchesTargetUser) {
      conclusions.push("target_repository_discoverable");
    }
  }

  return {
    target: { ...target },
    savedAccessTokenExpired: Number.isSafeInteger(accessTokenExpiresAt) ? accessTokenExpiresAt <= now : null,
    savedRefreshTokenExpired: Number.isSafeInteger(refreshTokenExpiresAt) ? refreshTokenExpiresAt <= now : null,
    authenticatedUser: { ...authenticatedUser, identityMatchesTargetUser },
    installations: {
      status: installationsStatus,
      pages: installationPages,
      paginationTruncated: installationsPaginationTruncated,
      ...(installationsErrorMessage ? { errorMessage: installationsErrorMessage } : {}),
      entries: installationEntries,
    },
    perInstallation,
    targetOrganizationInstallation: targetOrganization,
    conclusions,
  };
}
