const GITHUB_DEVICE_CODE_URL = "https://github.com/login/device/code";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

export class GitHubDeviceAuthError extends Error {
  constructor(code, { githubError = null, httpStatus = null } = {}) {
    super(code);
    this.name = "GitHubDeviceAuthError";
    this.code = code;
    // Diagnostics only: a validated OAuth error *name* and the HTTP status.
    // Never tokens, device/user codes, or free-form server text.
    if (githubError) this.githubError = githubError;
    if (Number.isSafeInteger(httpStatus)) this.httpStatus = httpStatus;
  }
}

// GitHub device-flow error names are a closed vocabulary of lowercase tokens.
// Anything else is treated as opaque so server-controlled text can never be
// reflected into logs or terminal output.
function sanitizeGitHubError(value) {
  return typeof value === "string" && /^[a-z0-9_]{1,64}$/.test(value) ? value : null;
}

// Fetch rejection reasons that are safe to name: standard error type names
// only. The error message/cause chain is never used (it can embed the URL).
const POLL_FAILURE_CAUSES = new Set(["TimeoutError", "AbortError", "TypeError"]);

function sanitizePollFailureCause(error) {
  return POLL_FAILURE_CAUSES.has(error?.name) ? error.name : null;
}

function deviceFlowErrorCode(githubError) {
  switch (githubError) {
    case "access_denied": return "github_authorization_denied";
    case "expired_token": return "github_device_code_expired";
    case "incorrect_client_credentials": return "github_client_id_rejected";
    case "incorrect_device_code": return "github_device_code_invalid";
    case "bad_verification_code": return "github_bad_verification_code";
    case "unsupported_grant_type": return "github_unsupported_grant_type";
    case "device_flow_disabled": return "github_device_flow_disabled";
    case "unverified_user_email": return "github_unverified_user_email";
    default: return null;
  }
}

async function readOAuthJson(response) {
  let body;
  try {
    body = await response.json();
  } catch {
    throw new GitHubDeviceAuthError("invalid_github_auth_response", { httpStatus: response.status });
  }
  if (!response.ok) {
    throw new GitHubDeviceAuthError("github_auth_request_failed", {
      githubError: sanitizeGitHubError(body?.error),
      httpStatus: response.status,
    });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new GitHubDeviceAuthError("invalid_github_auth_response", { httpStatus: response.status });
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
  fetchImpl = fetch,
}) {
  requireClientId(clientId);

  // Per current GitHub App documentation the device-code request takes only
  // client_id (and optional scope=offline_access for expiring tokens).
  // repository_id is NOT a documented parameter here and must not be sent;
  // repository access is established afterwards from the app's actual
  // installations, never by scoping the device authorization.
  const url = new URL(GITHUB_DEVICE_CODE_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("scope", "offline_access");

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
  const deadline = nowImpl() + expiresIn * 1000;
  let pollInterval = interval;
  let lastPollFailureCause = null;
  let lastPollFailed = false;

  while (nowImpl() < deadline) {
    await sleepImpl(pollInterval * 1000, signal);
    if (signal?.aborted) throw new GitHubDeviceAuthError("device_authorization_cancelled");
    if (nowImpl() >= deadline) break;

    // Deliberately no repository_id: although the GitHub App reference lists
    // it as optional at exchange time, scoping the user token to one
    // repository breaks multi-repository installations (live failure:
    // installation_missing_access). The bridge instead discovers the
    // repositories granted by the app's installations and enforces that
    // inventory strictly on every task.
    const url = new URL(GITHUB_TOKEN_URL);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("device_code", deviceCode);
    url.searchParams.set("grant_type", DEVICE_GRANT);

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
    } catch (error) {
      // A rejected fetch means no GitHub response was received at all (DNS,
      // TLS, timeout, or the OS suspending this process while the user was
      // in the browser). That is transient for a 15-minute device code:
      // keep polling until the deadline instead of killing enrollment on
      // the first network blip. Only the allowlisted error *name* is kept;
      // messages/causes may embed the request URL (with the device code).
      if (signal?.aborted) throw new GitHubDeviceAuthError("device_authorization_cancelled");
      lastPollFailed = true;
      lastPollFailureCause = sanitizePollFailureCause(error);
      continue;
    }
    lastPollFailed = false;
    lastPollFailureCause = null;

    // GitHub returns device-flow errors in the JSON body (usually HTTP 200),
    // so dispatch on the error name regardless of status. Mapping only
    // authorization_pending/slow_down/access_denied/expired_token and masking
    // everything else as one opaque code hid the real post-authorization
    // failure (e.g. unverified_user_email) from the user.
    let body;
    try {
      body = await response.json();
    } catch {
      throw new GitHubDeviceAuthError("invalid_github_auth_response", { httpStatus: response.status });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new GitHubDeviceAuthError("invalid_github_auth_response", { httpStatus: response.status });
    }
    const githubError = sanitizeGitHubError(body.error);
    if (body.error === "authorization_pending") continue;
    if (body.error === "slow_down") {
      // GitHub includes the new interval; fall back to +5s per RFC 8628.
      pollInterval = Number.isSafeInteger(body.interval) && body.interval > pollInterval
        ? body.interval
        : pollInterval + 5;
      continue;
    }
    const knownCode = githubError ? deviceFlowErrorCode(githubError) : null;
    if (knownCode) {
      throw new GitHubDeviceAuthError(knownCode, { githubError, httpStatus: response.status });
    }
    if (body.error) {
      // Unknown error: surface only the allowlisted error name (if any) so the
      // exact GitHub failure is diagnosable, never error_description or other
      // server text.
      throw new GitHubDeviceAuthError(
        githubError ? `github_device_flow_error:${githubError}` : "github_device_flow_error",
        { githubError, httpStatus: response.status },
      );
    }
    if (!response.ok) {
      throw new GitHubDeviceAuthError("github_auth_request_failed", { httpStatus: response.status });
    }
    return requireBearerTokenResponse(body);
  }

  if (lastPollFailed) {
    throw new GitHubDeviceAuthError(
      lastPollFailureCause ? `github_token_poll_failed:${lastPollFailureCause}` : "github_token_poll_failed",
      { githubError: lastPollFailureCause },
    );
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
