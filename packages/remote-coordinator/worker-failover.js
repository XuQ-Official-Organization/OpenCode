// Cloudflare Worker failover proxy — OpenCode Remote Coordinator.
// Single client-facing endpoint with automatic provider failover.
//
// Routing logic:
//   1. Try provider[0] (Main/Primary) first
//   2. On 502/503/timeout/network error → retry same provider (cold start)
//   3. On persistent failure → try provider[1] (Backup), then provider[2]...
//   4. If all providers fail → return 502 with error body
//
// Secrets (set via Cloudflare Dashboard → Worker → Settings → Secrets):
//   COORD_INGRESS_TOKEN  — x-origin-auth header value (matches Render COORD_INGRESS_TOKEN)
//   DAEMON_AUTH_HEADER   — Basic base64("opencode:<daemon_password>") header
//   PEER_AUTH_HEADER     — Bearer secret for the authenticated Railway peer node
//                          (matches Railway PEER_TOKEN / COORD_SESSION_PEER_TOKEN)

// Provider priority order: Main → Backup → additional standbys
// Each provider can carry its own daemon Basic credential so Railway and
// Render may use different daemon passwords without breaking failover.
// Provider priority order: Main → Backup → additional standbys
// Each provider can carry its own daemon Basic credential so Railway and
// Render may use different daemon passwords without breaking failover.
const PROVIDERS = [
  { name: "render",   url: process.env.RENDER_URL || "https://opencode-o3m5.onrender.com", daemonAuthEnv: "DAEMON_AUTH_HEADER" },
  { name: "railway",  url: process.env.RAILWAY_URL || "https://opencode-production-8f6cd725.up.railway.app", daemonAuthEnv: "DAEMON_AUTH_HEADER_RAILWAY" },
  { name: "redu-cloud", url: process.env.REDU_CLOUD_URL || "https://redu.cloud", daemonAuthEnv: "DAEMON_AUTH_HEADER" },
  { name: "wispbyte", url: process.env.WISPBYTE_URL || "https://wispbyte.com", daemonAuthEnv: "DAEMON_AUTH_HEADER" },
];

function providerHeaders(request, env, provider) {
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  if (env.COORD_INGRESS_TOKEN) headers.set("x-origin-auth", env.COORD_INGRESS_TOKEN);
  const daemonAuth = (provider.daemonAuthEnv && env[provider.daemonAuthEnv]) || env.DAEMON_AUTH_HEADER;
  if (daemonAuth) headers.set("Authorization", daemonAuth);
  return headers;
}

// Railway runs the authenticated peer node (loopback) behind its ingress.
// The Worker /peer/* route proxies to Railway's /peer/* which strips the
// prefix and forwards to the loopback peer object store.
const RAILWAY_URL = "https://opencode-production-8f6cd725.up.railway.app";

// Proxy an authenticated peer request to Railway's /peer/* route (the ingress
// strips the prefix before reaching the loopback peer). Root paths are
// accepted as a compatibility alias and mapped to /peer/* here.
async function proxyToRailwayPeer(request, env, targetPath) {
  const peerAuth = env.PEER_AUTH_HEADER;
  if (!peerAuth) {
    return new Response(
      JSON.stringify({ error: "peer_route_not_configured" }),
      { status: 502, headers: { "Content-Type": "application/json" } },
    );
  }
  // The peer route is server-to-server (Render pulls snapshots). Require
  // the caller to present the peer token; never expose the peer store to
  // anonymous callers (an anonymous PUT could destroy the user's snapshots).
  if (request.headers.get("authorization") !== `Bearer ${peerAuth}`) {
    return new Response(
      JSON.stringify({ error: "peer_unauthorized" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }
  const peerHeaders = new Headers(request.headers);
  peerHeaders.delete("host");
  peerHeaders.delete("content-length");
  peerHeaders.delete("transfer-encoding");
  if (env.COORD_INGRESS_TOKEN) peerHeaders.set("x-origin-auth", env.COORD_INGRESS_TOKEN);
  // Keep the caller's Bearer peer token; the peer node validates it.
  const init = { method: request.method, headers: peerHeaders };
  if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
    init.body = request.body;
  }
  try {
    return await fetch(RAILWAY_URL + targetPath, init);
  } catch {
    return new Response(
      JSON.stringify({ error: "peer_unavailable", provider: "railway" }),
      { status: 502, headers: { "Content-Type": "application/json" } },
    );
  }
}

// Per-provider retry attempts for cold start (Render spins down after 15 min idle)
const RETRIES_PER_PROVIDER = 2;
const RETRY_DELAY_MS = 2000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const targetPath = url.pathname + url.search;

    // Worker /readyz: content-readiness gate. Only forward to a provider
    // that reports itself content-ready (verified manifest + encrypted
    // blobs replicated to B2/Proton). Empty/booting providers return 503
    // and the caller fails over. A provider that does not expose /readyz
    // is treated as not content-ready (fail-closed).
    if (url.pathname === "/readyz") {
      for (const provider of PROVIDERS) {
        try {
          const r = await fetch(provider.url + "/readyz", {
            method: "GET",
            headers: { "x-origin-auth": env.COORD_INGRESS_TOKEN ?? "" },
            signal: AbortSignal.timeout(5000),
          });
          if (r.ok) {
            return new Response(
              JSON.stringify({ status: "ok", provider: provider.name, ready: true }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          // Provider reports degraded/not ready: try the next provider.
          continue;
        } catch {
          continue; // provider unreachable: try next
        }
      }
      return new Response(
        JSON.stringify({
          status: "degraded",
          ready: false,
          reason: "no content-ready provider",
          providers: PROVIDERS.map((p) => p.name),
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }

    // Peer-node route: authenticated proxy to the Railway peer node.
    // The peer never binds publicly; /peer/* is the ingress/tunnel route.
    // The caller must present the peer token; we inject the origin token and
    // forward the caller's Bearer peer token to the loopback peer.
    if (url.pathname.startsWith("/peer/")) {
      return proxyToRailwayPeer(request, env, targetPath);
    }

    // Root-path compatibility: client builds that call the peer object and
    // control endpoints at the Worker root are mapped to Railway's /peer/*
    // route, which strips the prefix before the loopback peer sees it.
    // Same token requirement and same fail-closed behavior as /peer/*.
    if (
      url.pathname === "/authority" ||
      url.pathname === "/checkpoint-manifest" ||
      url.pathname.startsWith("/objects/")
    ) {
      return proxyToRailwayPeer(request, env, "/peer" + targetPath);
    }

    // WebSocket upgrade: passthrough to first available provider
    if (request.headers.get("upgrade") === "websocket") {
      for (const provider of PROVIDERS) {
        try {
          return fetch(provider.url + targetPath, {
            method: request.method,
            headers: providerHeaders(request, env, provider),
          });
        } catch {
          continue; // try next provider
        }
      }
      return new Response(
        JSON.stringify({ error: "all_providers_unavailable", providers: PROVIDERS.map(p => p.name) }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }

    // HTTP request with failover + cold-start retry
    for (const provider of PROVIDERS) {
      const init = { method: request.method, headers: providerHeaders(request, env, provider) };
      if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
        init.body = request.body;
      }

      let lastError = null;
      for (let attempt = 0; attempt < RETRIES_PER_PROVIDER; attempt++) {
        try {
          const response = await fetch(provider.url + targetPath, init);

          // 502/503 = provider down or cold-starting; retry once then move on
          if ((response.status === 502 || response.status === 503) && attempt < RETRIES_PER_PROVIDER - 1) {
            await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
            continue;
          }

          // Any other status (200, 401, 404, etc.) — return as-is
          return response;
        } catch (e) {
          lastError = e;
          if (attempt < RETRIES_PER_PROVIDER - 1) {
            await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
            continue;
          }
          // Exhausted retries for this provider — try next
          break;
        }
      }
    }

    // All providers exhausted
    return new Response(
      JSON.stringify({
        error: "all_providers_unavailable",
        providers: PROVIDERS.map((p) => p.name),
        lastError: lastError ? String(lastError).slice(0, 200) : null,
      }),
      { status: 502, headers: { "Content-Type": "application/json" } },
    );
  },
};
