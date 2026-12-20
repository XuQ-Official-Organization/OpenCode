// v1-facade-server.mjs — the AétherX gateway: LIVE OpenAI-compatible endpoint
// (Daanan 2: the owner's own portable key). LOOPBACK ONLY by construction —
// public exposure requires an explicit tunnel decision (owner action), never a
// silent bind.
//
// Request path (every layer reuses audited, tested pieces — nothing re-invented):
//   Bearer key → verifyApiKey (hashed lookup, plaintext never stored)
//   → validateChatCompletionRequest (facade contract: forbidden fields, roles,
//     unknown fields rejected)
//   → per-key token bucket (v1-pacing) → 429 when exceeded
//   → runUtakDispatch (AétherX identity prepended; health-aware routing;
//     circuit breaker; egress/qualification/quota/$0 guards unchanged)
//   → OpenAI-shaped response → validateChatCompletionResponse ($0 enforced:
//     any nonzero cost in a response is rejected)
//
// Fail-closed everywhere: invalid/missing key → 401; bad body → 400;
// stream:true → 501 (not faked — v1 is non-streaming); no eligible provider →
// 503 with no paid fallback; missing identity → 500 (identity_not_found).
//
// Upstream provider keys: read from ENV at dispatch time via liveConfig
// ({providerId: {baseUrl, model, apiKeyEnv, zeroCostVerified}}) — never stored
// in the repo/DB/logs. zeroCostVerified defaults false → a non-attested live
// provider fails closed ($0 policy) until the owner attests it.
import { createServer as httpCreateServer } from "node:http";
import { randomBytes } from "node:crypto";
import { v1Error } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";
import { validateChatCompletionRequest, validateChatCompletionResponse, toIoaisDispatchRequest } from "./v1-openai-facade.mjs";
import { verifyApiKey } from "./v1-api-keys.mjs";
import { createTokenBucket, tryConsume } from "./v1-pacing.mjs";
import { runUtakDispatch } from "./v1-utak-dispatch.mjs";
import { createLiveGatewayAdapter } from "./v1-live-adapter.mjs";

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);
const MAX_BODY = 1024 * 1024; // 1 MiB

// Model routing policy: client model name → preferred provider order.
// Preferred providers are attempted first (still health-filtered: tripped
// circuits are skipped, and the full mesh remains as fallback). Unknown model
// names → the default health-ordered mesh (all registered providers).
export const MODEL_POLICY = {
  "aetherx-fast": { prefer: ["groq"] },                       // speed-first free tier
  "aetherx-smart": { prefer: ["openrouter", "kilo"] },        // quality-first free models
};

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(data);
}
const errBody = (code, message, type = "invalid_request_error") => ({ error: { message, type, code } });

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > maxBytes) { reject(Object.assign(new Error("body exceeds 1 MiB"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(Object.assign(new Error("invalid JSON body"), { status: 400 })); }
    });
    req.on("error", reject);
  });
}

function bearerToken(req) {
  const m = String(req.headers.authorization ?? "").match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

/**
 * createFacadeServer({ db, adapters = {}, liveConfig = {}, identityKey = "aetherx",
 *   defaultDataClass = "D1_INTERNAL", actor = "aetherx-gateway" })
 */
export function createFacadeServer({ db, adapters = {}, liveConfig = {}, identityKey = "aetherx", defaultDataClass = "D1_INTERNAL", modelPolicy = MODEL_POLICY, actor = "aetherx-gateway" } = {}) {
  if (!db?.prepare) throw new Error("db required");
  const buckets = new Map(); // keyId -> token bucket (in-memory; single process)

  // Resolve adapters: explicit adapters win; liveConfig builds fail-closed
  // live adapters (upstream key from env at dispatch time).
  const adapterMap = { ...adapters };
  for (const [pid, cfg] of Object.entries(liveConfig)) {
    if (adapterMap[pid]) continue;
    const envName = cfg.apiKeyEnv ?? `IOAIS_UPSTREAM_${pid.replace(/[^a-zA-Z0-9]/g, "_").toUpperCase()}_KEY`;
    adapterMap[pid] = createLiveGatewayAdapter({
      baseUrl: cfg.baseUrl ?? null, model: cfg.model ?? null,
      apiKey: process.env[envName] ?? null, // env read at construction; null → fail-closed dispatch
      providerId: pid, modelId: cfg.model ?? null,
      zeroCostVerified: Boolean(cfg.zeroCostVerified), fetchImpl: cfg.fetchImpl ?? null,
    });
  }

  function registeredProviderIds() {
    return db.prepare("SELECT provider_id FROM ioais_v1_providers WHERE status NOT IN ('suspended','disqualified','retired') ORDER BY provider_id").all().map((r) => r.provider_id);
  }

  async function handleChat(res, req, now) {
    const token = bearerToken(req);
    const key = token ? verifyApiKey(db, { token, now }) : null;
    if (!key) return send(res, 401, errBody("invalid_api_key", "missing or invalid bearer key", "authentication_error"));
    let body;
    try { body = await readBody(req, MAX_BODY); } catch (e) { return send(res, e.status ?? 400, errBody("invalid_body", String(e.message ?? "bad body"))); }
    try { validateChatCompletionRequest(body); } catch (e) { return send(res, 400, errBody(String(e.code ?? "VALIDATION_ERROR"), String(e.message ?? "invalid request"))); }
    if (body.stream === true) {
      appendAuditV1(db, { actor, role: "gateway", action: "facade.request", targetRef: key.keyId, decision: "unsupported_stream", detail: { model: body.model }, ts: now });
      return send(res, 501, errBody("stream_unsupported", "streaming is not supported by the v1 gateway (non-streaming responses only); not faked", "server_error"));
    }
    // per-key rate limit
    let bucket = buckets.get(key.keyId);
    if (!bucket) {
      bucket = createTokenBucket({ capacity: key.rateLimitPerMin, refillPerMs: key.rateLimitPerMin / 60_000, now });
      buckets.set(key.keyId, bucket);
    }
    const consumed = tryConsume(bucket, 1, now);
    if (!consumed.allowed) {
      appendAuditV1(db, { actor, role: "gateway", action: "facade.request", targetRef: key.keyId, decision: "rate_limited", detail: { model: body.model }, ts: now });
      return send(res, 429, errBody("rate_limit_exceeded", `rate limit exceeded (${key.rateLimitPerMin}/min for this key)`, "rate_limit_error"));
    }
    // dispatch through the wired utak path (identity + health routing + guards)
    const dispatchReq = toIoaisDispatchRequest(body, { dataClass: defaultDataClass, capability: "text" });
    const messages = [];
    if (dispatchReq.system_context) messages.push({ role: "system", content: dispatchReq.system_context });
    messages.push({ role: "user", content: dispatchReq.prompt });
    const request = { messages, prompt: dispatchReq.prompt };
    if (dispatchReq.temperature !== undefined) request.temperature = dispatchReq.temperature;
    // Default max_tokens: reasoning models (e.g. gpt-oss, GLM) can burn a tiny
    // budget on internal reasoning → empty content → contract rejection. 1024
    // is a sane chat default; explicit client values always win.
    request.max_tokens = dispatchReq.maxTokens ?? 1024;
    let result;
    // Model policy: preferred providers first (health-filtered downstream);
    // unknown models fall back to the full health-ordered mesh.
    const allIds = registeredProviderIds();
    const policy = modelPolicy?.[body.model];
    const prefer = Array.isArray(policy?.prefer) ? policy.prefer : [];
    const providerHints = prefer.length
      ? [...prefer.filter((p) => allIds.includes(p)), ...allIds.filter((p) => !prefer.includes(p))]
      : allIds;
    try {
      result = await runUtakDispatch(db, { request, identityKey, providerHints, adapters: adapterMap, dataClass: defaultDataClass, now, actor });
    } catch (e) {
      const code = e.code ?? "INTERNAL";
      if (code === "NOT_FOUND" && /identity/.test(String(e.message ?? ""))) {
        appendAuditV1(db, { actor, role: "gateway", action: "facade.request", targetRef: key.keyId, decision: "identity_missing", detail: { model: body.model }, ts: now });
        return send(res, 500, errBody("identity_not_found", `gateway identity '${identityKey}' is not defined; define it before issuing keys`, "server_error"));
      }
      appendAuditV1(db, { actor, role: "gateway", action: "facade.request", targetRef: key.keyId, decision: "dispatch_error", detail: { model: body.model, code }, ts: now });
      return send(res, 502, errBody(code, "upstream dispatch failed", "server_error"));
    }
    if (result.status !== "completed") {
      appendAuditV1(db, { actor, role: "gateway", action: "facade.request", targetRef: key.keyId, decision: "no_free_provider", detail: { model: body.model, status: result.status }, ts: now });
      return send(res, 503, errBody("no_free_provider_available", "no eligible free provider right now (tripped/unqualified/exhausted); no paid fallback exists by policy", "server_error"));
    }
    const usage = result.response.usage ?? { tokens: { in: 0, out: 0 } };
    const resp = {
      object: "chat.completion",
      id: `chatcmpl-${randomBytes(12).toString("hex")}`,
      created: Math.floor(now / 1000),
      model: body.model,
      choices: [{ index: 0, message: { role: "assistant", content: result.response.output ?? "" }, finish_reason: result.response.finish_reason ?? "stop" }],
      usage: { prompt_tokens: usage.tokens?.in ?? 0, completion_tokens: usage.tokens?.out ?? 0, total_tokens: (usage.tokens?.in ?? 0) + (usage.tokens?.out ?? 0) },
    };
    try { validateChatCompletionResponse(resp); } catch (e) {
      appendAuditV1(db, { actor, role: "gateway", action: "facade.request", targetRef: key.keyId, decision: "response_rejected", detail: { model: body.model, code: e.code ?? "VALIDATION_ERROR" }, ts: now });
      return send(res, 502, errBody(String(e.code ?? "RESPONSE_INVALID"), "provider response rejected by $0/contract guards", "server_error"));
    }
    appendAuditV1(db, { actor, role: "gateway", action: "facade.request", targetRef: key.keyId, decision: "completed", detail: { model: body.model, providerId: result.provider_id, identityVersion: result.identity?.version ?? null, tokens: resp.usage.total_tokens }, ts: now });
    return send(res, 200, resp);
  }

  const server = httpCreateServer((req, res) => {
    const now = Date.now();
    const url = new URL(req.url, "http://127.0.0.1");
    Promise.resolve().then(async () => {
      if (req.method === "GET" && url.pathname === "/health") {
        return send(res, 200, { status: "ok", gateway: "aetherx", loopbackOnly: true, streaming: false });
      }
      if (req.method === "GET" && url.pathname === "/v1/models") {
        const token = bearerToken(req);
        const key = token ? verifyApiKey(db, { token, now }) : null;
        if (!key) return send(res, 401, errBody("invalid_api_key", "missing or invalid bearer key", "authentication_error"));
        const rows = db.prepare("SELECT p.provider_id, m.model_id FROM ioais_v1_providers p LEFT JOIN ioais_v1_models m ON m.provider_id = p.provider_id WHERE p.status NOT IN ('suspended','disqualified','retired') ORDER BY p.provider_id").all();
        const data = rows.map((r) => ({ id: r.model_id ?? r.provider_id, object: "model", owned_by: r.provider_id }));
        return send(res, 200, { object: "list", data });
      }
      if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
        return handleChat(res, req, now);
      }
      return send(res, 404, errBody("not_found", "route not found"));
    }).catch((e) => {
      try { send(res, e.status ?? 500, errBody(e.code ?? "INTERNAL", String(e.message ?? "internal error").slice(0, 200), "server_error")); } catch { /* headers sent */ }
    });
  });
  server.facadeInfo = () => ({ identityKey, adapters: Object.keys(adapterMap), providers: registeredProviderIds() });
  return server;
}

/** Bind loopback-only (public exposure is a separate, explicit owner decision). */
export function listenFacade(server, port = 8790) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ port: server.address().port, host: "127.0.0.1" }));
  });
}
