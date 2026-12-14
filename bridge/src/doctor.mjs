#!/usr/bin/env node
import process from "node:process";

const DEFAULT_URL = "http://127.0.0.1:4096";
const TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function redact(value) {
  return String(value).replace(
    /(authorization|password|token|secret)(\s*[:=]\s*)[^\s,;]+/gi,
    "$1$2[REDACTED]",
  );
}

export function validateBaseUrl(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  if (!["http:", "https:"].includes(url.protocol)) return { ok: false, reason: "unsupported_protocol" };
  if (url.username || url.password) return { ok: false, reason: "embedded_credentials" };
  if (url.search || url.hash) return { ok: false, reason: "query_or_fragment_not_allowed" };
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    return { ok: false, reason: "non_loopback_http_refused" };
  }
  return { ok: true, url };
}

function basicAuthHeader(username, password) {
  return "Basic " + Buffer.from(username + ":" + password, "utf8").toString("base64");
}

async function readJsonLimited(response, maxBytes) {
  if (!response.body) return { ok: false, reason: "missing_body" };
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, reason: "response_too_large" };
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
}

export async function inspectOpenCode({
  baseUrl,
  username,
  password,
  fetchImpl = fetch,
  timeoutMs = TIMEOUT_MS,
}) {
  const validation = validateBaseUrl(baseUrl);
  if (!validation.ok) {
    return {
      reachable: false,
      status: "unsafe_or_invalid_url",
      reason: validation.reason,
      message: "Refusing an invalid or unsafe OpenCode URL.",
    };
  }

  const url = new URL("/api/info", validation.url);
  const headers = { accept: "application/json" };
  if (password) headers.authorization = basicAuthHeader(username || "opencode", password);

  let response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
  } catch (error) {
    return {
      reachable: false,
      endpoint: url.origin,
      status: "unreachable",
      message: redact(error?.message || "Connection failed"),
    };
  }

  if (response.status === 401) {
    return {
      reachable: true,
      authenticated: false,
      endpoint: url.origin,
      status: "authentication_required",
      message: "OpenCode server responded but requires authentication. No credentials were changed.",
    };
  }
  if (!response.ok) {
    return {
      reachable: true,
      authenticated: true,
      endpoint: url.origin,
      status: "http_error",
      httpStatus: response.status,
      message: "OpenCode server returned a non-success response.",
    };
  }

  const parsed = await readJsonLimited(response, MAX_RESPONSE_BYTES);
  if (!parsed.ok) {
    return {
      reachable: true,
      authenticated: true,
      endpoint: url.origin,
      status: parsed.reason === "response_too_large" ? "response_too_large" : "invalid_response",
      message: parsed.reason === "response_too_large"
        ? "OpenCode server response exceeded the diagnostic size limit."
        : "The server response was not valid JSON.",
    };
  }

  const info = parsed.value;
  const version = typeof info?.version === "string" ? info.version : null;
  return {
    reachable: true,
    authenticated: true,
    endpoint: url.origin,
    status: "healthy",
    version,
    versionFamily: version?.startsWith("2.") ? "v2" : version ? "non-v2-or-unknown" : "unknown",
    serverName: typeof info?.name === "string" ? info.name : null,
    // Never emit paths, environment variables, provider data, response bodies, or credentials.
  };
}

async function main() {
  const baseUrl = process.env.OPENCODE_URL || DEFAULT_URL;
  const validation = validateBaseUrl(baseUrl);
  if (!validation.ok) {
    console.error("Invalid or unsafe OPENCODE_URL: " + validation.reason);
    process.exitCode = 2;
    return;
  }

  const username = "opencode";
  const password = process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "";
  const result = await inspectOpenCode({ baseUrl, username, password });
  console.log(JSON.stringify(result, null, 2));
  if (!result.reachable || result.status !== "healthy") process.exitCode = 1;
  else if (result.versionFamily !== "v2") process.exitCode = 3;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href) {
  await main();
}
