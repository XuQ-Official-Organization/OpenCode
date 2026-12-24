import type { Env } from "./types";
import type { WorkspaceIdentity } from "./github-oauth";
import { verifyCloudflareAccountMembership } from "./cloudflare-account-membership";

const APP_ORIGIN = "https://xuq-central-command-center.xuq-official.workers.dev";
const COOKIE_NAME = "xuq_cloudflare_session";
const SESSION_TTL_SECONDS = 30 * 60;
const MEMBERSHIP_RECHECK_MS = 60 * 1000;
const encoder = new TextEncoder();
const validEmail = (value: string): boolean =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const base64UrlEncode = (value: Uint8Array): string => {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const sha256Hex = async (value: string): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const cookieValue = (request: Request, name = COOKIE_NAME): string | null => {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator >= 0 && part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
};

export async function createCloudflareAccessSession(
  env: Env,
  identity: WorkspaceIdentity
): Promise<Response> {
  const sessionId = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const sessionHash = await sha256Hex(sessionId);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString().slice(0, 19).replace("T", " ");
  const candidateEmail = typeof identity.email === "string" ? identity.email.trim().toLowerCase() : "";
  const authenticatedEmail = validEmail(candidateEmail) ? candidateEmail : null;
  await env.DB.prepare(
    "INSERT INTO cloudflare_access_sessions (session_hash, organization_id, actor_subject, expires_at, authenticated_email) VALUES (?, ?, ?, ?, ?)"
  ).bind(sessionHash, identity.workspaceId, identity.actorSubject, expiresAt, authenticatedEmail).run();

  const headers = new Headers({
    Location: APP_ORIGIN + "/",
    "Cache-Control": "no-store",
    Pragma: "no-cache",
    "Set-Cookie": `${COOKIE_NAME}=${sessionId}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`
  });
  return new Response(null, { status: 303, headers });
}

export async function authenticateCloudflareAccessSession(
  request: Request,
  env: Env
): Promise<WorkspaceIdentity | null> {
  const sessionId = cookieValue(request);
  if (!sessionId || !/^[A-Za-z0-9_-]{40,64}$/.test(sessionId)) return null;

  try {
    const sessionHash = await sha256Hex(sessionId);
    const row = await env.DB.prepare(
      "SELECT s.organization_id, s.actor_subject, s.authenticated_email, m.role, m.status AS membership_status, e.status AS identity_status, e.verified_at AS identity_verified_at, o.status AS organization_status FROM cloudflare_access_sessions s JOIN organization_memberships m ON m.organization_id = s.organization_id AND m.subject_id = s.actor_subject JOIN organization_external_identities e ON e.organization_id = s.organization_id AND e.provider = 'cloudflare_access' AND e.provider_subject_id = s.actor_subject AND e.subject_id = s.actor_subject JOIN organizations o ON o.id = s.organization_id WHERE s.session_hash = ? AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP LIMIT 1"
    ).bind(sessionHash).first<{
      organization_id: string;
      actor_subject: string;
      authenticated_email: string | null;
      role: string;
      membership_status: string;
      identity_status: string;
      identity_verified_at: string | null;
      organization_status: string;
    }>();

    if (!row || row.organization_id !== "xuq-central-command-center" ||
        row.organization_status !== "active" || row.identity_status !== "active" ||
        row.membership_status !== "active" ||
        !["owner", "administrator", "operator", "viewer"].includes(row.role)) return null;

    if (!row.authenticated_email || !validEmail(row.authenticated_email)) return null;
    const verifiedAt = row.identity_verified_at
      ? Date.parse(row.identity_verified_at.includes("T") ? row.identity_verified_at : row.identity_verified_at.replace(" ", "T") + "Z")
      : Number.NaN;
    const verificationAge = Date.now() - verifiedAt;
    if (!Number.isFinite(verifiedAt) || verificationAge < 0 || verificationAge >= MEMBERSHIP_RECHECK_MS) {
      const membership = await verifyCloudflareAccountMembership(env, row.authenticated_email);
      if (membership.status !== "active") {
        if (membership.status === "not_member") {
          await env.DB.batch([
            env.DB.prepare("UPDATE cloudflare_access_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE session_hash = ? AND revoked_at IS NULL")
              .bind(sessionHash),
            env.DB.prepare("INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, target_subject, details_json) SELECT ?, ?, ?, 'organization.membership.cloudflare_account_member_removed', ?, ? WHERE changes() = 1")
              .bind(crypto.randomUUID(), row.organization_id, row.actor_subject, row.actor_subject, JSON.stringify({ provider: "cloudflare_access", reason: "account_membership_not_found" })),
            // Invalidate the short membership cache so an immediate re-login cannot reuse stale approval.
            env.DB.prepare("UPDATE organization_external_identities SET verified_at = datetime('now', '-2 minutes'), updated_at = CURRENT_TIMESTAMP WHERE organization_id = ? AND provider = 'cloudflare_access' AND provider_subject_id = ? AND subject_id = ? AND status = 'active'")
              .bind(row.organization_id, row.actor_subject, row.actor_subject)
          ]);
        }
        return null;
      }
      const refreshed = await env.DB.prepare("UPDATE organization_external_identities SET verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE organization_id = ? AND provider = 'cloudflare_access' AND provider_subject_id = ? AND subject_id = ? AND status = 'active'")
        .bind(row.organization_id, row.actor_subject, row.actor_subject).run();
      if (Number(refreshed.meta?.changes ?? 0) !== 1) return null;
    }

    return {
      workspaceId: row.organization_id,
      actorSubject: row.actor_subject,
      provider: "cloudflare_access",
      role: row.role as WorkspaceIdentity["role"],
      ...(row.authenticated_email && validEmail(row.authenticated_email) ? { email: row.authenticated_email } : {})
    };
  } catch {
    return null;
  }
}

export async function handleWorkspaceLogout(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405, headers: { "Cache-Control": "no-store" } });
  }
  const url = new URL(request.url);
  if (request.headers.get("Origin") !== url.origin) {
    return Response.json({ error: "Same-origin logout is required." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  const sessionId = cookieValue(request);
  const githubSessionId = cookieValue(request, "xuq_session");
  try {
    if (sessionId) {
      const sessionHash = await sha256Hex(sessionId);
      await env.DB.prepare(
        "UPDATE cloudflare_access_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE session_hash = ? AND revoked_at IS NULL"
      ).bind(sessionHash).run();
    }
    if (githubSessionId && /^[A-Za-z0-9_-]{40,64}$/.test(githubSessionId)) {
      const githubHash = await sha256Hex(githubSessionId);
      await env.DB.prepare(
        "UPDATE organization_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE session_hash = ? AND revoked_at IS NULL"
      ).bind(githubHash).run();
    }
  } catch {
    return Response.json({ error: "The sign-out service is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const headers = new Headers({
    Location: APP_ORIGIN + "/",
    "Cache-Control": "no-store",
    Pragma: "no-cache"
  });
  headers.append("Set-Cookie", `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  headers.append("Set-Cookie", "xuq_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
  return new Response(null, { status: 303, headers });
}
