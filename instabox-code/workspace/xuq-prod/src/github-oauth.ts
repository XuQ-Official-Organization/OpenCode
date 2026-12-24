import type { Env, AccessIdentity, WorkspaceRole } from "./types";
import { verifyCloudflareAccountMembership } from "./cloudflare-account-membership";

const WORKSPACE_ID = "xuq-central-command-center";
const APP_ORIGIN = "https://xuq-central-command-center.xuq-official.workers.dev";
const CALLBACK_URI = APP_ORIGIN + "/auth/github/callback";
const OAUTH_STATE_TTL_SECONDS = 600;
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MEMBERSHIP_RECHECK_MS = 60 * 1000;
const GITHUB_API_TIMEOUT_MS = 8_000;
const GITHUB_TOKEN_EXCHANGE_TIMEOUT_MS = 10_000;
const SESSION_COOKIE = "xuq_session";
const STATE_COOKIE = "xuq_github_oauth_state";
const encoder = new TextEncoder();

export interface WorkspaceIdentity {
  workspaceId: string;
  actorSubject: string;
  provider: "cloudflare_access" | "github";
  role: WorkspaceRole;
  email?: string;
  name?: string;
}

interface GitHubUser {
  id: number;
  login: string;
}

interface GitHubMembership {
  state?: string;
  role?: string;
}

interface GitHubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

interface OAuthTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  expires_in?: number;
}

interface SessionRow {
  organization_id: string;
  provider_subject_id: string;
  actor_subject: string;
  access_token_ciphertext: string;
  access_token_iv: string;
  expires_at: string;
  last_verified_at: string | null;
  identity_status: string;
  membership_status: string;
  membership_role: string;
  organization_status: string;
}

const jsonError = (message: string, status: number): Response =>
  Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

const randomBytes = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

const base64UrlEncode = (value: Uint8Array): string => {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const base64UrlDecode = (value: string): Uint8Array => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

const sha256 = async (value: string): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));

const sha256Hex = async (value: string): Promise<string> =>
  Array.from(await sha256(value), (byte) => byte.toString(16).padStart(2, "0")).join("");

const constantTimeEqual = (left: string, right: string): boolean => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
};

const cookieValue = (request: Request, name: string): string | null => {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    return part.slice(separator + 1).trim();
  }
  return null;
};

const clearStateCookie = (): string =>
  `${STATE_COOKIE}=; Path=/auth/github/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

const clearSessionCookie = (): string =>
  `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

const setStateCookie = (state: string): string =>
  `${STATE_COOKIE}=${state}; Path=/auth/github/callback; Max-Age=${OAUTH_STATE_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`;

const setSessionCookie = (sessionId: string, maxAge: number): string =>
  `${SESSION_COOKIE}=${sessionId}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

const redirect = (path: string, cookies: string[] = []): Response => {
  const headers = new Headers({
    Location: APP_ORIGIN + path,
    "Cache-Control": "no-store",
    Pragma: "no-cache"
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
};

const getOAuthConfig = (env: Env): { clientId: string; clientSecret: string } | null => {
  const clientId = env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret || clientId.length > 128 || clientSecret.length > 512) return null;
  return { clientId, clientSecret };
};

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
};

const deriveSessionKey = async (clientSecret: string): Promise<CryptoKey> => {
  const material = await crypto.subtle.importKey("raw", encoder.encode(clientSecret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "HKDF",
    hash: "SHA-256",
    salt: encoder.encode("xuq-central-command-center-github-oauth-v1"),
    info: encoder.encode("organization-session-token-encryption")
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
};

const encryptAccessToken = async (token: string, clientSecret: string): Promise<{ ciphertext: string; iv: string }> => {
  const key = await deriveSessionKey(clientSecret);
  const iv = randomBytes(12);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: toArrayBuffer(iv) }, key, toArrayBuffer(encoder.encode(token)));
  return { ciphertext: base64UrlEncode(new Uint8Array(encrypted)), iv: base64UrlEncode(iv) };
};

const decryptAccessToken = async (ciphertext: string, iv: string, clientSecret: string): Promise<string> => {
  const key = await deriveSessionKey(clientSecret);
  const decrypted = await crypto.subtle.decrypt({
    name: "AES-GCM",
    iv: toArrayBuffer(base64UrlDecode(iv))
  }, key, toArrayBuffer(base64UrlDecode(ciphertext)));
  return new TextDecoder().decode(decrypted);
};

const requestGitHubJson = async <T>(url: string, token?: string): Promise<T> => {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Xuq-Central-Command-Center"
  });
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(GITHUB_API_TIMEOUT_MS) });
  if (response.status === 404 || response.status === 403) {
    throw new Error("github_identity_not_authorized");
  }
  if (response.status === 429 || response.status >= 500) {
    throw new Error("github_identity_upstream_unavailable");
  }
  if (!response.ok) throw new Error("github_identity_response_invalid");
  return await response.json() as T;
};

const verifyGitHubOrganizationOwner = async (token: string): Promise<GitHubUser> => {
  const user = await requestGitHubJson<GitHubUser>("https://api.github.com/user", token);
  if (!Number.isSafeInteger(user.id) || user.id <= 0 ||
      typeof user.login !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(user.login)) {
    throw new Error("github_identity_response_invalid");
  }
  const membership = await requestGitHubJson<GitHubMembership>(
    "https://api.github.com/user/memberships/orgs/XuQ-Official-Organization", token
  );
  if (membership.state !== "active" || membership.role !== "admin") {
    throw new Error("github_identity_not_owner");
  }
  return user;
};

const createOrRefreshWorkspaceOwner = async (
  env: Env,
  user: GitHubUser
): Promise<string> => {
  const actorSubject = `github:${user.id}`;
  const existing = await env.DB.prepare(
    "SELECT id, status FROM organizations WHERE id = ? LIMIT 1"
  ).bind(WORKSPACE_ID).first<{ id: string; status: string }>();

  if (!existing) {
    try {
      await env.DB.prepare(
        "INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, ?, 'active', ?)"
      ).bind(WORKSPACE_ID, "XûQ Central Command Center", actorSubject).run();
    } catch {
      const raced = await env.DB.prepare(
        "SELECT id, status FROM organizations WHERE id = ? LIMIT 1"
      ).bind(WORKSPACE_ID).first<{ id: string; status: string }>();
      if (!raced) throw new Error("workspace_bootstrap_unavailable");
    }
  }

  const organization = await env.DB.prepare(
    "SELECT id, status FROM organizations WHERE id = ? LIMIT 1"
  ).bind(WORKSPACE_ID).first<{ id: string; status: string }>();
  if (!organization || organization.status !== "active") throw new Error("workspace_unavailable");

  const existingIdentity = await env.DB.prepare(
    "SELECT subject_id, status FROM organization_external_identities WHERE organization_id = ? AND provider = 'github' AND provider_subject_id = ? LIMIT 1"
  ).bind(WORKSPACE_ID, String(user.id)).first<{ subject_id: string; status: string }>();
  if (existingIdentity && (existingIdentity.subject_id !== actorSubject || existingIdentity.status !== "active")) {
    throw new Error("github_identity_mapping_blocked");
  }

  const existingMembership = await env.DB.prepare(
    "SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ? LIMIT 1"
  ).bind(WORKSPACE_ID, actorSubject).first<{ role: string; status: string }>();
  if (existingMembership && existingMembership.status !== "active") {
    throw new Error("github_membership_blocked");
  }

  // A verified GitHub Organization Owner may be elevated, but sign-in must never
  // reactivate a suspended/revoked application membership or identity mapping.
  await env.DB.prepare(
    "INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, 'owner', 'active', CURRENT_TIMESTAMP) ON CONFLICT(organization_id, subject_id) DO UPDATE SET role = 'owner', joined_at = COALESCE(organization_memberships.joined_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE organization_memberships.status = 'active'"
  ).bind(WORKSPACE_ID, actorSubject).run();
  const verifiedMembership = await env.DB.prepare(
    "SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ? LIMIT 1"
  ).bind(WORKSPACE_ID, actorSubject).first<{ role: string; status: string }>();
  if (!verifiedMembership || verifiedMembership.role !== "owner" || verifiedMembership.status !== "active") {
    throw new Error("github_membership_blocked");
  }

  await env.DB.prepare(
    "INSERT INTO organization_external_identities (organization_id, provider, provider_subject_id, subject_id, status, verified_at) VALUES (?, 'github', ?, ?, 'active', CURRENT_TIMESTAMP) ON CONFLICT(provider, provider_subject_id) DO UPDATE SET verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE organization_external_identities.status = 'active' AND organization_external_identities.subject_id = excluded.subject_id"
  ).bind(WORKSPACE_ID, String(user.id), actorSubject).run();
  const mappedIdentity = await env.DB.prepare(
    "SELECT subject_id, status FROM organization_external_identities WHERE organization_id = ? AND provider = 'github' AND provider_subject_id = ? LIMIT 1"
  ).bind(WORKSPACE_ID, String(user.id)).first<{ subject_id: string; status: string }>();
  if (mappedIdentity?.subject_id !== actorSubject || mappedIdentity.status !== "active") {
    throw new Error("github_identity_mapping_blocked");
  }

  await env.DB.prepare(
    "INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, details_json) VALUES (?, ?, ?, 'organization.identity.github_owner_verified', ?)"
  ).bind(crypto.randomUUID(), WORKSPACE_ID, actorSubject, JSON.stringify({ provider: "github", organization: "XuQ-Official-Organization" })).run();

  return actorSubject;
};

export async function handleGitHubOAuthStart(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return jsonError("Method not allowed.", 405);
  const config = getOAuthConfig(env);
  if (!config) return jsonError("GitHub sign-in is not configured.", 503);

  try {
    const state = base64UrlEncode(randomBytes(32));
    const verifier = base64UrlEncode(randomBytes(32));
    const challenge = base64UrlEncode(await sha256(verifier));
    const stateHash = await sha256Hex(state);
    await env.DB.prepare(
      "INSERT INTO github_oauth_states (state_hash, code_verifier, expires_at) VALUES (?, ?, datetime('now', '+10 minutes'))"
    ).bind(stateHash, verifier).run();

    const authorization = new URL("https://github.com/login/oauth/authorize");
    authorization.searchParams.set("client_id", config.clientId);
    authorization.searchParams.set("redirect_uri", CALLBACK_URI);
    authorization.searchParams.set("scope", "read:org user:email");
    authorization.searchParams.set("state", state);
    authorization.searchParams.set("code_challenge", challenge);
    authorization.searchParams.set("code_challenge_method", "S256");

    return new Response(null, {
      status: 302,
      headers: {
        Location: authorization.toString(),
        "Cache-Control": "no-store",
        Pragma: "no-cache",
        "Set-Cookie": setStateCookie(state)
      }
    });
  } catch {
    return jsonError("GitHub sign-in is temporarily unavailable. Required identity migrations may not be applied.", 503);
  }
}

export async function handleGitHubOAuthCallback(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return jsonError("Method not allowed.", 405);
  const config = getOAuthConfig(env);
  if (!config) return redirect("/?auth=unavailable", [clearStateCookie()]);

  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const cookieState = cookieValue(request, STATE_COOKIE) ?? "";
  if (url.searchParams.has("error")) return redirect("/?auth=cancelled", [clearStateCookie()]);
  if (!code || code.length > 512 || !state || state.length > 128 ||
      !cookieState || !constantTimeEqual(state, cookieState)) {
    return redirect("/?auth=invalid_state", [clearStateCookie()]);
  }

  try {
    const stateHash = await sha256Hex(state);
    const consumed = await env.DB.prepare(
      "UPDATE github_oauth_states SET consumed_at = CURRENT_TIMESTAMP WHERE state_hash = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP RETURNING code_verifier"
    ).bind(stateHash).first<{ code_verifier: string }>();
    if (!consumed?.code_verifier) return redirect("/?auth=expired", [clearStateCookie()]);

    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: CALLBACK_URI,
        code_verifier: consumed.code_verifier
      }),
      signal: AbortSignal.timeout(GITHUB_TOKEN_EXCHANGE_TIMEOUT_MS)
    });
    if (!tokenResponse.ok) return redirect("/?auth=upstream_error", [clearStateCookie()]);
    const tokenPayload = await tokenResponse.json() as OAuthTokenResponse;
    if (tokenPayload.error || !tokenPayload.access_token ||
        !["bearer", "Bearer"].includes(tokenPayload.token_type ?? "")) {
      return redirect("/?auth=denied", [clearStateCookie()]);
    }

    const user = await verifyGitHubOrganizationOwner(tokenPayload.access_token);
    const actorSubject = await createOrRefreshWorkspaceOwner(env, user);
    const encrypted = await encryptAccessToken(tokenPayload.access_token, config.clientSecret);
    const sessionId = base64UrlEncode(randomBytes(32));
    const sessionHash = await sha256Hex(sessionId);
    const tokenTtl = Number.isFinite(tokenPayload.expires_in) && Number(tokenPayload.expires_in) > 0
      ? Math.min(SESSION_TTL_SECONDS, Math.trunc(Number(tokenPayload.expires_in)))
      : SESSION_TTL_SECONDS;
    const expiresAt = new Date(Date.now() + tokenTtl * 1000).toISOString().slice(0, 19).replace("T", " ");

    await env.DB.prepare(
      "INSERT INTO organization_sessions (session_hash, organization_id, provider, provider_subject_id, actor_subject, access_token_ciphertext, access_token_iv, expires_at, last_verified_at) VALUES (?, ?, 'github', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)"
    ).bind(sessionHash, WORKSPACE_ID, String(user.id), actorSubject, encrypted.ciphertext, encrypted.iv, expiresAt).run();

    return redirect("/cloudflare-auth/session", [
      clearStateCookie(),
      setSessionCookie(sessionId, tokenTtl)
    ]);
  } catch (error) {
    const codeValue = error instanceof Error ? error.message : "";
    const destination = ["github_identity_not_owner", "github_identity_not_authorized", "github_identity_mapping_blocked", "github_membership_blocked"].includes(codeValue)
      ? "/?auth=denied"
      : codeValue === "github_identity_upstream_unavailable"
        ? "/?auth=upstream_error"
        : "/?auth=unavailable";
    return redirect(destination, [clearStateCookie()]);
  }
}

export async function authenticateGitHubSession(request: Request, env: Env): Promise<WorkspaceIdentity | null> {
  const sessionId = cookieValue(request, SESSION_COOKIE);
  if (!sessionId || !/^[A-Za-z0-9_-]{40,64}$/.test(sessionId)) return null;
  const config = getOAuthConfig(env);
  if (!config) return null;

  try {
    const sessionHash = await sha256Hex(sessionId);
    const session = await env.DB.prepare(
      "SELECT s.organization_id, s.provider_subject_id, s.actor_subject, s.access_token_ciphertext, s.access_token_iv, s.expires_at, s.last_verified_at, e.status AS identity_status, m.role AS membership_role, m.status AS membership_status, o.status AS organization_status FROM organization_sessions s JOIN organization_external_identities e ON e.provider = s.provider AND e.provider_subject_id = s.provider_subject_id AND e.organization_id = s.organization_id AND e.subject_id = s.actor_subject JOIN organization_memberships m ON m.organization_id = s.organization_id AND m.subject_id = s.actor_subject JOIN organizations o ON o.id = s.organization_id WHERE s.session_hash = ? AND s.provider = 'github' AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP LIMIT 1"
    ).bind(sessionHash).first<SessionRow>();

    if (!session || session.identity_status !== "active" || session.membership_status !== "active" ||
        session.organization_status !== "active" || session.membership_role !== "owner" || session.organization_id !== WORKSPACE_ID) return null;

    const lastVerifiedAt = session.last_verified_at ? Date.parse(session.last_verified_at.replace(" ", "T") + (session.last_verified_at.includes("Z") ? "" : "Z")) : 0;
    if (!Number.isFinite(lastVerifiedAt) || Date.now() - lastVerifiedAt > MEMBERSHIP_RECHECK_MS) {
      const token = await decryptAccessToken(session.access_token_ciphertext, session.access_token_iv, config.clientSecret);
      try {
        const verifiedUser = await verifyGitHubOrganizationOwner(token);
        if (String(verifiedUser.id) !== session.provider_subject_id) {
          throw new Error("github_identity_not_authorized");
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : "";
        if (reason === "github_identity_not_owner" || reason === "github_identity_not_authorized") {
          await env.DB.prepare(
            "UPDATE organization_external_identities SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE provider = 'github' AND provider_subject_id = ?"
          ).bind(session.provider_subject_id).run();
          await env.DB.prepare(
            "UPDATE organization_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE session_hash = ? AND revoked_at IS NULL"
          ).bind(sessionHash).run();
        }
        return null;
      }
      await env.DB.prepare(
        "UPDATE organization_sessions SET last_verified_at = CURRENT_TIMESTAMP WHERE session_hash = ? AND revoked_at IS NULL"
      ).bind(sessionHash).run();
      await env.DB.prepare(
        "UPDATE organization_external_identities SET verified_at = CURRENT_TIMESTAMP WHERE provider = 'github' AND provider_subject_id = ? AND status = 'active'"
      ).bind(session.provider_subject_id).run();
    }

    return {
      workspaceId: WORKSPACE_ID,
      actorSubject: session.actor_subject,
      provider: "github",
      role: "owner"
    };
  } catch {
    return null;
  }
}

export async function handleGitHubOAuthLogout(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return jsonError("Method not allowed.", 405);
  const url = new URL(request.url);
  if (request.headers.get("Origin") !== url.origin) return jsonError("Same-origin logout is required.", 403);
  const sessionId = cookieValue(request, SESSION_COOKIE);
  if (sessionId && /^[A-Za-z0-9_-]{40,64}$/.test(sessionId)) {
    try {
      const sessionHash = await sha256Hex(sessionId);
      await env.DB.prepare(
        "UPDATE organization_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE session_hash = ? AND revoked_at IS NULL"
      ).bind(sessionHash).run();
    } catch {
      return jsonError("The sign-out service is temporarily unavailable.", 503);
    }
  }
  return redirect("/", [clearSessionCookie()]);
}

const CLOUDFLARE_MEMBERSHIP_RECHECK_MS = 60 * 1000;
const hasFreshCloudflareMembershipVerification = (value: string | null | undefined): boolean => {
  if (!value) return false;
  const timestamp = Date.parse(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  const age = Date.now() - timestamp;
  return Number.isFinite(timestamp) && age >= 0 && age < CLOUDFLARE_MEMBERSHIP_RECHECK_MS;
};

export async function resolveCloudflareAccessWorkspaceIdentity(
  env: Env, identity: AccessIdentity
): Promise<WorkspaceIdentity | null> {
  const subject = identity.sub.trim();
  const email = typeof identity.email === "string" ? identity.email.trim().toLowerCase() : "";
  if (!subject || subject.length > 255 || !email) return null;
  try {
    const organization = await env.DB.prepare("SELECT id, status FROM organizations WHERE id = ? LIMIT 1")
      .bind(WORKSPACE_ID).first<{ id: string; status: string }>();
    if (!organization || organization.status !== "active") return null;
    const externalIdentity = await env.DB.prepare(
      "SELECT subject_id, status, verified_at FROM organization_external_identities WHERE organization_id = ? AND provider = 'cloudflare_access' AND provider_subject_id = ? LIMIT 1"
    ).bind(WORKSPACE_ID, subject).first<{ subject_id: string; status: string; verified_at: string | null }>();
    if (externalIdentity && (externalIdentity.subject_id !== subject || externalIdentity.status !== "active")) return null;
    const currentMembership = await env.DB.prepare(
      "SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ? LIMIT 1"
    ).bind(WORKSPACE_ID, subject).first<{ role: string; status: string }>();
    if (currentMembership && currentMembership.status !== "active") return null;
    if (!externalIdentity || !hasFreshCloudflareMembershipVerification(externalIdentity.verified_at)) {
      const verification = await verifyCloudflareAccountMembership(env, email);
      if (verification.status !== "active") return null;
      if (!externalIdentity) {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, 'viewer', 'active', CURRENT_TIMESTAMP) ON CONFLICT(organization_id, subject_id) DO NOTHING")
            .bind(WORKSPACE_ID, subject),
          env.DB.prepare("INSERT INTO organization_external_identities (organization_id, provider, provider_subject_id, subject_id, status, verified_at) SELECT ?, 'cloudflare_access', ?, ?, 'active', CURRENT_TIMESTAMP WHERE EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND status = 'active') ON CONFLICT(provider, provider_subject_id) DO NOTHING")
            .bind(WORKSPACE_ID, subject, subject, WORKSPACE_ID, subject),
          env.DB.prepare("INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, target_subject, details_json) SELECT ?, ?, ?, 'organization.membership.cloudflare_account_member_verified', ?, ? WHERE EXISTS (SELECT 1 FROM organization_external_identities WHERE organization_id = ? AND provider = 'cloudflare_access' AND provider_subject_id = ? AND subject_id = ? AND status = 'active') AND EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active')")
            .bind(crypto.randomUUID(), WORKSPACE_ID, subject, subject, JSON.stringify({ provider: "cloudflare_access", account_member_id: verification.member.membershipId, cloudflare_user_id: verification.member.userId }), WORKSPACE_ID, subject, subject)
        ]);
      } else {
        const refreshed = await env.DB.prepare("UPDATE organization_external_identities SET verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE organization_id = ? AND provider = 'cloudflare_access' AND provider_subject_id = ? AND subject_id = ? AND status = 'active'")
          .bind(WORKSPACE_ID, subject, subject).run();
        if (Number(refreshed.meta?.changes ?? 0) !== 1) return null;
      }
    }
    const linked = await env.DB.prepare("SELECT e.subject_id, e.status AS identity_status, m.role, m.status AS membership_status FROM organization_external_identities e JOIN organization_memberships m ON m.organization_id = e.organization_id AND m.subject_id = e.subject_id WHERE e.organization_id = ? AND e.provider = 'cloudflare_access' AND e.provider_subject_id = ? LIMIT 1")
      .bind(WORKSPACE_ID, subject).first<{ subject_id: string; identity_status: string; role: string; membership_status: string }>();
    if (!linked || linked.subject_id !== subject || linked.identity_status !== "active" || linked.membership_status !== "active" ||
        !["owner", "administrator", "operator", "viewer"].includes(linked.role)) return null;
    return { workspaceId: WORKSPACE_ID, actorSubject: subject, provider: "cloudflare_access",
      role: linked.role as WorkspaceIdentity["role"], email, ...(identity.name ? { name: identity.name } : {}) };
  } catch { return null; }
}

/** Link an Access subject only while a live GitHub session proves Organization Owner status. */
export async function linkCloudflareAccessWorkspaceIdentity(
  env: Env, accessIdentity: AccessIdentity, verifiedGithubIdentity: WorkspaceIdentity
): Promise<WorkspaceIdentity | null> {
  const subject = accessIdentity.sub.trim();
  const email = typeof accessIdentity.email === "string" ? accessIdentity.email.trim().toLowerCase() : "";
  if (!subject || subject.length > 255 || !email || verifiedGithubIdentity.provider !== "github" ||
      verifiedGithubIdentity.workspaceId !== WORKSPACE_ID || verifiedGithubIdentity.role !== "owner" ||
      !/^github:\d{1,20}$/.test(verifiedGithubIdentity.actorSubject)) return null;
  try {
    const organization = await env.DB.prepare("SELECT id, status FROM organizations WHERE id = ? LIMIT 1")
      .bind(WORKSPACE_ID).first<{ id: string; status: string }>();
    if (!organization || organization.status !== "active") return null;
    const owner = await env.DB.prepare("SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ? LIMIT 1")
      .bind(WORKSPACE_ID, verifiedGithubIdentity.actorSubject).first<{ role: string; status: string }>();
    if (!owner || owner.role !== "owner" || owner.status !== "active") return null;
    const mapped = await env.DB.prepare("SELECT subject_id, status, verified_at FROM organization_external_identities WHERE organization_id = ? AND provider = 'cloudflare_access' AND provider_subject_id = ? LIMIT 1")
      .bind(WORKSPACE_ID, subject).first<{ subject_id: string; status: string; verified_at: string | null }>();
    if (mapped && (mapped.subject_id !== subject || mapped.status !== "active")) return null;
    const current = await env.DB.prepare("SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ? LIMIT 1")
      .bind(WORKSPACE_ID, subject).first<{ role: string; status: string }>();
    if (current && current.status !== "active") return null;

    // Confirm the GitHub Owner and Cloudflare Access proofs identify the same
    // person; a privileged GitHub session must not elevate another browser user.
    const githubSession = await env.DB.prepare(
      "SELECT s.access_token_ciphertext, s.access_token_iv FROM organization_sessions s JOIN organization_memberships m ON m.organization_id = s.organization_id AND m.subject_id = s.actor_subject JOIN organizations o ON o.id = s.organization_id WHERE s.organization_id = ? AND s.provider = 'github' AND s.actor_subject = ? AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP AND m.role = 'owner' AND m.status = 'active' AND o.status = 'active' LIMIT 1"
    ).bind(WORKSPACE_ID, verifiedGithubIdentity.actorSubject).first<{ access_token_ciphertext: string; access_token_iv: string }>();
    const config = getOAuthConfig(env);
    if (!githubSession || !config) return null;
    const githubToken = await decryptAccessToken(githubSession.access_token_ciphertext, githubSession.access_token_iv, config.clientSecret);
    const githubEmails = await requestGitHubJson<GitHubEmail[]>("https://api.github.com/user/emails", githubToken);
    const verifiedPrimaryEmail = Array.isArray(githubEmails)
      ? githubEmails.find((entry) => entry.primary === true && entry.verified === true && typeof entry.email === "string")
      : undefined;
    if (!verifiedPrimaryEmail || verifiedPrimaryEmail.email.trim().toLowerCase() !== email) return null;

    if (!mapped || !hasFreshCloudflareMembershipVerification(mapped.verified_at)) {
      const verification = await verifyCloudflareAccountMembership(env, email);
      if (verification.status !== "active") return null;
    }
    const results = await env.DB.batch([
      env.DB.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) SELECT ?, ?, 'viewer', 'active', CURRENT_TIMESTAMP WHERE EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active') ON CONFLICT(organization_id, subject_id) DO NOTHING")
        .bind(WORKSPACE_ID, subject, WORKSPACE_ID, verifiedGithubIdentity.actorSubject),
      env.DB.prepare("INSERT INTO organization_external_identities (organization_id, provider, provider_subject_id, subject_id, status, verified_at) SELECT ?, 'cloudflare_access', ?, ?, 'active', CURRENT_TIMESTAMP WHERE EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND status = 'active') AND EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active') ON CONFLICT(provider, provider_subject_id) DO UPDATE SET verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE organization_external_identities.organization_id = excluded.organization_id AND organization_external_identities.subject_id = excluded.subject_id AND organization_external_identities.status = 'active'")
        .bind(WORKSPACE_ID, subject, subject, WORKSPACE_ID, subject, WORKSPACE_ID, verifiedGithubIdentity.actorSubject),
      env.DB.prepare("INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, target_subject, details_json) SELECT ?, ?, ?, 'organization.identity.cloudflare_owner_linked', ?, ? WHERE EXISTS (SELECT 1 FROM organization_external_identities WHERE organization_id = ? AND provider = 'cloudflare_access' AND provider_subject_id = ? AND subject_id = ? AND status = 'active')")
        .bind(crypto.randomUUID(), WORKSPACE_ID, verifiedGithubIdentity.actorSubject, subject, JSON.stringify({ provider: "cloudflare_access", verified_by: "github_organization_owner" }), WORKSPACE_ID, subject, subject, WORKSPACE_ID, verifiedGithubIdentity.actorSubject)
    ]);
    if (Number(results[1]?.meta?.changes ?? 0) !== 1 || Number(results[2]?.meta?.changes ?? 0) !== 1) return null;
    const linked = await env.DB.prepare("SELECT e.subject_id, e.status AS identity_status, m.role, m.status AS membership_status FROM organization_external_identities e JOIN organization_memberships m ON m.organization_id = e.organization_id AND m.subject_id = e.subject_id WHERE e.organization_id = ? AND e.provider = 'cloudflare_access' AND e.provider_subject_id = ? LIMIT 1")
      .bind(WORKSPACE_ID, subject).first<{ subject_id: string; identity_status: string; role: string; membership_status: string }>();
    if (!linked || linked.subject_id !== subject || linked.identity_status !== "active" || linked.membership_status !== "active" || !["owner", "administrator", "operator", "viewer"].includes(linked.role)) return null;
    // Linking records the verified identity pair; the live GitHub Owner session, not the Cloudflare membership row, grants Owner privileges.
    return { workspaceId: WORKSPACE_ID, actorSubject: subject, provider: "cloudflare_access", role: linked.role as WorkspaceIdentity["role"], email,
      ...(accessIdentity.name ? { name: accessIdentity.name } : {}) };
  } catch { return null; }
}
