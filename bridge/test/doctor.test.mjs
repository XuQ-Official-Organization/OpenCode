import test from "node:test";
import assert from "node:assert/strict";
import { inspectOpenCode } from "../src/doctor.mjs";

test("reports a healthy V2 server without exposing extra fields", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async (url, options) => {
      assert.equal(url.pathname, "/api/info");
      assert.equal(options.method, "GET");
      return new Response(JSON.stringify({
        version: "2.1.0",
        name: "OpenCode",
        paths: { private: "/home/user" },
        env: { TOKEN: "must-not-leak" },
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(result.status, "healthy");
  assert.equal(result.versionFamily, "v2");
  assert.equal(JSON.stringify(result).includes("must-not-leak"), false);
  assert.equal(JSON.stringify(result).includes("/home/user"), false);
});

test("reports authentication required without retrying or mutating", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => new Response("unauthorized", { status: 401 }),
  });
  assert.equal(result.status, "authentication_required");
  assert.equal(result.authenticated, false);
});

test("reports unavailable server safely", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => { throw new Error("connect ECONNREFUSED 127.0.0.1:4096"); },
  });
  assert.equal(result.reachable, false);
  assert.equal(result.status, "unreachable");
});
