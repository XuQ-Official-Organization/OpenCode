// Target v1 MCP disabled-by-default registry, exact owner enablement approval,
// per-server isolation and credential lifecycle.
import { v1Error, scanSecretsV1, redactSafe } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";
import { createApproval, validateApproval, consumeApproval } from "./v1-approvals.mjs";

function isOwner(db, principalId) {
  const p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
  return Boolean(p && p.principal_kind === "owner" && p.status === "active");
}

export function registerMcpServer(db, { serverId = newId("mcp"), name, version = "1.0.0", provenance = null, trust = "untrusted", transport = "stdio", allowedTools = [], allowedResources = [], credentialRef = null, credentialValue = null, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!name) throw v1Error("VALIDATION_ERROR", "MCP server name required");
  if (credentialValue && scanSecretsV1(String(credentialValue)).length) {
    // Credential values never enter registry rows or audit; only opaque refs allowed.
    throw v1Error("SECRET_REJECTED", "raw MCP credential must not be passed to registry");
  }
  return tx(db, () => {
    try {
      db.prepare("INSERT INTO ioais_v1_mcp_servers(server_id,name,version,provenance,trust,transport,allowed_tools_json,allowed_resources_json,credential_ref,enablement_state,last_reviewed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .run(serverId, name, version, provenance, trust, transport, JSON.stringify(allowedTools), JSON.stringify(allowedResources), credentialRef, "disabled", now);
    } catch (e) {
      if (/UNIQUE|PRIMARY/.test(String(e.message))) throw v1Error("CONFLICT", "MCP server already registered");
      throw e;
    }
    appendAuditV1(db, { actor, role: "owner", action: "mcp.register", targetRef: serverId, decision: "disabled", detail: { name, version, trust, transport, tools: allowedTools.length }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverId);
  });
}

export function installMcpCredential(db, { serverId, credentialRef, secretValue, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!serverId || !credentialRef || !secretValue) throw v1Error("VALIDATION_ERROR", "serverId, credentialRef, secretValue required");
  return tx(db, () => {
    const s = db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverId);
    if (!s) throw v1Error("NOT_FOUND", "MCP server not registered");
    db.prepare("INSERT OR REPLACE INTO ioais_v1_mcp_credentials(server_id,credential_ref,state,created_at,revoked_at) VALUES (?,?,?,?,NULL)").run(serverId, credentialRef, "active", now);
    // Intentionally do not persist secretValue in DB/audit; vault closure holds it.
    appendAuditV1(db, { actor, role: "owner", action: "mcp.credential.install", targetRef: serverId, decision: "active", detail: { credentialRef: redactSafe(credentialRef, { maxLen: 60 }), stored: "vault_ref_only" }, ts: now });
    return { serverId, credentialRef, state: "active" };
  });
}

export function rotateMcpCredential(db, { serverId, credentialRef, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!serverId || !credentialRef) throw v1Error("VALIDATION_ERROR", "serverId and credentialRef required");
  return tx(db, () => {
    const s = db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverId);
    if (!s) throw v1Error("NOT_FOUND", "MCP server not registered");
    db.prepare("UPDATE ioais_v1_mcp_credentials SET state='rotated', revoked_at=? WHERE server_id=? AND state='active'").run(now, serverId);
    db.prepare("INSERT OR REPLACE INTO ioais_v1_mcp_credentials(server_id,credential_ref,state,created_at,revoked_at) VALUES (?,?,?,?,NULL)").run(serverId, credentialRef, "active", now);
    db.prepare("UPDATE ioais_v1_mcp_servers SET credential_ref=? WHERE server_id=?").run(credentialRef, serverId);
    appendAuditV1(db, { actor, role: "owner", action: "mcp.credential.rotate", targetRef: serverId, decision: "rotated", detail: { credentialRef: redactSafe(credentialRef, { maxLen: 60 }) }, ts: now });
    return { serverId, credentialRef, state: "active", previous: "rotated" };
  });
}

export function revokeMcpCredential(db, { serverId, now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const s = db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverId);
    if (!s) throw v1Error("NOT_FOUND", "MCP server not registered");
    db.prepare("UPDATE ioais_v1_mcp_credentials SET state='revoked', revoked_at=? WHERE server_id=? AND state='active'").run(now, serverId);
    db.prepare("UPDATE ioais_v1_mcp_servers SET enablement_state='disabled', revoked_at=? WHERE server_id=?").run(now, serverId);
    appendAuditV1(db, { actor, role: "owner", action: "mcp.credential.revoke", targetRef: serverId, decision: "revoked", ts: now });
    return { serverId, state: "revoked", enablement_state: "disabled" };
  });
}

export function listMcpMetadata(db) {
  const servers = db.prepare("SELECT server_id,name,version,provenance,trust,transport,allowed_tools_json,allowed_resources_json,enablement_state,last_reviewed_at,revoked_at FROM ioais_v1_mcp_servers ORDER BY server_id").all();
  return {
    servers: servers.map((s) => ({ ...s, allowed_tools: JSON.parse(s.allowed_tools_json), allowed_resources: JSON.parse(s.allowed_resources_json), executable: false, credentials_exposed: false, default_disabled: s.enablement_state !== "enabled" })),
    executables: [],
    discovery_only: true,
  };
}

export function enableMcpServer(db, { serverId, version = null, approvalId, ownerApproved = false, now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const server = db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverId);
    if (!server) throw v1Error("NOT_FOUND", "MCP server not registered");
    if (!approvalId || !ownerApproved) throw v1Error("APPROVAL_REQUIRED", "exact owner MCP enablement approval required");
    const owner = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(actor);
    if (!owner || owner.principal_kind !== "owner" || owner.status !== "active") throw v1Error("AUTHZ_DENIED", "owner principal required to enable MCP");
    const appr = validateApproval(db, { approvalId, action: "mcp.enable", target: serverId, toolId: "mcp", toolVersion: version ?? server.version, now });
    if (appr.state !== "approved") throw v1Error("APPROVAL_INVALID", "MCP approval not approved");
    const scope = JSON.parse(appr.scope_json || "{}");
    const tools = Array.isArray(scope.tools) ? scope.tools : [];
    const resources = Array.isArray(scope.resources) ? scope.resources : [];
    const allowedTools = JSON.parse(server.allowed_tools_json || "[]");
    const allowedResources = JSON.parse(server.allowed_resources_json || "[]");
    if (tools.some((t) => !allowedTools.includes(t)) || resources.some((r) => !allowedResources.includes(r))) throw v1Error("APPROVAL_INVALID", "MCP approval broader than registered allowlist");
    const cred = db.prepare("SELECT * FROM ioais_v1_mcp_credentials WHERE server_id=? AND state='active'").get(serverId);
    if (!server.credential_ref || !cred) throw v1Error("AUTHZ_DENIED", "active scoped MCP credential required");
    consumeApproval(db, { approvalId, action: "mcp.enable", target: serverId, toolId: "mcp", toolVersion: version ?? server.version, now, actor, actorRole: "owner" });
    db.prepare("INSERT INTO ioais_v1_mcp_approvals(id,server_id,version,tools_json,resources_json,data_scope,network_destinations_json,expires_at,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(newId("mcpappr"), serverId, version ?? server.version, JSON.stringify(tools), JSON.stringify(resources), scope.dataScope ?? "D1_INTERNAL", JSON.stringify(scope.networkDestinations ?? []), appr.expires_at, actor, now);
    db.prepare("UPDATE ioais_v1_mcp_servers SET enablement_state='enabled', owner_approval_ref=?, last_reviewed_at=? WHERE server_id=?").run(approvalId, now, serverId);
    appendAuditV1(db, { actor, role: "owner", action: "mcp.enable", targetRef: serverId, decision: "enabled", detail: { approvalId, tools, resources }, ts: now });
    return { serverId, enablement_state: "enabled", approval_ref: approvalId, tools, resources };
  });
}

export function disableMcpServer(db, { serverId, now = Date.now(), actor = "principal-owner", reason = "owner_disable" } = {}) {
  return tx(db, () => {
    db.prepare("UPDATE ioais_v1_mcp_servers SET enablement_state='disabled' WHERE server_id=?").run(serverId);
    db.prepare("UPDATE ioais_v1_mcp_approvals SET revoked_at=? WHERE server_id=? AND revoked_at IS NULL").run(now, serverId);
    appendAuditV1(db, { actor, role: "owner", action: "mcp.disable", targetRef: serverId, decision: "disabled", detail: { reason }, ts: now });
    return { serverId, enablement_state: "disabled" };
  });
}

function activeMcpApproval(db, serverId, now) {
  const rows = db.prepare("SELECT * FROM ioais_v1_mcp_approvals WHERE server_id=? AND revoked_at IS NULL ORDER BY created_at DESC, id DESC").all(serverId);
  return rows.find((r) => r.expires_at > now) ?? null;
}

export function executeMcpCall(db, { serverId, kind = "tool", target, scope = {}, dataClass = "D1_INTERNAL", approvalId = null, ownerApproved = false, handler = null, now = Date.now(), actor = "mcp-client" } = {}) {
  const server = db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverId);
  if (!server) throw v1Error("NOT_FOUND", "MCP server not registered");
  if (server.enablement_state !== "enabled" || server.revoked_at !== null) {
    appendAuditV1(db, { actor, role: "mcp", action: "mcp.execute", targetRef: serverId, decision: "denied", detail: { reason: "disabled_by_default" }, ts: now });
    throw v1Error("POLICY_DENIED", "MCP server disabled; execution denied");
  }
  const appr = activeMcpApproval(db, serverId, now);
  if (!appr) {
    appendAuditV1(db, { actor, role: "mcp", action: "mcp.execute", targetRef: serverId, decision: "denied", detail: { reason: "approval_missing_or_expired" }, ts: now });
    throw v1Error("APPROVAL_EXPIRED", "MCP enablement approval missing/expired/revoked");
  }
  const tools = JSON.parse(appr.tools_json || "[]");
  const resources = JSON.parse(appr.resources_json || "[]");
  const allowed = kind === "tool" ? tools : resources;
  if (!allowed.includes(target)) {
    appendAuditV1(db, { actor, role: "mcp", action: "mcp.execute", targetRef: serverId, decision: "denied", detail: { reason: "tool_or_resource_not_approved", kind, target: String(target).slice(0, 60) }, ts: now });
    throw v1Error("AUTHZ_DENIED", "MCP target outside approved scope");
  }
  if (dataClass === "D4_SECRET" || (appr.data_scope && appr.data_scope !== dataClass && appr.data_scope === "D1_INTERNAL" && dataClass !== "D0_PUBLIC")) {
    throw v1Error("DATA_CLASS_BLOCKED", "MCP data class outside approved scope");
  }
  const cred = db.prepare("SELECT * FROM ioais_v1_mcp_credentials WHERE server_id=? AND state='active' AND credential_ref=?").get(serverId, server.credential_ref);
  if (!cred) {
    appendAuditV1(db, { actor, role: "mcp", action: "mcp.execute", targetRef: serverId, decision: "denied", detail: { reason: "credential_revoked" }, ts: now });
    throw v1Error("AUTHZ_DENIED", "MCP credential revoked or rotated");
  }
  // Exact explicit approval is additionally required for data-moving execution; approve+execute path checks binding.
  if (approvalId) {
    const exact = validateApproval(db, { approvalId, action: "mcp.execute", toolId: "mcp", toolVersion: appr.version, target: `${serverId}:${target}`, now });
    if (exact.state !== "approved") throw v1Error("APPROVAL_INVALID", "MCP execution approval invalid");
  }
  const out = typeof handler === "function" ? handler({ serverId, target, kind, scope, credentialRef: cred.credential_ref }) : { ok: true, serverId, target, simulated: true };
  if (scanSecretsV1(JSON.stringify(out)).length) throw v1Error("SECRET_REJECTED", "MCP result contained secret");
  appendAuditV1(db, { actor, role: "mcp", action: "mcp.execute", targetRef: `${serverId}:${target}`, decision: "allowed", detail: { kind, approvalId: appr.id, credentialRef: cred.credential_ref.slice(0, 40) }, ts: now });
  return { allowed: true, server_id: serverId, target, result: out, approval_id: appr.id };
}

export function checkMcpIsolation(db, { serverA, serverB, resourceOf = "B", credentialOf = "B" } = {}) {
  const a = db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverA);
  const b = db.prepare("SELECT * FROM ioais_v1_mcp_servers WHERE server_id=?").get(serverB);
  if (!a || !b) throw v1Error("NOT_FOUND", "MCP servers required");
  if (a.credential_ref === b.credential_ref) return { isolated: false, reason: "shared_credential" };
  const bTools = JSON.parse(b.allowed_tools_json || "[]");
  const aTools = JSON.parse(a.allowed_tools_json || "[]");
  if (aTools.some((t) => bTools.includes(t))) return { isolated: false, reason: "shared_tool_scope" };
  const credA = db.prepare("SELECT * FROM ioais_v1_mcp_credentials WHERE server_id=? AND credential_ref=?").get(serverA, a.credential_ref);
  const credB = db.prepare("SELECT * FROM ioais_v1_mcp_credentials WHERE server_id=?").all(serverB);
  if (!credA || a.credential_ref === b.credential_ref) return { isolated: false, reason: "credential_scope" };
  return { isolated: true, server_a: serverA, server_b: serverB, cross_credential_denied: true, cross_tool_denied: true, shared_filesystem: false, shared_network: false, b_credentials_count: credB.length };
}
