// Cloudflare R2 adapter (WS-08/WS-13) — S3-compatible REST client with
// AWS Signature V4 signing, for encrypted backup payloads only (ciphertext
// in, ciphertext out; keys never leave the coordinator).
// Evidence level: LEVEL 1 implemented + LEVEL 2 unit-tested (signature
// determinism/format with fixed inputs). LEVEL 3 requires real R2
// credentials/bucket — G3-gated; no claim until tested against R2.

import { createHash, createHmac } from "node:crypto";

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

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
  const canonicalRequest = [method, u.pathname, u.search.replace(/^\?/, ""), canonicalHeaders, signedHeaders, payloadHash].join("\n");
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

export function createR2Adapter({ accountId, bucket, accessKeyId, secretAccessKey, fetchImpl = fetch, timeoutMs = 30_000 } = {}) {
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    throw new TypeError("R2 adapter requires accountId, bucket, accessKeyId, secretAccessKey (inject via secret store)");
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError("R2 adapter timeoutMs must be a positive number");
  // Strict RFC 3986 segment encoding for SigV4 canonical URIs: only
  // unreserved characters (A-Za-z0-9 - _ . ~) pass through; encodeURIComponent
  // additionally leaves ! * ' ( ) unescaped, which S3 canonicalization
  // requires percent-encoded — encode those too (uppercase hex).
  const encodeSegment = (seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const keyUrl = (key) => `https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key.split("/").map(encodeSegment).join("/")}`;

  async function send(method, key, body = Buffer.alloc(0), consume = null) {
    const url = keyUrl(key);
    const { headers } = signR2Request({ method, url, body, accessKeyId, secretAccessKey });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : body, signal: ctrl.signal });
      if (!res.ok && res.status !== 404) {
        const text = await res.text().catch(() => "");
        throw new R2AdapterError(`R2 ${method} ${key} failed: HTTP ${res.status} ${text.slice(0, 200)}`, { status: res.status });
      }
      // Bodies are consumed (when requested) while the timeout is still
      // armed, so a stalled download fails instead of hanging forever.
      return consume ? await consume(res) : res;
    } catch (e) {
      if (e instanceof R2AdapterError) throw e;
      throw new R2AdapterError(`R2 ${method} ${key} network error: ${e?.message ?? e}`);
    } finally {
      clearTimeout(timer);
    }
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
