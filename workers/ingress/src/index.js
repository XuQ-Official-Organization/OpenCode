// Cloudflare Worker ingress (Phase B1) — edge auth + proxy to the origin node.
// CODE PREPARED ONLY: no account, route, secret, or deployment exists until
// G3/G6 approval (account auxqent@gmail.com, user-owned). A Worker hostname
// alone is NOT authentication: every non-health route requires a Bearer
// token (env.INGRESS_TOKEN, a Worker secret) compared in constant time.
// The origin (loopback daemon on the node, reached via tunnel/private
// networking) must additionally enforce its own auth — defense in depth.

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
export async function handleRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/healthz") {
    return json({ status: "ok", service: "opencode-ingress-worker" });
  }

  const clientKey = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (rateLimited(clientKey, { max: Number(env.RATE_LIMIT_MAX ?? 120) })) {
    return json({ error: "rate_limited" }, 429);
  }

  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!env.INGRESS_TOKEN || !timingSafeEqualStr(token, env.INGRESS_TOKEN)) {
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
    init.body = await request.arrayBuffer();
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
