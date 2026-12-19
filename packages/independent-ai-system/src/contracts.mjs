// Target v1 canonical contracts: enums, envelopes, errors, data classes,
// schema validation, idempotency and secret/canary redaction.
import { randomUUID } from "node:crypto";
import { canonical, sha256 } from "./db.mjs";

export const V1_DATA_CLASSES = ["D0_PUBLIC", "D1_INTERNAL", "D2_PERSONAL", "D3_CONFIDENTIAL", "D4_SECRET"];
export const V1_CLASS_RANK = Object.fromEntries(V1_DATA_CLASSES.map((c, i) => [c, i]));
export const EXECUTION_STATUSES = ["queued", "planning", "awaiting_approval", "ready", "running", "paused", "verifying", "completed", "partial", "failed", "blocked", "cancelled", "expired", "unknown_outcome"];
export const PROVIDER_STATUSES = ["candidate", "qualifying", "eligible", "degraded", "quota_exhausted", "suspended", "disqualified", "retired"];
export const APPROVAL_STATES = ["requested", "pending", "approved", "denied", "expired", "revoked", "consumed"];
export const TOOL_STATES = ["proposed", "policy_checked", "awaiting_approval", "authorized", "executing", "succeeded", "failed", "cancelled", "quarantined"];
export const MEMORY_STATES = ["proposed", "filtered", "quarantined", "accepted", "indexed", "stale", "corrected", "deleted", "backup_expiring", "purged"];
export const MEMORY_TYPES = ["preference", "episodic", "semantic", "procedural", "project", "task", "research", "derived"];
export const ERROR_CATEGORIES = ["AUTH", "AUTHZ", "VALIDATION", "POLICY", "APPROVAL", "COST", "QUOTA", "PROVIDER", "RATE_LIMIT", "CONFLICT", "NOT_FOUND", "DEPENDENCY", "TIMEOUT", "CANCELLED", "STORAGE", "MIGRATION", "INTEGRITY", "UNSUPPORTED", "DEGRADED", "INTERNAL"];

const CATEGORY_BY_CODE = {
  AUTH_REQUIRED: "AUTH", AUTH_DENIED: "AUTH", UNSUPPORTED_VERSION: "UNSUPPORTED", UNSUPPORTED_PROTOCOL: "UNSUPPORTED",
  AUTHZ_DENIED: "AUTHZ", RBAC_DENIED: "AUTHZ", CROSS_SCOPE_DENIED: "AUTHZ",
  VALIDATION_ERROR: "VALIDATION", PLAN_INVALID: "VALIDATION", APPROVAL_REQUIRED: "APPROVAL", APPROVAL_DENIED: "APPROVAL",
  APPROVAL_EXPIRED: "APPROVAL", APPROVAL_INVALID: "APPROVAL", SELF_APPROVAL_BLOCKED: "APPROVAL", SELF_VERIFICATION_BLOCKED: "APPROVAL",
  PAID_PROVIDER_REJECTED: "COST", BILLING_PROHIBITED: "COST", COST_VIOLATION: "COST", BUDGET_EXCEEDED: "COST",
  QUOTA_EXHAUSTED: "QUOTA", QUOTA_EXCEEDED: "QUOTA", RATE_LIMITED: "RATE_LIMIT", LOCKED_OUT: "RATE_LIMIT",
  CONFLICT: "CONFLICT", IDEMPOTENCY_CONFLICT: "CONFLICT", ALREADY_EXISTS: "CONFLICT", NOT_FOUND: "NOT_FOUND",
  PROVIDER_UNAVAILABLE: "PROVIDER", PROVIDER_PROTOCOL_ERROR: "PROVIDER", NO_FREE_PROVIDER_AVAILABLE: "DEGRADED",
  TIMEOUT: "TIMEOUT", CANCELLED: "CANCELLED", STORAGE_FULL: "STORAGE", MIGRATION_FAILED: "MIGRATION", MIGRATION_CHECKSUM_MISMATCH: "MIGRATION",
  INTEGRITY_FAILED: "INTEGRITY", CHECKPOINT_CORRUPT: "INTEGRITY", AUDIT_INTEGRITY_FAILED: "INTEGRITY",
  UNSUPPORTED: "UNSUPPORTED", DEGRADED: "DEGRADED", INTERNAL: "INTERNAL",
  SECRET_REJECTED: "POLICY", DATA_CLASS_BLOCKED: "POLICY", POLICY_DENIED: "POLICY", UNKNOWN_DATA_CLASS: "POLICY",
  DELETION_BLOCKED: "POLICY", SECURITY_VETOED: "POLICY", EMERGENCY_STOP_ACTIVE: "POLICY",
  PROVENANCE_REQUIRED: "VALIDATION", RETENTION_POLICY_REQUIRED: "VALIDATION", NO_EVIDENCE: "VALIDATION",
  MIME_SPOOF: "VALIDATION", OVERSIZE: "VALIDATION", LICENSE_UNKNOWN: "POLICY", FEATURE_GATED: "UNSUPPORTED",
  FEATURE_DISABLED: "UNSUPPORTED", INJECTION_DETECTED: "POLICY", TOOL_DENIED: "AUTHZ", WORKER_REVOKED: "AUTHZ",
  DELETION_LEDGER_UNAVAILABLE: "INTEGRITY", INVALID_TRANSITION: "CONFLICT", LEASE_LOST: "CONFLICT",
  STALE_EVIDENCE: "VALIDATION", EVIDENCE_REQUIRED: "VALIDATION", VERIFICATION_REQUIRED: "APPROVAL",
};

export class CanonicalError extends Error {
  constructor(code, message = code, { category, retryable = false, stateEffect, degradedMode, correlationId } = {}) {
    super(String(message).slice(0, 500));
    this.name = "CanonicalError";
    this.code = code;
    this.category = category ?? CATEGORY_BY_CODE[code] ?? "INTERNAL";
    this.retryable = Boolean(retryable);
    this.stateEffect = stateEffect ?? null;
    this.degradedMode = degradedMode ?? null;
    this.correlationId = correlationId ?? `corr-${randomUUID()}`;
    this.safeMessage = redactSafe(this.message);
  }
}
export function v1Error(code, message, opts = {}) { return new CanonicalError(code, message, opts); }
export function errorEnvelope(e, correlationId = e?.correlationId) {
  const ce = e instanceof CanonicalError ? e : new CanonicalError(e?.code ?? "INTERNAL", redactSafe(e?.message ?? "internal error"), { category: e?.category, retryable: e?.retryable });
  return {
    code: ce.code, category: ce.category, message_safe: redactSafe(ce.safeMessage || ce.message), retryable: ce.retryable,
    details_ref: ce.stateEffect ? `state-effect:${ce.stateEffect}` : undefined,
    correlation_id: correlationId ?? ce.correlationId,
  };
}

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/,
  /\b[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
];
export const SYNTHETIC_CANARY_RE = /\b(?:IOAIS[_-]?)?CANARY[_-][A-Za-z0-9_-]{4,}\b/g;

export function scanSecretsV1(text = "") {
  const s = typeof text === "string" ? text : JSON.stringify(text ?? "");
  const hits = [];
  for (const p of SECRET_PATTERNS) if (p.test(s)) hits.push(`pattern:${p.source.slice(0, 32)}`);
  const c = s.match(SYNTHETIC_CANARY_RE);
  if (c) hits.push(...c.map((x) => `canary:${x.slice(0, 12)}`));
  // inspect base64 and URL-encoded fragments (bounded)
  const b64 = s.match(/[A-Za-z0-9+/]{20,}={0,2}/g) ?? [];
  for (const frag of b64.slice(0, 20)) {
    try {
      const dec = Buffer.from(frag, "base64").toString("utf8");
      if (dec && dec !== s && (SECRET_PATTERNS.some((p) => p.test(dec)) || dec.match(SYNTHETIC_CANARY_RE))) hits.push("encoded-secret");
    } catch {}
  }
  try {
    const dec = decodeURIComponent(s);
    if (dec !== s && (SECRET_PATTERNS.some((p) => p.test(dec)) || dec.match(SYNTHETIC_CANARY_RE))) hits.push("url-encoded-secret");
  } catch {}
  return hits;
}
export function assertNoSecretsV1(value, message = "secret-shaped content rejected") {
  const hits = scanSecretsV1(value);
  if (hits.length) throw v1Error("SECRET_REJECTED", message, { stateEffect: "rejected" });
  return true;
}
export function redactSafe(text = "", { maxLen = 1000 } = {}) {
  let s = String(text ?? "").replace(/\r?\n\s+at\s+.*$/gm, "").replace(/\n?Error:.*\n\s+at .*/g, "");
  s = s.replace(SYNTHETIC_CANARY_RE, "[REDACTED_CANARY]");
  for (const p of SECRET_PATTERNS) s = s.replace(new RegExp(p.source, p.flags.includes("g") ? p.flags : p.flags + "g"), "[REDACTED_SECRET]");
  return s.slice(0, maxLen);
}

export function isValidDataClass(c) { return V1_DATA_CLASSES.includes(c); }
export function normalizeDataClass(value, { legacy = false } = {}) {
  if (legacy) {
    const map = { PUBLIC: "D0_PUBLIC", INTERNAL: "D1_INTERNAL", CONFIDENTIAL: "D3_CONFIDENTIAL", SENSITIVE: "D3_CONFIDENTIAL", SECRET: "D4_SECRET" };
    if (value in map) return map[value];
  }
  return isValidDataClass(value) ? value : null;
}
export function requireDataClass(value, { allowD4 = true } = {}) {
  if (!isValidDataClass(value)) throw v1Error("UNKNOWN_DATA_CLASS", `unknown data class ${value}`);
  if (!allowD4 && value === "D4_SECRET") throw v1Error("DATA_CLASS_BLOCKED", "D4_SECRET may not be stored or egressed");
  return value;
}
export function maxDataClass(classes = []) {
  let max = null;
  for (const c of classes) {
    if (!isValidDataClass(c)) return "D4_SECRET"; // unknown is maximally restricted for propagation, but egress separately denies unknown
    if (!max || V1_CLASS_RANK[c] > V1_CLASS_RANK[max]) max = c;
  }
  return max;
}
export function deriveClassification(sourceClasses = [], declared = null) {
  if (declared !== null && !isValidDataClass(declared)) throw v1Error("UNKNOWN_DATA_CLASS", `unknown data class ${declared}`);
  if (sourceClasses.some((c) => !isValidDataClass(c))) throw v1Error("UNKNOWN_DATA_CLASS", "unknown source classification");
  const derived = maxDataClass(sourceClasses);
  if (!derived) return declared;
  if (!declared) return derived;
  return V1_CLASS_RANK[declared] > V1_CLASS_RANK[derived] ? declared : derived;
}

export function txV1(db, fn) {
  // Supports nesting via savepoint-like guard: if already in tx, run directly.
  let inTx = false;
  try { inTx = db.isTransaction === true; } catch {}
  if (inTx) return fn();
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
}

export function newId(prefix) { return `${prefix}-${randomUUID()}`; }
export function sha256Json(v) { return sha256(canonical(v)); }
export function safeJson(v, fallback = null) { try { return JSON.parse(v); } catch { return fallback; } }

export function validateEnvelope(kind, env) {
  if (!env || typeof env !== "object" || Array.isArray(env)) throw v1Error("VALIDATION_ERROR", `${kind} envelope must be an object`);
  if (kind === "request") {
    for (const k of ["request_id", "owner_scope", "client_version", "contract_version", "payload"])
      if (!(k in env)) throw v1Error("VALIDATION_ERROR", `request envelope missing ${k}`);
    if ("role" in env || "actorId" in env || "isOwner" in env) throw v1Error("VALIDATION_ERROR", "privileged claim fields are rejected at envelope boundary");
    if (scanSecretsV1(JSON.stringify(env)).length) throw v1Error("SECRET_REJECTED", "envelope contains secret-shaped content");
    return true;
  }
  if (kind === "response") {
    for (const k of ["request_id", "status", "version", "correlation_id"])
      if (!(k in env)) throw v1Error("VALIDATION_ERROR", `response envelope missing ${k}`);
    if (!["ok", "accepted", "pending_approval", "degraded", "blocked", "error"].includes(env.status))
      throw v1Error("VALIDATION_ERROR", `invalid response status ${env.status}`);
    if (env.status === "error" && !env.error) throw v1Error("VALIDATION_ERROR", "error response requires error envelope");
    if (env.error && (env.error.stack || /at\s+\w+\s+\(/.test(env.error.message_safe ?? "")))
      throw v1Error("VALIDATION_ERROR", "error envelope must not contain stack traces");
    return true;
  }
  throw v1Error("VALIDATION_ERROR", `unknown envelope kind ${kind}`);
}
export function requestEnvelope({ requestId = newId("req"), idempotencyKey = null, ownerScope = "owner", clientVersion, contractVersion = "v1", payload = {} }) {
  return { request_id: requestId, ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}), owner_scope: ownerScope, client_version: clientVersion, contract_version: contractVersion, payload };
}
export function responseEnvelope({ requestId, status = "ok", data, error, version = 1, correlationId = newId("corr") }) {
  return { request_id: requestId, status, ...(data !== undefined ? { data } : {}), ...(error ? { error: errorEnvelope(error, correlationId) } : {}), version, correlation_id: correlationId };
}

// Minimal JSON-schema subset validator used by tools/forms/structured outputs.
export function validateJsonSchema(schema, value, path = "$") {
  const errors = [];
  function check(s, v, p) {
    if (!s || typeof s !== "object") return;
    if (s.type) {
      const t = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
      const ok = s.type === "integer" ? Number.isInteger(v) : s.type === t;
      if (!ok) { errors.push(`${p}: expected ${s.type}`); return; }
    }
    if ("const" in s && v !== s.const) errors.push(`${p}: expected const ${s.const}`);
    if (s.enum && !s.enum.includes(v)) errors.push(`${p}: not in enum`);
    if (typeof v === "number") {
      if (s.minimum !== undefined && v < s.minimum) errors.push(`${p}: below minimum`);
      if (s.maximum !== undefined && v > s.maximum) errors.push(`${p}: above maximum`);
    }
    if (typeof v === "string") {
      if (s.maxLength !== undefined && v.length > s.maxLength) errors.push(`${p}: exceeds maxLength`);
      if (s.pattern && !new RegExp(s.pattern).test(v)) errors.push(`${p}: pattern mismatch`);
    }
    if (Array.isArray(v)) {
      if (s.maxItems !== undefined && v.length > s.maxItems) errors.push(`${p}: too many items`);
      if (s.items) v.forEach((it, i) => check(s.items, it, `${p}[${i}]`));
    }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const req of s.required ?? []) if (!(req in v)) errors.push(`${p}: missing ${req}`);
      if (s.additionalProperties === false) {
        for (const k of Object.keys(v)) if (!(s.properties && k in s.properties)) errors.push(`${p}: additional property ${k}`);
      }
      for (const [k, sub] of Object.entries(s.properties ?? {})) if (k in v) check(sub, v[k], `${p}.${k}`);
    }
  }
  check(schema, value, path);
  return { valid: errors.length === 0, errors };
}

// Scoped idempotency: duplicate same key+payload returns stored result; different payload conflicts.
export function withIdempotencyV1(db, { principal = "owner", endpoint, key, payload, now = Date.now() }, fn) {
  if (!endpoint) throw v1Error("VALIDATION_ERROR", "endpoint required");
  if (!key) return { result: fn(), replayed: false, idempotencyKey: null };
  const hash = sha256Json(payload);
  return txV1(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_idempotency WHERE scope_principal=? AND endpoint=? AND idem_key=?").get(principal, endpoint, key);
    if (row) {
      if (row.payload_hash !== hash) throw v1Error("IDEMPOTENCY_CONFLICT", "idempotency key reused with different payload");
      return { result: JSON.parse(row.result_json), replayed: true, idempotencyKey: key };
    }
    const result = fn();
    let resultJson;
    try { resultJson = JSON.stringify(result); } catch { throw v1Error("VALIDATION_ERROR", "idempotent result must be JSON-serializable"); }
    db.prepare("INSERT INTO ioais_v1_idempotency(scope_principal,endpoint,idem_key,payload_hash,result_json,created_at) VALUES (?,?,?,?,?,?)")
      .run(principal, endpoint, key, hash, resultJson, now);
    return { result, replayed: false, idempotencyKey: key };
  });
}
export function stableStringify(v) { return canonical(v); }
