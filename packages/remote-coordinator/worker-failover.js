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
//   PEER_AUTH_HEADER     — raw Railway peer token (matches PEER_TOKEN /
//                          COORD_SESSION_PEER_TOKEN; Worker adds the Bearer scheme)

// Provider priority order: Main → Backup → additional standbys
const PROVIDERS = [
  { name: "render",   url: "https://opencode-o3m5.onrender.com" },
  { name: "railway",  url: "https://opencode-production-8f6cd725.up.railway.app" },
];

// Railway runs the authenticated peer node (loopback) behind its ingress.
// The Worker /peer/* route proxies to Railway's /peer/* which strips the
// prefix and forwards to the loopback peer object store.
const RAILWAY_URL = "https://opencode-production-8f6cd725.up.railway.app";

// Per-provider retry attempts for cold start (Render spins down after 15 min idle)
const RETRIES_PER_PROVIDER = 2;
const RETRY_DELAY_MS = 2000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const targetPath = url.pathname + url.search;

    // Peer-node route: authenticated proxy to the Railway peer node.
    // The peer never binds publicly; /peer/* is the ingress/tunnel route.
    // Inject origin auth and construct the peer Bearer header from the raw
    // PEER_AUTH_HEADER secret. The peer process itself remains loopback-only.
    if (url.pathname.startsWith("/peer/")) {
      const peerToken = env.PEER_AUTH_HEADER;
      if (!peerToken) {
        return new Response(
          JSON.stringify({ error: "peer_route_not_configured" }),
          { status: 502, headers: { "Content-Type": "application/json" } },
        );
      }
      const peerHeaders = new Headers(request.headers);
      peerHeaders.delete("host");
      peerHeaders.delete("content-length");
      peerHeaders.delete("transfer-encoding");
      if (env.COORD_INGRESS_TOKEN) peerHeaders.set("x-origin-auth", env.COORD_INGRESS_TOKEN);
      peerHeaders.set("Authorization", `Bearer ${peerToken}`);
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

    // Build forwarded headers: inject auth, strip Cloudflare/private headers
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("content-length");
    headers.delete("transfer-encoding");
    if (env.COORD_INGRESS_TOKEN) headers.set("x-origin-auth", env.COORD_INGRESS_TOKEN);
    if (env.DAEMON_AUTH_HEADER) headers.set("Authorization", env.DAEMON_AUTH_HEADER);

    // WebSocket upgrade: passthrough to first available provider
    if (request.headers.get("upgrade") === "websocket") {
      for (const provider of PROVIDERS) {
        try {
          return fetch(provider.url + targetPath, {
            method: request.method,
            headers,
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
    const init = { method: request.method, headers };
    if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
      init.body = request.body;
    }

    let lastError = null;

    for (const provider of PROVIDERS) {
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
