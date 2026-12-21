import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker-failover.js";

test("Worker peer route injects origin auth and builds Bearer auth from raw peer token", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), headers: new Headers(init.headers), method: init.method };
    return new Response("peer-ok", { status: 200 });
  };
  try {
    const request = new Request("https://worker.example.test/peer/objects/peer%2Fp1%2Fsession.enc");
    const response = await worker.fetch(request, {
      COORD_INGRESS_TOKEN: "origin-token-test",
      PEER_AUTH_HEADER: "raw-peer-token-test",
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "peer-ok");
    assert.equal(captured.url, "https://opencode-production-8f6cd725.up.railway.app/peer/objects/peer%2Fp1%2Fsession.enc");
    assert.equal(captured.headers.get("x-origin-auth"), "origin-token-test");
    assert.equal(captured.headers.get("authorization"), "Bearer raw-peer-token-test");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Worker peer route fails closed when the raw peer token is missing", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("must not fetch"); };
  try {
    const response = await worker.fetch(new Request("https://worker.example.test/peer/objects/test"), {
      COORD_INGRESS_TOKEN: "origin-token-test",
    });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "peer_route_not_configured");
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
