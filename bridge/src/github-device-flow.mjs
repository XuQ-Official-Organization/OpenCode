const GITHUB_DEVICE_CODE_URL = "https://github.com/login/device/code";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

export class GitHubDeviceAuthError extends Error {
  constructor(code) {
    super(code);
    this.name = "GitHubDeviceAuthError";
    this.code = code;
  }
}

async function readOAuthJson(response) {
  let body;
  try {
    body = await response.json();
  } catch {
    throw new GitHubDeviceAuthError("invalid_github_auth_response");
  }
  if (!response.ok) throw new GitHubDeviceAuthError("github_auth_request_failed");
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new GitHubDeviceAuthError("invalid_github_auth_response");
  }
  return body;
}

function requireClientId(clientId) {
  if (typeof clientId !== "string" || !/^[A-Za-z0-9_.-]{10,120}$/.test(clientId)) {
    throw new GitHubDeviceAuthError("github_app_client_id_missing_or_invalid");
  }
}

function requireBearerTokenResponse(body) {
  if (typeof body.access_token !== "string" || !body.access_token ||
      typeof body.refresh_token !== "string" || !body.refresh_token ||
      body.token_type !== "bearer" ||
      !Number.isSafeInteger(body.expires_in) || body.expires_in < 1 ||
      !Number.isSafeInteger(body.refresh_token_expires_in) || body.refresh_token_expires_in < 1) {
    throw new GitHubDeviceAuthError("github_expiring_tokens_required");
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    tokenType: "bearer",
    accessTokenExpiresIn: body.expires_in,
    refreshTokenExpiresIn: body.refresh_token_expires_in,
  };
}

export async function startGitHubDeviceFlow({
  clientId,
  repositoryId,
  fetchImpl = fetch,
}) {
  requireClientId(clientId);
  if (repositoryId !== undefined && !/^\d+$/.test(String(repositoryId))) {
    throw new GitHubDeviceAuthError("invalid_repository_id");
  }

  const url = new URL(GITHUB_DEVICE_CODE_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("scope", "offline_access");
  if (repositoryId !== undefined) url.searchParams.set("repository_id", String(repositoryId));

  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GitHubDeviceAuthError("github_device_authorization_unreachable");
  }
  const body = await readOAuthJson(response);
  if (typeof body.device_code !== "string" || !body.device_code ||
      typeof body.user_code !== "string" || !body.user_code ||
      body.verification_uri !== "https://github.com/login/device" ||
      !Number.isSafeInteger(body.expires_in) || body.expires_in < 1 ||
      !Number.isSafeInteger(body.interval) || body.interval < 1) {
    throw new GitHubDeviceAuthError("invalid_github_device_response");
  }

  return {
    deviceCode: body.device_code,
    userCode: body.user_code,
    verificationUri: body.verification_uri,
    expiresIn: body.expires_in,
    interval: body.interval,
  };
}

export async function pollGitHubDeviceFlow({
  clientId,
  deviceCode,
  interval,
  expiresIn,
  repositoryId,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  nowImpl = () => Date.now(),
  signal,
}) {
  requireClientId(clientId);
  if (typeof deviceCode !== "string" || !deviceCode ||
      !Number.isSafeInteger(interval) || interval < 1 ||
      !Number.isSafeInteger(expiresIn) || expiresIn < 1) {
    throw new GitHubDeviceAuthError("invalid_device_flow_state");
  }
  if (repositoryId !== undefined && !/^\d+$/.test(String(repositoryId))) {
    throw new GitHubDeviceAuthError("invalid_repository_id");
  }

  const deadline = nowImpl() + expiresIn * 1000;
  let pollInterval = interval;

  while (nowImpl() < deadline) {
    await sleepImpl(pollInterval * 1000, signal);
    if (signal?.aborted) throw new GitHubDeviceAuthError("device_authorization_cancelled");
    if (nowImpl() >= deadline) break;

    const url = new URL(GITHUB_TOKEN_URL);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("device_code", deviceCode);
    url.searchParams.set("grant_type", DEVICE_GRANT);
    if (repositoryId !== undefined) url.searchParams.set("repository_id", String(repositoryId));

    let response;
    try {
      const timeout = AbortSignal.timeout(10_000);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      response = await fetchImpl(url, {
        method: "POST",
        headers: { accept: "application/json" },
        redirect: "error",
        signal: requestSignal,
      });
    } catch {
      throw new GitHubDeviceAuthError("github_token_poll_failed");
    }

    const body = await readOAuthJson(response);
    if (body.error === "authorization_pending") continue;
    if (body.error === "slow_down") {
      pollInterval += 5;
      continue;
    }
    if (body.error === "access_denied") throw new GitHubDeviceAuthError("github_authorization_denied");
    if (body.error === "expired_token") throw new GitHubDeviceAuthError("github_device_code_expired");
    if (body.error) throw new GitHubDeviceAuthError("github_device_flow_error");
    return requireBearerTokenResponse(body);
  }

  throw new GitHubDeviceAuthError("github_device_code_expired");
}

export async function refreshGitHubUserToken({
  clientId,
  refreshToken,
  fetchImpl = fetch,
}) {
  requireClientId(clientId);
  if (typeof refreshToken !== "string" || !refreshToken) {
    throw new GitHubDeviceAuthError("github_refresh_token_missing");
  }

  const url = new URL(GITHUB_TOKEN_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("grant_type", "refresh_token");
  url.searchParams.set("refresh_token", refreshToken);

  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GitHubDeviceAuthError("github_token_refresh_failed");
  }
  const body = await readOAuthJson(response);
  if (body.error) throw new GitHubDeviceAuthError("github_refresh_rejected");
  return requireBearerTokenResponse(body);
}
