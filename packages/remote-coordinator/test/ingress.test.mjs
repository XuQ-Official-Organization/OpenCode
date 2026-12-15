import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { connect as netConnect } from "node:net";
import { createIngressServer } from "../src/ingress-server.mjs";

// LEVEL 3 (local): real HTTP roundtrip ingress <-> stub upstream on loopback.
// The upstream here is a labeled test double standing in for the loopback
// OpenCode daemon (real daemon requires a G2 Linux node; the Android-arm64
// device binary cannot run as the server — see gap matrix WS-01).

async function startStubUpstream() {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      upstream: true,
      method: req.method,
      path: req.url,
      body: Buffer.concat(chunks).toString("utf8"),
    }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port };
}

test("ingress: /healthz open, API requires bearer auth, authorized request proxies to loopback daemon", async () => {
  const up = await startStubUpstream();
  const ing = createIngressServer({ upstreamPort: up.port, authToken: "test-token-123", rateLimit: { max: 5, windowMs: 60_000 } });
  const port = await ing.listen(0);
  try {
    const health = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(health.status, 200);

    const noauth = await fetch(`http://127.0.0.1:${port}/api/info`);
    assert.equal(noauth.status, 401);

    const wrong = await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer wrong-token" } });
    assert.equal(wrong.status, 401);

    const ok = await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer test-token-123" } });
    assert.equal(ok.status, 200);
    const j = await ok.json();
    assert.equal(j.upstream, true);
    assert.equal(j.path, "/api/info");

    const post = await fetch(`http://127.0.0.1:${port}/api/session`, {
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
      const r = await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer test-token-123" } });
      if (r.status === 429) saw429 = true;
    }
    assert.equal(saw429, true);
  } finally {
    await ing.close();
    up.server.close();
  }
});

test("ingress: websocket upgrade without auth is rejected with 401 at socket level", async () => {
  const up = await startStubUpstream();
  const ing = createIngressServer({ upstreamPort: up.port, authToken: "test-token-123" });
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

test("ingress: construction requires upstream port and token (fail closed)", () => {
  assert.throws(() => createIngressServer({ authToken: "x" }), TypeError);
  assert.throws(() => createIngressServer({ upstreamPort: 4096 }), TypeError);
});
