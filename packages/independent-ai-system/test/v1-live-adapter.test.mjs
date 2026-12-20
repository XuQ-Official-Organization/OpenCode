// UTAK live adapter — synthetic verification ($0, injectable fetch, NO live call,
// NO real key). Proves: fail-closed config, correct OpenAI-compatible request/
// response normalization, key non-leakage, $0 policy enforcement at the gateway,
// typed error handling, and end-to-end dispatchGateway wiring with a qualified
// free provider.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { registerProvider, createQuotaBucket, dispatchGateway } from "../src/v1-gateway.mjs";
import { createLiveGatewayAdapter } from "../src/v1-live-adapter.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";
const KEY = "sk-TESTKEY-do-not-log-000000";

// Synthetic OpenAI-compatible success response.
function okResponse({ content = "hello world", tin = 12, tout = 7, toolCalls = null } = {}) {
  const message = { content, ...(toolCalls ? { tool_calls: toolCalls } : {}) };
  return { ok: true, status: 200, json: async () => ({ choices: [{ message, finish_reason: toolCalls ? "tool_calls" : "stop" }], usage: { prompt_tokens: tin, completion_tokens: tout } }) };
}
const captureFetch = (resp) => { const calls = []; const f = async (url, opts) => { calls.push({ url, opts }); return typeof resp === "function" ? resp(url, opts) : resp; }; f.calls = calls; return f; };

test("fail-closed: missing apiKey → PROVIDER_NOT_CONFIGURED and NO network call", async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return okResponse(); };
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://aetherx.test", model: "aetherx-1", apiKey: null, fetchImpl });
  await assert.rejects(adapter.dispatch({ prompt: "hi" }), (e) => e.code === "PROVIDER_NOT_CONFIGURED");
  assert.equal(called, false, "no network call without a credential");
  assert.equal(adapter.configured, false);
});

test("fail-closed: missing baseUrl/model → refuses", async () => {
  const fetchImpl = captureFetch(okResponse());
  const a1 = createLiveGatewayAdapter({ baseUrl: null, model: "m", apiKey: KEY, fetchImpl });
  await assert.rejects(a1.dispatch({ prompt: "hi" }), (e) => e.code === "PROVIDER_NOT_CONFIGURED");
  const a2 = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: null, apiKey: KEY, fetchImpl });
  await assert.rejects(a2.dispatch({ prompt: "hi" }), (e) => e.code === "PROVIDER_NOT_CONFIGURED");
  assert.equal(fetchImpl.calls.length, 0);
});

test("invalid baseUrl rejected at construction", () => {
  assert.throws(() => createLiveGatewayAdapter({ baseUrl: "not-a-url", model: "m", apiKey: KEY }), (e) => e.code === "VALIDATION_ERROR");
  assert.throws(() => createLiveGatewayAdapter({ baseUrl: "ftp://x.test", model: "m", apiKey: KEY }), (e) => e.code === "VALIDATION_ERROR");
});

test("builds a correct OpenAI-compatible request and normalizes the response", async () => {
  const fetchImpl = captureFetch(okResponse({ content: "AétherX says hi", tin: 20, tout: 9 }));
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://aetherx.test/v1/", model: "aetherx-1", apiKey: KEY, providerId: "prov-aetherx", fetchImpl });
  const out = await adapter.dispatch({ prompt: "greet", temperature: 0.2, max_tokens: 256 });
  const call = fetchImpl.calls[0];
  assert.equal(call.url, "https://aetherx.test/v1/chat/completions", "trailing slash normalized");
  assert.equal(call.opts.method, "POST");
  assert.equal(call.opts.headers.authorization, `Bearer ${KEY}`);
  const body = JSON.parse(call.opts.body);
  assert.equal(body.model, "aetherx-1");
  assert.deepEqual(body.messages, [{ role: "user", content: "greet" }]);
  assert.equal(body.stream, false);
  assert.equal(body.temperature, 0.2);
  assert.equal(body.max_tokens, 256);
  // normalized gateway contract
  assert.equal(out.status, "completed");
  assert.equal(out.output, "AétherX says hi");
  assert.deepEqual(out.usage.tokens, { in: 20, out: 9 });
  assert.equal(out.finish_reason, "stop");
  assert.equal(out.usage.cost_must_be_zero, false, "not attested zero-cost by default");
});

test("API key NEVER leaks into output, provenance, or serialized response", async () => {
  const fetchImpl = captureFetch(okResponse({ content: "ok" }));
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://aetherx.test", model: "aetherx-1", apiKey: KEY, fetchImpl });
  const out = await adapter.dispatch({ prompt: "hi" });
  const serialized = JSON.stringify(out);
  assert.ok(!serialized.includes(KEY), "key must not appear in the normalized response");
  assert.ok(!serialized.includes("Bearer"), "authorization header must not leak");
  assert.ok(!JSON.stringify(out.provenance).includes(KEY));
});

test("tool calls normalized to gateway contract", async () => {
  const toolCalls = [{ id: "call_1", type: "function", function: { name: "safe_tool", arguments: '{"value":1}' } }];
  const fetchImpl = captureFetch(okResponse({ content: "", toolCalls }));
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, fetchImpl });
  const out = await adapter.dispatch({ prompt: "use tool" });
  assert.equal(out.tool_calls.length, 1);
  assert.equal(out.tool_calls[0].name, "safe_tool");
  assert.equal(out.tool_calls[0].arguments, '{"value":1}');
});

function qualifyFreeProvider(db, { providerId, modelId, dataClasses = ["D0_PUBLIC"] }) {
  const reg = registerProvider(db, {
    providerId, freeStatus: "verified_free_no_card", regions: ["global"], dataClasses, capabilities: ["text"],
    models: [{ modelId, capabilities: ["text"], modalities: ["text"], dataClassMax: "D1_INTERNAL" }],
    termsDigest: `t-${providerId}`, evidenceRef: `EV-${providerId}`, checkedAt: NOW, expiresAt: NOW + 86_400_000, now: NOW,
  });
  createQuotaBucket(db, { providerId, modelId, resetAt: NOW + 86_400_000, limit: 100, now: NOW });
  return reg;
}

test("$0 policy: zero-cost NOT attested → gateway rejects (COST_VIOLATION)", async () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const reg = qualifyFreeProvider(db, { providerId: "prov-x", modelId: "m" });
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, providerId: "prov-x", zeroCostVerified: false, fetchImpl: captureFetch(okResponse()) });
  await assert.rejects(dispatchGateway(db, { adapter, request: { prompt: "hi" }, taskId: null, dataClass: "D0_PUBLIC", qualificationRef: reg.qualification.id, providerId: "prov-x", now: NOW }), (e) => e.code === "COST_VIOLATION");
  db.close?.();
});

test("$0 policy: zero-cost attested → gateway accepts, cost 0 (qualified free provider)", async () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const reg = qualifyFreeProvider(db, { providerId: "prov-aetherx", modelId: "aetherx-1", dataClasses: ["D0_PUBLIC", "D1_INTERNAL"] });
  const fetchImpl = captureFetch(okResponse({ content: "AétherX live-path output", tin: 15, tout: 25 }));
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://aetherx.test", model: "aetherx-1", apiKey: KEY, providerId: "prov-aetherx", zeroCostVerified: true, fetchImpl });
  const res = await dispatchGateway(db, { adapter, request: { prompt: "hi" }, taskId: null, dataClass: "D0_PUBLIC", qualificationRef: reg.qualification.id, providerId: "prov-aetherx", now: NOW });
  assert.equal(res.status, "completed");
  assert.equal(res.output, "AétherX live-path output");
  assert.equal(res.usage.cost_usd, 0);
  assert.deepEqual(res.usage.tokens, { in: 15, out: 25 });
  db.close?.();
});

test("secret-shaped provider output is rejected by the gateway guard", async () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const reg = qualifyFreeProvider(db, { providerId: "prov-s", modelId: "m" });
  const fetchImpl = captureFetch(okResponse({ content: "leaked sk-1234567890abcdefghij token" }));
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, providerId: "prov-s", zeroCostVerified: true, fetchImpl });
  await assert.rejects(dispatchGateway(db, { adapter, request: { prompt: "hi" }, dataClass: "D0_PUBLIC", qualificationRef: reg.qualification.id, providerId: "prov-s", now: NOW }), (e) => e.code === "SECRET_REJECTED");
  db.close?.();
});

test("HTTP 500 → PROVIDER_UNAVAILABLE (retryable); 401 → PROVIDER_UNAVAILABLE (not retryable)", async () => {
  const a500 = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, fetchImpl: captureFetch({ ok: false, status: 500 }) });
  await assert.rejects(a500.dispatch({ prompt: "hi" }), (e) => e.code === "PROVIDER_UNAVAILABLE" && e.retryable === true);
  const a401 = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, fetchImpl: captureFetch({ ok: false, status: 401 }) });
  await assert.rejects(a401.dispatch({ prompt: "hi" }), (e) => e.code === "PROVIDER_UNAVAILABLE" && e.retryable !== true);
});

test("non-JSON body → PROVIDER_PROTOCOL_ERROR", async () => {
  const fetchImpl = captureFetch({ ok: true, status: 200, json: async () => { throw new Error("not json"); } });
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, fetchImpl });
  await assert.rejects(adapter.dispatch({ prompt: "hi" }), (e) => e.code === "PROVIDER_PROTOCOL_ERROR");
});

test("timeout → AbortController fires → TIMEOUT (retryable)", async () => {
  const fetchImpl = (url, opts) => new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(okResponse()), 5000);
    opts.signal.addEventListener("abort", () => { clearTimeout(t); const e = new Error("aborted"); e.name = "AbortError"; reject(e); });
  });
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, fetchImpl, timeoutMs: 150 });
  await assert.rejects(adapter.dispatch({ prompt: "hi" }), (e) => e.code === "TIMEOUT" && e.retryable === true);
});

test("cancellation token already aborted → cancelled, no network call", async () => {
  const fetchImpl = captureFetch(okResponse());
  const adapter = createLiveGatewayAdapter({ baseUrl: "https://a.test", model: "m", apiKey: KEY, fetchImpl });
  const ctrl = { aborted: true };
  const out = await adapter.dispatch({ prompt: "hi", cancellation_token: ctrl });
  assert.equal(out.status, "cancelled");
  assert.equal(fetchImpl.calls.length, 0);
});
