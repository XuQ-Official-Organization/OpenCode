// Cloudflare Worker ingress (Phase B1) — edge auth + proxy to the origin node.
// CODE PREPARED ONLY: no account, route, secret, or deployment exists until
// G3/G6 approval (account auxqent@gmail.com, user-owned). A Worker hostname
// alone is NOT authentication: every non-health route requires Bearer
// (env.INGRESS_TOKEN) or Basic (env.OPENCODE_BASIC_PASSWORD[/_USERNAME],
// official-client pairing compat), compared in constant time. A 1 MiB body
// cap matches the local ingress. /healthz probes the ACTUAL upstream — the
// Worker never reports healthy merely because its handler is running.
// The origin (authenticated ingress on the node, reached via tunnel) must
// additionally enforce its own auth — defense in depth.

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

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", ...SECURITY_HEADERS },
  });

// Best-effort per-isolate rate limiter. NOTE: isolates are ephemeral and
// sharded — authoritative limits belong in Cloudflare rate-limiting rules
// (configured at G3); this is a cheap backstop, not the control.
const hits = new Map();
function rateLimited(key, { max = 120, windowMs = 60_000 } = {}, now = Date.now()) {
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > max;
}

/**
 * Core handler with injectable fetch (for local unit tests).
 * env: { INGRESS_TOKEN, ORIGIN_URL, RATE_LIMIT_MAX? }
 */
export const MAX_BODY_BYTES = 1_048_576;

function authorized(request, env) {
  const auth = request.headers.get("authorization") ?? "";
  if (auth.startsWith("Bearer ") && env.INGRESS_TOKEN) {
    return timingSafeEqualStr(auth.slice(7), env.INGRESS_TOKEN);
  }
  if (auth.startsWith("Basic ") && env.OPENCODE_BASIC_PASSWORD) {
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

export async function handleRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/healthz") {
    if (!env.ORIGIN_URL) return json({ status: "degraded", reason: "origin_not_configured", service: "opencode-ingress-worker" }, 503);
    const origin = env.ORIGIN_URL.replace(/\/$/, "");
    const healthPath = env.ORIGIN_HEALTH_PATH ?? "/api/info";
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5_000);
      const up = await fetchImpl(origin + healthPath, { method: "GET", signal: ctrl.signal, redirect: "manual" });
      clearTimeout(timer);
      if (!up.ok) return json({ status: "degraded", reason: "upstream_unhealthy", upstreamStatus: up.status, service: "opencode-ingress-worker" }, 502);
      return json({ status: "ok", upstream: true, service: "opencode-ingress-worker" });
    } catch (e) {
      return json({ status: "degraded", reason: "upstream_unreachable", detail: String(e?.message ?? e), service: "opencode-ingress-worker" }, 502);
    }
  }

  const clientKey = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (rateLimited(clientKey, { max: Number(env.RATE_LIMIT_MAX ?? 120) })) {
    return json({ error: "rate_limited" }, 429);
  }

  if (!authorized(request, env)) {
    return json({ error: "unauthorized" }, 401);
  }

  if (!env.ORIGIN_URL) {
    return json({ error: "origin_not_configured" }, 500);
  }

  const origin = env.ORIGIN_URL.replace(/\/$/, "");
  const target = origin + url.pathname + url.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
  const init = { method: request.method, headers, redirect: "manual" };
  if (!["GET", "HEAD"].includes(request.method)) {
    const cap = Number(env.MAX_BODY_BYTES ?? MAX_BODY_BYTES);
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > cap) return json({ error: "payload_too_large", maxBodyBytes: cap }, 413);
    const buf = await request.arrayBuffer();
    if (buf.byteLength > cap) return json({ error: "payload_too_large", maxBodyBytes: cap }, 413);
    init.body = buf;
  }
  let upstream;
  try {
    upstream = await fetchImpl(target, init);
  } catch (e) {
    return json({ error: "upstream_unavailable", detail: String(e?.message ?? e) }, 502);
  }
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
