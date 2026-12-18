import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../../../workers/ingress/src/index.js";

// Worker hardening regression tests (master prompt 5F/7B):
// - Worker injects a private origin token while preserving OpenCode client auth
// - upstream fetch has a bounded timeout (headers bound, streaming survives)
// - origin must be HTTPS (or loopback); incoming Host allow-list enforced
// - missing origin token fails closed; client pairing/session auth is owned by OpenCode

const ORIGIN_TOKEN = "origin-auth-token-0123456789-ABCDEFGH";
const okFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });

test("worker: missing private origin token fails closed without contacting origin", async () => {
  let hits = 0;
  const countingFetch = async () => { hits++; return new Response(null, { status: 200 }); };
  const env = { ORIGIN_URL: "https://origin.internal" };
  const res = await handleRequest(
    new Request("https://ing.example/ws", { headers: { upgrade: "websocket", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" } }),
    env, countingFetch,
  );
  assert.equal(res.status, 503);
  assert.equal(hits, 0);
});

test("worker: websocket upgrade with auth is proxied to origin with upgrade header intact", async () => {
  let seen = null;
  // NB: Node's Response constructor rejects status 101, so the double answers
  // 200; in the Workers runtime the real 101 handshake passes through untouched.
  const recordingFetch = async (url, init) => { seen = { url, init }; return new Response("upgraded", { status: 200 }); };
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal" };
  const res = await handleRequest(
    new Request("https://ing.example/ws?stream=1", { headers: { Authorization: "Bearer t", upgrade: "websocket", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" } }),
    env, recordingFetch,
  );
  assert.equal(res.status, 200);
  assert.equal(seen.url, "https://origin.internal/ws?stream=1");
  assert.equal(seen.init.headers.get("upgrade"), "websocket");
});

test("worker: client Basic/session Authorization passes through while private origin token is injected", async () => {
  let seen;
  const clientAuth = `Basic ${btoa("opencode:paired-session-token")}`;
  const recordingFetch = async (url, init) => { seen = { url, headers: init.headers }; return okFetch(); };
  const res = await handleRequest(
    new Request("https://ing.example/api/info", { headers: {
      authorization: clientAuth, "x-origin-auth": "attacker-supplied",
      "x-client-ip": "spoofed", "cf-connecting-ip": "198.51.100.254",
    } }),
    { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal" },
    recordingFetch,
  );
  assert.equal(res.status, 200);
  assert.equal(seen.headers.get("authorization"), clientAuth);
  assert.equal(seen.headers.get("x-origin-auth"), ORIGIN_TOKEN);
  assert.equal(seen.headers.get("x-client-ip"), "198.51.100.254");
});

test("worker: non-HTTPS (non-loopback) origin rejected with 403 before proxying", async () => {
  let hits = 0;
  const countingFetch = async () => { hits++; return okFetch(); };
  const res = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t" } }),
    { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "http://origin.internal" },
    countingFetch,
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "origin_not_https");
  assert.equal(hits, 0);
});

test("worker: ALLOWED_HOSTS mismatch rejected with 403; match passes", async () => {
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal", ALLOWED_HOSTS: "oc.example.com" };
  const bad = await handleRequest(
    new Request("https://evil.example/api/info", { headers: { Authorization: "Bearer t", host: "evil.example" } }),
    env, okFetch,
  );
  assert.equal(bad.status, 403);
  assert.equal((await bad.json()).error, "host_not_allowed");

  const good = await handleRequest(
    new Request("https://oc.example.com/api/info", { headers: { Authorization: "Bearer t", host: "oc.example.com" } }),
    env, okFetch,
  );
  assert.equal(good.status, 200);
});

test("worker: slow upstream aborted at UPSTREAM_TIMEOUT_MS -> 502 upstream_unavailable", async () => {
  const slowFetch = (url, init) => new Promise((_, reject) => {
    const t = setTimeout(() => reject(new Error("too late")), 60_000);
    init.signal.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); });
  });
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal", UPSTREAM_TIMEOUT_MS: "50" };
  const res = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t" } }),
    env, slowFetch,
  );
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, "upstream_unavailable");
});

test("worker: per-client rate limit returns 429 (isolate backstop)", async () => {
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal", RATE_LIMIT_MAX: "3" };
  const mk = () => new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t", "cf-connecting-ip": "203.0.113.7" } });
  for (let i = 0; i < 3; i++) {
    const r = await handleRequest(mk(), env, okFetch);
    assert.equal(r.status, 200);
  }
  const limited = await handleRequest(mk(), env, okFetch);
  assert.equal(limited.status, 429);
});

// True bounded streaming (§3.4): the body is piped through a counting
// transform into the upstream fetch (never buffered whole). The chunk that
// crosses the cap is not forwarded — the stream errors, the fetch rejects,
// and the handler maps that to 413. The upstream sees at most `cap` bytes
// and never a complete oversize body.
test("worker: streamed oversize body -> 413 while streaming; crossing chunk never forwarded", async () => {
  let hits = 0;
  let received = 0;
  let fetchError = null;
  const readingFetch = async (url, init) => {
    hits++;
    try {
      const reader = init.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
      }
    } catch (e) {
      fetchError = e;
      throw e;
    }
    return new Response("x", { status: 200 });
  };
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "1024" };
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode("x".repeat(600)));
      c.enqueue(new TextEncoder().encode("y".repeat(600)));
      c.close();
    },
  });
  const req = new Request("https://ing.example/api/info", {
    method: "POST",
    headers: { Authorization: "Bearer t" },
    body: stream,
    duplex: "half",
  });
  const res = await handleRequest(req, env, readingFetch);
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, "payload_too_large");
  assert.equal(hits, 1);
  assert.equal(received, 600); // first chunk only; crossing chunk withheld
  assert.match(fetchError?.message ?? "", /payload_too_large/);
});

test("worker: streamed undersize body forwarded byte-exact", async () => {
  let seenBody = null;
  const recordingFetch = async (url, init) => { seenBody = await new Response(init.body).text(); return new Response("ok", { status: 200 }); };
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "1024" };
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode("hello "));
      c.enqueue(new TextEncoder().encode("stream"));
      c.close();
    },
  });
  const req = new Request("https://ing.example/api/info", {
    method: "POST",
    headers: { Authorization: "Bearer t" },
    body: stream,
    duplex: "half",
  });
  const res = await handleRequest(req, env, recordingFetch);
  assert.equal(res.status, 200);
  assert.equal(seenBody, "hello stream");
});

test("worker: never-ending streamed body is aborted at the cap; source cancelled, bounded memory", async () => {
  let cancelled = false;
  let received = 0;
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "1024" };
  // A source that would enqueue forever: a buffering implementation would
  // hang/OOM here; true streaming must abort at the cap and cancel it.
  const stream = new ReadableStream({
    pull(c) { c.enqueue(new TextEncoder().encode("x".repeat(512))); },
    cancel() { cancelled = true; },
  });
  const req = new Request("https://ing.example/api/info", {
    method: "POST",
    headers: { Authorization: "Bearer t" },
    body: stream,
    duplex: "half",
  });
  const readingFetch = async (url, init) => {
    const reader = init.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
    }
    return new Response("x", { status: 200 });
  };
  const res = await handleRequest(req, env, readingFetch);
  assert.equal(res.status, 413);
  assert.ok(received <= 1024, `upstream received ${received} bytes (cap 1024)`);
  // Cancellation propagates through the pipe; give it a tick to land.
  for (let i = 0; i < 20 && !cancelled; i++) await new Promise((r) => setImmediate(r));
  assert.equal(cancelled, true);
});

test("worker: auth scheme is case-insensitive; malformed numeric limits fall back to secure defaults", async () => {
  const env = { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "not-a-number" };
  const lower = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "bearer t" } }),
    env, okFetch,
  );
  assert.equal(lower.status, 200);

  // The invalid cap must not become unlimited (NaN comparisons): the
  // 1 MiB default still aborts an oversize streamed body mid-stream.
  let received = 0;
  const readingFetch = async (url, init) => {
    const reader = init.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
    }
    return new Response("x", { status: 200 });
  };
  const chunk = new TextEncoder().encode("x".repeat(600_000));
  const stream = new ReadableStream({
    start(c) { c.enqueue(chunk); c.enqueue(chunk); c.close(); },
  });
  const req = new Request("https://ing.example/api/info", {
    method: "POST",
    headers: { Authorization: "Bearer t" },
    body: stream,
    duplex: "half",
  });
  const res = await handleRequest(req, env, readingFetch);
  assert.equal(res.status, 413);
  assert.equal(received, 600_000); // <= default cap; crossing chunk withheld
});

test("worker: readiness probe aborts a stalled upstream and returns degraded", async () => {
  let observedSignal;
  const stalledFetch = (url, init) => {
    observedSignal = init.signal;
    return new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => {
        reject(Object.assign(new Error("probe timed out"), { name: "AbortError" }));
      }, { once: true });
    });
  };
  const env = {
    ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN,
    ORIGIN_URL: "https://origin.internal",
    UPSTREAM_TIMEOUT_MS: "10",
  };
  const res = await handleRequest(
    new Request("https://ing.example/healthz"),
    env,
    stalledFetch,
  );
  assert.equal(res.status, 502);
  assert.equal((await res.json()).ready, false);
  assert.equal(observedSignal.aborted, true);
});


test("worker: default readiness probe checks Node ingress /healthz, not daemon /api/info", async () => {
  let seenUrl = null;
  const probeFetch = async (url, init) => {
    seenUrl = String(url);
    assert.equal(init.headers["x-origin-auth"], ORIGIN_TOKEN);
    return new Response(JSON.stringify({ ready: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const res = await handleRequest(
    new Request("https://ing.example/healthz"),
    { ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN, ORIGIN_URL: "https://origin.internal" },
    probeFetch,
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ready, true);
  assert.equal(seenUrl, "https://origin.internal/healthz");
});
