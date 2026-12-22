import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../../../workers/ingress/src/index.js";

const ORIGIN_TOKEN = "worker-to-origin-auth-token-0123456789";

test("Worker rejects unsafe origin URL configuration before any upstream request", async () => {
  const invalidOrigins = [
    "https://user:password@origin.example.com",
    "https://origin.example.com?token=leak",
    "https://origin.example.com/#fragment",
    "https://origin.example.com/base-path",
  ];
  for (const ORIGIN_URL of invalidOrigins) {
    let calls = 0;
    const response = await handleRequest(
      new Request("https://edge.example.com/api/info"),
      { ORIGIN_URL, ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN },
      async () => { calls++; return new Response("unexpected"); },
    );
    assert.equal(response.status, 403, ORIGIN_URL);
    assert.equal((await response.json()).error, "origin_invalid_config", ORIGIN_URL);
    assert.equal(calls, 0, "unsafe origin must never receive a request");
  }
});

test("Worker fails closed when ALLOWED_HOSTS is explicitly empty or malformed", async () => {
  const base = {
    ORIGIN_URL: "https://origin.example.com",
    ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN,
  };
  for (const ALLOWED_HOSTS of ["", "   ", ", ,", "edge.example.com,", "https://edge.example.com", "*.example.com", "edge.example.com/path"]) {
    let calls = 0;
    const response = await handleRequest(
      new Request("https://edge.example.com/api/info"),
      { ...base, ALLOWED_HOSTS },
      async () => { calls++; return new Response("unexpected"); },
    );
    assert.equal(response.status, 403, JSON.stringify(ALLOWED_HOSTS));
    assert.equal((await response.json()).error, "host_allowlist_invalid_config", JSON.stringify(ALLOWED_HOSTS));
    assert.equal(calls, 0, "invalid allow-list must never reach origin");
  }
});

test("Worker permits only exact hostname entries when allow-list is configured", async () => {
  let calls = 0;
  const response = await handleRequest(
    new Request("https://edge.example.com/api/info"),
    {
      ORIGIN_URL: "https://origin.example.com",
      ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN,
      ALLOWED_HOSTS: "edge.example.com, api.example.com",
    },
    async () => { calls++; return new Response("ok"); },
  );
  assert.equal(response.status, 200);
  assert.equal(calls, 1);
});

test("Worker applies host allow-list to health and proxy routes", async () => {
  let calls = 0;
  const env = {
    ORIGIN_URL: "https://origin.example.com",
    ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN,
    ALLOWED_HOSTS: "edge.example.com",
  };
  const health = await handleRequest(
    new Request("https://not-edge.example.com/healthz"),
    env,
    async () => { calls++; return new Response("ok"); },
  );
  assert.equal(health.status, 403);
  assert.equal((await health.json()).error, "host_not_allowed");
  const proxy = await handleRequest(
    new Request("https://not-edge.example.com/api/info"),
    env,
    async () => { calls++; return new Response("ok"); },
  );
  assert.equal(proxy.status, 403);
  assert.equal((await proxy.json()).error, "host_not_allowed");
  assert.equal(calls, 0);
});

test("Worker replaces spoofed origin/IP headers and preserves OpenCode client credentials", async () => {
  let captured;
  const env = {
    ORIGIN_URL: "https://origin.example.com",
    ORIGIN_AUTH_TOKEN: ORIGIN_TOKEN,
    ALLOWED_HOSTS: "edge.example.com",
  };
  const request = new Request("https://edge.example.com/api/session?x=1", {
    method: "POST",
    headers: {
      authorization: "Basic paired-session",
      cookie: "opencode-session=session-value",
      "x-origin-auth": "attacker-controlled",
      "x-client-ip": "198.51.100.99",
      "cf-connecting-ip": "203.0.113.7",
      "content-type": "application/json",
    },
    body: JSON.stringify({ prompt: "test" }),
  });
  const response = await handleRequest(request, env, async (url, init) => {
    captured = { url: String(url), headers: new Headers(init.headers), body: await new Response(init.body).text() };
    return new Response("upstream-ok", { status: 201 });
  });
  assert.equal(response.status, 201);
  assert.equal(await response.text(), "upstream-ok");
  assert.equal(captured.url, "https://origin.example.com/api/session?x=1");
  assert.equal(captured.headers.get("x-origin-auth"), ORIGIN_TOKEN);
  assert.equal(captured.headers.get("x-client-ip"), "203.0.113.7");
  assert.equal(captured.headers.get("authorization"), "Basic paired-session");
  assert.equal(captured.headers.get("cookie"), "opencode-session=session-value");
  assert.equal(captured.body, JSON.stringify({ prompt: "test" }));
});

test("Worker liveness remains available without origin config; readiness fails closed", async () => {
  const live = await handleRequest(new Request("https://edge.example.com/livez"), {});
  assert.equal(live.status, 200);
  assert.equal((await live.json()).liveness, true);
  const ready = await handleRequest(new Request("https://edge.example.com/healthz"), {});
  assert.equal(ready.status, 503);
  assert.equal((await ready.json()).ready, false);
});
