// Cloudflare R2 adapter (WS-08/WS-13) — OPTIONAL/DISABLED legacy path.
// R2 is NOT an approved dependency: the account owner cannot enable it
// (Cloudflare requires a payment card), so it must never be a staging or
// production prerequisite, never assumed by default configuration, and
// never activated without a separate explicit item-specific approval.
// The required backup path is no-card node-local snapshots + authenticated
// peer-node encrypted copies (see docs/implementation/NO_R2_STORAGE_AND_BACKUP.md).
// This adapter is preserved for compatibility/signature tests only.
// S3-compatible REST client with AWS Signature V4 signing, for encrypted
// backup payloads only (ciphertext in, ciphertext out; keys never leave
// the coordinator).
// Evidence level: LEVEL 1 implemented + LEVEL 2 unit-tested (signature
// determinism/format with fixed inputs). No real-R2 claim.

import { createHash, createHmac } from "node:crypto";
import { redactSecrets } from "../redact.mjs";

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

// Strict RFC 3986 encoding for SigV4 canonical URI/query components: only
// unreserved characters (A-Za-z0-9 - _ . ~) pass through; encodeURIComponent
// additionally leaves ! * ' ( ) unescaped, which SigV4 canonicalization
// requires percent-encoded — encode those too (uppercase hex).
export const encodeRfc3986 = (value) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// Canonical query string (§5.5): percent-encode every name/value, sort by
// encoded name then value, join with &, empty values render as "name=".
function canonicalQueryString(searchParams) {
  const pairs = [...searchParams.entries()].map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

/** Minimal SigV4 signer for R2 S3 API (region "auto"). Exported for tests/audit. */
export function signR2Request({ method, url, body = Buffer.alloc(0), accessKeyId, secretAccessKey, region = "auto", service = "s3", now = new Date() }) {
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const headers = {
    host: u.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers).sort().map((k) => `${k}:${headers[k]}\n`).join("");
  const canonicalRequest = [method, u.pathname, canonicalQueryString(u.searchParams), canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return {
    headers: {
      ...headers,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    canonicalRequest,
    stringToSign,
    signature,
  };
}

export class R2AdapterError extends Error {
  constructor(message, { status } = {}) {
    super(message);
    this.name = "R2AdapterError";
    this.status = status ?? null;
  }
}

const IDEMPOTENT_METHODS = new Set(["PUT", "GET", "HEAD", "DELETE"]);
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const MAX_ATTEMPTS = 3; // initial attempt + 2 retries, idempotent methods only

export function createR2Adapter({ accountId, bucket, accessKeyId, secretAccessKey, fetchImpl = fetch, timeoutMs = 30_000, retryBaseDelayMs = 100 } = {}) {
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    throw new TypeError("R2 adapter requires accountId, bucket, accessKeyId, secretAccessKey (inject via secret store)");
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError("R2 adapter timeoutMs must be a positive number");
  if (!Number.isFinite(retryBaseDelayMs) || retryBaseDelayMs < 0) throw new TypeError("R2 adapter retryBaseDelayMs must be a non-negative number");
  const keyUrl = (key) => `https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key.split("/").map(encodeRfc3986).join("/")}`;

  // Object-key validation (§5.5 key edge cases): refuse empty keys and any
  // empty/"./".." segment BEFORE URL construction — the URL parser would
  // otherwise silently normalize dot segments, addressing a different
  // object than the caller named. Segments are otherwise freely allowed
  // (special characters are strictly percent-encoded by keyUrl).
  function validateKey(key) {
    if (typeof key !== "string" || key.length === 0) throw new TypeError("R2 object key must be a non-empty string");
    for (const seg of key.split("/")) {
      if (seg === "" || seg === "." || seg === "..") throw new TypeError(`R2 object key has an empty or dot segment: ${JSON.stringify(key)}`);
    }
  }

  const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

  async function send(method, key, body = Buffer.alloc(0), consume = null) {
    validateKey(key);
    const url = keyUrl(key);
    const attempts = IDEMPOTENT_METHODS.has(method) ? MAX_ATTEMPTS : 1;
    let lastErr = null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) await sleep(retryBaseDelayMs * 2 ** (attempt - 1));
      // Re-sign per attempt so retries carry a fresh timestamp/signature.
      const { headers } = signR2Request({ method, url, body, accessKeyId, secretAccessKey });
      const ctrl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
      try {
        const res = await fetchImpl(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : body, signal: ctrl.signal });
        if (!res.ok && res.status !== 404) {
          const text = await res.text().catch(() => "");
          // Upstream body text is provider-controlled: redact token-shaped
          // material (e.g. echoed Signature/Credential fields) before it
          // reaches logs/reports via this error's message.
          const err = new R2AdapterError(`R2 ${method} ${key} failed: HTTP ${res.status} ${redactSecrets(text.slice(0, 200))}`, { status: res.status });
          if (RETRYABLE_STATUSES.has(res.status) && attempt < attempts - 1) { lastErr = err; continue; }
          throw err;
        }
        // Bodies are consumed (when requested) while the timeout is still
        // armed, so a stalled download fails instead of hanging forever.
        return consume ? await consume(res) : res;
      } catch (e) {
        if (e instanceof R2AdapterError) throw e;
        lastErr = new R2AdapterError(
          timedOut
            ? `R2 ${method} ${key} timeout after ${timeoutMs}ms`
            : `R2 ${method} ${key} network error: ${redactSecrets(String(e?.message ?? e))}`,
        );
        if (attempt < attempts - 1) continue;
        throw lastErr;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }

  return {
    id: "cloudflare-r2",
    providerId: "cloudflare",
    capabilities: ["storage", "snapshot", "restore", "quota"], // quota via error surfacing; usage API checked at G3

    async putObject(key, bytes) {
      const res = await send("PUT", key, Buffer.from(bytes));
      if (!res.ok) throw new R2AdapterError(`R2 PUT ${key} failed: HTTP ${res.status}`, { status: res.status });
      return { ok: true, key, size: bytes.length };
    },

    async getObject(key) {
      return send("GET", key, Buffer.alloc(0), async (res) => {
        if (res.status === 404) return null;
        return Buffer.from(await res.arrayBuffer());
      });
    },

    async headObject(key) {
      const res = await send("HEAD", key);
      if (res.status === 404) return null;
      return { size: Number(res.headers.get("content-length") ?? 0), etag: res.headers.get("etag") ?? null };
    },

    async deleteObject(key) {
      const res = await send("DELETE", key);
      return { ok: res.ok || res.status === 404 };
    },
  };
}
