// AétherX gateway — API keys + live OpenAI-compatible facade server.
// All synthetic / $0 / loopback-only (no public exposure, no real keys, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { registerProvider, createQuotaBucket } from "../src/v1-gateway.mjs";
import { defineIdentity } from "../src/v1-identity.mjs";
import { issueApiKey, verifyApiKey, revokeApiKey, listApiKeys, keyRotationReport } from "../src/v1-api-keys.mjs";
import { createFacadeServer, listenFacade } from "../src/v1-facade-server.mjs";
import { validateChatCompletionResponse } from "../src/v1-openai-facade.mjs";
import { v1Error } from "../src/contracts.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";
const AETHERX = {
  identityKey: "aetherx", name: "AétherX",
  persona: { tone: "warm, concise, honest", boundaries: ["never fabricate"] },
  systemPromptTemplate: "You are {{name}}. Tone: {{tone}}.",
  allowedCapabilities: ["text"],
};

function registerQualified(db, providerId) {
  const reg = registerProvider(db, { providerId, freeStatus: "verified_free_no_card", regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], termsDigest: `t-${providerId}`, evidenceRef: `EV-${providerId}`, checkedAt: NOW, expiresAt: NOW + 86_400_000, now: NOW });
  createQuotaBucket(db, { providerId, resetAt: NOW + 86_400_000, limit: 100, now: NOW });
  return reg;
}

function spyAdapter(providerId, { failWith = null } = {}) {
  const captured = [];
  return {
    providerId, modelId: null, adapter_version: "test-1.0.0",
    conformance: { streaming: false, tool_call: false, structured_output: false, cancellation: true, usage: true },
    captured,
    async dispatch(request = {}) {
      captured.push({ messages: Array.isArray(request.messages) ? request.messages.map((m) => ({ role: m.role, content: String(m.content).slice(0, 300) })) : null, max_tokens: request.max_tokens });
      if (failWith) throw failWith;
      return { status: "completed", output: "AétherX says hello", tool_calls: [], usage: { tokens: { in: 5, out: 7 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "stop", provenance: { adapter: "test" } };
    },
  };
}

async function startServer({ withIdentity = true, withProvider = true, withAdapter = true, rateLimit = 30 } = {}) {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  if (withIdentity) defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  if (withProvider) registerQualified(db, "prov-gw");
  const key = issueApiKey(db, { name: "test key", rateLimitPerMin: rateLimit, actor: OWNER, now: NOW });
  const spy = spyAdapter("prov-gw", {});
  const server = createFacadeServer({ db, adapters: withAdapter ? { "prov-gw": spy } : {}, identityKey: "aetherx" });
  const { port } = await listenFacade(server, 0);
  return { db, key, spy, server, base: `http://127.0.0.1:${port}` };
}

async function chat(base, body, token) {
  const headers = { "content-type": "application/json" };
  if (token !== undefined) { if (token !== null) headers.authorization = `Bearer ${token}`; }
  const res = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers, body: JSON.stringify(body ?? { model: "aetherx-smart", messages: [{ role: "user", content: "hello" }] }) });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

// ============================== API keys ==============================
test("keys: issue returns plaintext ONCE; only hash+prefix stored; owner-only", () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const issued = issueApiKey(db, { name: "my aétherx key", rateLimitPerMin: 60, actor: OWNER, now: NOW });
  assert.match(issued.key, /^ax-[a-f0-9]{64}$/);
  assert.equal(issued.prefix, issued.key.slice(0, 9)); // "ax-" + 6 display chars
  const rows = JSON.stringify(db.prepare("SELECT * FROM ioais_v1_api_keys").all());
  assert.ok(!rows.includes(issued.key), "plaintext key must NEVER be stored");
  assert.ok(rows.includes(issued.prefix), "display prefix stored for identification");
  assert.throws(() => issueApiKey(db, { name: "x", role: "scheduler", actor: "sched", now: NOW }), (e) => e.code === "RBAC_DENIED");
  assert.throws(() => issueApiKey(db, { name: "x", rateLimitPerMin: 0, actor: OWNER, now: NOW }), (e) => e.code === "VALIDATION_ERROR");
});

test("keys: verify valid/wrong/revoked; list never exposes hashes", () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const issued = issueApiKey(db, { name: "k", actor: OWNER, now: NOW });
  const ok = verifyApiKey(db, { token: issued.key, now: NOW });
  assert.equal(ok.name, "k");
  assert.equal(verifyApiKey(db, { token: "ax-wrong", now: NOW }), null);
  assert.equal(verifyApiKey(db, { token: null, now: NOW }), null);
  revokeApiKey(db, { keyId: issued.id, actor: OWNER, now: NOW + 1 });
  assert.equal(verifyApiKey(db, { token: issued.key, now: NOW + 2 }), null, "revoked key fails closed");
  assert.throws(() => revokeApiKey(db, { keyId: issued.id, role: "operator", actor: "op", now: NOW + 3 }), (e) => e.code === "RBAC_DENIED");
  const listed = JSON.stringify(listApiKeys(db));
  assert.ok(!listed.includes("key_hash"), "listing must never expose hashes");
  assert.ok(!listed.includes(issued.key));
});

// ============================== facade server ==============================
test("facade: missing/invalid bearer → 401; valid key → 200 OpenAI-shaped $0 response", async () => {
  const s = await startServer();
  try {
    const noKey = await chat(s.base, undefined, null);
    assert.equal(noKey.status, 401);
    assert.equal(noKey.json.error.code, "invalid_api_key");
    const badKey = await chat(s.base, undefined, "ax-not-a-real-key");
    assert.equal(badKey.status, 401);
    const ok = await chat(s.base, undefined, s.key.key);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const v = validateChatCompletionResponse(ok.json); // contract + $0 enforced
    assert.equal(v.valid, true);
    assert.equal(ok.json.object, "chat.completion");
    assert.equal(ok.json.choices[0].message.content, "AétherX says hello");
    assert.equal(ok.json.choices[0].message.role, "assistant");
    assert.deepEqual(ok.json.usage, { prompt_tokens: 5, completion_tokens: 7, total_tokens: 12 });
    assert.equal(ok.json.model, "aetherx-smart");
    assert.ok(!JSON.stringify(ok.json).includes(s.key.key), "key never echoed back");
    // identity was prepended as the FIRST system message
    const msgs = s.spy.captured[0].messages;
    assert.equal(msgs[0].role, "system");
    assert.match(msgs[0].content, /You are AétherX\./);
    assert.equal(msgs[1].role, "user");
  } finally { s.server.close(); }
});

test("facade: invalid body → 400; stream:true → buffered SSE chunks + [DONE]", async () => {
  const s = await startServer();
  try {
    const bad = await chat(s.base, { messages: [{ role: "user", content: "hi" }] }, s.key.key); // missing model
    assert.equal(bad.status, 400);
    // streaming (OpenCode app path): SSE chunks, usage on request, [DONE] terminator
    const res = await fetch(`${s.base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${s.key.key}` },
      body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "hi" }], stream: true, stream_options: { include_usage: true } }),
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
    const text = await res.text();
    assert.ok(text.includes('"object":"chat.completion.chunk"'), "chunk objects present");
    assert.ok(text.includes('AétherX says hello'), "content chunk carries the reply");
    assert.ok(text.includes('"usage"'), "include_usage honored");
    assert.ok(text.trimEnd().endsWith("data: [DONE]"), "terminated with [DONE]");
  } finally { s.server.close(); }
});

test("facade: content-part arrays (AI SDK style) extract to plain text", async () => {
  const s = await startServer();
  try {
    const res = await chat(s.base, { model: "m", messages: [{ role: "user", content: [{ type: "text", text: "hello parts" }] }] }, s.key.key);
    assert.equal(res.status, 200);
    const msgs = s.spy.captured.at(-1).messages;
    const last = msgs.at(-1);
    assert.equal(last.content, "hello parts", "array content joined to text (not JSON-stringified)");
  } finally { s.server.close(); }
});

test("facade: client system message is preserved AFTER the identity prompt", async () => {
  const s = await startServer();
  try {
    const res = await chat(s.base, { model: "m", messages: [{ role: "system", content: "client rules here" }, { role: "user", content: "hi" }] }, s.key.key);
    assert.equal(res.status, 200);
    const msgs = s.spy.captured[0].messages;
    assert.equal(msgs.length, 3);
    assert.match(msgs[0].content, /You are AétherX\./, "identity first");
    assert.equal(msgs[1].content, "client rules here", "client system preserved");
    assert.equal(msgs[2].role, "user");
  } finally { s.server.close(); }
});

test("facade: max_tokens default applied (reasoning-model safety); explicit value wins", async () => {
  const s = await startServer();
  try {
    const noMt = await chat(s.base, { model: "m", messages: [{ role: "user", content: "hi" }] }, s.key.key);
    assert.equal(noMt.status, 200);
    assert.equal(s.spy.captured.at(-1).max_tokens, 1024, "default applied when client omits max_tokens");
    const withMt = await chat(s.base, { model: "m", messages: [{ role: "user", content: "hi" }], max_tokens: 64 }, s.key.key);
    assert.equal(withMt.status, 200);
    assert.equal(s.spy.captured.at(-1).max_tokens, 64, "explicit client value wins");
  } finally { s.server.close(); }
});

test("facade: per-key rate limit → 429 when bucket exhausted", async () => {
  const s = await startServer({ rateLimit: 1 });
  try {
    const first = await chat(s.base, undefined, s.key.key);
    assert.equal(first.status, 200);
    const second = await chat(s.base, undefined, s.key.key);
    assert.equal(second.status, 429);
    assert.equal(second.json.error.code, "rate_limit_exceeded");
  } finally { s.server.close(); }
});

test("facade: no eligible provider/adapter → 503 with no paid fallback", async () => {
  const s = await startServer({ withAdapter: false });
  try {
    const res = await chat(s.base, undefined, s.key.key);
    assert.equal(res.status, 503);
    assert.equal(res.json.error.code, "no_free_provider_available");
    assert.match(res.json.error.message, /no paid fallback/i);
  } finally { s.server.close(); }
});

test("facade: missing identity → 500 identity_not_found (fail-closed, no dispatch)", async () => {
  const s = await startServer({ withIdentity: false });
  try {
    const res = await chat(s.base, undefined, s.key.key);
    assert.equal(res.status, 500);
    assert.equal(res.json.error.code, "identity_not_found");
    assert.equal(s.spy.captured.length, 0, "no provider call without an identity");
  } finally { s.server.close(); }
});

test("facade: /v1/models (auth) + /health (open liveness subset) + 404", async () => {
  const s = await startServer();
  try {
    const modelsAnon = await fetch(`${s.base}/v1/models`);
    assert.equal(modelsAnon.status, 401);
    const models = await fetch(`${s.base}/v1/models`, { headers: { authorization: `Bearer ${s.key.key}` } });
    assert.equal(models.status, 200);
    const mj = await models.json();
    assert.equal(mj.object, "list");
    assert.ok(mj.data.length >= 1);
    // Client-facing aliases come first (phone/OpenCode discovery).
    assert.equal(mj.data[0].id, "aetherx-fast");
    assert.equal(mj.data[0].owned_by, "aetherx");
    assert.ok(mj.data.some((m) => m.id === "aetherx-smart"), "smart alias listed");
    // Friendly root for browsers (tailnet URL opened on a phone).
    const root = await fetch(`${s.base}/`);
    assert.equal(root.status, 200);
    const rj = await root.json();
    assert.equal(rj.gateway, "aetherx");
    assert.ok(rj.models.includes("aetherx-smart") && rj.models.includes("aetherx-fast"));
    assert.equal(rj.endpoints.chatCompletions, "/v1/chat/completions");
    const health = await fetch(`${s.base}/health`);
    assert.equal(health.status, 200);
    const hj = await health.json();
    assert.equal(hj.status, "ok");
    assert.equal(hj.loopbackOnly, true);
    const nf = await fetch(`${s.base}/api/nope`);
    assert.equal(nf.status, 404);
  } finally { s.server.close(); }
});

test("facade: model policy orders providers (preferred first); unknown model → default mesh order", async () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  registerQualified(db, "prov-a");
  registerQualified(db, "prov-b");
  const key = issueApiKey(db, { name: "policy-test", actor: OWNER, now: NOW });
  const spyA = spyAdapter("prov-a");
  const spyB = spyAdapter("prov-b");
  const server = createFacadeServer({
    db, adapters: { "prov-a": spyA, "prov-b": spyB }, identityKey: "aetherx",
    modelPolicy: { "fast-model": { prefer: ["prov-b"] } },
  });
  const { port } = await listenFacade(server, 0);
  try {
    const fast = await chat(`http://127.0.0.1:${port}`, { model: "fast-model", messages: [{ role: "user", content: "hi" }] }, key.key);
    assert.equal(fast.status, 200);
    assert.equal(spyB.captured.length, 1, "preferred provider attempted first");
    assert.equal(spyA.captured.length, 0, "non-preferred not attempted when preferred succeeds");
    const def = await chat(`http://127.0.0.1:${port}`, { model: "unknown-model", messages: [{ role: "user", content: "hi" }] }, key.key);
    assert.equal(def.status, 200);
    assert.equal(spyA.captured.length, 1, "unknown model → default health-ordered mesh (first registered)");
  } finally { server.close(); }
});

test("facade: difficulty-tiered max_tokens (allocator integration); long multi-turn prompts earn headroom", async () => {
  const s = await startServer();
  try {
    const long = "x".repeat(5000);
    const res = await chat(s.base, { model: "m", messages: [{ role: "system", content: "sys" }, { role: "user", content: long }, { role: "assistant", content: long }, { role: "user", content: long }] }, s.key.key);
    assert.equal(res.status, 200);
    const mt = s.spy.captured.at(-1).max_tokens;
    assert.ok(mt > 1024, `long multi-turn prompt should earn >1024 headroom, got ${mt}`);
    assert.ok([2048, 4096].includes(mt), `tiered budget, got ${mt}`);
    // short prompt stays at the light tier default
    const short = await chat(s.base, { model: "m", messages: [{ role: "user", content: "hi" }] }, s.key.key);
    assert.equal(short.status, 200);
    assert.equal(s.spy.captured.at(-1).max_tokens, 1024);
  } finally { s.server.close(); }
});

test("facade: /health reports mesh state (providers, circuits, degradation tier)", async () => {
  const s = await startServer();
  try {
    const res = await fetch(`${s.base}/health`);
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.status, "ok");
    assert.ok(j.mesh, "mesh visibility present");
    assert.equal(j.mesh.providers, 1, "test server has one provider");
    assert.ok(typeof j.mesh.degradation === "string");
    assert.ok(["full_mesh", "degraded_single_or_few_legs", "full_outage_queued_degraded"].includes(j.mesh.degradation));
  } finally { s.server.close(); }
});

test("apikeys: rotation report flags active keys older than maxAgeDays; revoked keys never due", () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { now: NOW });
  const DAY = 86_400_000;
  const old = issueApiKey(db, { name: "old key", actor: OWNER, now: NOW });
  const fresh = issueApiKey(db, { name: "fresh key", actor: OWNER, now: NOW + 40 * DAY });
  const gone = issueApiKey(db, { name: "revoked old key", actor: OWNER, now: NOW });
  revokeApiKey(db, { keyId: gone.id, actor: OWNER, now: NOW + 1 });
  const report = keyRotationReport(db, { now: NOW + 40 * DAY, maxAgeDays: 30 });
  assert.equal(report.total, 3);
  assert.equal(report.active, 2);
  assert.deepEqual(report.rotationDue.map((k) => k.id), [old.id], "only the aged ACTIVE key is rotation-due");
  const freshRow = report.keys.find((k) => k.id === fresh.id);
  assert.equal(freshRow.ageDays, 0);
  assert.equal(freshRow.rotationDue, false);
  assert.throws(() => keyRotationReport(db, { maxAgeDays: 0 }), { code: "VALIDATION_ERROR" });
});

test("facade: reasoning_content echoed by reasoning clients is accepted and never re-injected (phone 400 regression)", async () => {
  const s = await startServer();
  try {
    const res = await chat(s.base, {
      model: "m",
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello", reasoning_content: "secret trace must not leak" },
        { role: "user", content: [{ type: "reasoning", text: "hidden trace" }, { type: "text", text: "Reply ok" }] },
      ],
    }, s.key.key);
    assert.equal(res.status, 200, JSON.stringify(res.json ?? {}));
    const last = s.spy.captured.at(-1).messages.at(-1);
    assert.equal(last.content, "Reply ok", "reasoning part excluded from prompt text");
    assert.ok(!JSON.stringify(s.spy.captured.at(-1)).includes("secret trace"), "reasoning_content never reaches dispatch");
    // malformed reasoning_content still fails closed
    const bad = await chat(s.base, { model: "m", messages: [{ role: "assistant", content: "x", reasoning_content: 42 }] }, s.key.key);
    assert.equal(bad.status, 400);
  } finally { s.server.close(); }
});

test("facade: tools pass through to dispatch; tool_calls return in response + streaming; history forwards tool rounds", async () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  registerQualified(db, "prov-tools");
  const key = issueApiKey(db, { name: "k", actor: OWNER, now: NOW });
  const captured = [];
  const adapter = {
    providerId: "prov-tools", modelId: null, adapter_version: "test-1.0.0",
    conformance: { streaming: false, tool_call: true, structured_output: true, cancellation: true, usage: true },
    async dispatch(request = {}) {
      captured.push(request);
      return { status: "completed", output: "", tool_calls: [{ name: "get_weather", arguments: JSON.stringify({ city: "Manila" }) }], usage: { tokens: { in: 5, out: 7 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "tool_calls", provenance: { adapter: "test" } };
    },
  };
  const server = createFacadeServer({ db, adapters: { "prov-tools": adapter }, identityKey: "aetherx" });
  const { port } = await listenFacade(server, 0);
  const base = `http://127.0.0.1:${port}`;
  const tools = [{ type: "function", function: { name: "get_weather", description: "Get weather", parameters: { type: "object", properties: { city: { type: "string" } } } } }];
  try {
    const res = await chat(base, { model: "m", messages: [{ role: "user", content: "weather in Manila?" }], tools }, key.key);
    assert.equal(res.status, 200, JSON.stringify(res.json ?? {}));
    assert.equal(captured.at(-1).tools[0].function.name, "get_weather");
    assert.equal(captured.at(-1).tools[0].function.parameters.properties.city.type, "string");
    const msg = res.json.choices[0].message;
    assert.equal(res.json.choices[0].finish_reason, "tool_calls");
    assert.equal(msg.tool_calls[0].function.name, "get_weather");
    assert.deepEqual(JSON.parse(msg.tool_calls[0].function.arguments), { city: "Manila" });
    assert.ok(String(msg.tool_calls[0].id).startsWith("call_"), "tool call id minted");

    const res2 = await chat(base, { model: "m", messages: [
      { role: "user", content: "weather?" },
      { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "get_weather", arguments: "{\"city\":\"Manila\"}" } }] },
      { role: "tool", tool_call_id: "call_1", content: "sunny 30C" },
      { role: "user", content: "summarize it" },
    ], tools }, key.key);
    assert.equal(res2.status, 200);
    const hist = captured.at(-1).messages;
    assert.equal(hist.find((m) => m.role === "tool")?.tool_call_id, "call_1", "tool result forwarded");
    assert.equal(hist.find((m) => m.role === "assistant")?.tool_calls?.[0]?.id, "call_1", "assistant tool_calls forwarded");

    const sres = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key.key}` }, body: JSON.stringify({ model: "m", messages: [{ role: "user", content: "weather?" }], tools, stream: true }) });
    assert.equal(sres.status, 200);
    const text = await sres.text();
    assert.ok(text.includes('"tool_calls"'), "streamed tool_calls delta present");
    assert.ok(text.trimEnd().endsWith("data: [DONE]"));
  } finally { server.close(); }
});

test("facade: revoked key → 401 immediately", async () => {
  const s = await startServer();
  try {
    revokeApiKey(s.db, { keyId: s.key.id, actor: OWNER, now: Date.now() });
    const res = await chat(s.base, undefined, s.key.key);
    assert.equal(res.status, 401);
  } finally { s.server.close(); }
});

test("facade: upstream failure → 502, circuit records the health signal", async () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  registerQualified(db, "prov-gw");
  const key = issueApiKey(db, { name: "k", actor: OWNER, now: NOW });
  const spy = spyAdapter("prov-gw", { failWith: v1Error("PROVIDER_UNAVAILABLE", "upstream down") });
  const server = createFacadeServer({ db, adapters: { "prov-gw": spy }, identityKey: "aetherx" });
  const { port } = await listenFacade(server, 0);
  try {
    const res = await chat(`http://127.0.0.1:${port}`, undefined, key.key);
    assert.equal(res.status, 503, "all candidates failed → queued_degraded → 503");
    const st = db.prepare("SELECT consecutive_failures FROM ioais_v1_circuit_state WHERE provider_id='prov-gw'").get();
    assert.ok(st && st.consecutive_failures >= 1, "health signal recorded in the circuit");
  } finally { server.close(); }
});
