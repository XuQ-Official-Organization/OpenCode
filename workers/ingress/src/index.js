// Cloudflare Worker ingress (Phase B1) — public edge proxy to the private
// Node origin. The Worker does not replace or validate OpenCode client auth:
// OpenCode owns Basic credentials, one-time pairing redemption, and paired
// session tokens. The Worker injects a private ORIGIN_AUTH_TOKEN that clients
// cannot supply, plus Cloudflare-observed client IP/forwarding metadata. The
// Node origin validates and strips that token before forwarding the original
// Authorization/Cookie/protocol headers to the loopback-only daemon.
//
// /livez is process liveness. /healthz probes Node ingress /healthz with the
// private origin token; Node ingress then probes daemon /api/info with the
// daemon-only Basic credential. No Worker/account/route/secret/deployment is
// created until the explicit G3/G6 approvals.

const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

const json = (obj, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", ...SECURITY_HEADERS, ...extraHeaders },
  });

// Best-effort per-isolate rate limiter. NOTE: isolates are ephemeral and
// sharded — authoritative limits belong in Cloudflare rate-limiting rules
// (manifest in wrangler.toml, applied at G3); this is a cheap backstop.
// Memory is bounded (§5.2 resource exhaustion): timestamps are not stored
// beyond max+1 per key (over-limit requests are rejected without growing
// the array), and at most RATE_LIMIT_MAX_TRACKED_KEYS keys are retained —
// the oldest tracked key is evicted when a new key would exceed the cap,
// so IP rotation cannot grow isolate memory without bound.
const hits = new Map();
export const RATE_LIMIT_MAX_TRACKED_KEYS = 4096;
function rateLimited(key, { max = 120, windowMs = 60_000 } = {}, now = Date.now()) {
  let arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length === 0) hits.delete(key); // expire stale key; re-insertion below refreshes order
  if (arr.length > max) {
    hits.set(key, arr);
    return true; // already over limit: reject without storing another timestamp
  }
  arr.push(now);
  if (!hits.has(key) && hits.size >= RATE_LIMIT_MAX_TRACKED_KEYS) {
    hits.delete(hits.keys().next().value); // evict oldest tracked key
  }
  hits.set(key, arr);
  return arr.length > max;
}

/**
 * Core handler with injectable fetch (for local unit tests).
 * env: { ORIGIN_AUTH_TOKEN,
 *        ORIGIN_URL, ORIGIN_HEALTH_PATH?, UPSTREAM_TIMEOUT_MS?,
 *        MAX_BODY_BYTES?, RATE_LIMIT_MAX?, ALLOWED_HOSTS? }
 */
export const MAX_BODY_BYTES = 1_048_576;

function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// Origin/host policy: the Worker is only ever reached on its configured public
// hostnames. ORIGIN_URL must be HTTPS (TLS to a Render or tunnel endpoint)
// unless it points at loopback (local development only). If ALLOWED_HOSTS is present,
// it must be a non-empty comma-separated list of plain hostnames; malformed
// entries and explicit empty values fail closed. Omission is allowed only
// for local development and must not be used for a public deployment.
function originPolicyViolation(request, env) {
  if (env.ORIGIN_URL) {
    let parsed;
    try { parsed = new URL(env.ORIGIN_URL); } catch { return "origin_not_configured"; }
    const host = parsed.hostname.toLowerCase();
    const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
    if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") return "origin_invalid_config";
    if (parsed.protocol !== "https:" && !isLoopback) return "origin_not_https";
  }
  if (Object.prototype.hasOwnProperty.call(env, "ALLOWED_HOSTS")) {
    if (typeof env.ALLOWED_HOSTS !== "string") return "host_allowlist_invalid_config";
    const entries = env.ALLOWED_HOSTS.split(",").map((s) => s.trim().toLowerCase());
    if (entries.length === 0 || entries.some((host) =>
      !host || host.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/.test(host)
    )) return "host_allowlist_invalid_config";
    const host = new URL(request.url).hostname.toLowerCase();
    if (!entries.includes(host)) return "host_not_allowed";
  }
  return null;
}

export async function handleRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);

  // Health contract (§7 B5): GET /livez = Worker liveness only. GET /healthz
  // probes the real Node ingress with the private origin token. The Node
  // ingress then probes the daemon with its separate Basic credential.
  if (request.method === "GET" && url.pathname === "/livez") {
    return json({ status: "ok", liveness: true, service: "opencode-ingress-worker" });
  }
  const policyViolation = originPolicyViolation(request, env);
  if (policyViolation) return json({ error: policyViolation }, 403);

  if (request.method === "GET" && url.pathname === "/healthz") {
    if (!env.ORIGIN_URL) return json({ status: "degraded", ready: false, reason: "origin_not_configured", service: "opencode-ingress-worker" }, 503);
    const origin = env.ORIGIN_URL.replace(/\/$/, "");
    const healthPath = env.ORIGIN_HEALTH_PATH ?? "/healthz";
    if (typeof env.ORIGIN_AUTH_TOKEN !== "string" || env.ORIGIN_AUTH_TOKEN.length < 32) return json({ status: "degraded", ready: false, reason: "origin_auth_not_configured", service: "opencode-ingress-worker" }, 503);
    const timeoutMs = positiveNumber(env.UPSTREAM_TIMEOUT_MS ?? 5_000, 5_000);
    const ctrl = new AbortController();
    let timer;
    try {
      timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const up = await fetchImpl(origin + healthPath, { method: "GET", headers: { "x-origin-auth": env.ORIGIN_AUTH_TOKEN }, signal: ctrl.signal, redirect: "manual" });
      if (!up.ok) return json({ status: "degraded", ready: false, reason: "upstream_unhealthy", upstreamStatus: up.status, service: "opencode-ingress-worker" }, 502);
      return json({ status: "ok", ready: true, upstream: true, service: "opencode-ingress-worker" });
    } catch (e) {
      return json({ status: "degraded", ready: false, reason: "upstream_unreachable", service: "opencode-ingress-worker" }, 502);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  const clientKey = request.headers.get("cf-connecting-ip") ?? "unknown";
  // Rate limiting (§7 B7): when the edge binding is configured it is the
  // enforcement layer (with the zone http_ratelimit ruleset from
  // buildRateLimitPlan as the account-global layer). The isolate-local Map
  // below is ONLY a best-effort backstop for when no binding is configured
  // (e.g. local tests) — it is per-isolate and is never claimed as
  // distributed protection. A binding error falls back to the bounded
  // isolate limiter rather than failing open.
  let limited = false;
  if (env.EDGE_RATE_LIMITER && typeof env.EDGE_RATE_LIMITER.limit === "function") {
    try {
      const verdict = await env.EDGE_RATE_LIMITER.limit({ key: clientKey });
      limited = !verdict?.success;
    } catch {
      limited = rateLimited(clientKey, { max: positiveNumber(env.RATE_LIMIT_MAX ?? 120, 120) });
    }
  } else {
    limited = rateLimited(clientKey, { max: positiveNumber(env.RATE_LIMIT_MAX ?? 120, 120) });
  }
  if (limited) {
    return json({ error: "rate_limited" }, 429);
  }

  if (!env.ORIGIN_URL) return json({ error: "origin_not_configured" }, 500);
  if (typeof env.ORIGIN_AUTH_TOKEN !== "string" || env.ORIGIN_AUTH_TOKEN.length < 32) {
    return json({ error: "origin_auth_not_configured" }, 503);
  }

  // WebSocket upgrade: the private origin token is attached below. Pass the upgrade through
  // to the origin (Workers fetch proxies WS handshakes natively); never
  // try to consume a body for upgrade requests.
  const isUpgrade = (request.headers.get("upgrade") ?? "").toLowerCase() === "websocket";

  const origin = env.ORIGIN_URL.replace(/\/$/, "");
  const target = origin + url.pathname + url.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
  // Never trust caller-supplied origin credentials or client IP metadata.
  // The Worker injects its private token and Cloudflare-observed client IP.
  headers.delete("x-origin-auth");
  headers.delete("x-client-ip");
  headers.set("x-origin-auth", env.ORIGIN_AUTH_TOKEN);
  headers.set("x-client-ip", clientKey);
  headers.set("x-forwarded-host", request.headers.get("host") ?? url.host);
  headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
  const init = { method: request.method, headers, redirect: "manual" };

  // True bounded streaming (§3.4): the request body is piped through a
  // counting transform straight into the upstream fetch — never buffered
  // whole in the isolate, so isolate memory stays O(chunk), not O(body).
  // The chunk that crosses the cap is NOT forwarded: the transform errors
  // the stream instead, which aborts the pending upstream fetch and is
  // mapped to 413 below. A declared Content-Length over the cap is still
  // refused before any fetch. Honest trade-off: with streaming the upstream
  // may receive up to `cap` bytes before the abort lands — it never
  // receives a complete oversize body, and the node-local ingress
  // independently enforces the same cap while reading (defense in depth).
  let bodyCap = null;
  let oversize = false;
  if (!isUpgrade && !["GET", "HEAD"].includes(request.method)) {
    const cap = positiveNumber(env.MAX_BODY_BYTES ?? MAX_BODY_BYTES, MAX_BODY_BYTES);
    bodyCap = cap;
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > cap) return json({ error: "payload_too_large", maxBodyBytes: cap }, 413);
    if (typeof request.body?.pipeThrough === "function") {
      let total = 0;
      const counting = new TransformStream({
        transform(chunk, controller) {
          total += chunk.byteLength;
          if (total > cap) {
            oversize = true;
            controller.error(new Error("payload_too_large"));
            return;
          }
          controller.enqueue(chunk);
        },
      });
      init.body = request.body.pipeThrough(counting);
      // undici requires duplex:"half" for streamed bodies; other runtimes
      // ignore the unknown init member (WebIDL dictionary semantics).
      init.duplex = "half";
    } else if (request.body) {
      // Doubles without a readable stream: bounded read + post-read check.
      // Never taken by the Workers runtime, where bodies are streams.
      const buf = await request.arrayBuffer();
      if (buf.byteLength > cap) return json({ error: "payload_too_large", maxBodyBytes: cap }, 413);
      init.body = buf;
    }
  }

  // Timeout bounds the fetch until response headers arrive; cleared right
  // after so long-lived streaming/SSE bodies are not aborted mid-stream.
  // The client's own cancellation signal is linked too: a disconnect before
  // upstream headers aborts the pending fetch instead of leaving it running.
  const timeoutMs = positiveNumber(env.UPSTREAM_TIMEOUT_MS ?? 30_000, 30_000);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const signals = [ctrl.signal];
  if (request.signal) signals.push(request.signal);
  init.signal = typeof AbortSignal.any === "function" ? AbortSignal.any(signals) : ctrl.signal;

  let upstream;
  try {
    upstream = await fetchImpl(target, init);
  } catch (e) {
    clearTimeout(timer);
    // A request-body stream errored by the counting transform surfaces as
    // a fetch rejection before upstream headers arrive: that is our own
    // cap enforcement, not an upstream outage — answer 413, not 502.
    if (oversize) return json({ error: "payload_too_large", maxBodyBytes: bodyCap }, 413);
    return json({ error: "upstream_unavailable" }, 502);
  }
  clearTimeout(timer);

  const respHeaders = new Headers(upstream.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) respHeaders.set(k, v);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders,
  });
}

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env);
  },
};
