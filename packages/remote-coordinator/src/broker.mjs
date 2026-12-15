// Credential broker scope validation (WS-10). Pure policy logic: decides
// whether a token request is within an approved, unexpired, one-time scope.
// Real GitHub App token exchange happens in a G3 adapter against these rules;
// this module never mints a real third-party credential and never logs one.

import { randomBytes } from "node:crypto";
import { SENSITIVE_OPERATIONS } from "./ledger.mjs";

export const DEFAULT_TOKEN_TTL_MS = 15 * 60 * 1000; // short-lived by policy

/**
 * Validate a token request against an approval record.
 * approval: { operation, decision, decidedBy, decidedAt, expiresAt }
 * request:  { operation, repoOwner, repoName, repositoryId, branch, baseCommit, environment }
 * scope:    { repoOwner, repoName, repositoryId, branch, baseCommit, environment } from approval
 * The approval binds actor/action/target/repo-owner+name+numeric-ID/branch/base SHA/env/risk/expiry
 * and is consumed once (consumed flag set by caller after successful mint).
 */
/**
 * Map a persisted ledger approval record (snake_case columns + parsed scope)
 * to the camelCase shape validated here. Server-side source of truth — callers
 * must never supply approval/scope/consumption themselves (audit 6.2).
 */
export function approvalFromRecord(record) {
  if (!record) return { approval: null, scope: null, consumed: false };
  return {
    approval: {
      operation: record.operation,
      decision: record.decision,
      decidedBy: record.decided_by ?? record.decidedBy,
      decidedAt: record.decided_at ?? record.decidedAt,
      expiresAt: record.expires_at ?? record.expiresAt,
      requestedBy: record.requested_by ?? record.requestedBy,
    },
    scope: record.scope ?? null,
    consumed: record.consumed_at != null || record.consumedAt != null,
  };
}

const present = (v) => typeof v === "string" ? v.length > 0 : v != null;
// Exact repository binding uses GitHub's numeric repository ID: owner/name
// strings alone are renamable and therefore insufficient for token minting.
const validRepositoryId = (v) => Number.isInteger(v) && v > 0;

/**
 * Strict validation (audit 6.2): every bound field must be present and equal.
 * Missing/incomplete authorization is denied — never defaulted.
 */
export function validateTokenRequest({ approval, scope, request, now, consumed = false }) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!approval) return deny("no-approval");
  if (!request) return deny("no-request");
  if (!scope) return deny("no-scope");
  if (approval.decision !== "approved") return deny("not-approved");
  if (consumed) return deny("approval-already-consumed");
  for (const f of ["operation", "decidedBy"]) {
    if (!present(approval[f])) return deny(`approval-missing-field:${f}`);
  }
  // Separation of duties (prompt §7 B2): the requester may never approve
  // their own request. Ledger records always carry requested_by; synthetic
  // approvals without it are still bound by the ledger-level guard.
  if (present(approval.requestedBy) && approval.requestedBy === approval.decidedBy) return deny("self-approval");
  if (!Number.isFinite(approval.decidedAt)) return deny("approval-missing-field:decidedAt");
  if (!Number.isFinite(approval.expiresAt)) return deny("approval-missing-field:expiresAt");
  if (!Number.isFinite(now)) return deny("missing-now");
  if (now > approval.expiresAt) return deny("approval-expired");
  if (now < approval.decidedAt) return deny("approval-not-yet-valid");
  if (!present(request.operation)) return deny("request-missing-field:operation");
  if (request.operation !== approval.operation) return deny("operation-mismatch");
  for (const f of ["repoOwner", "repoName", "branch", "baseCommit", "environment"]) {
    if (!present(scope[f])) return deny(`scope-missing-field:${f}`);
    if (!present(request[f])) return deny(`request-missing-field:${f}`);
    if (request[f] !== scope[f]) return deny(`scope-mismatch:${f}`);
  }
  if (!validRepositoryId(scope.repositoryId)) return deny("scope-missing-field:repositoryId");
  if (!validRepositoryId(request.repositoryId)) return deny("request-missing-field:repositoryId");
  if (request.repositoryId !== scope.repositoryId) return deny("scope-mismatch:repositoryId");
  if (SENSITIVE_OPERATIONS.has(request.operation) && !approval.decidedBy) return deny("sensitive-op-requires-named-approver");
  return { allowed: true, reason: "ok" };
}

/**
 * Server-derived least-privilege GitHub permission policy by approved
 * operation. Caller-requested permissions are never trusted: they may only
 * narrow this policy. Operations with no mapping (including non-GitHub
 * sensitive operations such as deploy/secret_change) fail closed here.
 */
export const OPERATION_TOKEN_PERMISSIONS = Object.freeze({
  read: Object.freeze({ contents: "read" }),
  inspect: Object.freeze({ contents: "read" }),
  edit_file: Object.freeze({ contents: "read" }),
  push: Object.freeze({ contents: "write", pull_requests: "write" }),
  pr_create: Object.freeze({ contents: "read", pull_requests: "write" }),
  pr_update: Object.freeze({ contents: "read", pull_requests: "write" }),
  merge: Object.freeze({ contents: "write", pull_requests: "write" }),
  release: Object.freeze({ contents: "write" }),
});

const PERMISSION_LEVELS = Object.freeze({ read: 1, write: 2 });

export function resolveTokenPermissions(operation, requested = {}) {
  const allowed = OPERATION_TOKEN_PERMISSIONS[operation];
  if (!allowed) return { ok: false, reason: "no-permission-policy-for-operation" };
  if (!requested || typeof requested !== "object" || Array.isArray(requested)) {
    return { ok: false, reason: "invalid-permissions" };
  }
  for (const [name, level] of Object.entries(requested)) {
    if (!(name in allowed)) return { ok: false, reason: `permission-not-allowed:${name}` };
    if (!(level in PERMISSION_LEVELS)) return { ok: false, reason: `invalid-permission-level:${name}` };
    if (PERMISSION_LEVELS[level] > PERMISSION_LEVELS[allowed[name]]) {
      return { ok: false, reason: `permission-exceeds-policy:${name}` };
    }
  }
  return {
    ok: true,
    permissions: Object.keys(requested).length > 0 ? { ...requested } : { ...allowed },
  };
}

/**
 * Issue an opaque local broker token reference (NOT a GitHub credential).
 * Returns metadata safe to log; the secret itself is caller-held and must
 * never enter logs/audit detail.
 */
export function issueBrokerTokenRef({ taskId, operation, repoOwner, repoName, repositoryId, branch, baseCommit, now, ttlMs = DEFAULT_TOKEN_TTL_MS }) {
  return {
    tokenRef: "brk_" + randomBytes(12).toString("hex"),
    taskId, operation, repoOwner, repoName, repositoryId, branch, baseCommit,
    issuedAt: now, expiresAt: now + ttlMs,
    scope: "repo-scoped",
  };
}

/** Redact anything token-shaped before it reaches logs/reports. */
export function redactSecrets(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/(gh[pousr]_[A-Za-z0-9_]{10,})/g, "[REDACTED-GITHUB-TOKEN]")
    .replace(/(brk_[A-Za-z0-9]{8,})/g, "[REDACTED-BROKER-REF]")
    .replace(/(password\s*[:=]\s*)\S+/gi, "$1[REDACTED]");
}
