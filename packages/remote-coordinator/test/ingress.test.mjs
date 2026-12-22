import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { connect as netConnect } from "node:net";
import { createIngressServer } from "../src/ingress-server.mjs";

const TEST_ORIGIN_AUTH = "origin-auth-token-0123456789-ABCDEFGH";
const TEST_DAEMON_AUTH = `Basic ${Buffer.from("opencode:test-daemon-password").toString("base64")}`;
const TEST_CLIENT_AUTH = `Basic ${Buffer.from("opencode:paired-session-token").toString("base64")}`;
const createTestIngressServer = (options = {}) => createIngressServer({
  originAuthToken: TEST_ORIGIN_AUTH,
  daemonAuthHeader: TEST_DAEMON_AUTH,
  ...options,
});
async function fetchIngress(url, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-origin-auth", TEST_ORIGIN_AUTH);
  return globalThis.fetch(url, { ...init, headers });
}

// LEVEL 3 (local): real HTTP roundtrip ingress <-> stub upstream on loopback.
// The upstream here is a labeled test double standing in for the loopback
// OpenCode daemon (real daemon requires a G2 Linux node; the Android-arm64
// device binary cannot run as the server — see gap matrix WS-01).

async function startStubUpstream() {
  const server = createServer(async (req, res) => {
    const chunks = [];
    try {
      for await (const c of req) chunks.push(c);
    } catch {
      if (!res.writableEnded) res.destroy();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      upstream: true,
      method: req.method,
      path: req.url,
      body: Buffer.concat(chunks).toString("utf8"),
      authorization: req.headers.authorization ?? null,
      originAuth: req.headers["x-origin-auth"] ?? null,
      cookie: req.headers.cookie ?? null,
    }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port };
}

test("ingress: private origin auth gates proxy; client Authorization passes through to OpenCode", async () => {
  const up = await startStubUpstream();
  const ing = createTestIngressServer({ upstreamPort: up.port, rateLimit: { max: 5, windowMs: 60_000 } });
  const port = await ing.listen(0);
  try {
    const health = await fetchIngress(`http://127.0.0.1:${port}/healthz`);
    assert.equal(health.status, 200);
    const hj = await health.json();
    assert.equal(hj.ready, true);
    assert.equal(hj.upstream, true);

    const noauth = await globalThis.fetch(`http://127.0.0.1:${port}/api/info`);
    assert.equal(noauth.status, 401);

    const wrong = await fetchIngress(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer wrong-token" } });
    assert.equal(wrong.status, 200, "the origin proxy must not reinterpret OpenCode client credentials");
    assert.equal((await wrong.json()).authorization, "Bearer wrong-token");

    const ok = await fetchIngress(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer test-token-123" } });
    assert.equal(ok.status, 200);
    const j = await ok.json();
    assert.equal(j.upstream, true);
    assert.equal(j.path, "/api/info");
    assert.equal(j.authorization, "Bearer test-token-123");
    assert.equal(j.originAuth, null);

    const post = await fetchIngress(`http://127.0.0.1:${port}/api/session`, {
      method: "POST",
      headers: { Authorization: "Bearer test-token-123", "Content-Type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    });
    const pj = await post.json();
    assert.equal(pj.method, "POST");
    assert.match(pj.body, /hello/);

    // rate limit: max 5/min already consumed by the calls above (healthz exempt);
    // next authenticated calls should start hitting 429 within a few tries
    let saw429 = false;
    for (let i = 0; i < 6 && !saw429; i++) {
      const r = await fetchIngress(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer test-token-123" } });
      if (r.status === 429) saw429 = true;
    }
    assert.equal(saw429, true);
  } finally {
    await ing.close();
    up.server.close();
  }
});

test("ingress: streamed upstream response reaches client before upstream completes (SSE)", async () => {
  let release;
  const upstream = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    res.write("data: first\n\n");
    new Promise((resolve) => { release = resolve; }).then(() => res.end("data: second\n\n"));
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const ing = createTestIngressServer({ upstreamPort: upstream.address().port,  });
  const port = await ing.listen(0);
  let reader;
  try {
    const resp = await fetchIngress(`http://127.0.0.1:${port}/events`, { headers: { Authorization: "bearer test-token-123" } });
    assert.equal(resp.status, 200);
    reader = resp.body.getReader();
    const first = await Promise.race([
      reader.read(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("first streamed chunk did not arrive before upstream completion")), 2_000)),
    ]);
    assert.match(new TextDecoder().decode(first.value), /first/);
    release();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += new TextDecoder().decode(value);
    }
    assert.match(rest, /second/);
  } finally {
    try { release?.(); } catch { /* ignore */ }
    try { reader?.cancel(); } catch { /* ignore */ }
    await ing.close();
    upstream.close();
  }
});

test("ingress: client disconnect mid-stream cancels the upstream response (no orphaned upstream, §5.2)", async () => {
  let signalUpstreamClose;
  const upstreamClosed = new Promise((resolve) => { signalUpstreamClose = resolve; });
  const upstream = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    res.write("data: first\n\n");
    // Hold the stream open indefinitely; only a propagated disconnect ends it.
    res.on("close", () => signalUpstreamClose());
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const ing = createTestIngressServer({ upstreamPort: upstream.address().port,  });
  const port = await ing.listen(0);
  const client = new AbortController();
  try {
    const resp = await fetchIngress(`http://127.0.0.1:${port}/events`, {
      headers: { Authorization: "Bearer test-token-123" },
      signal: client.signal,
    });
    assert.equal(resp.status, 200);
    const reader = resp.body.getReader();
    const first = await reader.read();
    assert.match(new TextDecoder().decode(first.value), /first/);
    // Client vanishes mid-stream (body still open upstream): the ingress must
    // cancel the upstream response instead of leaving it streaming to nobody.
    client.abort();
    await reader.cancel().catch(() => {});
    const outcome = await Promise.race([
      upstreamClosed.then(() => "closed"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 3_000)),
    ]);
    assert.equal(outcome, "closed");
  } finally {
    client.abort();
    await ing.close();
    upstream.closeAllConnections?.();
    upstream.close();
  }
});

test("ingress: websocket upgrade without auth is rejected with 401 at socket level", async () => {
  const up = await startStubUpstream();
  const ing = createTestIngressServer({ upstreamPort: up.port,  });
  const port = await ing.listen(0);
  try {
    const resp = await new Promise((resolve) => {
      const sock = netConnect(port, "127.0.0.1", () => {
        sock.write(
          "GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
        );
      });
      let data = "";
      sock.on("data", (d) => { data += d.toString(); });
      sock.on("close", () => resolve(data));
      sock.on("error", () => resolve(data));
      setTimeout(() => { sock.destroy(); resolve(data); }, 1500);
    });
    assert.match(resp, /401/);
  } finally {
    await ing.close();
    up.server.close();
  }
});

test("ingress: construction requires private origin auth and daemon health auth", () => {
  assert.throws(() => createIngressServer({ upstreamPort: 4096 }), /originAuthToken/);
  assert.throws(() => createIngressServer({ upstreamPort: 4096, originAuthToken: "short", daemonAuthHeader: TEST_DAEMON_AUTH }), /originAuthToken/);
  assert.throws(() => createIngressServer({ upstreamPort: 4096, originAuthToken: TEST_ORIGIN_AUTH }), /daemonAuthHeader/);
  assert.throws(() => createIngressServer({ upstreamPort: 4096, originAuthToken: TEST_ORIGIN_AUTH, daemonAuthHeader: "Bearer bad" }), /daemonAuthHeader/);
  assert.throws(() => createIngressServer({ upstreamPort: 70_000, originAuthToken: TEST_ORIGIN_AUTH, daemonAuthHeader: TEST_DAEMON_AUTH }), TypeError);
  assert.throws(() => createIngressServer({ upstreamPort: 4096, upstreamHost: "203.0.113.1", originAuthToken: TEST_ORIGIN_AUTH, daemonAuthHeader: TEST_DAEMON_AUTH }), TypeError);
  assert.throws(() => createIngressServer({ upstreamPort: 4096, originAuthToken: TEST_ORIGIN_AUTH, daemonAuthHeader: TEST_DAEMON_AUTH, maxBodyBytes: 0 }), TypeError);
  assert.throws(() => createIngressServer({ upstreamPort: 4096, originAuthToken: TEST_ORIGIN_AUTH, daemonAuthHeader: TEST_DAEMON_AUTH, rateLimit: { max: Number.NaN, windowMs: 1000 } }), TypeError);
});

test("ingress proxy: hung upstream headers bounded by upstreamTimeoutMs, client gets 502 (§7 B6)", async () => {
  const hanging = createServer(() => { /* never respond */ });
  await new Promise((r) => hanging.listen(0, "127.0.0.1", r));
  const upPort = hanging.address().port;
  const ing = createTestIngressServer({ upstreamPort: upPort, upstreamTimeoutMs: 300 });
  const port = await ing.listen(0);
  try {
    const started = Date.now();
    const r = await fetchIngress(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer tok" } });
    assert.equal(r.status, 502);
    assert.ok(Date.now() - started < 5_000, "must fail fast, not hang");
  } finally {
    await ing.close();
    hanging.closeAllConnections?.();
    hanging.close();
  }
});

test("ingress health contract: /livez liveness without upstream; /healthz readiness fails when daemon down (§7 B5)", async () => {
  // Reserve then release a port so the upstream is guaranteed dead.
  const probe = createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const deadPort = probe.address().port;
  await new Promise((r) => probe.close(r));
  const ing = createTestIngressServer({ upstreamPort: deadPort, healthTimeoutMs: 1_000 });
  const port = await ing.listen(0);
  try {
    const live = await fetchIngress(`http://127.0.0.1:${port}/livez`);
    assert.equal(live.status, 200);
    const lj = await live.json();
    assert.equal(lj.liveness, true);
    const health = await fetchIngress(`http://127.0.0.1:${port}/healthz`);
    assert.equal(health.status, 503);
    const hj = await health.json();
    assert.equal(hj.ready, false);
    assert.equal(hj.reason, "upstream_unreachable");
  } finally {
    await ing.close();
  }
});

test("ingress cancellation: client disconnect mid-upload does not crash ingress (§7 B6)", async () => {
  const up = await startStubUpstream();
  const ing = createTestIngressServer({ upstreamPort: up.port,  });
  const port = await ing.listen(0);
  try {
    const socket = netConnect(port, "127.0.0.1");
    await new Promise((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
    socket.write(
      "POST /api/echo HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer tok\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n5\r\nhello\r\n",
    );
    socket.destroy();
    await new Promise((r) => setTimeout(r, 150));
    const live = await fetchIngress(`http://127.0.0.1:${port}/livez`);
    assert.equal(live.status, 200);
  } finally {
    await ing.close();
    up.server.closeAllConnections?.();
    up.server.close();
  }
});

test("ingress request streaming: first chunk reaches daemon before client finishes; chunked overflow capped (§7 B6)", async () => {
  let sawFirst;
  const firstSeen = new Promise((resolve) => { sawFirst = resolve; });
  let firstSeenTimer;
  const timedFirstSeen = Promise.race([
    firstSeen,
    new Promise((_, reject) => { firstSeenTimer = setTimeout(() => reject(new Error("first chunk was buffered instead of streamed")), 3_000); }),
  ]);
  const observed = [];
  const upstream = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(chunk);
      if (observed.length === 0) { observed.push(chunk.toString()); sawFirst(); }
    });
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ body: Buffer.concat(chunks).toString() }));
    });
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const ing = createTestIngressServer({ upstreamPort: upstream.address().port, maxBodyBytes: 64 });
  const port = await ing.listen(0);
  let controller;
  try {
    const stream = new ReadableStream({
      start(c) { controller = c; },
    });
    const responsePromise = fetchIngress(`http://127.0.0.1:${port}/api/echo`, {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "text/plain" },
      body: stream,
      duplex: "half",
    });
    controller.enqueue(new TextEncoder().encode("first-"));
    await timedFirstSeen;
    clearTimeout(firstSeenTimer);
    assert.deepEqual(observed, ["first-"]);
    controller.enqueue(new TextEncoder().encode("second"));
    controller.close();
    const response = await responsePromise;
    assert.equal(response.status, 200);
    assert.equal((await response.json()).body, "first-second");

    const tooBigStream = new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode("x".repeat(65))); c.close(); },
    });
    const tooBig = await fetchIngress(`http://127.0.0.1:${port}/api/echo`, {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "text/plain" },
      body: tooBigStream,
      duplex: "half",
    });
    assert.equal(tooBig.status, 413);
  } finally {
    await ing.close();
    upstream.closeAllConnections?.();
    upstream.close();
  }
});


test("ingress: preserves OpenCode paired session credentials and strips private origin token", async () => {
  const seen = [];
  const upstream = createServer((req, res) => {
    seen.push({
      authorization: req.headers.authorization ?? null,
      originAuth: req.headers["x-origin-auth"] ?? null,
      cookie: req.headers.cookie ?? null,
    });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const ingress = createTestIngressServer({ upstreamPort: upstream.address().port });
  const port = await ingress.listen(0);
  try {
    const health = await fetchIngress(`http://127.0.0.1:${port}/healthz`);
    assert.equal(health.status, 200);
    const api = await fetchIngress(`http://127.0.0.1:${port}/api/info`, {
      headers: { authorization: TEST_CLIENT_AUTH, cookie: "opencode_session=paired" },
    });
    assert.equal(api.status, 200);
    assert.deepEqual(seen, [
      { authorization: TEST_DAEMON_AUTH, originAuth: null, cookie: null },
      { authorization: TEST_CLIENT_AUTH, originAuth: null, cookie: "opencode_session=paired" },
    ]);
  } finally {
    await ingress.close();
    upstream.closeAllConnections?.();
    await new Promise((resolve) => upstream.close(resolve));
  }
});


test("ingress: WebSocket upgrade preserves OpenCode paired session token and strips origin token", async () => {
  let resolveSeen;
  let upstreamSocket;
  let clientSocket;
  let timeout;
  const seenAuth = new Promise((resolve) => { resolveSeen = resolve; });
  const upstream = createServer();
  upstream.on("upgrade", (req, socket) => {
    upstreamSocket = socket;
    resolveSeen({ authorization: req.headers.authorization ?? null, originAuth: req.headers["x-origin-auth"] ?? null });
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
    socket.end();
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const ingress = createTestIngressServer({ upstreamPort: upstream.address().port });
  const port = await ingress.listen(0);
  try {
    const response = await new Promise((resolve, reject) => {
      const socket = clientSocket = netConnect(port, "127.0.0.1", () => {
        socket.write(`GET /global/event HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nAuthorization: ${TEST_CLIENT_AUTH}\r\nx-origin-auth: ${TEST_ORIGIN_AUTH}\r\n\r\n`);
      });
      let data = "";
      socket.on("data", (chunk) => { data += chunk.toString(); });
      socket.on("end", () => resolve(data));
      socket.on("error", reject);
      timeout = setTimeout(() => { socket.destroy(); reject(new Error("WebSocket upgrade timed out")); }, 2_000);
      timeout.unref?.();
    });
    assert.match(response, /101 Switching Protocols/);
    assert.deepEqual(await seenAuth, { authorization: TEST_CLIENT_AUTH, originAuth: null });
  } finally {
    clearTimeout(timeout);
    clientSocket?.destroy();
    upstreamSocket?.destroy();
    await ingress.close();
    upstream.closeAllConnections?.();
    await new Promise((resolve) => upstream.close(resolve));
  }
});;


test("ingress: one-time pairing route is forwarded without client Authorization", async () => {
  let seen;
  const upstream = createServer((req, res) => {
    seen = { path: req.url, authorization: req.headers.authorization ?? null };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ paired: true }));
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const ingress = createTestIngressServer({ upstreamPort: upstream.address().port });
  const port = await ingress.listen(0);
  try {
    const response = await fetchIngress(`http://127.0.0.1:${port}/auth/connect/one-time-code`);
    assert.equal(response.status, 200);
    assert.deepEqual(seen, { path: "/auth/connect/one-time-code", authorization: null });
  } finally {
    await ingress.close();
    upstream.closeAllConnections?.();
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test("ingress: /peer/* proxies to loopback peer, strips prefix, preserves client Authorization", async () => {
  const peerToken = "Bearer peer-test-token-0123456789abcdef";
  const seen = [];
  const peer = createServer((req, res) => {
    seen.push({
      path: req.url,
      method: req.method,
      authorization: req.headers.authorization ?? null,
      originAuth: req.headers["x-origin-auth"] ?? null,
    });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => peer.listen(0, "127.0.0.1", resolve));
  const peerPort = peer.address().port;
  const ing = createTestIngressServer({
    upstreamPort: 4096,
    peerUpstreamPort: peerPort,
    peerUpstreamHost: "127.0.0.1",
  });
  const port = await ing.listen(0);
  try {
    const response = await fetchIngress(`http://127.0.0.1:${port}/peer/objects/sessions/abc.payload.json`, {
      headers: { Authorization: peerToken },
    });
    assert.equal(response.status, 200);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].path, "/objects/sessions/abc.payload.json");
    assert.equal(seen[0].authorization, peerToken);
    assert.equal(seen[0].originAuth, null);
  } finally {
    await ing.close();
    peer.closeAllConnections?.();
    await new Promise((resolve) => peer.close(resolve));
  }
});

test("ingress: /readyz is 200 when contentReady reports ready", async () => {
  const ing = createTestIngressServer({ upstreamPort: 4096, contentReady: async () => ({ ready: true, manifestHash: "abc123", fileCount: 40, bytes: 123456 }) });
  const port = await ing.listen(0);
  try {
    const r = await fetchIngress(`http://127.0.0.1:${port}/readyz`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ready, true);
  } finally {
    await ing.close();
  }
});

test("ingress: /readyz is 503 when contentReady reports not ready", async () => {
  const ing = createTestIngressServer({ upstreamPort: 4096, contentReady: async () => ({ ready: false, reason: "no content ready marker" }) });
  const port = await ing.listen(0);
  try {
    const r = await fetchIngress(`http://127.0.0.1:${port}/readyz`);
    assert.equal(r.status, 503);
    const j = await r.json();
    assert.equal(j.ready, false);
    assert.equal(j.reason, "no content ready marker");
  } finally {
    await ing.close();
  }
});

test("ingress: /readyz is 503 when contentReady throws", async () => {
  const ing = createTestIngressServer({ upstreamPort: 4096, contentReady: async () => { throw new Error("store unreadable"); } });
  const port = await ing.listen(0);
  try {
    const r = await fetchIngress(`http://127.0.0.1:${port}/readyz`);
    assert.equal(r.status, 503);
    const j = await r.json();
    assert.equal(j.ready, false);
    assert.ok(j.reason.includes("store unreadable"));
  } finally {
    await ing.close();
  }
});

test("ingress: /readyz gate is open when contentReady is not configured", async () => {
  const ing = createTestIngressServer({ upstreamPort: 4096 });
  const port = await ing.listen(0);
  try {
    const r = await fetchIngress(`http://127.0.0.1:${port}/readyz`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ready, true);
    assert.equal(j.reason, "content sync not configured");
  } finally {
    await ing.close();
  }
});
