// Cloudflare Worker ingress (Phase B1) — edge auth + proxy to the origin node.
// CODE PREPARED ONLY: no account, route, secret, or deployment exists until
// G3/G6 approval (account auxqent@gmail.com, user-owned). A Worker hostname
// alone is NOT authentication: every data route requires Bearer
// (env.INGRESS_TOKEN) or Basic (env.OPENCODE_BASIC_PASSWORD[/_USERNAME],
// official-client pairing compat), compared in constant time. A 1 MiB body
// cap matches the local ingress. /healthz is unauthenticated (liveness probes
// cannot present credentials) but probes the ACTUAL upstream — the Worker
// never reports healthy merely because its handler is running. The origin
// (authenticated ingress on the node, reached via tunnel) must additionally
// enforce its own auth — defense in depth.

const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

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
 * env: { INGRESS_TOKEN, OPENCODE_BASIC_PASSWORD?, OPENCODE_BASIC_USERNAME?,
 *        ORIGIN_URL, ORIGIN_HEALTH_PATH?, UPSTREAM_TIMEOUT_MS?,
 *        MAX_BODY_BYTES?, RATE_LIMIT_MAX?, ALLOWED_HOSTS? }
 */
export const MAX_BODY_BYTES = 1_048_576;

function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function authorized(request, env) {
  const auth = request.headers.get("authorization") ?? "";
  const scheme = auth.toLowerCase();
  if (scheme.startsWith("bearer ") && env.INGRESS_TOKEN) {
    return timingSafeEqualStr(auth.slice(7), env.INGRESS_TOKEN);
  }
  if (scheme.startsWith("basic ") && env.OPENCODE_BASIC_PASSWORD) {
    let decoded = "";
    try { decoded = atob(auth.slice(6)); } catch { return false; }
    const idx = decoded.indexOf(":");
    if (idx < 0) return false;
    const user = decoded.slice(0, idx);
    const pass = decoded.slice(idx + 1);
    const userOk = env.OPENCODE_BASIC_USERNAME ? timingSafeEqualStr(user, env.OPENCODE_BASIC_USERNAME) : user.length > 0;
    return userOk && timingSafeEqualStr(pass, env.OPENCODE_BASIC_PASSWORD);
  }
  return false;
}

// Origin/host policy: the Worker is only ever reached on its configured public
// hostnames. ORIGIN_URL must be HTTPS (TLS to the tunnel endpoint) unless it
// points at loopback (local development only). When ALLOWED_HOSTS is set
// (comma-separated), the incoming Host must match one entry.
function originPolicyViolation(request, env) {
  if (env.ORIGIN_URL) {
    let parsed;
    try { parsed = new URL(env.ORIGIN_URL); } catch { return "origin_not_configured"; }
    const host = parsed.hostname.toLowerCase();
    const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
    if (parsed.protocol !== "https:" && !isLoopback) return "origin_not_https";
  }
  if (env.ALLOWED_HOSTS) {
    const allowed = env.ALLOWED_HOSTS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    const host = (request.headers.get("host") ?? new URL(request.url).host).toLowerCase();
    if (allowed.length > 0 && !allowed.includes(host)) return "host_not_allowed";
  }
  return null;
}

export async function handleRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);

  // Health contract (§7 B5): GET /livez = Worker liveness only (never probes
  // upstream). GET /healthz = readiness: probes the real upstream and only
  // reports ok/ready when the daemon responds — an unauthenticated 200 never
  // masks a dead daemon. Both precede auth/rate-limit (probe traffic).
  if (request.method === "GET" && url.pathname === "/livez") {
    return json({ status: "ok", liveness: true, service: "opencode-ingress-worker" });
  }
  if (request.method === "GET" && url.pathname === "/healthz") {
    if (!env.ORIGIN_URL) return json({ status: "degraded", ready: false, reason: "origin_not_configured", service: "opencode-ingress-worker" }, 503);
    const origin = env.ORIGIN_URL.replace(/\/$/, "");
    const healthPath = env.ORIGIN_HEALTH_PATH ?? "/api/info";
    const timeoutMs = positiveNumber(env.UPSTREAM_TIMEOUT_MS ?? 5_000, 5_000);
    const ctrl = new AbortController();
    let timer;
    try {
      timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const up = await fetchImpl(origin + healthPath, { method: "GET", signal: ctrl.signal, redirect: "manual" });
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

  if (!authorized(request, env)) {
    return json({ error: "unauthorized" }, 401, { "www-authenticate": 'Bearer, Basic realm="opencode"' });
  }

  const violation = originPolicyViolation(request, env);
  if (violation) return json({ error: violation }, 403);

  if (!env.ORIGIN_URL) {
    return json({ error: "origin_not_configured" }, 500);
  }

  // WebSocket upgrade: auth already enforced above. Pass the upgrade through
  // to the origin (Workers fetch proxies WS handshakes natively); never
  // try to consume a body for upgrade requests.
  const isUpgrade = (request.headers.get("upgrade") ?? "").toLowerCase() === "websocket";

  const origin = env.ORIGIN_URL.replace(/\/$/, "");
  const target = origin + url.pathname + url.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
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
