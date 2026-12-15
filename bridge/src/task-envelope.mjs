import { verify as verifySignature } from "node:crypto";

const MAX_TTL_MS = 15 * 60 * 1000;
const ALLOWED_ACTIONS = new Set(["diagnostic", "task.plan", "task.execute"]);
const REQUIRED_KEYS = ["id", "issuedAt", "expiresAt", "nonce", "action", "repository", "payload", "signature"];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (isRecord(value)) {
    return "{" + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ":" + canonicalize(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function canonicalTaskBytes(envelope) {
  const unsigned = Object.fromEntries(Object.entries(envelope).filter(([key]) => key !== "signature"));
  return Buffer.from(canonicalize(unsigned), "utf8");
}

export function validateTaskEnvelope(envelope, {
  publicKey,
  allowedRepositories = [],
  now = Date.now(),
  maxTtlMs = MAX_TTL_MS,
} = {}) {
  if (!isRecord(envelope)) return { ok: false, reason: "invalid_envelope" };
  const keys = Object.keys(envelope);
  if (keys.length !== REQUIRED_KEYS.length || REQUIRED_KEYS.some((key) => !keys.includes(key))) {
    return { ok: false, reason: "invalid_envelope_fields" };
  }
  if (typeof envelope.id !== "string" || !/^[A-Za-z0-9_-]{12,80}$/.test(envelope.id)) {
    return { ok: false, reason: "invalid_task_id" };
  }
  if (typeof envelope.nonce !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(envelope.nonce)) {
    return { ok: false, reason: "invalid_nonce" };
  }
  if (!Number.isSafeInteger(envelope.issuedAt) || !Number.isSafeInteger(envelope.expiresAt)) {
    return { ok: false, reason: "invalid_timestamps" };
  }
  if (envelope.issuedAt > now + 60_000 || envelope.expiresAt <= now) {
    return { ok: false, reason: "expired_or_future_task" };
  }
  if (envelope.expiresAt <= envelope.issuedAt || envelope.expiresAt - envelope.issuedAt > maxTtlMs) {
    return { ok: false, reason: "invalid_task_lifetime" };
  }
  if (!ALLOWED_ACTIONS.has(envelope.action)) return { ok: false, reason: "unsupported_action" };
  if (typeof envelope.repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(envelope.repository)) {
    return { ok: false, reason: "invalid_repository" };
  }
  if (!allowedRepositories.includes(envelope.repository)) {
    return { ok: false, reason: "repository_not_allowlisted" };
  }
  if (!isRecord(envelope.payload)) return { ok: false, reason: "invalid_payload" };
  if (typeof envelope.signature !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.signature)) {
    return { ok: false, reason: "invalid_signature_format" };
  }
  if (!publicKey) return { ok: false, reason: "signing_key_not_configured" };

  try {
    const signature = Buffer.from(envelope.signature, "base64");
    if (signature.length !== 64) return { ok: false, reason: "invalid_signature_format" };
    if (!verifySignature(null, canonicalTaskBytes(envelope), publicKey, signature)) {
      return { ok: false, reason: "signature_invalid" };
    }
  } catch {
    return { ok: false, reason: "signature_verification_failed" };
  }

  return {
    ok: true,
    task: {
      id: envelope.id,
      action: envelope.action,
      repository: envelope.repository,
      issuedAt: envelope.issuedAt,
      expiresAt: envelope.expiresAt,
      payload: envelope.payload,
    },
  };
}

export function authorizeTaskAction(action, policy = {}) {
  const enabled = {
    diagnostic: policy.allowDiagnostics === true,
    "task.plan": policy.allowPlanning === true,
    "task.execute": policy.allowExecution === true,
  };
  if (!ALLOWED_ACTIONS.has(action)) return { allowed: false, reason: "unsupported_action" };
  if (!enabled[action]) return { allowed: false, reason: "action_disabled_by_policy" };
  return { allowed: true };
}
