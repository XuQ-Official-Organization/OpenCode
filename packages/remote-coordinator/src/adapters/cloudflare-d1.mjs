// Cloudflare D1 adapter (WS-02/WS-08) — REAL provider API client layer.
// Talks to the Cloudflare REST API (accounts/{id}/d1/database/{id}/query).
// Evidence level: LEVEL 1 implemented + LEVEL 2 unit-tested (request shaping,
// auth header, error normalization) with an injected fetch. LEVEL 3 (against
// a real D1 database) requires a Cloudflare account/token — G3-gated; no
// claim is made until then. The token is caller-supplied and never logged.

import { classifyFailure } from "../monitor.mjs";
import { redactSecrets } from "../redact.mjs";

export class D1AdapterError extends Error {
  constructor(message, { kind, status, cause } = {}) {
    super(message);
    this.name = "D1AdapterError";
    this.kind = kind;
    this.status = status ?? null;
    if (cause) this.cause = cause;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createD1Adapter({ accountId, databaseId, apiToken, fetchImpl = fetch, timeoutMs = 15_000, baseUrl = "https://api.cloudflare.com/client/v4" } = {}) {
  if (typeof accountId !== "string" || !/^[a-f0-9]{32}$/i.test(accountId)) throw new TypeError("D1 adapter accountId must be a 32-character Cloudflare account ID");
  if (typeof databaseId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(databaseId)) throw new TypeError("D1 adapter databaseId must be a UUID");
  if (typeof apiToken !== "string" || apiToken.length < 20) throw new TypeError("D1 adapter requires a valid apiToken (inject via secret store; never hardcode)");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError("D1 adapter timeoutMs must be a positive number");
  let parsedBaseUrl;
  try { parsedBaseUrl = new URL(baseUrl); } catch { throw new TypeError("D1 adapter baseUrl must be a valid URL"); }
  const cloudflareApiBase = parsedBaseUrl.origin === "https://api.cloudflare.com"
    && parsedBaseUrl.pathname.replace(/\/$/, "") === "/client/v4";
  if (!cloudflareApiBase || parsedBaseUrl.username || parsedBaseUrl.password
    || parsedBaseUrl.search || parsedBaseUrl.hash) {
    throw new TypeError("D1 adapter baseUrl must be the canonical Cloudflare API endpoint");
  }
  const url = `${String(baseUrl).replace(/\/$/, "")}/accounts/${accountId}/d1/database/${databaseId}/query`;

  async function request(payload, { idempotent = false, retries = 2, retryDelayMs = 250, signal } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= (idempotent ? retries : 0); attempt++) {
      if (signal?.aborted) {
        throw new D1AdapterError("D1 request cancelled", { kind: "NETWORK" });
      }
      const ctrl = new AbortController();
      const abortFromCaller = () => ctrl.abort();
      signal?.addEventListener("abort", abortFromCaller, { once: true });
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: ctrl.signal,
        });
        // Keep the timeout armed while the response body is read: headers
        // arriving on time must not let a stalled body hang indefinitely.
        const body = await res.json().catch(() => null);
        if (!res.ok || body?.success === false) {
          // Upstream error text is provider-controlled: redact before it can
          // reach logs/reports via this error's message.
          const msg = redactSecrets(body?.errors?.[0]?.message ?? `D1 HTTP ${res.status}`);
          throw new D1AdapterError(msg, { kind: classifyFailure(new Error(msg)), status: res.status });
        }
        return body.result;
      } catch (e) {
        // Redact message AND the retained cause: a raw cause error object
        // would re-leak the same text to anyone logging err.cause.
        lastErr = e instanceof D1AdapterError ? e : new D1AdapterError(redactSecrets(String(e?.message ?? e)), {
          kind: e?.name === "AbortError" ? "NETWORK" : classifyFailure(e),
          cause: Object.assign(new Error(redactSecrets(String(e?.message ?? e))), { name: e?.name ?? "Error" }),
        });
        if (signal?.aborted || !idempotent || attempt >= retries) throw lastErr;
        // Exponential backoff for idempotent health/read probes.
        await sleep(retryDelayMs * 2 ** attempt);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abortFromCaller);
      }
    }
    throw lastErr;
  }

  return {
    id: "cloudflare-d1",
    providerId: "cloudflare",
    capabilities: ["health", "storage", "quota"], // declared; enforced by adapter contract wrapper if used

    async health() {
      // Read-only probe: schema read. Idempotent => safe to retry.
      const [r] = await request({ sql: "SELECT 1 AS ok", params: [] }, { idempotent: true });
      return { ok: r?.results?.[0]?.ok === 1, meta: r?.meta ?? null };
    },

    /** Single statement. Returns { results, meta } — callers MUST check meta.changes. */
    async query(sql, params = [], opts = {}) {
      const [r] = await request({ sql, params }, opts);
      return { results: r?.results ?? [], meta: r?.meta ?? null };
    },

    /**
     * Atomic batch: array payload is executed by D1 as one transaction
     * (all-or-nothing; transaction-control statements are rejected by D1).
     * D1 enforces a per-batch statement limit — callers must chunk.
     */
    async batch(statements, opts = {}) {
      if (!Array.isArray(statements) || statements.length === 0) throw new TypeError("batch requires non-empty statements");
      const payload = statements.map((s) => ({ sql: s.sql, params: s.params ?? [] }));
      const results = await request(payload, opts);
      return (results ?? []).map((r) => ({ results: r?.results ?? [], meta: r?.meta ?? null }));
    },
  };
}
