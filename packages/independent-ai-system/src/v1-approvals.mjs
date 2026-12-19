// Target v1 exact-action approvals, one-time consumption, forms, authorizations.
import { v1Error, validateJsonSchema, redactSafe } from "./contracts.mjs";
import { randomBytes } from "node:crypto";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export function normalizeArguments(args = {}) { return hashJson(args ?? {}); }

function isOwnerPrincipal(db, principalId) {
  const p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
  return p && p.principal_kind === "owner" && p.status === "active";
}

export function createApproval(db, { approvalId = newId("appr"), taskId = null, action, toolId = null, toolVersion = null, target, arguments: args = {}, readablePreview = null, dataClass = "D1_INTERNAL", egressDestination = null, environment = "local", risk = "A3", sideEffects = "reversible", rollbackPlan = null, requestedBy, policyVersion = "v1", ttlMs = 300_000, scope = {}, idempotencyKey = null, now = Date.now() } = {}) {
  if (!action || !target || !requestedBy) throw v1Error("VALIDATION_ERROR", "action, target, requestedBy required");
  const argsHash = normalizeArguments(args);
  const preview = redactSafe(typeof readablePreview === "string" ? readablePreview : JSON.stringify(args), { maxLen: 500 });
  const nonce = `nonce_${randomBytes(16).toString("base64url")}`;
  return tx(db, () => {
    const id = approvalId;
    db.prepare(`INSERT INTO ioais_v1_approvals(id,task_id,action,tool_id,tool_version,target,normalized_arguments_hash,readable_preview,data_class,egress_destination,environment,risk,side_effects,rollback_plan,requested_by,policy_version,requested_at,expires_at,nonce,state,idempotency_key,scope_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, taskId, action, toolId, toolVersion, target, argsHash, preview, dataClass, egressDestination, environment, risk, sideEffects, rollbackPlan, requestedBy, policyVersion, now, now + ttlMs, nonce, "requested", idempotencyKey, JSON.stringify(scope ?? {}));
    appendAuditV1(db, { actor: requestedBy, role: "requester", action: "approval.request", targetRef: id, decision: "requested", detail: { taskId, action, toolId, toolVersion, target, argsHash, dataClass, egressDestination }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(id);
  });
}

export function decideApproval(db, { approvalId, approverPrincipal, decision = "approved", now = Date.now(), reason = "" } = {}) {
  if (!["approved", "denied", "revoked"].includes(decision)) throw v1Error("VALIDATION_ERROR", "invalid approval decision");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(approvalId);
    if (!row) throw v1Error("NOT_FOUND", "approval not found");
    if (row.state === "consumed") throw v1Error("APPROVAL_INVALID", "approval already consumed");
    if (row.revoked_at_unused) throw v1Error("APPROVAL_INVALID", "invalid state");
    if (row.state === "expired" || now >= row.expires_at) {
      if (["requested", "pending", "approved"].includes(row.state)) db.prepare("UPDATE ioais_v1_approvals SET state='expired' WHERE id=?").run(approvalId);
      appendAuditV1(db, { actor: approverPrincipal, role: "approver", action: "approval.decide", targetRef: approvalId, decision: "denied", detail: { reason: "expired" }, ts: now });
      throw v1Error("APPROVAL_EXPIRED", "approval expired");
    }
    if (!isOwnerPrincipal(db, approverPrincipal)) {
      appendAuditV1(db, { actor: approverPrincipal ?? "unknown", role: "approver", action: "approval.decide", targetRef: approvalId, decision: "denied", detail: { reason: "not_owner" }, ts: now });
      throw v1Error("SELF_APPROVAL_BLOCKED", "only owner may approve gated actions");
    }
    if (row.requested_by === approverPrincipal) {
      appendAuditV1(db, { actor: approverPrincipal, role: "owner", action: "approval.decide", targetRef: approvalId, decision: "denied", detail: { reason: "self_approval" }, ts: now });
      throw v1Error("SELF_APPROVAL_BLOCKED", "requester cannot approve own request");
    }
    if (row.state !== "requested" && row.state !== "pending" && !(decision === "revoked" && row.state === "approved")) throw v1Error("APPROVAL_INVALID", `approval state ${row.state} cannot transition to ${decision}`);
    const newState = decision === "revoked" ? "revoked" : decision;
    const upd = db.prepare("UPDATE ioais_v1_approvals SET state=?, approver_principal=?, decided_at=? WHERE id=? AND state=?").run(newState, approverPrincipal, now, approvalId, row.state);
    if (Number(upd.changes) !== 1) throw v1Error("CONFLICT", "approval changed concurrently");
    appendAuditV1(db, { actor: approverPrincipal, role: "owner", action: "approval.decide", targetRef: approvalId, decision: newState, detail: { reason: reason ? redactSafe(reason, { maxLen: 120 }) : null }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(approvalId);
  });
}

export function revokeApproval(db, { approvalId, actor, now = Date.now(), reason = "revoked" } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(approvalId);
    if (!row) throw v1Error("NOT_FOUND", "approval not found");
    db.prepare("UPDATE ioais_v1_approvals SET state='revoked', decided_at=COALESCE(decided_at, ?) WHERE id=?").run(now, approvalId);
    appendAuditV1(db, { actor: actor ?? "principal-owner", role: "owner", action: "approval.revoke", targetRef: approvalId, decision: "revoked", detail: { reason }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(approvalId);
  });
}

export function validateApproval(db, { approvalId, taskId, action, toolId, toolVersion, target, arguments: args, argumentHash, dataClass, egressDestination, environment, policyVersion, scope, nonce, now = Date.now(), consume = false } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(approvalId);
  if (!row) throw v1Error("APPROVAL_INVALID", "approval not found");
  if (row.state === "expired" || (row.state !== "consumed" && now >= row.expires_at)) {
    if (["requested", "pending", "approved"].includes(row.state)) db.prepare("UPDATE ioais_v1_approvals SET state='expired' WHERE id=?").run(approvalId);
    throw v1Error("APPROVAL_EXPIRED", "approval expired");
  }
  if (row.state !== "approved" && !(consume && row.state === "approved")) throw v1Error(row.state === "consumed" ? "APPROVAL_INVALID" : "APPROVAL_INVALID", `approval state ${row.state}`);
  if (!row.approver_principal || row.approver_principal === row.requested_by) throw v1Error("SELF_APPROVAL_BLOCKED", "invalid approver binding");
  if (nonce && nonce !== row.nonce) throw v1Error("APPROVAL_INVALID", "nonce mismatch");
  if (taskId !== undefined && row.task_id !== taskId) throw v1Error("APPROVAL_INVALID", "approval task mismatch");
  if (action !== undefined && row.action !== action) throw v1Error("APPROVAL_INVALID", "approval action mismatch");
  if (toolId !== undefined && row.tool_id !== toolId) throw v1Error("APPROVAL_INVALID", "approval tool mismatch");
  if (toolVersion !== undefined && row.tool_version !== toolVersion) throw v1Error("APPROVAL_INVALID", "approval tool version mismatch");
  if (target !== undefined && row.target !== target) throw v1Error("APPROVAL_INVALID", "approval target mismatch");
  const requestedHash = argumentHash ?? (args !== undefined ? normalizeArguments(args) : undefined);
  if (requestedHash !== undefined && row.normalized_arguments_hash !== requestedHash) throw v1Error("APPROVAL_INVALID", "approval arguments mismatch");
  if (dataClass !== undefined && row.data_class !== dataClass) throw v1Error("APPROVAL_INVALID", "approval data class mismatch");
  if (egressDestination !== undefined && row.egress_destination !== egressDestination) throw v1Error("APPROVAL_INVALID", "approval egress destination mismatch");
  if (environment !== undefined && row.environment !== environment) throw v1Error("APPROVAL_INVALID", "approval environment mismatch");
  if (policyVersion !== undefined && row.policy_version !== policyVersion) throw v1Error("APPROVAL_INVALID", "approval policy version mismatch");
  if (scope !== undefined) {
    const approvedScope = JSON.parse(row.scope_json || "{}");
    for (const [k, v] of Object.entries(scope ?? {})) if (approvedScope[k] !== v) throw v1Error("APPROVAL_INVALID", `approval scope mismatch: ${k}`);
  }
  return row;
}

export function consumeApproval(db, { approvalId, ...binding } = {}) {
  const now = binding.now ?? Date.now();
  return tx(db, () => {
    const row = validateApproval(db, { approvalId, ...binding, now, consume: true });
    if (row.state !== "approved") throw v1Error("APPROVAL_INVALID", "approval already consumed or revoked");
    const upd = db.prepare("UPDATE ioais_v1_approvals SET state='consumed', consumed_at=? WHERE id=? AND state='approved' AND consumed_at IS NULL").run(now, approvalId);
    if (Number(upd.changes) !== 1) throw v1Error("APPROVAL_INVALID", "approval consumption raced or already consumed");
    appendAuditV1(db, { actor: binding.actor ?? "system", role: binding.actorRole ?? "system", action: "approval.consume", targetRef: approvalId, decision: "allowed", detail: { action: row.action, taskId: row.task_id }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(approvalId);
  });
}

export function createAuthorization(db, { action, targetEnvironment, targetResource, scope = "once", artifactDigest = null, ownerConfirmation, ttlMs = 300_000, policyVersion = "v1", ownerPrincipal = "principal-owner", now = Date.now() } = {}) {
  const expected = `CONFIRM ${action} ${targetEnvironment} ${targetResource}`;
  if (ownerConfirmation !== expected) throw v1Error("APPROVAL_INVALID", "explicit exact owner confirmation required");
  if (!isOwnerPrincipal(db, ownerPrincipal)) throw v1Error("AUTHZ_DENIED", "owner principal required");
  return tx(db, () => {
    const id = newId("authz");
    const nonce = `nonce_${randomBytes(16).toString("base64url")}`;
    db.prepare(`INSERT INTO ioais_v1_authorizations(id,action,target_environment,target_resource,scope,artifact_digest,expires_at,owner_confirmation,policy_version,nonce,state,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, action, targetEnvironment, targetResource, scope, artifactDigest, now + ttlMs, expected, policyVersion, nonce, "approved", now);
    appendAuditV1(db, { actor: ownerPrincipal, role: "owner", action: "authorization.create", targetRef: id, decision: "approved", detail: { action, targetEnvironment, targetResource, scope, artifactDigest }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_authorizations WHERE id=?").get(id);
  });
}

export function useAuthorization(db, { authorizationId, action, targetEnvironment, targetResource, artifactDigest = null, scope = "once", now = Date.now() } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_authorizations WHERE id=?").get(authorizationId);
    if (!row) throw v1Error("APPROVAL_INVALID", "authorization not found");
    if (row.state !== "approved") throw v1Error("APPROVAL_INVALID", `authorization state ${row.state}`);
    if (row.expires_at <= now) { db.prepare("UPDATE ioais_v1_authorizations SET state='expired' WHERE id=?").run(authorizationId); throw v1Error("APPROVAL_EXPIRED", "authorization expired"); }
    if (row.action !== action || row.target_environment !== targetEnvironment || row.target_resource !== targetResource) throw v1Error("APPROVAL_INVALID", "authorization exact action/environment/resource mismatch");
    if (row.artifact_digest !== null && row.artifact_digest !== artifactDigest) throw v1Error("APPROVAL_INVALID", "authorization artifact digest mismatch");
    if (row.scope === "once" && scope !== "once") throw v1Error("APPROVAL_INVALID", "authorization scope mismatch");
    if (row.scope === "once") {
      const upd = db.prepare("UPDATE ioais_v1_authorizations SET state='consumed', used_at=? WHERE id=? AND state='approved'").run(now, authorizationId);
      if (Number(upd.changes) !== 1) throw v1Error("APPROVAL_INVALID", "authorization consumed concurrently");
    } else {
      db.prepare("UPDATE ioais_v1_authorizations SET used_at=? WHERE id=?").run(now, authorizationId);
    }
    appendAuditV1(db, { actor: "principal-owner", role: "owner", action: "authorization.use", targetRef: authorizationId, decision: "allowed", detail: { action, targetEnvironment, targetResource }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_authorizations WHERE id=?").get(authorizationId);
  });
}

export function revokeAuthorization(db, { authorizationId, now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_authorizations WHERE id=?").get(authorizationId);
    if (!row) throw v1Error("NOT_FOUND", "authorization not found");
    if (row.state === "approved") db.prepare("UPDATE ioais_v1_authorizations SET state='revoked', used_at=? WHERE id=?").run(now, authorizationId);
    appendAuditV1(db, { actor, role: "owner", action: "authorization.revoke", targetRef: authorizationId, decision: "revoked", ts: now });
    return db.prepare("SELECT * FROM ioais_v1_authorizations WHERE id=?").get(authorizationId);
  });
}

export function createForm(db, { taskId, schema, questions = [], expiresAt, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!taskId || !schema || !Array.isArray(questions)) throw v1Error("VALIDATION_ERROR", "taskId, schema, questions required");
  return tx(db, () => {
    const id = newId("form");
    db.prepare("INSERT INTO ioais_v1_forms(id,task_id,schema_json,questions_json,state,expires_at) VALUES (?,?,?,?,?,?)").run(id, taskId, JSON.stringify(schema), JSON.stringify(questions), "open", expiresAt);
    appendAuditV1(db, { actor, role: "owner", action: "form.create", targetRef: id, detail: { taskId }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_forms WHERE id=?").get(id);
  });
}

export function answerForm(db, { formId, responderPrincipal, response, now = Date.now() } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_forms WHERE id=?").get(formId);
    if (!row) throw v1Error("NOT_FOUND", "form not found");
    if (!isOwnerPrincipal(db, responderPrincipal)) throw v1Error("AUTHZ_DENIED", "responder not authorized");
    if (row.state === "answered") {
      if (hashJson(JSON.parse(row.response_json)) === hashJson(response)) return { ...row, duplicate: true };
      throw v1Error("CONFLICT", "form already answered differently");
    }
    if (row.state === "cancelled") throw v1Error("CONFLICT", "form cancelled");
    if (row.state === "expired" || now >= row.expires_at) {
      db.prepare("UPDATE ioais_v1_forms SET state='expired' WHERE id=?").run(formId);
      throw v1Error("APPROVAL_EXPIRED", "form expired");
    }
    const schema = JSON.parse(row.schema_json);
    const validation = validateJsonSchema(schema, response);
    if (!validation.valid) throw v1Error("VALIDATION_ERROR", `form schema invalid: ${validation.errors.slice(0, 3).join("; ")}`);
    const upd = db.prepare("UPDATE ioais_v1_forms SET state='answered', response_json=?, responder_principal=?, answered_at=? WHERE id=? AND state='open'").run(JSON.stringify(response), responderPrincipal, now, formId);
    if (Number(upd.changes) !== 1) throw v1Error("CONFLICT", "form state changed concurrently");
    appendAuditV1(db, { actor: responderPrincipal, role: "owner", action: "form.answer", targetRef: formId, decision: "answered", ts: now });
    return db.prepare("SELECT * FROM ioais_v1_forms WHERE id=?").get(formId);
  });
}

export function cancelForm(db, { formId, actor = "principal-owner", now = Date.now() } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_forms WHERE id=?").get(formId);
    if (!row) throw v1Error("NOT_FOUND", "form not found");
    if (row.state === "open" || row.state === "expired") db.prepare("UPDATE ioais_v1_forms SET state='cancelled' WHERE id=?").run(formId);
    appendAuditV1(db, { actor, role: "owner", action: "form.cancel", targetRef: formId, decision: "cancelled", ts: now });
    return db.prepare("SELECT * FROM ioais_v1_forms WHERE id=?").get(formId);
  });
}

export function getForm(db, { formId, now = Date.now() } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_forms WHERE id=?").get(formId);
  if (!row) throw v1Error("NOT_FOUND", "form not found");
  if (row.state === "open" && now >= row.expires_at) {
    db.prepare("UPDATE ioais_v1_forms SET state='expired' WHERE id=?").run(formId);
    return { ...row, state: "expired" };
  }
  return row;
}
