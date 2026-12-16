// GitHub App webhook ingress (WS-03/WS-10): signature verification,
// replay dedup, and bounded JSON classification for events GitHub pushes
// to the coordinator (installation, push, pull_request, ...). This module
// authenticates and classifies deliveries; routing them into ledger tasks
// (task-to-repository association) is the caller's onEvent policy, which
// must itself be idempotent — this layer guarantees at-most-once handler
// invocation per delivery id inside the replay window.
//
// Security posture (fail closed):
//   - The webhook secret is required at construction (injected by the
//     caller from the secret store; never from argv/chat) and is never
//     copied into results, errors, or logs.
//   - X-Hub-Signature-256 is verified with HMAC-SHA256 in constant time
//     BEFORE any JSON parsing. Malformed signatures are refusals (401),
//     never exceptions escaping the handler.
//   - Payloads are size-bounded (default 1 MiB, GitHub's own guidance
//     class) and checked before verification work is spent on them.
//   - Delivery ids (X-GitHub-Delivery) are required and deduplicated in a
//     bounded, TTL-pruned set: a redelivery inside the window returns
//     { duplicate: true } without invoking onEvent again. A delivery is
//     recorded ONLY after onEvent succeeds, so a handler failure (500)
//     leaves the delivery retryable by GitHub redelivery.
//   - Error results carry stable reason codes only.
//
// Evidence: LEVEL 2 (real HMAC verification + loopback HTTP integration
// in tests). No webhook is registered on any real GitHub App — that is a
// G3 operator action (App settings) requiring explicit approval.

import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_WEBHOOK_MAX_BYTES = 1_048_576;
export const DEFAULT_REPLAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_SEEN_DELIVERIES = 10_000;
const SIGNATURE_RE = /^sha256=([0-9a-f]{64})$/;

function headerValue(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === "function") {
    const v = headers.get(name);
    return v === null || v === undefined ? undefined : String(v);
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return Array.isArray(v) ? String(v[0] ?? "") : String(v);
  }
  return undefined;
}

/**
 * Verify an X-Hub-Signature-256 header against the raw payload bytes.
 * Returns true/false only — malformed input is false, never a throw, and
 * the secret is never echoed.
 */
export function verifyGitHubSignature({ secret, payload, signature } = {}) {
  if (typeof secret !== "string" || secret.length === 0) return false;
  if (typeof signature !== "string") return false;
  const m = SIGNATURE_RE.exec(signature.trim());
  if (!m) return false;
  let body;
  if (Buffer.isBuffer(payload)) body = payload;
  else if (payload instanceof Uint8Array) body = Buffer.from(payload);
  else if (typeof payload === "string") body = Buffer.from(payload, "utf8");
  else return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  const presented = Buffer.from(m[1], "hex");
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}

/**
 * Create a webhook processor.
 *   { secret, onEvent?, maxBytes?, replayWindowMs?, maxSeenDeliveries?, now? }
 * `now` defaults to Date.now and is injectable for deterministic tests.
 * Returns { process: async ({ headers, payload }) => result } where result
 * is { status, body } — body is a plain JSON-safe object whose values never
 * contain the secret or raw payload echoes beyond the parsed event data
 * handed to onEvent.
 */
export function createGitHubWebhookProcessor({
  secret,
  onEvent,
  maxBytes = DEFAULT_WEBHOOK_MAX_BYTES,
  replayWindowMs = DEFAULT_REPLAY_WINDOW_MS,
  maxSeenDeliveries = DEFAULT_MAX_SEEN_DELIVERIES,
  now = () => Date.now(),
} = {}) {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new TypeError("GitHub webhook processor requires a non-empty secret (fail closed: injected via secret store, never committed)");
  }
  if (onEvent !== undefined && typeof onEvent !== "function") {
    throw new TypeError("GitHub webhook onEvent must be a function when supplied");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new TypeError("webhook maxBytes must be a positive integer");
  if (!Number.isSafeInteger(replayWindowMs) || replayWindowMs <= 0) throw new TypeError("webhook replayWindowMs must be a positive integer");
  if (!Number.isSafeInteger(maxSeenDeliveries) || maxSeenDeliveries <= 0) throw new TypeError("webhook maxSeenDeliveries must be a positive integer");

  // deliveryId -> expiresAt (ms). Insertion-ordered Map; pruning is lazy
  // (on each process call) and the cap evicts oldest-first.
  const seen = new Map();
  function prune(at) {
    for (const [id, exp] of seen) {
      if (exp > at) break;
      seen.delete(id);
    }
    while (seen.size >= maxSeenDeliveries) {
      const oldest = seen.keys().next().value;
      if (oldest === undefined) break;
      seen.delete(oldest);
    }
  }

  async function process({ headers, payload } = {}) {
    const body = Buffer.isBuffer(payload) ? payload
      : payload instanceof Uint8Array ? Buffer.from(payload)
      : typeof payload === "string" ? Buffer.from(payload, "utf8")
      : null;
    if (!body) return { status: 400, body: { ok: false, reason: "invalid-payload" } };
    if (body.length > maxBytes) return { status: 413, body: { ok: false, reason: "payload-too-large" } };

    const signature = headerValue(headers, "x-hub-signature-256");
    if (!verifyGitHubSignature({ secret, payload: body, signature })) {
      return { status: 401, body: { ok: false, reason: "bad-signature" } };
    }
    const deliveryId = headerValue(headers, "x-github-delivery");
    if (!deliveryId || typeof deliveryId !== "string" || deliveryId.trim() === "") {
      return { status: 400, body: { ok: false, reason: "missing-delivery-id" } };
    }
    const event = headerValue(headers, "x-github-event");
    if (!event || event.trim() === "") {
      return { status: 400, body: { ok: false, reason: "missing-event" } };
    }

    const at = now();
    prune(at);
    if (seen.has(deliveryId)) {
      return { status: 200, body: { ok: true, duplicate: true, event } };
    }

    if (event === "ping") {
      seen.set(deliveryId, at + replayWindowMs);
      return { status: 200, body: { ok: true, pong: true, event } };
    }

    let parsed;
    try { parsed = JSON.parse(body.toString("utf8")); }
    catch { return { status: 400, body: { ok: false, reason: "malformed-json" } }; }

    if (onEvent) {
      try {
        await onEvent({ event, deliveryId, receivedAt: at, payload: parsed });
      } catch {
        // Deliberately NOT recorded as seen: GitHub redelivery retries.
        // The handler's error text is never surfaced (may embed secrets).
        return { status: 500, body: { ok: false, reason: "handler-failed" } };
      }
    }
    seen.set(deliveryId, at + replayWindowMs);
    return { status: 200, body: { ok: true, event, deliveryId } };
  }

  return { process, seenDeliveryCount: () => seen.size };
}

/**
 * Node http adapter: reads the request body with a hard byte bound
 * (declared-length refusal + counting drain), then delegates to
 * process(). Suitable for `createServer(handler)` on loopback behind the
 * authenticated ingress/tunnel at G3 — the route itself is NOT
 * authentication; the HMAC signature is.
 */
export function createGitHubWebhookHttpHandler(processor, { maxBytes = DEFAULT_WEBHOOK_MAX_BYTES } = {}) {
  if (!processor || typeof processor.process !== "function") {
    throw new TypeError("webhook http handler requires a processor with process()");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new TypeError("webhook http handler maxBytes must be a positive integer");
  return async (req, res) => {
    const send = (status, obj) => {
      const payload = Buffer.from(JSON.stringify(obj));
      res.writeHead(status, { "content-type": "application/json", "content-length": payload.length, "cache-control": "no-store" });
      res.end(payload);
    };
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) {
      res.once("finish", () => { try { req.destroy(); } catch { /* ignore */ } });
      return send(413, { ok: false, reason: "payload-too-large" });
    }
    if (req.method !== "POST") {
      return send(405, { ok: false, reason: "method-not-allowed" });
    }
    const chunks = [];
    let total = 0;
    let over = false;
    let drainOver = 0;
    try {
      for await (const chunk of req) {
        if (over) {
          drainOver += chunk.length;
          if (drainOver > maxBytes) break;
          continue;
        }
        total += chunk.length;
        if (total > maxBytes) { over = true; chunks.length = 0; continue; }
        chunks.push(chunk);
      }
    } catch {
      if (!res.headersSent) return send(400, { ok: false, reason: "request-aborted" });
      return;
    }
    if (over) {
      res.once("finish", () => { try { req.destroy(); } catch { /* ignore */ } });
      return send(413, { ok: false, reason: "payload-too-large" });
    }
    let result;
    try {
      result = await processor.process({ headers: req.headers, payload: Buffer.concat(chunks, total) });
    } catch {
      return send(500, { ok: false, reason: "internal" });
    }
    return send(result.status, result.body);
  };
}
