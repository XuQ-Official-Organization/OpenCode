// v1-live-adapter.mjs — UTAK: live (real) gateway adapter for an
// OpenAI-compatible model provider (e.g. the owner's "AétherX" key).
//
// This is the LIVE counterpart to createMockGatewayAdapter in v1-gateway.mjs:
// it implements the SAME adapter contract (dispatch → normalized response) but
// makes a real HTTP call to a chat/completions endpoint.
//
// Design principles (honest + fail-closed, consistent with IOAIS governance):
//   - Config-driven: baseUrl + model + apiKey are injected; NOTHING is hardcoded.
//   - Fail-closed on missing credential: dispatch() refuses (PROVIDER_NOT_CONFIGURED)
//     and makes NO network call when apiKey/baseUrl/model are absent — so the
//     adapter can be wired before the owner's key arrives via /connect, and it
//     will never silently call out.
//   - Injectable fetch (fetchImpl): unit tests run fully synthetic ($0, no live
//     call, no key). Production uses globalThis.fetch.
//   - $0 policy is NOT bypassed here: the adapter only reports usage/cost. It
//     asserts cost_must_be_zero=true ONLY when the owner attests zero-cost
//     (zeroCostVerified). Otherwise it reports cost_must_be_zero=false, which
//     v1-gateway's validateGatewayResponse rejects (COST_VIOLATION). A paid
//     provider therefore cannot dispatch until the owner explicitly relaxes the
//     $0 policy (OA-4) — governance stays in charge, not the adapter.
//   - The API key NEVER appears in output, provenance, logs, or errors.
//   - Timeout via AbortController; non-2xx / malformed responses map to typed
//     v1Error codes the gateway already understands (retryable where safe).
import { v1Error, redactSafe } from "./contracts.mjs";

const ADAPTER_VERSION = "live-openai-compat-1.0.0";

function normalizeBaseUrl(baseUrl) {
  let u;
  try { u = new URL(baseUrl); } catch { throw v1Error("VALIDATION_ERROR", "baseUrl must be a valid URL"); }
  if (!/^https?:$/.test(u.protocol)) throw v1Error("VALIDATION_ERROR", "baseUrl must be http(s)");
  return u.toString().replace(/\/$/, "");
}

/**
 * createLiveGatewayAdapter({ baseUrl, apiKey, model, providerId, modelId,
 *   zeroCostVerified=false, fetchImpl, timeoutMs=60000, maxRetries=0, extraHeaders })
 * Returns a gateway adapter object (same contract as createMockGatewayAdapter).
 */
export function createLiveGatewayAdapter(config = {}) {
  const {
    baseUrl = null,
    apiKey = null,
    model = null,
    providerId = "live-provider",
    modelId = null,
    zeroCostVerified = false,
    fetchImpl = null,
    timeoutMs = 60_000,
    extraHeaders = {},
  } = config;

  // Structural config validated at construction; credential (apiKey) is checked
  // at dispatch so the adapter can be wired before the owner's key arrives.
  const base = baseUrl ? normalizeBaseUrl(baseUrl) : null;
  if (model !== null && typeof model !== "string") throw v1Error("VALIDATION_ERROR", "model must be a string");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100) throw v1Error("VALIDATION_ERROR", "timeoutMs must be an integer >= 100");
  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") throw v1Error("NOT_CONFIGURED", "no fetch implementation available");

  function buildMessages(request = {}) {
    if (Array.isArray(request.messages) && request.messages.length) {
      return request.messages.map((m) => {
        const out = { role: String(m.role ?? "user"), content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "") };
        // Forward tool-call history verbatim (continuation rounds need the
        // assistant tool_calls + matching tool results upstream).
        if (Array.isArray(m.tool_calls) && m.tool_calls.length) out.tool_calls = m.tool_calls;
        if (m.tool_call_id) out.tool_call_id = m.tool_call_id;
        if (m.name) out.name = m.name;
        return out;
      });
    }
    const prompt = request.prompt ?? request.input ?? "";
    return [{ role: "user", content: typeof prompt === "string" ? prompt : JSON.stringify(prompt) }];
  }

  function buildBody(request = {}) {
    const body = {
      model: model ?? modelId,
      messages: buildMessages(request),
      stream: false, // v1: batch/non-streaming (the 6-gate pipeline is batch work)
      temperature: typeof request.temperature === "number" ? request.temperature : undefined,
      max_tokens: Number.isInteger(request.max_tokens) ? request.max_tokens : undefined,
    };
    if (Array.isArray(request.tools) && request.tools.length) {
      body.tools = request.tools.map((t) => ({ type: "function", function: { name: t.name ?? t.function?.name, description: t.description ?? t.function?.description ?? "", parameters: t.parameters ?? t.function?.parameters ?? {} } }));
      if (request.tool_choice) body.tool_choice = request.tool_choice;
    }
    if (request.structured_output_schema) {
      // Best-effort: request JSON mode; the gateway still schema-validates the result.
      body.response_format = { type: "json_object" };
    }
    // Drop undefined keys (OpenAI-compatible endpoints reject nulls/undefined).
    for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
    return body;
  }

  function normalizeResponse(raw, latencyMs) {
    const choice = raw?.choices?.[0];
    if (!choice) throw v1Error("PROVIDER_PROTOCOL_ERROR", "live provider response missing choices[0]");
    const msg = choice.message ?? {};
    const output = typeof msg.content === "string" ? msg.content : (msg.content == null ? "" : JSON.stringify(msg.content));
    const toolCalls = Array.isArray(msg.tool_calls)
      ? msg.tool_calls.map((tc) => ({ name: tc?.function?.name ?? tc?.name ?? "", arguments: typeof tc?.function?.arguments === "string" ? tc.function.arguments : JSON.stringify(tc?.function?.arguments ?? {}) }))
      : [];
    const usage = raw?.usage ?? {};
    const tin = Number.isInteger(usage.prompt_tokens) ? usage.prompt_tokens : (Number.isInteger(usage.input_tokens) ? usage.input_tokens : 0);
    const tout = Number.isInteger(usage.completion_tokens) ? usage.completion_tokens : (Number.isInteger(usage.output_tokens) ? usage.output_tokens : 0);
    // $0 policy: assert zero-cost ONLY when owner-attested; otherwise report
    // non-zero-cost-assertion so the gateway fails closed (COST_VIOLATION).
    const reportedCost = typeof usage.cost === "number" ? usage.cost : 0;
    return {
      status: "completed",
      output,
      tool_calls: toolCalls,
      usage: {
        tokens: { in: tin, out: tout },
        latency_ms: latencyMs,
        cost_must_be_zero: Boolean(zeroCostVerified),
        cost_usd: zeroCostVerified ? 0 : reportedCost,
      },
      finish_reason: choice.finish_reason ?? "stop",
      provenance: { adapter: "live-openai-compatible", provider: providerId, model: model ?? modelId, zero_cost_verified: Boolean(zeroCostVerified), deterministic: false },
    };
  }

  return {
    providerId,
    modelId: modelId ?? model,
    adapter_version: ADAPTER_VERSION,
    // Honest conformance: v1 is batch (non-streaming); streaming SSE is future work.
    conformance: { streaming: false, tool_call: true, structured_output: Boolean(model), cancellation: true, usage: true },
    get configured() { return Boolean(base && model && apiKey); },
    async dispatch(request = {}) {
      // Fail-closed: no credential / endpoint → refuse, make NO network call.
      if (!base || !model || !apiKey) {
        throw v1Error("PROVIDER_NOT_CONFIGURED", "live adapter not configured (baseUrl/model/apiKey required); refusing to dispatch", { retryable: false });
      }
      if (request.cancellation_token?.aborted) {
        return { status: "cancelled", output: "", tool_calls: [], usage: { tokens: { in: 0, out: 0 }, latency_ms: 0, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "cancelled", provenance: { adapter: "live-openai-compatible", provider: providerId, cancelled: true } };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const started = Date.now();
      let res;
      try {
        res = await doFetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}`, ...extraHeaders },
          body: JSON.stringify(buildBody(request)),
          signal: controller.signal,
        });
      } catch (e) {
        if (e?.name === "AbortError") throw v1Error("TIMEOUT", `live provider timed out after ${timeoutMs}ms`, { retryable: true });
        throw v1Error("PROVIDER_UNAVAILABLE", redactSafe(`live provider network error: ${e?.message ?? String(e)}`, { maxLen: 200 }), { retryable: true });
      } finally {
        clearTimeout(timer);
      }
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        // Auth/rate/server failures are typed; the key is never echoed.
        const retryable = res.status === 429 || res.status >= 500;
        throw v1Error("PROVIDER_UNAVAILABLE", `live provider HTTP ${res.status}`, { retryable });
      }
      let raw;
      try { raw = await res.json(); } catch { throw v1Error("PROVIDER_PROTOCOL_ERROR", "live provider returned non-JSON body"); }
      const normalized = normalizeResponse(raw, latencyMs);
      if (request.onChunk && normalized.output) request.onChunk(normalized.output);
      return normalized;
    },
  };
}
