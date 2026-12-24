import { authenticate } from "./auth";
import { acceptOrganizationInvitation } from "./operations/organization-invitation-service";
import { verifyCloudflareAccountMembership } from "./cloudflare-account-membership";
import {
  authenticateGitHubSession,
  handleGitHubOAuthCallback,
  handleGitHubOAuthStart,
  resolveCloudflareAccessWorkspaceIdentity,
  linkCloudflareAccessWorkspaceIdentity
} from "./github-oauth";
import {
  authenticateCloudflareAccessSession,
  createCloudflareAccessSession,
  handleWorkspaceLogout
} from "./cloudflare-access-session";
import { handleApi } from "./api";
import { captureScheduledAnalyticsSnapshots } from "./operations/analytics-snapshot-service";
import type { Env } from "./types";
import { authorizeWorkspaceRoute } from "./security/workspace-route-policy";
import indexHtml from "../public/index.html";
import invitationHtml from "../public/invitation.html";
import invitationJs from "./assets/invitation.js.txt";
import appJs from "./assets/app.js.txt";
import stylesCss from "./assets/styles.css.txt";
import serviceWorker from "./assets/sw.js.txt";

const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
};

const webManifest = JSON.stringify({
  name: "XûQ Central Command Center",
  short_name: "XûQ Command",
  description: "The central control space for the XûQ ecosystem.",
  id: "/",
  start_url: "/",
  scope: "/",
  display: "standalone",
  display_override: ["standalone", "minimal-ui"],
  orientation: "any",
  background_color: "#05070f",
  theme_color: "#05070f",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }]
});

const appIcon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0b0e12"/><path d="M118 112h88l188 288h-88zM394 112h-88L118 400h88z" fill="#c9f06a"/></svg>';

const secure = (response: Response): Response => {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(securityHeaders)) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

const staticAsset = (pathname: string): Response => {
  if (pathname === "/invite" || pathname === "/invite.html") {
    return new Response(invitationHtml, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (pathname === "/invitation.js") {
    return new Response(invitationJs, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (pathname === "/" || pathname === "/index.html") {
    return new Response(indexHtml, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
  }
  if (pathname === "/app.js") {
    return new Response(appJs, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=300" } });
  }
  if (pathname === "/styles.css") {
    return new Response(stylesCss, { headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=300" } });
  }
  if (pathname === "/manifest.webmanifest") {
    return new Response(webManifest, { headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
  }
  if (pathname === "/icon.svg") {
    return new Response(appIcon, { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=86400" } });
  }
  if (pathname === "/sw.js") {
    return new Response(serviceWorker, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache", "Service-Worker-Allowed": "/" } });
  }
  return new Response("Not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
};

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      const result = await captureScheduledAnalyticsSnapshots(env, controller.scheduledTime);
      console.log(JSON.stringify({
        event: "analytics_snapshot_schedule",
        scheduled_at: new Date(controller.scheduledTime).toISOString(),
        ...result
      }));
    })().catch((error: unknown) => {
      console.error(JSON.stringify({
        event: "analytics_snapshot_schedule_failed",
        error: error instanceof Error ? error.message : "unknown_error"
      }));
    }));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/auth/github/start") {
      return secure(await handleGitHubOAuthStart(request, env));
    }
    if (url.pathname === "/auth/github/callback") {
      return secure(await handleGitHubOAuthCallback(request, env));
    }
    if (url.pathname === "/cloudflare-auth/session") {
      const accessIdentity = await authenticate(request, env);
      if (!accessIdentity) return secure(Response.json({ error: "Cloudflare Access authentication required." }, { status: 401, headers: { "Cache-Control": "no-store" } }));
      if (!["GET", "POST"].includes(request.method)) return secure(Response.json({ error: "Method not allowed." }, { status: 405, headers: { "Cache-Control": "no-store" } }));
      let invitationToken = "";
      if (request.method === "POST") {
        if (request.headers.get("Origin") !== url.origin || (request.headers.get("Content-Type") ?? "").toLowerCase().split(";")[0]?.trim() !== "application/json") {
          return secure(Response.json({ error: "Same-origin JSON is required." }, { status: 403, headers: { "Cache-Control": "no-store" } }));
        }
        const declaredLength = Number(request.headers.get("Content-Length") ?? 0);
        if (declaredLength > 8192) return secure(Response.json({ error: "The invitation request is too large." }, { status: 413, headers: { "Cache-Control": "no-store" } }));
        try {
          const raw = await request.text();
          if (!raw || new TextEncoder().encode(raw).byteLength > 8192) throw new Error("invalid_body");
          const body = JSON.parse(raw) as { invitation_token?: unknown };
          invitationToken = typeof body.invitation_token === "string" ? body.invitation_token.trim() : "";
        } catch {
          return secure(Response.json({ error: "A valid invitation token is required." }, { status: 400, headers: { "Cache-Control": "no-store" } }));
        }
      }
      const githubIdentity = await authenticateGitHubSession(request, env);
      let workspaceIdentity = githubIdentity
        ? await resolveCloudflareAccessWorkspaceIdentity(env, accessIdentity)
        : null;
      if (githubIdentity && (!workspaceIdentity || workspaceIdentity.role !== "owner")) {
        workspaceIdentity = await linkCloudflareAccessWorkspaceIdentity(env, accessIdentity, githubIdentity);
      }
      if (!workspaceIdentity && request.method === "POST" && invitationToken) {
        if (!accessIdentity.email) return secure(Response.json({ error: "The signed-in identity has no verified email claim." }, { status: 403, headers: { "Cache-Control": "no-store" } }));
        const cloudflareMembership = await verifyCloudflareAccountMembership(env, accessIdentity.email);
        if (cloudflareMembership.status !== "active") {
          return secure(Response.json({
            error: cloudflareMembership.status === "not_member"
              ? "This identity is not an accepted member of the configured XûQ Cloudflare account."
              : "Cloudflare account membership verification is temporarily unavailable. Access is blocked until it can be verified.",
            code: cloudflareMembership.status === "not_member" ? "cloudflare_account_membership_required" : "cloudflare_membership_verification_unavailable"
          }, { status: cloudflareMembership.status === "not_member" ? 403 : 503, headers: { "Cache-Control": "no-store" } }));
        }
        try {
          await acceptOrganizationInvitation(env, {
            token: invitationToken,
            authenticatedSubject: accessIdentity.sub,
            authenticatedEmail: accessIdentity.email,
            identityProvider: "cloudflare_access",
            providerSubjectId: accessIdentity.sub
          });
        } catch {
          return secure(Response.json({ error: "The invitation is invalid, expired, already used, or does not match this signed-in identity." }, { status: 403, headers: { "Cache-Control": "no-store" } }));
        }
        workspaceIdentity = await resolveCloudflareAccessWorkspaceIdentity(env, accessIdentity);
      }
      if (!workspaceIdentity) workspaceIdentity = await resolveCloudflareAccessWorkspaceIdentity(env, accessIdentity);
      if (!workspaceIdentity && request.method === "GET") {
        return secure(new Response(null, { status: 302, headers: { Location: "/invite", "Cache-Control": "no-store" } }));
      }
      if (!workspaceIdentity) return secure(Response.json({
        error: "This identity has no active workspace membership. Use a valid invitation or link this Access identity while signed in as a verified GitHub Organization Owner."
      }, { status: 403, headers: { "Cache-Control": "no-store" } }));
      return secure(await createCloudflareAccessSession(env, workspaceIdentity));
    }
    if (url.pathname === "/auth/logout") {
      return secure(await handleWorkspaceLogout(request, env));
    }
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return secure(new Response(null, { status: 204, headers: {
        "Allow": "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Origin": "null",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }}));
      const githubIdentity = await authenticateGitHubSession(request, env);
      const cloudflareSessionIdentity = githubIdentity ? null : await authenticateCloudflareAccessSession(request, env);
      const identity = githubIdentity ?? cloudflareSessionIdentity;
      if (!identity) return secure(Response.json({ error: "Authentication required." }, { status: 401, headers: { "Cache-Control": "no-store" } }));
      const authorization = authorizeWorkspaceRoute(request.method, url.pathname.replace(/\/+$/, "") || "/", identity.role);
      if (!authorization.allowed) {
        return secure(Response.json({
          error: "This workspace role does not have permission for the requested operation.",
          code: authorization.reason
        }, { status: 403, headers: { "Cache-Control": "no-store" } }));
      }
      return secure(await handleApi(request, env, identity.workspaceId, identity.email, identity.actorSubject, identity.role));
    }
    return secure(staticAsset(url.pathname));
  }
} satisfies ExportedHandler<Env>;
