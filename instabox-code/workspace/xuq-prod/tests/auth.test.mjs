import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

import { writeFile as __writeTempModule, unlink as __unlinkTempModule } from "node:fs/promises";
import { join as __tempModuleJoin } from "node:path";
import { tmpdir as __tempModuleDir } from "node:os";
import { pathToFileURL as __tempModuleURL } from "node:url";

let __tempModuleSeq = 0;

const __importCompiledModule = async (name, counter, compiled) => {
  const file = __tempModuleJoin(__tempModuleDir(), `xuq-test-${name}-${++__tempModuleSeq}-${process.pid}.mjs`);
  await __writeTempModule(file, compiled, "utf8");
  try {
    return await import(__tempModuleURL(file).href);
  } finally {
    __unlinkTempModule(file).catch(() => {});
  }
};


let authModuleInstance = 0;
const loadAuth = async () => {
  const source = await readFile(new URL("../src/auth.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("auth", authModuleInstance, compiled);
};

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const makeToken = async (privateKey, claims, header = { alg: "RS256", kid: "key-1" }) => {
  const head = encode(header);
  const body = encode(claims);
  const data = new TextEncoder().encode(head + "." + body);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, data);
  return head + "." + body + "." + Buffer.from(signature).toString("base64url");
};

const setup = async () => {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: Uint8Array.of(1, 0, 1), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = "key-1";
  const originalFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), init });
    assert.equal(String(url), "https://team.example.cloudflareaccess.com/cdn-cgi/access/certs");
    return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
  };
  return {
    pair, originalFetch, fetchCalls,
    env: { ACCESS_TEAM_DOMAIN: "team.example.cloudflareaccess.com", ACCESS_AUD: "audience-1" },
    restore() { globalThis.fetch = originalFetch; }
  };
};

test("Cloudflare Access authentication accepts only a valid signed token with matching issuer, audience, and time claims", async () => {
  const { authenticate } = await loadAuth();
  const state = await setup();
  try {
    const now = Math.floor(Date.now() / 1000);
    const token = await makeToken(state.pair.privateKey, {
      sub: "owner-123", email: "owner@example.com",
      iss: "https://team.example.cloudflareaccess.com",
      aud: ["other-audience", "audience-1"], exp: now + 300, nbf: now - 10
    });
    const result = await authenticate(new Request("https://app.example/api/tasks", {
      headers: { "Cf-Access-Jwt-Assertion": token }
    }), state.env);
    assert.deepEqual(result, { sub: "owner-123", email: "owner@example.com" });
    assert.equal(state.fetchCalls.length, 1);
    assert.ok(state.fetchCalls[0].init.signal instanceof AbortSignal);
  } finally {
    state.restore();
  }
});

test("Cloudflare Access authentication rejects malformed, unsigned, wrong-issuer, wrong-audience, expired, and not-yet-valid tokens", async () => {
  const { authenticate } = await loadAuth();
  const state = await setup();
  try {
    const now = Math.floor(Date.now() / 1000);
    const valid = {
      sub: "owner-123", iss: "https://team.example.cloudflareaccess.com",
      aud: "audience-1", exp: now + 300, nbf: now - 1
    };
    const tokens = [
      "not-a-jwt",
      await makeToken(state.pair.privateKey, valid, { alg: "HS256", kid: "key-1" }),
      await makeToken(state.pair.privateKey, { ...valid, iss: "https://attacker.example" }),
      await makeToken(state.pair.privateKey, { ...valid, aud: "wrong-audience" }),
      await makeToken(state.pair.privateKey, { ...valid, exp: now - 1 }),
      await makeToken(state.pair.privateKey, { ...valid, nbf: now + 60 }),
      await makeToken(state.pair.privateKey, { ...valid, sub: "" })
    ];
    for (const token of tokens) {
      const result = await authenticate(new Request("https://app.example/api/tasks", {
        headers: { "Cf-Access-Jwt-Assertion": token }
      }), state.env);
      assert.equal(result, null);
    }
    assert.equal(await authenticate(new Request("https://app.example/api/tasks"), state.env), null);
    assert.equal(await authenticate(new Request("https://app.example/api/tasks", {
      headers: { "Cf-Access-Jwt-Assertion": tokens[0] }
    }), { ...state.env, ACCESS_AUD: "" }), null);
  } finally {
    state.restore();
  }
});

test("Cloudflare Access authentication rejects an unknown signing key and unavailable certificate service", async () => {
  const { authenticate } = await loadAuth();
  const state = await setup();
  try {
    const now = Math.floor(Date.now() / 1000);
    const token = await makeToken(state.pair.privateKey, {
      sub: "owner-123", iss: "https://team.example.cloudflareaccess.com",
      aud: "audience-1", exp: now + 300
    });
    globalThis.fetch = async () => new Response(JSON.stringify({ keys: [] }), { status: 200 });
    assert.equal(await authenticate(new Request("https://app.example", {
      headers: { "Cf-Access-Jwt-Assertion": token }
    }), state.env), null);
    globalThis.fetch = async () => new Response("unavailable", { status: 503 });
    assert.equal(await authenticate(new Request("https://app.example", {
      headers: { "Cf-Access-Jwt-Assertion": token }
    }), state.env), null);
  } finally {
    state.restore();
  }
});

test("Cloudflare Access signing keys are cached per team domain and reused within the cache lifetime", async () => {
  const { authenticate } = await loadAuth();
  const state = await setup();
  try {
    let fetchCount = 0;
    const original = globalThis.fetch;
    globalThis.fetch = async (url) => {
      fetchCount += 1;
      return original(url);
    };
    const now = Math.floor(Date.now() / 1000);
    const token = await makeToken(state.pair.privateKey, {
      sub: "owner-123", iss: "https://team.example.cloudflareaccess.com",
      aud: "audience-1", exp: now + 300
    });
    const request = () => new Request("https://app.example/api/tasks", {
      headers: { "Cf-Access-Jwt-Assertion": token }
    });
    assert.deepEqual(await authenticate(request(), state.env), { sub: "owner-123" });
    assert.deepEqual(await authenticate(request(), state.env), { sub: "owner-123" });
    assert.equal(fetchCount, 1);
  } finally {
    state.restore();
  }
});

test("Cloudflare Access signing-key cache refreshes once when a token presents a rotated key id", async () => {
  const { authenticate } = await loadAuth();
  const state = await setup();
  try {
    let fetchCount = 0;
    globalThis.fetch = async () => {
      fetchCount += 1;
      const jwk = await crypto.subtle.exportKey("jwk", state.pair.publicKey);
      jwk.kid = fetchCount === 1 ? "old-key" : "key-1";
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    };
    const now = Math.floor(Date.now() / 1000);
    const token = await makeToken(state.pair.privateKey, {
      sub: "owner-123", iss: "https://team.example.cloudflareaccess.com",
      aud: "audience-1", exp: now + 300
    });
    const result = await authenticate(new Request("https://app.example", {
      headers: { "Cf-Access-Jwt-Assertion": token }
    }), state.env);
    assert.deepEqual(result, { sub: "owner-123" });
    assert.equal(fetchCount, 2);
  } finally {
    state.restore();
  }
});

test("unknown signing-key ids cannot force repeated JWKS network refreshes", async () => {
  const { authenticate } = await loadAuth();
  const state = await setup();
  try {
    let fetchCount = 0;
    globalThis.fetch = async () => {
      fetchCount += 1;
      const jwk = await crypto.subtle.exportKey("jwk", state.pair.publicKey);
      jwk.kid = "known-key";
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    };
    const now = Math.floor(Date.now() / 1000);
    const token = await makeToken(state.pair.privateKey, {
      sub: "owner-123", iss: "https://team.example.cloudflareaccess.com",
      aud: "audience-1", exp: now + 300
    }, { alg: "RS256", kid: "attacker-controlled-unknown-kid" });
    const request = () => new Request("https://app.example", {
      headers: { "Cf-Access-Jwt-Assertion": token }
    });
    assert.equal(await authenticate(request(), state.env), null);
    assert.equal(await authenticate(request(), state.env), null);
    assert.equal(fetchCount, 2);
  } finally {
    state.restore();
  }
});

test("failed unknown-key refreshes are throttled instead of retrying the certificate endpoint on every request", async () => {
  const { authenticate } = await loadAuth();
  const state = await setup();
  try {
    let fetchCount = 0;
    globalThis.fetch = async () => {
      fetchCount += 1;
      if (fetchCount > 1) return new Response("unavailable", { status: 503 });
      const jwk = await crypto.subtle.exportKey("jwk", state.pair.publicKey);
      jwk.kid = "known-key";
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    };
    const now = Math.floor(Date.now() / 1000);
    const token = await makeToken(state.pair.privateKey, {
      sub: "owner-123", iss: "https://team.example.cloudflareaccess.com",
      aud: "audience-1", exp: now + 300
    }, { alg: "RS256", kid: "unknown-key" });
    const request = () => new Request("https://app.example", {
      headers: { "Cf-Access-Jwt-Assertion": token }
    });
    assert.equal(await authenticate(request(), state.env), null);
    assert.equal(await authenticate(request(), state.env), null);
    assert.equal(fetchCount, 2);
  } finally {
    state.restore();
  }
});


test("Cloudflare Access authentication rejects signing keys with contradictory JWK metadata", async () => {
  const state = await setup();
  try {
    const now = Math.floor(Date.now() / 1000);
    const token = await makeToken(state.pair.privateKey, {
      sub: "owner-123", iss: "https://team.example.cloudflareaccess.com",
      aud: "audience-1", exp: now + 300
    });
    const validJwk = await crypto.subtle.exportKey("jwk", state.pair.publicKey);
    validJwk.kid = "key-1";
    for (const invalidJwk of [
      { ...validJwk, kty: "EC" },
      { ...validJwk, use: "enc" },
      { ...validJwk, alg: "RS512" },
      { ...validJwk, key_ops: ["encrypt"] }
    ]) {
      // Use a fresh module instance for each case so the JWKS cache cannot
      // cause later cases to reuse the first invalid key document.
      const { authenticate } = await loadAuth();
      globalThis.fetch = async () => new Response(JSON.stringify({ keys: [invalidJwk] }), { status: 200 });
      assert.equal(await authenticate(new Request("https://app.example", {
        headers: { "Cf-Access-Jwt-Assertion": token }
      }), state.env), null);
    }
  } finally {
    state.restore();
  }
});
