// v1 OpenAI-compatible facade (§26): contract-only schema validation and
// mapping for /v1/chat/completions-style requests/responses. No live endpoint
// — this is the drop-in compatibility contract so new frontends/models slot in
// without core rewrites. Fail-closed: unknown privileged fields, role spoofing,
// and any nonzero cost in responses are rejected.
import { v1Error, redactSafe } from "./contracts.mjs";

export const ALLOWED_ROLES = ["system", "user", "assistant", "tool", "developer"];
export const FORBIDDEN_FIELDS = ["owner", "isOwner", "ownerId", "owner_id", "principal_kind", "capabilities", "role_override", "actorRole", "actor_role", "sudo", "admin"];
const REQUEST_FIELDS = new Set(["model", "messages", "temperature", "top_p", "max_tokens", "max_completion_tokens", "stream", "stream_options", "stop", "n", "user", "tools", "tool_choice", "response_format", "seed", "frequency_penalty", "presence_penalty"]);
// reasoning_content: echoed by reasoning-model clients (OpenCode/AI SDK send
// the prior turn's reasoning trace back). Accepted and IGNORED for dispatch
// (never re-injected into the prompt) — observed live 2026-12-21 phone 400.
const MESSAGE_FIELDS = new Set(["role", "content", "name", "tool_call_id", "tool_calls", "reasoning_content"]);

function rejectForbiddenFields(obj, path = "$") {
  if (!obj || typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_FIELDS.includes(k)) throw v1Error("VALIDATION_ERROR", `forbidden privileged field ${k} at ${path}`);
    if (v && typeof v === "object") rejectForbiddenFields(v, `${path}.${k}`);
  }
}

export function validateChatCompletionRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw v1Error("VALIDATION_ERROR", "request body must be an object");
  rejectForbiddenFields(body);
  for (const k of Object.keys(body)) if (!REQUEST_FIELDS.has(k)) throw v1Error("VALIDATION_ERROR", `unknown request field ${String(k).slice(0, 40)}`);
  if (typeof body.model !== "string" || !body.model.trim()) throw v1Error("VALIDATION_ERROR", "model required");
  if (!Array.isArray(body.messages) || !body.messages.length) throw v1Error("VALIDATION_ERROR", "messages must be a non-empty array");
  for (const m of body.messages) {
    if (!m || typeof m !== "object") throw v1Error("VALIDATION_ERROR", "each message must be an object");
    for (const k of Object.keys(m)) if (!MESSAGE_FIELDS.has(k)) throw v1Error("VALIDATION_ERROR", `unknown message field ${String(k).slice(0, 40)}`);
    if (!ALLOWED_ROLES.includes(m.role)) throw v1Error("VALIDATION_ERROR", `message role ${String(m.role).slice(0, 30)} not allowed`);
    if (typeof m.content !== "string" && m.content !== null && !Array.isArray(m.content)) throw v1Error("VALIDATION_ERROR", "message content must be string/null/array");
    if (m.reasoning_content !== undefined && m.reasoning_content !== null && typeof m.reasoning_content !== "string") throw v1Error("VALIDATION_ERROR", "reasoning_content must be string/null");
  }
  if (body.temperature !== undefined && (!Number.isFinite(body.temperature) || body.temperature < 0 || body.temperature > 2)) throw v1Error("VALIDATION_ERROR", "temperature must be 0..2");
  if (body.top_p !== undefined && (!Number.isFinite(body.top_p) || body.top_p < 0 || body.top_p > 1)) throw v1Error("VALIDATION_ERROR", "top_p must be 0..1");
  const maxTok = body.max_tokens ?? body.max_completion_tokens;
  if (maxTok !== undefined && (!Number.isInteger(maxTok) || maxTok <= 0)) throw v1Error("VALIDATION_ERROR", "max_tokens must be a positive integer");
  if (body.stream !== undefined && typeof body.stream !== "boolean") throw v1Error("VALIDATION_ERROR", "stream must be boolean");
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools)) throw v1Error("VALIDATION_ERROR", "tools must be an array");
    for (const t of body.tools) {
      if (t?.type !== "function" || typeof t?.function?.name !== "string") throw v1Error("VALIDATION_ERROR", "each tool must be a function tool with a name");
    }
  }
  return { valid: true, model: body.model, message_count: body.messages.length, stream: body.stream === true };
}

export function validateChatCompletionResponse(resp) {
  if (!resp || typeof resp !== "object") throw v1Error("VALIDATION_ERROR", "response must be an object");
  rejectForbiddenFields(resp);
  if (resp.object !== "chat.completion" && resp.object !== "chat.completion.chunk") throw v1Error("VALIDATION_ERROR", "object must be chat.completion(.chunk)");
  if (typeof resp.id !== "string" || !resp.id) throw v1Error("VALIDATION_ERROR", "id required");
  if (!Number.isFinite(resp.created)) throw v1Error("VALIDATION_ERROR", "created (unix seconds) required");
  if (typeof resp.model !== "string") throw v1Error("VALIDATION_ERROR", "model required");
  if (!Array.isArray(resp.choices) || !resp.choices.length) throw v1Error("VALIDATION_ERROR", "choices required");
  for (const c of resp.choices) {
    if (!Number.isInteger(c.index)) throw v1Error("VALIDATION_ERROR", "choice index required");
    if (c.message && !ALLOWED_ROLES.includes(c.message.role)) throw v1Error("VALIDATION_ERROR", "choice message role not allowed");
    if (c.finish_reason !== undefined && !["stop", "length", "tool_calls", "content_filter", "function_call", null].includes(c.finish_reason)) throw v1Error("VALIDATION_ERROR", `unknown finish_reason ${String(c.finish_reason).slice(0, 30)}`);
  }
  // $0 policy: any nonzero cost in usage is rejected.
  const usage = resp.usage ?? {};
  if (usage.cost_usd !== undefined && usage.cost_usd !== 0) throw v1Error("BILLING_PROHIBITED", `nonzero cost_usd in facade response: ${usage.cost_usd}`);
  for (const k of ["prompt_tokens", "completion_tokens", "total_tokens"]) {
    if (usage[k] !== undefined && (!Number.isInteger(usage[k]) || usage[k] < 0)) throw v1Error("VALIDATION_ERROR", `usage.${k} must be a non-negative integer`);
  }
  return { valid: true, choice_count: resp.choices.length, streamed: resp.object === "chat.completion.chunk" };
}

// Extract plain text from OpenAI message content (string or content-part array).
// Reasoning/thinking parts are NOT re-injected into the dispatch prompt.
function extractText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object") {
        if (part.type === "reasoning" || part.type === "thinking") return "";
        if (typeof part.text === "string") return part.text;
        if (typeof part.content === "string") return part.content;
      }
      return "";
    }).join("");
  }
  return "";
}

// Map a validated facade request onto the internal dispatch contract.
export function toIoaisDispatchRequest(facadeReq, { dataClass = "D1_INTERNAL", capability = "text" } = {}) {
  const validated = validateChatCompletionRequest(facadeReq);
  const lastUser = [...facadeReq.messages].reverse().find((m) => m.role === "user");
  const systemParts = facadeReq.messages.filter((m) => m.role === "system" || m.role === "developer").map((m) => extractText(m.content)).filter(Boolean);
  return {
    prompt: extractText(lastUser?.content),
    system_context: systemParts.join("\n").slice(0, 10_000),
    model: validated.model, stream: validated.stream,
    dataClass, capability,
    temperature: facadeReq.temperature, maxTokens: facadeReq.max_tokens ?? facadeReq.max_completion_tokens,
    // Tool definitions pass through in adapter shape (name/description/
    // parameters) — previously only names were mapped, which the live
    // adapter then sent upstream nameless. Full normalized history (with
    // assistant tool_calls / tool results) is forwarded for continuations.
    tools: (facadeReq.tools ?? []).map((t) => ({
      type: "function",
      function: {
        name: t.function?.name,
        description: t.function?.description ?? "",
        parameters: t.function?.parameters ?? {},
      },
    })),
    tool_choice: facadeReq.tool_choice,
    structured_output_schema: facadeReq.response_format?.type === "json_object" ? true : undefined,
    messages: facadeReq.messages.map((m) => {
      const out = { role: m.role, content: extractText(m.content) };
      if (Array.isArray(m.tool_calls) && m.tool_calls.length) out.tool_calls = m.tool_calls;
      if (m.tool_call_id) out.tool_call_id = m.tool_call_id;
      if (m.name) out.name = m.name;
      return out;
    }),
  };
}