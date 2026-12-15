// Authenticated ingress server (WS-09) — genuine local integration component.
// Sits in FRONT of a loopback-only daemon: public side requires Bearer auth
// (a tunnel hostname alone is NOT authentication), per-IP rate limiting,
// minimal unauthenticated /healthz, HTTP proxying to the loopback upstream,
// and WebSocket upgrade pass-through (raw TCP pipe) only after auth.
// In production this runs behind the tunnel/TLS terminator on the node;
// here it is integration-tested over real loopback HTTP/sockets (LEVEL 3
// for the ingress component itself; upstream daemon is a labeled double
// in tests, the real OpenCode daemon arrives at G2/G3).

import { createServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { connect as netConnect } from "node:net";
import { createHash, timingSafeEqual } from "node:crypto";

function tokenEquals(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string" || provided.length === 0) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function createIngressServer({ upstreamPort, upstreamHost = "127.0.0.1", authToken, basicPassword, basicUsername, tls = null, maxBodyBytes = 1_048_576, rateLimit = { max: 120, windowMs: 60_000 }, fetchImpl = fetch } = {}) {
  // tls: { key, cert } (PEM strings/Buffers from the node's secret store).
  // When provided, the public side terminates TLS here and forwards plain
  // HTTP to the loopback daemon. Without tls the server is plain HTTP and
  // MUST sit behind a tunnel/TLS terminator (validateEndpointConfig enforces
  // https/wss at the endpoint level) — tests use both modes explicitly.
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1) throw new TypeError("upstreamPort required");
  // Audit 6.5: official clients use pairing/Basic auth; coordinators use Bearer.
  // At least one credential must be configured; both are compared in constant time.
  if ((!authToken || typeof authToken !== "string") && (!basicPassword || typeof basicPassword !== "string")) {
    throw new TypeError("authToken and/or basicPassword required (inject via secret store)");
  }
  const hits = new Map(); // ip -> [timestamps]

  function rateLimited(ip, now = Date.now()) {
    const arr = (hits.get(ip) ?? []).filter((t) => now - t < rateLimit.windowMs);
    arr.push(now);
    hits.set(ip, arr);
    return arr.length > rateLimit.max;
  }

  function authorized(req) {
    const h = req.headers.authorization ?? "";
    if (h.startsWith("Bearer ") && authToken) return tokenEquals(h.slice(7), authToken);
    if (h.startsWith("Basic ") && basicPassword) {
      let decoded = "";
      try { decoded = Buffer.from(h.slice(6), "base64").toString("utf8"); } catch { return false; }
      const idx = decoded.indexOf(":");
      if (idx < 0) return false;
      const user = decoded.slice(0, idx);
      const pass = decoded.slice(idx + 1);
      const userOk = basicUsername ? tokenEquals(user, basicUsername) : user.length > 0;
      return userOk && tokenEquals(pass, basicPassword);
    }
    return false;
  }

  const requestHandler = async (req, res) => {
    const url = new URL(req.url, "http://ingress.local");
    if (req.method === "GET" && url.pathname === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ status: "ok", service: "ingress" }));
    }
    if (rateLimited(req.socket.remoteAddress ?? "unknown")) {
      res.writeHead(429, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "rate_limited" }));
    }
    if (!authorized(req)) {
      res.writeHead(401, { "Content-Type": "application/json", "WWW-Authenticate": 'Bearer, Basic realm="opencode"' });
      return res.end(JSON.stringify({ error: "unauthorized" }));
    }
    // Proxy to loopback upstream (daemon never binds publicly).
    // Body-size cap: refuse oversized payloads before buffering them.
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > maxBodyBytes) {
      res.writeHead(413, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "payload_too_large", maxBodyBytes }));
    }
    const chunks = [];
    let total = 0;
    for await (const c of req) {
      total += c.length;
      if (total > maxBodyBytes) {
        res.writeHead(413, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "payload_too_large", maxBodyBytes }));
      }
      chunks.push(c);
    }
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    try {
      const up = await fetchImpl(`http://${upstreamHost}:${upstreamPort}${url.pathname}${url.search}`, {
        method: req.method,
        headers: { "content-type": req.headers["content-type"] ?? "application/json" },
        body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
      });
      const text = Buffer.from(await up.arrayBuffer());
      res.writeHead(up.status, { "Content-Type": up.headers.get("content-type") ?? "application/octet-stream" });
      res.end(text);
    } catch (e) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "upstream_unavailable", detail: String(e?.message ?? e) }));
    }
  };

  const server = tls ? createHttpsServer({ key: tls.key, cert: tls.cert }, requestHandler) : createServer(requestHandler);

  // WebSocket upgrade: auth first, then raw pipe to upstream (no HTTP parsing).
  server.on("upgrade", (req, socket) => {
    if (!authorized(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
      return;
    }
    const upstream = netConnect(upstreamPort, upstreamHost, () => {
      const head = Buffer.from(
        `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n` +
        Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") +
        "\r\n\r\n",
      );
      upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });

  return {
    server,
    listen(port = 0) {
      return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server.address().port)));
    },
    close() {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
