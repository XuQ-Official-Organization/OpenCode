// Node ingress server (WS-09): private origin-authenticated proxy between
// Cloudflare Worker and the loopback-only OpenCode daemon. The Worker adds a
// secret x-origin-auth header that clients never receive. This server validates
// that header, strips it, and preserves the original OpenCode Authorization,
// Cookie, and protocol headers for the daemon. OpenCode itself owns Basic auth,
// one-time pairing-code redemption, and paired session tokens.
//
// Health contract: GET /livez is public process liveness only. GET /healthz
// requires the private origin token and probes daemon /api/info with the
// daemon-only Basic credential. Worker /healthz adds the origin token.
// WebSocket upgrades use the same origin-token gate and preserve the client's
// OpenCode session Authorization header while stripping private origin metadata.


import { createServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { connect as netConnect } from "node:net";
import { createHash, timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

function tokenEquals(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string" || provided.length === 0) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function createIngressServer({ upstreamPort, upstreamHost = "127.0.0.1", upstreamHealthPath = "/api/info", healthTimeoutMs = 5_000, upstreamTimeoutMs = 30_000, originAuthToken, daemonAuthHeader, monitorToken, tls = null, maxBodyBytes = 1_048_576, rateLimit = { max: 120, windowMs: 60_000 }, fetchImpl = fetch, monitor = null, originAuthOptional = false, contentReady = null, peerUpstreamPort = null, peerUpstreamHost = "127.0.0.1", peerMaxBodyBytes = 128 * 1024 * 1024 } = {}) {
  // tls: { key, cert } (PEM strings/Buffers from the node's secret store).
  // When provided, the public side terminates TLS here and forwards plain
  // HTTP to the loopback daemon. Without tls the server is plain HTTP and
  // MUST sit behind a tunnel/TLS terminator (validateEndpointConfig enforces
  // https/wss at the endpoint level) — tests use both modes explicitly.
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65_535) throw new TypeError("upstreamPort required");
  // The daemon is a loopback-only upstream by architecture. Refuse a
  // non-loopback upstream host at construction rather than silently
  // proxying credentials/bodies to an arbitrary internal/public service.
  const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
  if (!LOOPBACK_HOSTS.has(upstreamHost)) throw new TypeError("upstreamHost must be loopback (127.0.0.1, localhost, or ::1)");
  const upstreamHostForUrl = upstreamHost === "::1" ? "[::1]" : upstreamHost;
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes <= 0) throw new TypeError("maxBodyBytes must be a positive integer");
  if (typeof upstreamHealthPath !== "string" || !upstreamHealthPath.startsWith("/") || /[\s\0]/.test(upstreamHealthPath)) {
    throw new TypeError("upstreamHealthPath must be an absolute path without whitespace");
  }
  if (!Number.isFinite(healthTimeoutMs) || healthTimeoutMs <= 0) throw new TypeError("healthTimeoutMs must be a positive number");
  if (!Number.isFinite(upstreamTimeoutMs) || upstreamTimeoutMs <= 0) throw new TypeError("upstreamTimeoutMs must be a positive number");
  if (peerUpstreamPort !== null) {
    if (!Number.isInteger(peerUpstreamPort) || peerUpstreamPort < 1 || peerUpstreamPort > 65_535) {
      throw new TypeError("peerUpstreamPort must be an integer 1..65535 when supplied");
    }
    if (!LOOPBACK_HOSTS.has(peerUpstreamHost)) throw new TypeError("peerUpstreamHost must be loopback (the peer never binds publicly)");
  }
  if (!Number.isFinite(peerMaxBodyBytes) || peerMaxBodyBytes <= 0) throw new TypeError("peerMaxBodyBytes must be a positive number");
  if (!rateLimit || !Number.isFinite(rateLimit.max) || rateLimit.max <= 0 || !Number.isFinite(rateLimit.windowMs) || rateLimit.windowMs <= 0) {
    throw new TypeError("rateLimit.max and rateLimit.windowMs must be positive numbers");
  }
  if (typeof originAuthToken !== "string" || originAuthToken.length < 32) {
    throw new TypeError("originAuthToken is required and must be at least 32 characters");
  }
  if (contentReady !== null && typeof contentReady !== "function") {
    throw new TypeError("contentReady must be a function or null");
  }
  if (typeof daemonAuthHeader !== "string" || !/^Basic [A-Za-z0-9+/]+={0,2}$/.test(daemonAuthHeader)) {
    throw new TypeError("daemonAuthHeader is required and must be a precomputed Basic auth header");
  }
  if (monitorToken !== undefined && (typeof monitorToken !== "string" || monitorToken.length < 32)) {
    throw new TypeError("monitorToken must be at least 32 characters when supplied");
  }
  const hits = new Map(); // ip -> [timestamps]
  // Bounded memory (§5.2): no timestamp storage beyond max+1 per ip, and at
  // most MAX_TRACKED_KEYS ips retained (oldest evicted) — IP rotation must
  // not grow server memory without bound. Decisions identical to the
  // unbounded form: the (max+1)-th request in-window is the first rejected.
  const MAX_TRACKED_KEYS = 4096;

  function rateLimited(ip, now = Date.now()) {
    let arr = (hits.get(ip) ?? []).filter((t) => now - t < rateLimit.windowMs);
    if (arr.length === 0) hits.delete(ip); // expire stale entry; re-insertion below refreshes order
    if (arr.length > rateLimit.max) {
      hits.set(ip, arr);
      return true; // already over limit: reject without storing another timestamp
    }
    arr.push(now);
    if (!hits.has(ip) && hits.size >= MAX_TRACKED_KEYS) {
      hits.delete(hits.keys().next().value); // evict oldest tracked ip
    }
    hits.set(ip, arr);
    return arr.length > rateLimit.max;
  }

  function authorizedOrigin(req) {
    if (originAuthOptional) return true;
    return tokenEquals(req.headers["x-origin-auth"], originAuthToken);
  }

  function authorizedMonitor(req) {
    if (!monitorToken) return false;
    const h = req.headers.authorization ?? "";
    return h.toLowerCase().startsWith("bearer ") && tokenEquals(h.slice(7), monitorToken);
  }

  function forwardedHeaders(req) {
    const blocked = new Set([
      "host", "connection", "content-length", "transfer-encoding", "keep-alive",
      "proxy-authenticate", "proxy-authorization", "te", "trailer", "upgrade",
      "x-origin-auth", "x-client-ip", "cf-connecting-ip", "cf-ray", "cf-visitor",
    ]);
    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (blocked.has(name) || value === undefined) continue;
      headers[name] = Array.isArray(value) ? value.join(", ") : value;
    }
    headers["x-forwarded-for"] = req.headers["x-client-ip"] ?? req.socket.remoteAddress ?? "unknown";
    return headers;
  }

  async function proxyUpstream({ targetPort, targetHost = upstreamHost, targetPath, req, res, maxBodyBytes: cap = maxBodyBytes }) {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > cap) {
      res.writeHead(413, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "payload_too_large", maxBodyBytes: cap }));
    }
    let bodyTooLarge = false;
    const needsBody = !["GET", "HEAD"].includes(req.method);
    const body = needsBody
      ? Readable.toWeb(Readable.from((async function* () {
        let total = 0;
        for await (const c of req) {
          total += c.length;
          if (total > cap) {
            bodyTooLarge = true;
            throw new Error("request-body-cap-exceeded");
          }
          yield c;
        }
      })()))
      : undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), upstreamTimeoutMs);
    const onClientClose = () => ctrl.abort();
    res.once("close", onClientClose);
    const targetHostForUrl = targetHost === "::1" ? "[::1]" : targetHost;
    let up;
    try {
      up = await fetchImpl(`http://${targetHostForUrl}:${targetPort}${targetPath}`, {
        method: req.method,
        headers: forwardedHeaders(req),
        body,
        duplex: "half",
        signal: ctrl.signal,
      });
    } catch {
      clearTimeout(timer);
      res.off("close", onClientClose);
      if (!res.writableEnded && !res.destroyed) {
        res.writeHead(bodyTooLarge ? 413 : 502, { "Content-Type": "application/json" });
        return res.end(JSON.stringify(bodyTooLarge
          ? { error: "payload_too_large", maxBodyBytes: cap }
          : { error: "upstream_unavailable" }));
      }
      return;
    }
    clearTimeout(timer);
    const respHeaders = {
      "Content-Type": up.headers?.get?.("content-type") ?? "application/octet-stream",
    };
    const cacheControl = up.headers?.get?.("cache-control");
    if (cacheControl) respHeaders["Cache-Control"] = cacheControl;
    try {
      if (up.body && typeof up.body.getReader === "function") {
        res.writeHead(up.status, respHeaders);
        await pipeline(Readable.fromWeb(up.body), res);
      } else if (up.body && typeof up.body.pipe === "function") {
        res.writeHead(up.status, respHeaders);
        await pipeline(up.body, res);
      } else if (typeof up.arrayBuffer === "function") {
        const text = Buffer.from(await up.arrayBuffer());
        res.writeHead(up.status, respHeaders);
        res.end(text);
      } else {
        res.writeHead(up.status, respHeaders);
        res.end();
      }
    } catch {
      if (!res.headersSent && !res.destroyed && !res.writableEnded) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "upstream_unavailable" }));
      } else if (!res.writableEnded) {
        res.destroy();
      }
    } finally {
      res.off("close", onClientClose);
    }
  }

  const requestHandler = async (req, res) => {
    // Client aborts surface as stream errors. Capture them at the boundary:
    // an unhandled incoming-message error would otherwise escape as an
    // uncaught exception before the proxied-body generator is pulled.
    req.on("error", () => {});
    res.on("error", () => {});
    const url = new URL(req.url, "http://ingress.local");
    if (req.method === "GET" && url.pathname === "/livez") {
      // Liveness: this process is up. Deliberately does NOT probe upstream.
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ status: "ok", service: "ingress", liveness: true }));
    }
    if (req.method === "GET" && url.pathname === "/readyz") {
      // Content readiness: this node's content-sync store holds a verified
      // ready marker (manifest + encrypted blobs replicated to B2/Proton).
      // Public: readiness is non-secret and is consumed by the Cloudflare
      // Worker's /readyz gate. When content sync is not configured on this
      // node the gate is open (no content requirement).
      let ready = true;
      let reason = "content sync not configured";
      if (contentReady) {
        try {
          const result = await contentReady();
          ready = result.ready === true;
          reason = result.reason ?? (ready ? "content ready" : "content not ready");
        } catch (e) {
          ready = false;
          reason = String(e?.message ?? e);
        }
      }
      res.writeHead(ready ? 200 : 503, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ status: ready ? "ok" : "degraded", service: "ingress", ready, reason }));
    }
    if (req.method === "GET" && url.pathname === "/healthz") {
      if (!authorizedOrigin(req)) { res.writeHead(401, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: "origin_unauthorized" })); }
      // Readiness: probe the real upstream daemon before advertising ready.
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), healthTimeoutMs);
      try {
        const up = await fetchImpl(`http://${upstreamHostForUrl}:${upstreamPort}${upstreamHealthPath}`, { method: "GET", headers: { authorization: daemonAuthHeader }, signal: ctrl.signal });
        clearTimeout(timer);
        if (!up.ok) {
          res.writeHead(502, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ status: "degraded", service: "ingress", ready: false, reason: "upstream_unhealthy", upstreamStatus: up.status }));
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ status: "ok", service: "ingress", ready: true, upstream: true }));
      } catch {
        clearTimeout(timer);
        res.writeHead(503, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ status: "degraded", service: "ingress", ready: false, reason: "upstream_unreachable" }));
      }
    }
    if (req.method === "GET" && url.pathname === "/monitor") {
      if (!monitor || typeof monitor.snapshot !== "function" || !monitorToken) {
        res.writeHead(404, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "not_found" }));
      }
      if (!authorizedOrigin(req) || !authorizedMonitor(req)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "unauthorized" }));
      }
      const snap = monitor.snapshot();
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ status: "ok", service: "ingress-monitor", ...snap }));
    }
    if (!authorizedOrigin(req)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "origin_unauthorized" }));
    }
    if (rateLimited(req.headers["x-client-ip"] ?? req.socket.remoteAddress ?? "unknown")) {
      res.writeHead(429, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "rate_limited" }));
    }
    // Peer-node route: authenticated proxy to the loopback peer object store.
    // The peer never binds publicly, so /peer/* is the ingress/tunnel route.
    // The client's Authorization header (Bearer <peer token>) is preserved;
    // the private x-origin-auth is stripped by forwardedHeaders. The leading
    // /peer/ prefix is stripped before reaching the peer, which routes on
    // /objects/*, /authority, /checkpoint-manifest.
    if (peerUpstreamPort !== null && url.pathname.startsWith("/peer/")) {
      const peerPath = url.pathname.replace(/^\/peer\//, "/") + url.search;
      await proxyUpstream({
        targetPort: peerUpstreamPort, targetHost: peerUpstreamHost, targetPath: peerPath,
        req, res, maxBodyBytes: peerMaxBodyBytes,
      });
      return;
    }
    // Proxy to loopback upstream (daemon never binds publicly).
    // Refuse oversized declared payloads immediately. Other request bodies
    // stream to the daemon with backpressure instead of being buffered whole;
    // the counting generator enforces the same cap for chunked/undeclared
    // bodies and aborts the exchange on overflow.
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > maxBodyBytes) {
      res.writeHead(413, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "payload_too_large", maxBodyBytes }));
    }
    let bodyTooLarge = false;
    const needsBody = !["GET", "HEAD"].includes(req.method);
    const body = needsBody
      ? Readable.toWeb(Readable.from((async function* () {
        let total = 0;
        for await (const c of req) {
          total += c.length;
          if (total > maxBodyBytes) {
            bodyTooLarge = true;
            throw new Error("request-body-cap-exceeded");
          }
          yield c;
        }
      })()))
      : undefined;
    // Upstream timeout bounds the fetch until response headers arrive
    // (parity with the Worker), then clears so streaming/SSE bodies are
    // never aborted mid-stream. A client disconnect before headers (or
    // mid-body, via the retained close handler below) also
    // aborts the pending upstream request instead of leaving it running.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), upstreamTimeoutMs);
    const onClientClose = () => ctrl.abort();
    res.once("close", onClientClose);
    let up;
    try {
      // Forward the client's headers as-is to the upstream daemon.
      // The daemon handles its own authentication (Basic auth, pairing codes,
      // session tokens). The ingress does not modify or override any auth
      // headers so the OpenCode Play Store app can connect directly.
      up = await fetchImpl(`http://${upstreamHostForUrl}:${upstreamPort}${url.pathname}${url.search}`, {
        method: req.method,
        headers: forwardedHeaders(req),
        body,
        duplex: "half",
        signal: ctrl.signal,
      });
    } catch {
      clearTimeout(timer);
      res.off("close", onClientClose);
      if (!res.writableEnded && !res.destroyed) {
        res.writeHead(bodyTooLarge ? 413 : 502, { "Content-Type": "application/json" });
        return res.end(JSON.stringify(bodyTooLarge
          ? { error: "payload_too_large", maxBodyBytes }
          : { error: "upstream_unavailable" }));
      }
      return;
    }
    clearTimeout(timer);
    // Keep the client-close abort linked through the response phase too
    // (not just until headers): a mid-body disconnect aborts the upstream
    // fetch explicitly, in addition to pipeline() destroying the source
    // stream when the destination closes. Removed in the finally below.
    // Stream the upstream response instead of buffering it whole: SSE and
    // other long-lived/chunked daemon responses must reach the client as
    // they are produced, not after the daemon finishes.
    const respHeaders = {
      "Content-Type": up.headers?.get?.("content-type") ?? "application/octet-stream",
    };
    const cacheControl = up.headers?.get?.("cache-control");
    if (cacheControl) respHeaders["Cache-Control"] = cacheControl;
    try {
      if (up.body && typeof up.body.getReader === "function") {
        res.writeHead(up.status, respHeaders);
        await pipeline(Readable.fromWeb(up.body), res);
      } else if (up.body && typeof up.body.pipe === "function") {
        res.writeHead(up.status, respHeaders);
        await pipeline(up.body, res);
      } else if (typeof up.arrayBuffer === "function") {
        const text = Buffer.from(await up.arrayBuffer());
        res.writeHead(up.status, respHeaders);
        res.end(text);
      } else {
        res.writeHead(up.status, respHeaders);
        res.end();
      }
    } catch {
      if (!res.headersSent && !res.destroyed && !res.writableEnded) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "upstream_unavailable" }));
      } else if (!res.writableEnded) {
        // Destroy plainly: passing the raw upstream error would emit its
        // message/stack on the response stream for any downstream logger.
        res.destroy();
      }
    } finally {
      res.off("close", onClientClose);
    }
  };

  const safeRequestHandler = (req, res) => {
    Promise.resolve(requestHandler(req, res)).catch(() => {
      try { if (!res.writableEnded) res.destroy(); } catch { /* socket already gone */ }
    });
  };
  const server = tls ? createHttpsServer({ key: tls.key, cert: tls.cert }, safeRequestHandler) : createServer(safeRequestHandler);

  // WebSocket upgrade: auth first, then raw pipe to upstream (no HTTP parsing).
  server.on("upgrade", (req, socket, head) => {
    if (rateLimited(req.headers["x-client-ip"] ?? req.socket.remoteAddress ?? "unknown")) {
      socket.write("HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
      return;
    }
    if (!authorizedOrigin(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
      return;
    }
    // Bound only the CONNECT phase; the established tunnel may idle forever.
    const connectTimer = setTimeout(() => upstream.destroy(), upstreamTimeoutMs);
    const upstream = netConnect(upstreamPort, upstreamHost, () => {
      clearTimeout(connectTimer);
      const upstreamHeaders = { ...req.headers };
      delete upstreamHeaders["x-origin-auth"];
      delete upstreamHeaders["x-client-ip"];
      delete upstreamHeaders["cf-connecting-ip"];
      delete upstreamHeaders["cf-ray"];
      delete upstreamHeaders["cf-visitor"];
      upstreamHeaders["x-forwarded-for"] = req.headers["x-client-ip"] ?? req.socket.remoteAddress ?? "unknown";
      upstreamHeaders.host = req.headers["x-forwarded-host"] ?? req.headers.host;
      const requestHead = Buffer.from(
        `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n` +
        Object.entries(upstreamHeaders).map(([k, v]) => `${k}: ${v}`).join("\r\n") +
        "\r\n\r\n",
      );
      upstream.write(requestHead);
      // Bytes already read past the HTTP upgrade headers belong to the
      // tunnelled protocol stream; dropping them corrupts the session.
      if (head?.length) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    upstream.on("error", () => { clearTimeout(connectTimer); socket.destroy(); });
    upstream.on("close", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
    socket.on("close", () => upstream.destroy());
  });

  return {
    server,
    listen(port = 0, host = "0.0.0.0") {
      return new Promise((resolve) => server.listen(port, host, () => resolve(server.address().port)));
    },
    close() {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}