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
 * request:  { operation, repoOwner, repoName, branch, baseCommit, environment }
 * scope:    { repoOwner, repoName, branch, baseCommit, environment } from approval
 * The approval binds actor/action/target/repo/branch/base SHA/env/risk/expiry
 * and is consumed once (consumed flag set by caller after successful mint).
 */
export function validateTokenRequest({ approval, scope, request, now, consumed = false }) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!approval) return deny("no-approval");
  if (approval.decision !== "approved") return deny("not-approved");
  if (consumed) return deny("approval-already-consumed");
  if (approval.expiresAt !== undefined && now > approval.expiresAt) return deny("approval-expired");
  if (request.operation !== approval.operation) return deny("operation-mismatch");
  for (const f of ["repoOwner", "repoName", "branch", "baseCommit", "environment"]) {
    if (scope?.[f] !== undefined && request[f] !== scope[f]) return deny(`scope-mismatch:${f}`);
  }
  if (SENSITIVE_OPERATIONS.has(request.operation) && !approval.decidedBy) return deny("sensitive-op-requires-named-approver");
  return { allowed: true, reason: "ok" };
}

/**
 * Issue an opaque local broker token reference (NOT a GitHub credential).
 * Returns metadata safe to log; the secret itself is caller-held and must
 * never enter logs/audit detail.
 */
export function issueBrokerTokenRef({ taskId, operation, repoOwner, repoName, branch, baseCommit, now, ttlMs = DEFAULT_TOKEN_TTL_MS }) {
  return {
    tokenRef: "brk_" + randomBytes(12).toString("hex"),
    taskId, operation, repoOwner, repoName, branch, baseCommit,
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
