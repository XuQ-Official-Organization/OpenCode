import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../../../workers/ingress/src/index.js";

// Worker hardening regression tests (master prompt 5F/7B):
// - WebSocket upgrades require auth and are proxied only after auth
// - upstream fetch has a bounded timeout (headers bound, streaming survives)
// - origin must be HTTPS (or loopback); incoming Host allow-list enforced
// - 401 carries WWW-Authenticate for both Bearer and Basic schemes

const okFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });

test("worker: websocket upgrade without auth -> 401, upstream never contacted", async () => {
  let hits = 0;
  const countingFetch = async () => { hits++; return new Response(null, { status: 200 }); };
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal" };
  const res = await handleRequest(
    new Request("https://ing.example/ws", { headers: { upgrade: "websocket", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" } }),
    env, countingFetch,
  );
  assert.equal(res.status, 401);
  assert.equal(hits, 0);
});

test("worker: websocket upgrade with auth is proxied to origin with upgrade header intact", async () => {
  let seen = null;
  // NB: Node's Response constructor rejects status 101, so the double answers
  // 200; in the Workers runtime the real 101 handshake passes through untouched.
  const recordingFetch = async (url, init) => { seen = { url, init }; return new Response("upgraded", { status: 200 }); };
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal" };
  const res = await handleRequest(
    new Request("https://ing.example/ws?stream=1", { headers: { Authorization: "Bearer t", upgrade: "websocket", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" } }),
    env, recordingFetch,
  );
  assert.equal(res.status, 200);
  assert.equal(seen.url, "https://origin.internal/ws?stream=1");
  assert.equal(seen.init.headers.get("upgrade"), "websocket");
});

test("worker: 401 response sends WWW-Authenticate challenge (Bearer + Basic)", async () => {
  const res = await handleRequest(new Request("https://ing.example/api/info"), { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal" }, okFetch);
  assert.equal(res.status, 401);
  const challenge = res.headers.get("www-authenticate") ?? "";
  assert.match(challenge, /Bearer/);
  assert.match(challenge, /Basic/);
});

test("worker: non-HTTPS (non-loopback) origin rejected with 403 before proxying", async () => {
  let hits = 0;
  const countingFetch = async () => { hits++; return okFetch(); };
  const res = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t" } }),
    { INGRESS_TOKEN: "t", ORIGIN_URL: "http://origin.internal" },
    countingFetch,
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "origin_not_https");
  assert.equal(hits, 0);
});

test("worker: ALLOWED_HOSTS mismatch rejected with 403; match passes", async () => {
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal", ALLOWED_HOSTS: "oc.example.com" };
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
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal", UPSTREAM_TIMEOUT_MS: "50" };
  const res = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t" } }),
    env, slowFetch,
  );
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, "upstream_unavailable");
});

test("worker: per-client rate limit returns 429 (isolate backstop)", async () => {
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal", RATE_LIMIT_MAX: "3" };
  const mk = () => new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t", "cf-connecting-ip": "203.0.113.7" } });
  for (let i = 0; i < 3; i++) {
    const r = await handleRequest(mk(), env, okFetch);
    assert.equal(r.status, 200);
  }
  const limited = await handleRequest(mk(), env, okFetch);
  assert.equal(limited.status, 429);
});

// Streamed body-cap enforcement (prompt §8 C1: size enforced BEFORE buffering
// completes — a chunked body with no Content-Length must be rejected while
// streaming, and the upstream must never be contacted).
test("worker: streamed oversize body -> 413 while streaming, upstream untouched", async () => {
  let hits = 0;
  const countingFetch = async () => { hits++; return new Response("x", { status: 200 }); };
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "1024" };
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
  const res = await handleRequest(req, env, countingFetch);
  assert.equal(res.status, 413);
  assert.equal(hits, 0);
});

test("worker: streamed undersize body forwarded byte-exact", async () => {
  let seenBody = null;
  const recordingFetch = async (url, init) => { seenBody = init.body; return new Response("ok", { status: 200 }); };
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "1024" };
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
  assert.equal(new TextDecoder().decode(seenBody), "hello stream");
});

test("worker: auth scheme is case-insensitive; malformed numeric limits fall back to secure defaults", async () => {
  const env = { INGRESS_TOKEN: "t", ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "not-a-number" };
  const lower = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "bearer t" } }),
    env, okFetch,
  );
  assert.equal(lower.status, 200);

  // The invalid cap must not become unlimited (NaN comparisons): the
  // 1 MiB default still rejects an oversize streamed body.
  let hits = 0;
  const countingFetch = async () => { hits++; return new Response("x", { status: 200 }); };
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
  const res = await handleRequest(req, env, countingFetch);
  assert.equal(res.status, 413);
  assert.equal(hits, 0);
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
