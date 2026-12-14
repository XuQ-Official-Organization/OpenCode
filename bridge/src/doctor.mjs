#!/usr/bin/env node
import process from "node:process";

const DEFAULT_URL = "http://127.0.0.1:4096";
const timeoutMs = 5000;

function redact(value) {
  return String(value).replace(/(authorization|password|token|secret)(\\s*[:=]\\s*)[^\\s,;]+/gi, "$1$2[REDACTED]");
}

function basicAuthHeader(username, password) {
  return "Basic " + Buffer.from(username + ":" + password, "utf8").toString("base64");
}

export async function inspectOpenCode({ baseUrl, username, password, fetchImpl = fetch }) {
  const url = new URL("/api/info", baseUrl);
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
      authenticated: response.status !== 401,
      endpoint: url.origin,
      status: "http_error",
      httpStatus: response.status,
      message: "OpenCode server returned a non-success response.",
    };
  }

  let info;
  try {
    info = await response.json();
  } catch {
    return {
      reachable: true,
      authenticated: true,
      endpoint: url.origin,
      status: "invalid_response",
      message: "The server response was not valid JSON.",
    };
  }

  const version = typeof info.version === "string" ? info.version : null;
  return {
    reachable: true,
    authenticated: true,
    endpoint: url.origin,
    status: "healthy",
    version,
    versionFamily: version?.startsWith("2.") ? "v2" : version ? "non-v2-or-unknown" : "unknown",
    serverName: typeof info.name === "string" ? info.name : null,
    // Do not emit paths, environment variables, provider data, or credentials.
  };
}

async function main() {
  const baseUrl = process.env.OPENCODE_URL || DEFAULT_URL;
  const username = process.env.OPENCODE_SERVER_USERNAME || "opencode";
  const password = process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "";
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    console.error("Invalid OPENCODE_URL. Use a local HTTP(S) URL.");
    process.exitCode = 2;
    return;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    console.error("OPENCODE_URL must use HTTP or HTTPS.");
    process.exitCode = 2;
    return;
  }
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost" && parsed.hostname !== "::1" && parsed.protocol !== "https:") {
    console.error("Refusing non-loopback HTTP. Use localhost or HTTPS.");
    process.exitCode = 2;
    return;
  }

  const result = await inspectOpenCode({ baseUrl, username, password });
  console.log(JSON.stringify(result, null, 2));
  if (!result.reachable || result.status !== "healthy") process.exitCode = 1;
  else if (result.versionFamily !== "v2") process.exitCode = 3;
}

if (import.meta.url === new URL(process.argv[1], "file:").href) {
  await main();
}
