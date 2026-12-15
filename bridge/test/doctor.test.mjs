import test from "node:test";
import assert from "node:assert/strict";
import { inspectOpenCode, validateBaseUrl } from "../src/doctor.mjs";

test("reports a healthy V2 server without exposing private response fields", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async (url, options) => {
      assert.equal(url.pathname, "/api/info");
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      return new Response(JSON.stringify({
        version: "2.1.0",
        name: "OpenCode",
        paths: { private: "/home/user" },
        env: { TOKEN: "must-not-leak" },
        provider: { apiKey: "must-not-leak-either" },
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(result.status, "healthy");
  assert.equal(result.versionFamily, "v2");
  assert.equal(JSON.stringify(result).includes("must-not-leak"), false);
  assert.equal(JSON.stringify(result).includes("/home/user"), false);
  assert.equal(JSON.stringify(result).includes("apiKey"), false);
});

test("sends Basic auth only when a password is supplied", async () => {
  let authorization;
  await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    username: "opencode",
    password: "sample-secret",
    fetchImpl: async (_url, options) => {
      authorization = options.headers.authorization;
      return new Response(JSON.stringify({ version: "2.0.0" }), { status: 200 });
    },
  });
  assert.equal(authorization, "Basic " + Buffer.from("opencode:sample-secret").toString("base64"));
});

test("does not send an Authorization header without a password", async () => {
  let headers;
  await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async (_url, options) => {
      headers = options.headers;
      return new Response("unauthorized", { status: 401 });
    },
  });
  assert.equal("authorization" in headers, false);
});

test("reports authentication required without retrying or mutating", async () => {
  let calls = 0;
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => {
      calls += 1;
      return new Response("unauthorized", { status: 401 });
    },
  });
  assert.equal(result.status, "authentication_required");
  assert.equal(result.authenticated, false);
  assert.equal(calls, 1);
});

test("reports non-success HTTP status without exposing response body", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => new Response("private server detail", { status: 500 }),
  });
  assert.equal(result.status, "http_error");
  assert.equal(result.httpStatus, 500);
  assert.equal(JSON.stringify(result).includes("private server detail"), false);
});

test("reports invalid JSON without exposing the body", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => new Response("not-json-private", { status: 200 }),
  });
  assert.equal(result.status, "invalid_response");
  assert.equal(JSON.stringify(result).includes("not-json-private"), false);
});

test("rejects oversized diagnostic responses", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => new Response(JSON.stringify({ data: "x".repeat(70 * 1024) }), { status: 200 }),
  });
  assert.equal(result.status, "response_too_large");
});

test("reports unavailable server safely and redacts credentials in errors", async () => {
  const result = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => { throw new Error("password=topsecret token:abc123"); },
  });
  assert.equal(result.reachable, false);
  assert.equal(result.status, "unreachable");
  assert.equal(JSON.stringify(result).includes("topsecret"), false);
  assert.equal(JSON.stringify(result).includes("abc123"), false);
});

test("accepts only same-device loopback HTTP and HTTPS URLs", () => {
  assert.equal(validateBaseUrl("http://127.0.0.1:4096").ok, true);
  assert.equal(validateBaseUrl("http://localhost:4096").ok, true);
  assert.equal(validateBaseUrl("https://localhost:4096").ok, true);
  assert.equal(validateBaseUrl("http://[::1]:4096").ok, true);
});

test("rejects all non-loopback hosts and unsupported protocols", () => {
  assert.equal(validateBaseUrl("http://192.168.1.10:4096").reason, "non_loopback_host_refused");
  assert.equal(validateBaseUrl("https://bridge.example.com").reason, "non_loopback_host_refused");
  assert.equal(validateBaseUrl("ftp://127.0.0.1").reason, "unsupported_protocol");
});

test("rejects embedded credentials, query strings, and fragments", () => {
  assert.equal(validateBaseUrl("http://user:pass@127.0.0.1:4096").reason, "embedded_credentials");
  assert.equal(validateBaseUrl("http://127.0.0.1:4096?token=secret").reason, "query_or_fragment_not_allowed");
  assert.equal(validateBaseUrl("http://127.0.0.1:4096#fragment").reason, "query_or_fragment_not_allowed");
});

test("classifies non-V2 and unknown versions without claiming compatibility", async () => {
  const legacy = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => new Response(JSON.stringify({ version: "1.2.3" }), { status: 200 }),
  });
  const unknown = await inspectOpenCode({
    baseUrl: "http://127.0.0.1:4096",
    fetchImpl: async () => new Response(JSON.stringify({}), { status: 200 }),
  });
  assert.equal(legacy.versionFamily, "non-v2-or-unknown");
  assert.equal(unknown.versionFamily, "unknown");
});
