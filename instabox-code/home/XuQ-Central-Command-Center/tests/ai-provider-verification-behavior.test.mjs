import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import ts from "typescript";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const compilerOptions = { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 };
const compile = (source) => ts.transpileModule(source, { compilerOptions }).outputText;
const vaultSource = await readFile(new URL("../src/integrations/credential-vault.ts", import.meta.url), "utf8");
const registrySource = await readFile(new URL("../src/ai/providers/registry.ts", import.meta.url), "utf8");
const routingSource = await readFile(new URL("../src/ai/providers/routing-preview.ts", import.meta.url), "utf8");
const serviceSource = await readFile(new URL("../src/ai/providers/service.ts", import.meta.url), "utf8");
const vaultUrl = "data:text/javascript;base64," + Buffer.from(compile(vaultSource)).toString("base64");
const registryUrl = "data:text/javascript;base64," + Buffer.from(compile(registrySource)).toString("base64");
const routingUrl = "data:text/javascript;base64," + Buffer.from(compile(routingSource)).toString("base64");
const serviceJavascript = compile(serviceSource)
  .replace(/from ["']\.\/routing-preview["']/, "from " + JSON.stringify(routingUrl))
  .replace(/from ["']\.\/registry["']/, "from " + JSON.stringify(registryUrl))
  .replace(/from ["']\.\.\/\.\.\/integrations\/credential-vault["']/, "from " + JSON.stringify(vaultUrl));
const serviceUrl = "data:text/javascript;base64," + Buffer.from(serviceJavascript).toString("base64");
const { verifyAIProviderConnection } = await import(serviceUrl);
const { encryptProviderCredential } = await import(vaultUrl);

async function fixture(providerKey = "openai") {
  const rawKey = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const key = Buffer.from(rawKey).toString("base64url");
  const env = { PROVIDER_CREDENTIAL_ENCRYPTION_KEY: key };
  const ownerId = "owner-1", connectionId = "connection-1", actorId = "owner-1";
  const encrypted = await encryptProviderCredential(env, ownerId, connectionId, "test-provider-token");
  const credential = {
    id: "credential-1", owner_id: ownerId, connection_id: connectionId,
    ...encrypted
  };
  const statements = [];
  env.DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql, values,
            async first() {
              if (sql.includes("FROM ai_provider_connections")) {
                return { id: connectionId, provider_key: providerKey, base_url: null };
              }
              if (sql.includes("FROM ai_provider_credentials")) return credential;
              return null;
            }
          };
        }
      };
    },
    async batch(batch) { statements.push(...batch); return []; }
  };
  return { env, ownerId, connectionId, actorId, statements };
}

test("provider verification accepts only a valid fixed-catalog metadata response", async () => {
  const f = await fixture();
  let called = false;
  const result = await verifyAIProviderConnection(f.env, f.ownerId, f.actorId, f.connectionId, async (url, init) => {
    called = true;
    assert.equal(url, "https://api.openai.com/v1/models");
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.Authorization, "Bearer test-provider-token");
    return new Response(JSON.stringify({ data: [{ id: "example-model" }] }), { status: 200 });
  });
  assert.equal(called, true);
  assert.equal(result.verified, true);
  assert.equal(result.status, "connected");
  assert.equal(result.model_count, 1);
  assert.equal(result.execution_enabled, false);
  assert.equal(f.statements.length, 2);
});

test("provider verification rejects redirects without following the Location header", async () => {
  const f = await fixture();
  let initSeen;
  const result = await verifyAIProviderConnection(f.env, f.ownerId, f.actorId, f.connectionId, async (_url, init) => {
    initSeen = init;
    return new Response(null, { status: 302, headers: { Location: "https://attacker.invalid/collect" } });
  });
  assert.equal(initSeen.redirect, "manual");
  assert.equal(result.verified, false);
  assert.equal(result.reason, "redirect_rejected");
  assert.equal(result.status, "degraded");
});

test("provider verification marks rejected credentials disconnected", async () => {
  const f = await fixture();
  const result = await verifyAIProviderConnection(f.env, f.ownerId, f.actorId, f.connectionId,
    async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
  assert.equal(result.verified, false);
  assert.equal(result.status, "disconnected");
  assert.equal(result.reason, "provider_rejected_credential");
});

test("provider verification rejects oversized and malformed metadata bodies", async () => {
  const tooLarge = await fixture();
  const largeResult = await verifyAIProviderConnection(tooLarge.env, tooLarge.ownerId, tooLarge.actorId, tooLarge.connectionId,
    async () => new Response("x".repeat(16_385), { status: 200, headers: { "Content-Length": "16385" } }));
  assert.equal(largeResult.reason, "provider_response_too_large");
  assert.equal(largeResult.verified, false);

  const malformed = await fixture();
  const malformedResult = await verifyAIProviderConnection(malformed.env, malformed.ownerId, malformed.actorId, malformed.connectionId,
    async () => new Response(JSON.stringify({ unexpected: [] }), { status: 200 }));
  assert.equal(malformedResult.reason, "provider_response_invalid");
  assert.equal(malformedResult.verified, false);
});

test("provider verification handles transport timeout/failure without enabling execution", async () => {
  const f = await fixture();
  const result = await verifyAIProviderConnection(f.env, f.ownerId, f.actorId, f.connectionId, async (_url, init) => {
    assert.ok(init.signal);
    throw new DOMException("The operation was aborted", "AbortError");
  });
  assert.equal(result.verified, false);
  assert.equal(result.status, "degraded");
  assert.equal(result.reason, "provider_unavailable");
  assert.equal(result.execution_enabled, false);
});

test("verification API checks the exact approval before making the provider request", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const start = api.indexOf("const aiProviderVerifyMatch");
  const end = api.indexOf("if (request.method === \"POST\" && path === \"/api/ai-model-profiles\")", start);
  assert.ok(start >= 0 && end > start);
  const route = api.slice(start, end);
  assert.ok(route.indexOf("authorizeCredentialChange(\"ai_provider.connection.verify\"") < route.indexOf("verifyAIProviderConnection("));
  assert.match(route, /ai_provider_connection_not_found/);
});
