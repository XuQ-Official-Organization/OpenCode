// Target v1 pin/compatibility contract, feature gate, and mock bridge boundary.
// Exact OpenCode pin values are NOT invented: this module ships a synthetic
// fixture manifest explicitly marked synthetic until owner device capture.
import { v1Error, validateEnvelope, validateJsonSchema } from "./contracts.mjs";
import { tx, appendAuditV1, seedOwnerPrincipal, hashJson } from "./v1-store.mjs";
import { authenticateToken, assertNoTokenInUrl } from "./v1-auth.mjs";
import { rateLimit, replayGuard, classifyAbuseInput } from "./v1-abuse-guard.mjs";

export const CAPABILITY_META = {
  sessions: { required: true },
  messages: { required: true },
  streaming: { required: true },
  resync: { required: true },
  permissions: { required: true },
  tools: { required: true },
  attachments: { required: true },
  health: { required: true },
  unknown_part_type: { required: false, optional: true },
  experimental_route: { required: false, optional: true },
  pty: { required: false, defaultDisabled: true },
  mcp_execution: { required: false, defaultDisabled: true },
};

export function syntheticPinManifest(overrides = {}) {
  const base = {
    pin_id: "SYNTHETIC-PIN-PENDING-OWNER-CAPTURE",
    synthetic: true,
    pinned_release_ref: "owner-device-capture-pending (PIN-001..012)",
    client_package: "synthetic.opencode.android",
    client_version: "0.0.0-synthetic",
    client_build: "synthetic-build-1",
    channel: "synthetic-local",
    server_version: "0.1.0-synthetic",
    plugin_version: "0.0.0-synthetic",
    api_schema_digest: hashJson({ schema: "ioais-synthetic-bridge", version: "v1" }),
    contract_versions: ["v1"],
    compatibility_range: { min: "0.0.0-synthetic", adjacent_minors: ["0.1.x-synthetic"] },
    capabilities: Object.entries(CAPABILITY_META).filter(([, m]) => m.required).map(([k]) => k),
    stable_routes: ["GET /bridge/v1/health", "POST /bridge/v1/handshake", "GET /bridge/v1/sessions/:id/snapshot", "POST /bridge/v1/sessions/:id/messages"],
    experimental_routes: ["POST /bridge/v1/experimental/stream-v2"],
  };
  return { ...base, ...overrides };
}

export function checkHandshake(db, { request, pinned = syntheticPinManifest(), now = Date.now(), audit = true } = {}) {
  if (!request || typeof request !== "object") throw v1Error("VALIDATION_ERROR", "handshake request required");
  const required = ["client_package", "client_version", "client_build", "channel", "api_schema_digest", "contract_versions", "capabilities"];
  for (const k of required) if (!(k in request)) throw v1Error("VALIDATION_ERROR", `handshake missing ${k}`);
  if (request.api_schema_digest !== pinned.api_schema_digest) {
    if (audit) appendAuditV1(db, { actor: request.client_package ?? "client", role: "client", action: "compat.handshake", decision: "denied", detail: { reason: "schema_digest_mismatch" }, ts: now });
    throw v1Error("UNSUPPORTED", "schema digest incompatible with pinned contract");
  }
  if (request.client_package !== pinned.client_package || request.channel !== pinned.channel) {
    if (audit) appendAuditV1(db, { actor: request.client_package ?? "client", role: "client", action: "compat.handshake", decision: "denied", detail: { reason: "package_or_channel_mismatch" }, ts: now });
    throw v1Error("UNSUPPORTED_VERSION", "client package/channel unsupported");
  }
  const exact = request.client_version === pinned.client_version && request.client_build === pinned.client_build;
  const allowedVersions = new Set([pinned.client_version, ...(pinned.compatibility_range?.adjacent_minors ?? [])]);
  const versionOk = exact || (pinned.compatibility_range?.allow_adjacent === true && [...allowedVersions].some((v) => {
    if (v.endsWith(".x-synthetic") || v.endsWith(".x")) return request.client_version.startsWith(v.slice(0, -1));
    return request.client_version === v;
  }));
  if (!versionOk) {
    if (audit) appendAuditV1(db, { actor: request.client_package, role: "client", action: "compat.handshake", decision: "denied", detail: { reason: "version_incompatible", clientVersion: request.client_version }, ts: now });
    throw v1Error("UNSUPPORTED_VERSION", "client version outside pinned compatibility range");
  }
  if (request.server_version && request.server_version !== pinned.server_version) throw v1Error("UNSUPPORTED_VERSION", "server version mismatch");
  if (request.plugin_version && request.plugin_version !== pinned.plugin_version) throw v1Error("UNSUPPORTED_VERSION", "plugin version mismatch");
  if (!Array.isArray(request.contract_versions) || !request.contract_versions.includes("v1")) throw v1Error("UNSUPPORTED_PROTOCOL", "contract version v1 required");
  const requestedCaps = Array.isArray(request.capabilities) ? request.capabilities : [];
  const supported = [];
  const degraded = [];
  for (const cap of requestedCaps) {
    const meta = CAPABILITY_META[cap];
    if (!meta) {
      if (request.required_capabilities?.includes?.(cap)) throw v1Error("UNSUPPORTED", `unknown required capability ${String(cap).slice(0, 40)}`);
      degraded.push(cap);
      continue;
    }
    if (meta.required) supported.push(cap);
    else if (pinned.capabilities?.includes(cap)) supported.push(cap);
    else degraded.push(cap);
  }
  for (const reqCap of request.required_capabilities ?? []) {
    if (!supported.includes(reqCap)) {
      if (audit) appendAuditV1(db, { actor: request.client_package, role: "client", action: "compat.handshake", decision: "denied", detail: { reason: "required_capability_unsupported" }, ts: now });
      throw v1Error("UNSUPPORTED", "required capability unsupported");
    }
  }
  if (request.client_version !== pinned.client_version && !exact) {
    // Adjacent minor is only accepted when explicitly declared compatible and no required cap is missing.
    if (pinned.compatibility_range?.allow_adjacent !== true) throw v1Error("UNSUPPORTED_VERSION", "adjacent minor version not declared compatible");
  }
  const result = {
    compatible: true,
    synthetic_fixture: pinned.synthetic !== false,
    pinned_ref: pinned.pinned_release_ref,
    client_package: pinned.client_package,
    client_version: request.client_version,
    server_version: pinned.server_version,
    plugin_version: pinned.plugin_version ?? null,
    contract_versions: ["v1"],
    schema_digest: pinned.api_schema_digest,
    capabilities: supported,
    degraded_capabilities: degraded,
    checked_at: now,
  };
  if (audit) appendAuditV1(db, { actor: request.client_package, role: "client", action: "compat.handshake", decision: "allowed", detail: { version: request.client_version, degraded: degraded.length, synthetic: result.synthetic_fixture }, ts: now });
  return result;
}

export function checkRouteAccess({ route, capabilityFlag = false, handshake, pinned = syntheticPinManifest() }) {
  if (!handshake?.compatible) throw v1Error("UNSUPPORTED", "compatible handshake required");
  if (handshake.schema_digest !== pinned.api_schema_digest) throw v1Error("UNSUPPORTED", "schema drift detected");
  const stable = pinned.stable_routes ?? [];
  const experimental = pinned.experimental_routes ?? [];
  if (stable.includes(route)) return { allowed: true, route, status: "stable", feature_gated: false };
  if (experimental.includes(route)) {
    if (capabilityFlag === true) return { allowed: true, route, status: "experimental", feature_gated: true };
    throw v1Error("FEATURE_GATED", "experimental route requires explicit capability flag");
  }
  throw v1Error("UNSUPPORTED", "route not in pinned contract");
}

const HEALTH_FIELDS = new Set(["status", "version", "checked_at", "degraded_reasons", "capabilities"]);

export function callHealth(db, { token, url, handshake, pinned = syntheticPinManifest(), now = Date.now(), healthFn } = {}) {
  if (url !== undefined) assertNoTokenInUrl(url);
  const ctx = authenticateToken(db, { token, now });
  if (!handshake?.compatible) throw v1Error("UNSUPPORTED", "compatible handshake required");
  if (handshake.schema_digest !== pinned.api_schema_digest) throw v1Error("UNSUPPORTED", "schema drift");
  const raw = typeof healthFn === "function" ? healthFn() : { status: "ok", version: pinned.server_version, degraded_reasons: [] };
  const out = {
    status: raw.status ?? "ok",
    version: raw.version ?? pinned.server_version,
    checked_at: raw.checked_at ?? now,
    degraded_reasons: Array.isArray(raw.degraded_reasons) ? raw.degraded_reasons.map(String).slice(0, 10) : [],
    capabilities: handshake.capabilities ?? [],
  };
  // Whitelist only approved fields; never throw or echo sensitive internals.
  return Object.fromEntries(Object.entries(out).filter(([k]) => HEALTH_FIELDS.has(k)));
}

// Deterministic mock boundary: only the bridge surface exists; direct control
// plane addresses are unreachable in the simulated test network.
export function createMockBridgeBoundary({ db, pinned = syntheticPinManifest(), now = () => Date.now(), handler = null, guard = null, metrics = null } = {}) {
  const publicRoutes = new Map([
    ["POST /bridge/v1/handshake", (req) => ({ status: 200, body: checkHandshake(db, { request: req.body, pinned, now: now() }) })],
    ["GET /bridge/v1/health", (req) => {
      if (!req.headers?.authorization) return { status: 200, body: { status: "ok", version: pinned.server_version } };
      if (req.headers["x-forwarded-for"] || req.headers["x-ioais-control"]) return { status: 404, body: { status: "not_found" } };
      const token = String(req.headers.authorization).replace(/^Bearer\s+/i, "");
      try {
        const ctx = authenticateToken(db, { token, now: now() });
        if (ctx.ownerScope !== "owner") throw v1Error("AUTHZ_DENIED", "denied");
        return { status: 200, body: callHealth(db, { token, handshake: req.handshake ?? { compatible: true, schema_digest: pinned.api_schema_digest, capabilities: pinned.capabilities }, pinned, now: now() }) };
      } catch (e) { return { status: 401, body: { status: "unauthorized" } }; }
    }],
  ]);
  // Abuse guard (fail-closed): rate limit per route scope, optional replay
  // protection when a nonce header is supplied, and input classification.
  // Every denial is recorded in the abuse-event audit log.
  function applyGuard(key, headers, body) {
    const gnow = now();
    try {
      rateLimit(db, { scope: `bridge:${key}`, limit: guard.limit ?? 60, windowMs: guard.windowMs ?? 60_000, now: gnow, actor: "bridge-guard" });
    } catch (e) {
      if (metrics) metrics.increment("bridge.denials", { labels: { route: key, code: e.code ?? "INTERNAL" }, at: gnow });
      return { status: 429, body: { status: "error", code: e.code ?? "RATE_LIMITED" } };
    }
    const nonce = headers?.["x-replay-nonce"];
    if (nonce) {
      try {
        replayGuard(db, { scope: `bridge:${key}`, nonce: String(nonce), now: gnow, actor: "bridge-guard" });
      } catch (e) {
        if (metrics) metrics.increment("bridge.denials", { labels: { route: key, code: e.code ?? "INTERNAL" }, at: gnow });
        return { status: 409, body: { status: "error", code: e.code ?? "REPLAY_DETECTED" } };
      }
    }
    const cls = classifyAbuseInput(body ?? "");
    if (cls.abuse && (cls.severity === "high" || cls.severity === "critical")) {
      if (metrics) metrics.increment("bridge.denials", { labels: { route: key, code: "ABUSE_BLOCKED" }, at: gnow });
      return { status: 400, body: { status: "error", code: "ABUSE_BLOCKED", signals: cls.signals } };
    }
    if (metrics) metrics.increment("bridge.requests", { labels: { route: key }, at: gnow });
    return null;
  }
  function bridgeRequest({ method = "GET", path, headers = {}, body, handshake } = {}) {
    const key = `${method} ${path}`;
    const fn = publicRoutes.get(key);
    if (!fn) return { status: 404, body: { status: "not_found" } };
    if (guard) {
      const denied = applyGuard(key, headers, body);
      if (denied) return denied;
    }
    try { return fn({ headers, body, handshake }); }
    catch (e) { return { status: e.code === "AUTHZ_DENIED" || e.code === "AUTH_REQUIRED" ? 401 : e.code === "UNSUPPORTED" || e.code === "UNSUPPORTED_VERSION" || e.code === "FEATURE_GATED" ? 400 : 500, body: { status: "error", code: e.code ?? "INTERNAL" } }; }
  }
  function directControlRequest() {
    // Simulates unreachable loopback/control port from public network.
    return { status: 0, error: "ECONNREFUSED", body: null };
  }
  return { bridgeRequest, directControlRequest, exposedRoutes: [...publicRoutes.keys()], pinned };
}

export function validateDeviceCapture(capture) {
  const fields = ["client_package", "client_version", "client_build", "channel", "server_version", "plugin_version", "api_schema_digest", "captured_from_real_device"];
  if (!capture || typeof capture !== "object") return { valid: false, blocked: true, reason: "OWNER_DEVICE_CAPTURE_MISSING" };
  if (capture.synthetic === true || capture.captured_from_real_device !== true) return { valid: false, blocked: true, reason: "SYNTHETIC_OR_UNCAPPED_CAPTURE" };
  const missing = fields.filter((k) => capture[k] === undefined || capture[k] === null || capture[k] === "");
  if (missing.length) return { valid: false, blocked: true, reason: "CAPTURE_FIELDS_MISSING", missing };
  return { valid: true, blocked: false, capture: { ...capture } };
}

export function validateParityMatrix(matrix = []) {
  const allowed = new Set(["supported", "unsupported", "unavailable"]);
  if (!Array.isArray(matrix)) throw v1Error("VALIDATION_ERROR", "matrix must be an array");
  for (const row of matrix) {
    if (!row.capability || !allowed.has(row.status)) throw v1Error("VALIDATION_ERROR", "invalid parity row");
    if (row.status === "supported" && !row.evidence_ref) throw v1Error("VALIDATION_ERROR", "supported parity requires evidence reference");
  }
  return { valid: true, rows: matrix.length };
}
