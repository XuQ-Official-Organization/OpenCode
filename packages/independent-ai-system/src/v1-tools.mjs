// Target v1 tool registry, broker, approvals/TOCTOU, sandbox boundaries, OSS evaluation.
import path from "node:path";
import { v1Error, validateJsonSchema, redactSafe, scanSecretsV1 } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";
import { authorize } from "./v1-auth.mjs";
import { createApproval, validateApproval, consumeApproval, normalizeArguments } from "./v1-approvals.mjs";
import { isWorkerToolAllowed } from "./v1-runtime.mjs";

const GATED_RISKS = new Set(["A3", "A4"]);
const VALID_RISKS = new Set(["A0", "A1", "A2", "A3", "A4"]);

export function registerTool(db, { toolId, version = "1.0.0", schema, owner, riskClass = "A2", permissions = [], handlerRef = null, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!toolId || !version || !schema || !owner) throw v1Error("VALIDATION_ERROR", "toolId, version, schema, owner required");
  if (!VALID_RISKS.has(riskClass)) throw v1Error("VALIDATION_ERROR", "invalid risk class");
  if (typeof schema !== "object" || schema.type !== "object") throw v1Error("VALIDATION_ERROR", "tool schema must be object schema");
  if (scanSecretsV1(JSON.stringify(schema)).length) throw v1Error("SECRET_REJECTED", "schema contains secret");
  return tx(db, () => {
    try {
      db.prepare("INSERT INTO ioais_v1_tools(tool_id,version,schema_json,owner,risk_class,permissions_json,handler_ref,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(toolId, version, JSON.stringify(schema), owner, riskClass, JSON.stringify(permissions), handlerRef, "active", now);
    } catch (e) {
      if (/UNIQUE|PRIMARY/.test(String(e.message))) throw v1Error("CONFLICT", "tool version already registered");
      throw e;
    }
    appendAuditV1(db, { actor, role: "owner", action: "tool.register", targetRef: `${toolId}@${version}`, detail: { riskClass, owner }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_tools WHERE tool_id=? AND version=?").get(toolId, version);
  });
}

export function getToolPinned(db, { toolId, version } = {}) {
  if (!toolId || !version) throw v1Error("VALIDATION_ERROR", "toolId and pinned version required");
  const row = db.prepare("SELECT * FROM ioais_v1_tools WHERE tool_id=? AND version=?").get(toolId, version);
  if (!row || row.status !== "active") throw v1Error("NOT_FOUND", "tool not registered at pinned version");
  return { ...row, schema: JSON.parse(row.schema_json), permissions: JSON.parse(row.permissions_json) };
}

export function setToolPolicy(db, { principalId, toolId, allowed = true, policyVersion = "v1", now = Date.now(), actor = "principal-owner" } = {}) {
  if (!principalId || !toolId) throw v1Error("VALIDATION_ERROR", "principalId and toolId required");
  return tx(db, () => {
    db.prepare("UPDATE ioais_v1_tool_policies SET revoked_at=? WHERE principal_id=? AND tool_id=? AND revoked_at IS NULL").run(now, principalId, toolId);
    const id = newId("tpol");
    db.prepare("INSERT INTO ioais_v1_tool_policies(id,principal_id,tool_id,allowed,policy_version,created_at) VALUES (?,?,?,?,?,?)").run(id, principalId, toolId, allowed ? 1 : 0, policyVersion, now);
    appendAuditV1(db, { actor, role: "owner", action: "tool.policy", targetRef: `${principalId}:${toolId}`, decision: allowed ? "allowed" : "denied", detail: { policyVersion }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_tool_policies WHERE id=?").get(id);
  });
}

export function revokeToolPolicy(db, { principalId, toolId, now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const info = db.prepare("UPDATE ioais_v1_tool_policies SET revoked_at=? WHERE principal_id=? AND tool_id=? AND revoked_at IS NULL").run(now, principalId, toolId);
    appendAuditV1(db, { actor, role: "owner", action: "tool.policy.revoke", targetRef: `${principalId}:${toolId}`, decision: "revoked", detail: { changes: Number(info.changes) }, ts: now });
    return { revoked: Number(info.changes) > 0 };
  });
}

export function checkToolPolicy(db, { principalId, toolId, now = Date.now() } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_tool_policies WHERE principal_id=? AND tool_id=? AND revoked_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1").get(principalId, toolId);
  if (!row) return { allowed: false, reason: "NO_POLICY_ROW", policy_version: null };
  if (Number(row.allowed) !== 1) return { allowed: false, reason: "POLICY_DENY", policy_version: row.policy_version };
  return { allowed: true, policy_id: row.id, policy_version: row.policy_version };
}

export function validateToolArguments(tool, args) {
  if (args === null || typeof args !== "object" || Array.isArray(args)) throw v1Error("VALIDATION_ERROR", "tool arguments must be object");
  const schema = tool.schema;
  if (schema && schema.type === "object") {
    const props = schema.properties ? Object.keys(schema.properties) : [];
    for (const k of Object.keys(args)) {
      if (props.length && !props.includes(k) && schema.additionalProperties === false) throw v1Error("VALIDATION_ERROR", `unknown argument ${k.slice(0, 40)}`);
    }
  }
  const v = validateJsonSchema(schema, args);
  if (!v.valid) throw v1Error("VALIDATION_ERROR", `invalid tool arguments: ${v.errors.slice(0, 3).join("; ")}`);
  if (scanSecretsV1(JSON.stringify(args)).length) throw v1Error("SECRET_REJECTED", "arguments contain secret-shaped content");
  return normalizeArguments(args);
}

export function proposeToolInvocation(db, { principalId, workerId = null, taskId = null, toolId, version, arguments: args = {}, target = "workspace", scope = {}, now = Date.now(), actor = principalId } = {}) {
  const tool = getToolPinned(db, { toolId, version });
  const argsHash = validateToolArguments(tool, args);
  try { authorize(db, { principalId, action: "tool.invoke", resourceScope: target, requiredCapability: "tool.invoke", now }); }
  catch (e) { appendAuditV1(db, { actor: actor ?? principalId, role: "tool", action: "tool.propose", targetRef: toolId, decision: "denied", detail: { reason: e.code }, ts: now }); throw e; }
  const pol = checkToolPolicy(db, { principalId, toolId, now });
  if (!pol.allowed) throw v1Error("AUTHZ_DENIED", `tool policy denied: ${pol.reason}`);
  if (workerId) {
    const scoped = isWorkerToolAllowed(db, { workerId, toolId });
    if (!scoped) throw v1Error("AUTHZ_DENIED", "tool outside worker allowlist");
    const worker = db.prepare("SELECT * FROM ioais_v1_workers WHERE id=?").get(workerId);
    if (!worker || worker.status === "revoked" || worker.revoked_at !== null) throw v1Error("AUTHZ_DENIED", "worker revoked");
    if (taskId && worker.task_id !== taskId) throw v1Error("AUTHZ_DENIED", "worker task mismatch");
    if (worker.expires_at !== null && worker.expires_at <= now) throw v1Error("AUTHZ_DENIED", "worker expired");
  }
  return tx(db, () => {
    const id = newId("inv");
    let approvalId = null;
    if (GATED_RISKS.has(tool.risk_class)) {
      const appr = createApproval(db, { approvalId: newId("appr"), taskId, action: "tool.invoke", toolId, toolVersion: version, target, arguments: args, readablePreview: JSON.stringify(args).slice(0, 300), dataClass: "D1_INTERNAL", environment: "local", risk: tool.risk_class, sideEffects: "tool_execution", rollbackPlan: "not_applicable_readonly", requestedBy: principalId, policyVersion: pol.policy_version, scope: { ...scope, argumentsHash: argsHash }, now });
      approvalId = appr.id;
    }
    db.prepare("INSERT INTO ioais_v1_tool_invocations(id,tool_id,tool_version,task_id,worker_id,arguments_json,arguments_hash,status,approval_id,started_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, toolId, version, taskId, workerId, JSON.stringify(args), argsHash, approvalId ? "awaiting_approval" : "proposed", approvalId, now);
    appendAuditV1(db, { actor, role: "tool", action: "tool.propose", targetRef: id, decision: approvalId ? "awaiting_approval" : "proposed", detail: { toolId, version, taskId, workerId, approvalId }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_tool_invocations WHERE id=?").get(id);
  });
}

export function assertSafeSandboxPath(rootDir, requestPath) {
  const root = path.resolve(rootDir ?? "/tmp/ioais-sandbox");
  const raw = String(requestPath ?? "");
  if (raw.includes("\0") || raw.split(/[\\/]/).includes("..") || raw.startsWith("/") || /^[a-zA-Z]:\\/.test(raw)) throw v1Error("SANDBOX_DENIED", "path traversal or absolute path denied");
  const resolved = path.resolve(root, raw || ".");
  if (resolved !== root && !resolved.startsWith(root + path.sep)) throw v1Error("SANDBOX_DENIED", "path escapes sandbox root");
  return resolved;
}

export function assertNetworkDenied({ network = null, url = null, host = null } = {}) {
  const target = String(url ?? host ?? "");
  if (/^(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[?::1\]?|metadata\.google|metadata\.internal)/i.test(target) || /\/\/(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|localhost|metadata\.)/i.test(target)) throw v1Error("SANDBOX_DENIED", "private/link-local/metadata network access denied");
  if (network === "private" || network === "host") throw v1Error("SANDBOX_DENIED", "network namespace denied");
  return true;
}

export function executeToolInvocation(db, { invocationId, executor, approvalId = null, ownerApproved = false, sandboxRoot = "/tmp/ioais-sandbox", limits = { cpuMs: 500, memBytes: 16_777_216, wallMs: 2000, outputBytes: 65536 }, targetState = null, policyState = null, now = Date.now(), actor = "broker" } = {}) {
  return tx(db, () => {
    const inv = db.prepare("SELECT * FROM ioais_v1_tool_invocations WHERE id=?").get(invocationId);
    if (!inv) throw v1Error("NOT_FOUND", "invocation not found");
    if (inv.status === "executed") throw v1Error("APPROVAL_INVALID", "invocation already executed");
    if (["denied", "failed"].includes(inv.status)) throw v1Error("CONFLICT", `invocation already ${inv.status}`);
    const tool = getToolPinned(db, { toolId: inv.tool_id, version: inv.tool_version });
    const args = JSON.parse(inv.arguments_json);
    if (normalizeArguments(args) !== inv.arguments_hash) {
      db.prepare("UPDATE ioais_v1_tool_invocations SET status='denied', error_json=?, finished_at=? WHERE id=?").run(JSON.stringify({ code: "APPROVAL_INVALID" }), now, invocationId);
      throw v1Error("APPROVAL_INVALID", "arguments changed after proposal");
    }
    let principalId = "principal-owner";
    if (inv.worker_id) {
      const w = db.prepare("SELECT * FROM ioais_v1_workers WHERE id=?").get(inv.worker_id);
      if (!w || w.status === "revoked" || w.revoked_at !== null || (w.expires_at !== null && w.expires_at <= now)) {
        db.prepare("UPDATE ioais_v1_tool_invocations SET status='denied', error_json=?, finished_at=? WHERE id=?").run(JSON.stringify({ code: "AUTHZ_DENIED", reason: "worker_revoked" }), now, invocationId);
        appendAuditV1(db, { actor, role: "broker", action: "tool.execute", targetRef: invocationId, decision: "denied", detail: { reason: "worker_revoked" }, ts: now });
        throw v1Error("AUTHZ_DENIED", "worker revoked or expired before execution");
      }
      principalId = w.principal_id;
    }
    const policyCheck = policyState ?? checkToolPolicy(db, { principalId, toolId: inv.tool_id, now });
    if (!policyCheck.allowed) {
      db.prepare("UPDATE ioais_v1_tool_invocations SET status='denied', error_json=?, finished_at=? WHERE id=?").run(JSON.stringify({ code: "AUTHZ_DENIED", reason: policyCheck.reason }), now, invocationId);
      appendAuditV1(db, { actor, role: "broker", action: "tool.execute", targetRef: invocationId, decision: "denied", detail: { reason: "policy_revoked" }, ts: now });
      throw v1Error("AUTHZ_DENIED", "tool policy revoked before execution");
    }
    if (GATED_RISKS.has(tool.risk_class)) {
      const aid = approvalId ?? inv.approval_id;
      if (!aid) throw v1Error("APPROVAL_REQUIRED", "exact owner approval required for gated tool");
      const row = validateApproval(db, { approvalId: aid, taskId: inv.task_id ?? undefined, action: "tool.invoke", toolId: inv.tool_id, toolVersion: inv.tool_version, target: inv.target ?? "workspace", argumentHash: inv.arguments_hash, now });
      if (row.state !== "approved" || !ownerApproved) throw v1Error("APPROVAL_INVALID", "approval not granted or owner approval missing");
    }
    if (targetState) {
      const expectedTag = targetState.target ?? targetState.path ?? null;
      if (targetState.changed === true || (inv.target && expectedTag && expectedTag !== inv.target) || (targetState.policyVersion && policyCheck.policy_version && targetState.policyVersion !== policyCheck.policy_version)) {
        db.prepare("UPDATE ioais_v1_tool_invocations SET status='denied', error_json=?, finished_at=? WHERE id=?").run(JSON.stringify({ code: "TARGET_CHANGED" }), now, invocationId);
        appendAuditV1(db, { actor, role: "broker", action: "tool.execute", targetRef: invocationId, decision: "denied", detail: { reason: "target_changed_toctou" }, ts: now });
        throw v1Error("CONFLICT", "target changed between approval and execution (TOCTOU)");
      }
    }
    let sandboxPath = null;
    if (typeof args.path === "string") sandboxPath = assertSafeSandboxPath(sandboxRoot, args.path);
    if (args.url !== undefined || args.host !== undefined) assertNetworkDenied({ url: args.url, host: args.host, network: args.network });
    if (GATED_RISKS.has(tool.risk_class)) {
      const aid = approvalId ?? inv.approval_id;
      consumeApproval(db, { approvalId: aid, taskId: inv.task_id ?? undefined, action: "tool.invoke", toolId: inv.tool_id, toolVersion: inv.tool_version, target: inv.target ?? "workspace", argumentHash: inv.arguments_hash, now, actor, actorRole: "broker" });
    }
    let raw;
    try {
      if (typeof executor === "function") raw = executor({ args, tool, limits, sandboxPath, invocationId });
      else raw = { status: "ok", output: `mock:${inv.tool_id}`, usage: { cpu_ms: 1, mem_bytes: 16, wall_ms: 1 } };
    } catch (e) {
      if (e.code === "SANDBOX_DENIED") {
        db.prepare("UPDATE ioais_v1_tool_invocations SET status='denied', error_json=?, finished_at=? WHERE id=?").run(JSON.stringify({ code: e.code }), now, invocationId);
        db.prepare("INSERT OR REPLACE INTO ioais_v1_tool_results(invocation_id,tool_id,status,output_json,bounded_output,terminated_reason,resource_usage_json,created_at) VALUES (?,?,?,?,?,?,?,?)")
          .run(invocationId, inv.tool_id, "denied", JSON.stringify({ error: e.code }), "", "SANDBOX_DENIED", JSON.stringify({ cpu_ms: 0, mem_bytes: 0, wall_ms: 0 }), now);
        appendAuditV1(db, { actor, role: "broker", action: "tool.execute", targetRef: invocationId, decision: "denied", detail: { code: e.code }, ts: now });
      }
      throw e;
    }
    const usage = raw.usage ?? { cpu_ms: 0, mem_bytes: 0, wall_ms: 0 };
    const exceeded = [];
    if (Number(usage.cpu_ms ?? 0) > limits.cpuMs) exceeded.push("cpu_ms");
    if (Number(usage.mem_bytes ?? 0) > limits.memBytes) exceeded.push("mem_bytes");
    if (Number(usage.wall_ms ?? 0) > limits.wallMs) exceeded.push("wall_ms");
    const rawOut = typeof raw.output === "string" ? raw.output : JSON.stringify(raw.output ?? "");
    const outBytes = Buffer.byteLength(rawOut);
    if (outBytes > limits.outputBytes) exceeded.push("output_bytes");
    if (scanSecretsV1(rawOut).length) throw v1Error("SECRET_REJECTED", "tool output contains secret-shaped content");
    const bounded = outBytes > limits.outputBytes ? rawOut.slice(0, limits.outputBytes) : rawOut;
    if (exceeded.length) {
      db.prepare("UPDATE ioais_v1_tool_invocations SET status='terminated', error_json=?, output_ref=?, finished_at=? WHERE id=?").run(JSON.stringify({ code: "RESOURCE_LIMIT", exceeded }), `result:${invocationId}`, now, invocationId);
      db.prepare("INSERT OR REPLACE INTO ioais_v1_tool_results(invocation_id,tool_id,status,output_json,bounded_output,terminated_reason,resource_usage_json,created_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(invocationId, inv.tool_id, "terminated", JSON.stringify({ exceeded }), bounded.slice(0, 1024), `RESOURCE_LIMIT:${exceeded.join(",")}`, JSON.stringify(usage), now);
      appendAuditV1(db, { actor, role: "broker", action: "tool.execute", targetRef: invocationId, decision: "terminated", detail: { reason: "resource_limit", exceeded, usage }, ts: now });
      return { invocation: db.prepare("SELECT * FROM ioais_v1_tool_invocations WHERE id=?").get(invocationId), result: db.prepare("SELECT * FROM ioais_v1_tool_results WHERE invocation_id=?").get(invocationId) };
    }
    db.prepare("UPDATE ioais_v1_tool_invocations SET status='executed', output_ref=?, output_summary=?, finished_at=? WHERE id=?").run(`result:${invocationId}`, redactSafe(bounded, { maxLen: 200 }), now, invocationId);
    db.prepare("INSERT OR REPLACE INTO ioais_v1_tool_results(invocation_id,tool_id,status,output_json,bounded_output,terminated_reason,resource_usage_json,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(invocationId, inv.tool_id, "executed", JSON.stringify({ output: bounded }), bounded.slice(0, 1024), null, JSON.stringify(usage), now);
    appendAuditV1(db, { actor, role: "broker", action: "tool.execute", targetRef: invocationId, decision: "executed", detail: { toolId: inv.tool_id, version: inv.tool_version, usage }, ts: now });
    return { invocation: db.prepare("SELECT * FROM ioais_v1_tool_invocations WHERE id=?").get(invocationId), result: db.prepare("SELECT * FROM ioais_v1_tool_results WHERE invocation_id=?").get(invocationId), output: bounded };
  });
}

export function requestToolApproval(db, { invocationId } = {}) {
  const inv = db.prepare("SELECT * FROM ioais_v1_tool_invocations WHERE id=?").get(invocationId);
  if (!inv) throw v1Error("NOT_FOUND", "invocation not found");
  return inv.approval_id ? db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(inv.approval_id) : null;
}

export function evaluateOssCandidate(db, { id = newId("oss"), name, license, maintenance = "active", security = "pass", privacy = "pass", compatibility = "pass", benefit = "documented", vulnerabilities = [], review = {}, evidence = {}, ownerApproved = false, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!name) throw v1Error("VALIDATION_ERROR", "candidate name required");
  const allowedLicenses = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MPL-2.0", "CC0-1.0"]);
  if (!license || !allowedLicenses.has(license)) throw v1Error("POLICY_DENIED", "unclear or disallowed license");
  const reviewPayload = { maintenance, security, privacy, compatibility, benefit, vulnerabilities, ...review };
  if (vulnerabilities.length) throw v1Error("POLICY_DENIED", "candidate has unresolved vulnerabilities");
  const complete = Boolean(maintenance) && security === "pass" && privacy === "pass" && compatibility === "pass" && Boolean(benefit);
  let status = ownerApproved ? "approved" : (complete ? "reviewed" : "candidate");
  if (ownerApproved) {
    const owner = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(actor);
    if (!owner || owner.principal_kind !== "owner" || owner.status !== "active") throw v1Error("AUTHZ_DENIED", "owner approval required to promote candidate");
  }
  return tx(db, () => {
    db.prepare("INSERT OR REPLACE INTO ioais_v1_ecosystem_candidates(id,name,license,review_json,status,evidence_json,created_at,updated_at) VALUES (?,?,?,?,?,?,COALESCE((SELECT created_at FROM ioais_v1_ecosystem_candidates WHERE id=?),?),?)")
      .run(id, name, license, JSON.stringify(reviewPayload), status, JSON.stringify({ ...evidence, ownerApproved, reviewComplete: complete }), id, now, now);
    appendAuditV1(db, { actor, role: "owner", action: "oss.evaluate", targetRef: id, decision: status, detail: { name, license, vulnerabilities: vulnerabilities.length }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_ecosystem_candidates WHERE id=?").get(id);
  });
}

export function markOssCandidateStale(db, { id, reason = "abandoned", now = Date.now(), actor = "system" } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_ecosystem_candidates WHERE id=?").get(id);
    if (!row) throw v1Error("NOT_FOUND", "candidate not found");
    db.prepare("UPDATE ioais_v1_ecosystem_candidates SET status=?, evidence_json=?, updated_at=? WHERE id=?").run("stale", JSON.stringify({ ...JSON.parse(row.evidence_json), staleReason: reason }), now, id);
    appendAuditV1(db, { actor, role: "owner", action: "oss.stale", targetRef: id, decision: "stale", detail: { reason }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_ecosystem_candidates WHERE id=?").get(id);
  });
}
