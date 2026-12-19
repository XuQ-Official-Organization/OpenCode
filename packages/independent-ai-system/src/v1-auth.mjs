// Target v1 identity, device pairing, hashed session tokens, RBAC/grants.
import { randomBytes } from "node:crypto";
import { v1Error, scanSecretsV1 } from "./contracts.mjs";
import { tx, newId, hashText, appendAuditV1, seedOwnerPrincipal } from "./v1-store.mjs";

const TOKEN_PREFIX = "tok_";
const PAIRING_FAIL_LIMIT = 5;
const PAIRING_LOCK_MS = 60_000;
const OWNER_ONLY_ACTIONS = new Set([
  "emergency_stop.activate", "emergency_stop.resume", "config.write", "config.rollback",
  "approval.decide.high", "authorization.create", "deployment.staging", "deployment.production",
  "merge.execute", "credential.change", "mcp.enable", "provider.onboard", "retention.hold.release",
]);
const ROLE_CAPS = {
  owner: ["*"],
  administrator: ["task.read", "task.enqueue", "task.cancel", "memory.read", "memory.write", "diagnostics.read", "config.read"],
  operator: ["task.read", "task.enqueue", "task.cancel", "diagnostics.read", "provider.read"],
  viewer: ["task.read", "memory.read", "provider.read"],
  worker: ["task.work", "memory.read:scoped", "tool.invoke:scoped", "memory.write:scoped"],
  service: ["service.run", "task.read:scoped", "task.enqueue:scoped", "approval.request"],
  tool: ["tool.execute:scoped"],
  adapter: ["adapter.dispatch:scoped"],
  provider: ["provider.serve:scoped"],
  mcp: ["mcp.execute:scoped"],
  verifier: ["task.verify:scoped", "task.verify", "evidence.read:scoped"],
  planner: ["task.plan", "task.read:scoped"],
  executor: ["task.execute:scoped", "tool.invoke:scoped"],
};

export function createDevice(db, { id = newId("dev"), ownerScope = "owner", name = "synthetic-device", now = Date.now(), actor = "principal-owner", role = "owner" } = {}) {
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_devices(id,owner_scope,name,status,created_at) VALUES (?,?,?,?,?)").run(id, ownerScope, name, "active", now);
    appendAuditV1(db, { actor, role, action: "device.create", targetRef: id, detail: { ownerScope, name }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_devices WHERE id=?").get(id);
  });
}

export function createPairing(db, { deviceId, ownerScope = "owner", now = Date.now(), ttlMs = 600_000, ownerPrincipal = "principal-owner" } = {}) {
  return tx(db, () => {
    const device = db.prepare("SELECT * FROM ioais_v1_devices WHERE id=?").get(deviceId);
    if (!device) throw v1Error("NOT_FOUND", "device not registered");
    if (device.status !== "active") throw v1Error("AUTH_DENIED", "device not active");
    if (device.owner_scope !== ownerScope) throw v1Error("AUTHZ_DENIED", "device owner scope mismatch");
    const id = newId("pair");
    const code = `PAIR_${randomBytes(24).toString("base64url")}`;
    const codeHash = hashText(`pairing:${code}`);
    db.prepare("INSERT INTO ioais_v1_pairings(id,owner_scope,device_id,code_hash,issued_at,expires_at) VALUES (?,?,?,?,?,?)")
      .run(id, ownerScope, deviceId, codeHash, now, now + ttlMs);
    appendAuditV1(db, { actor: ownerPrincipal, role: "owner", action: "pairing.issue", targetRef: id, detail: { deviceId, expiresAt: now + ttlMs }, ts: now });
    return { pairingId: id, code, expiresAt: now + ttlMs, deviceId, ownerScope };
  });
}

export function redeemPairing(db, { pairingId, code, now = Date.now(), tokenTtlMs = 86_400_000 } = {}) {
  return tx(db, () => {
    if (!pairingId || !code) throw v1Error("AUTH_DENIED", "pairing credential required");
    if (scanSecretsV1(String(pairingId)).length || scanSecretsV1(String(code)).length) throw v1Error("AUTH_DENIED", "invalid credential");
    const row = db.prepare("SELECT * FROM ioais_v1_pairings WHERE id=?").get(pairingId);
    if (!row) throw v1Error("AUTH_DENIED", "pairing not found");
    if (row.locked_until && row.locked_until > now) {
      appendAuditV1(db, { actor: "anonymous", role: "unauthenticated", action: "pairing.redeem", targetRef: pairingId, decision: "denied", detail: { reason: "locked" }, ts: now });
      throw v1Error("LOCKED_OUT", "pairing temporarily locked");
    }
    if (row.redeemed_at !== null) {
      appendAuditV1(db, { actor: "anonymous", role: "unauthenticated", action: "pairing.redeem", targetRef: pairingId, decision: "denied", detail: { reason: "already_redeemed" }, ts: now });
      throw v1Error("AUTH_DENIED", "pairing credential already used");
    }
    if (row.expires_at <= now) {
      appendAuditV1(db, { actor: "anonymous", role: "unauthenticated", action: "pairing.redeem", targetRef: pairingId, decision: "denied", detail: { reason: "expired" }, ts: now });
      throw v1Error("AUTH_EXPIRED", "pairing credential expired");
    }
    const device = db.prepare("SELECT * FROM ioais_v1_devices WHERE id=?").get(row.device_id);
    if (!device || device.status !== "active") {
      appendAuditV1(db, { actor: "anonymous", role: "unauthenticated", action: "pairing.redeem", targetRef: pairingId, decision: "denied", detail: { reason: "device_revoked" }, ts: now });
      throw v1Error("AUTH_DENIED", "device revoked");
    }
    const expected = row.code_hash;
    const actual = hashText(`pairing:${code}`);
    if (actual !== expected) {
      const attempts = row.failed_attempts + 1;
      const lockedUntil = attempts >= PAIRING_FAIL_LIMIT ? now + PAIRING_LOCK_MS : null;
      db.prepare("UPDATE ioais_v1_pairings SET failed_attempts=?, locked_until=? WHERE id=?").run(attempts, lockedUntil, pairingId);
      appendAuditV1(db, { actor: "anonymous", role: "unauthenticated", action: "pairing.redeem", targetRef: pairingId, decision: "denied", detail: { reason: attempts >= PAIRING_FAIL_LIMIT ? "rate_limited" : "invalid_code", attempts }, ts: now });
      if (attempts >= PAIRING_FAIL_LIMIT) throw v1Error("RATE_LIMITED", "too many failed pairing attempts", { retryable: true });
      throw v1Error("AUTH_DENIED", "invalid pairing code");
    }
    const upd = db.prepare("UPDATE ioais_v1_pairings SET redeemed_at=? WHERE id=? AND redeemed_at IS NULL").run(now, pairingId);
    if (Number(upd.changes) !== 1) throw v1Error("AUTH_DENIED", "pairing credential already used");
    const rawToken = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const tokenHash = hashText(`token:${rawToken}`);
    const sessionId = newId("auth");
    db.prepare("INSERT INTO ioais_v1_auth_sessions(id,owner_scope,device_id,token_hash,issued_at,expires_at,pairing_id) VALUES (?,?,?,?,?,?,?)")
      .run(sessionId, row.owner_scope, row.device_id, tokenHash, now, now + tokenTtlMs, pairingId);
    db.prepare("UPDATE ioais_v1_pairings SET session_id=? WHERE id=?").run(sessionId, pairingId);
    appendAuditV1(db, { actor: "device:" + row.device_id, role: "owner", action: "pairing.redeem", targetRef: pairingId, decision: "allowed", detail: { sessionId, tokenStored: "hashed_only" }, ts: now });
    return { sessionId, token: rawToken, tokenHash, deviceId: row.device_id, ownerScope: row.owner_scope, expiresAt: now + tokenTtlMs };
  });
}

export function assertNoTokenInUrl(url) {
  const s = String(url ?? "");
  if (/(?:[?&])(token|session_token|access_token|pairing_code|code)=/i.test(s)) throw v1Error("AUTH_DENIED", "credentials in URL are not accepted");
  return true;
}

export function revokeSession(db, { sessionId, now = Date.now(), actor = "principal-owner", role = "owner" }) {
  return tx(db, () => {
    const r = db.prepare("SELECT * FROM ioais_v1_auth_sessions WHERE id=?").get(sessionId);
    if (!r) throw v1Error("NOT_FOUND", "session not found");
    if (r.revoked_at === null) db.prepare("UPDATE ioais_v1_auth_sessions SET revoked_at=? WHERE id=?").run(now, sessionId);
    appendAuditV1(db, { actor, role, action: "session.revoke", targetRef: sessionId, decision: "allowed", ts: now });
    return { revoked: true, sessionId };
  });
}

export function revokeDevice(db, { deviceId, now = Date.now(), actor = "principal-owner", role = "owner" }) {
  return tx(db, () => {
    const d = db.prepare("SELECT * FROM ioais_v1_devices WHERE id=?").get(deviceId);
    if (!d) throw v1Error("NOT_FOUND", "device not found");
    db.prepare("UPDATE ioais_v1_devices SET status='revoked', revoked_at=? WHERE id=?").run(now, deviceId);
    db.prepare("UPDATE ioais_v1_auth_sessions SET revoked_at=? WHERE device_id=? AND revoked_at IS NULL").run(now, deviceId);
    appendAuditV1(db, { actor, role, action: "device.revoke", targetRef: deviceId, decision: "allowed", ts: now });
    return { revoked: true, deviceId };
  });
}

export function grantRole(db, { principalId, role, capabilities, resourceScope = "*", ownerScope, policyVersion = "v1", expiresAt = null, now = Date.now(), grantedBy = null }) {
  if (!ROLE_CAPS[role] && !Array.isArray(capabilities)) throw v1Error("VALIDATION_ERROR", "unknown role without explicit capabilities");
  return tx(db, () => {
    const p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
    if (!p) throw v1Error("NOT_FOUND", "principal not found");
    if (p.status !== "active") throw v1Error("AUTHZ_DENIED", "principal inactive");
    if (ownerScope && p.owner_scope !== ownerScope) throw v1Error("AUTHZ_DENIED", "owner scope mismatch");
    if (grantedBy) {
      const actor = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(grantedBy);
      if (!actor || actor.principal_kind !== "owner" || actor.status !== "active") throw v1Error("AUTHZ_DENIED", "only owner may grant roles");
    }
    if ((role === "owner") && p.principal_kind !== "owner") throw v1Error("AUTHZ_DENIED", "owner role cannot be granted to non-owner identity");
    const effectiveCaps = capabilities ?? ROLE_CAPS[role] ?? [];
    const id = newId("grant");
    db.prepare("INSERT INTO ioais_v1_principal_grants(id,principal_id,role,capabilities_json,resource_scope,policy_version,granted_at,expires_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, principalId, role, JSON.stringify(effectiveCaps), resourceScope, policyVersion, now, expiresAt);
    appendAuditV1(db, { actor: grantedBy ?? "system", role: grantedBy ? "owner" : "system", action: "role.grant", targetRef: id, decision: "allowed", detail: { principalId, role, resourceScope, expiresAt }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_principal_grants WHERE id=?").get(id);
  });
}

export function revokeGrant(db, { grantId, now = Date.now(), actor = "principal-owner", role = "owner" }) {
  return tx(db, () => {
    const g = db.prepare("SELECT * FROM ioais_v1_principal_grants WHERE id=?").get(grantId);
    if (!g) throw v1Error("NOT_FOUND", "grant not found");
    db.prepare("UPDATE ioais_v1_principal_grants SET revoked_at=? WHERE id=? AND revoked_at IS NULL").run(now, grantId);
    appendAuditV1(db, { actor, role, action: "role.revoke", targetRef: grantId, decision: "allowed", ts: now });
    return { revoked: true, grantId };
  });
}

export function createPrincipal(db, { id = newId("principal"), kind = "service", ownerScope = "owner", displayName = "Scoped Principal", expiresAt = null, now = Date.now(), role = null, capabilities = [], resourceScope = "*", policyVersion = "v1" } = {}) {
  return tx(db, () => {
    if (!["owner", "service", "worker", "tool", "adapter", "verifier", "mcp", "provider"].includes(kind)) throw v1Error("VALIDATION_ERROR", "invalid principal kind");
    db.prepare("INSERT INTO ioais_v1_principals(id,principal_kind,owner_scope,display_name,status,expires_at,created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, kind, ownerScope, displayName, "active", expiresAt, now);
    if (role) {
      const caps = capabilities.length ? capabilities : (ROLE_CAPS[role] ?? []);
      db.prepare("INSERT INTO ioais_v1_principal_grants(id,principal_id,role,capabilities_json,resource_scope,policy_version,granted_at,expires_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(newId("grant"), id, role, JSON.stringify(caps), resourceScope, policyVersion, now, expiresAt);
    }
    appendAuditV1(db, { actor: "system", role: "system", action: "principal.create", targetRef: id, detail: { kind, role, resourceScope }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(id);
  });
}

export function revokePrincipal(db, { principalId, now = Date.now(), actor = "principal-owner", role = "owner" }) {
  return tx(db, () => {
    const p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
    if (!p) throw v1Error("NOT_FOUND", "principal not found");
    db.prepare("UPDATE ioais_v1_principals SET status='revoked' WHERE id=?").run(principalId);
    db.prepare("UPDATE ioais_v1_principal_grants SET revoked_at=? WHERE principal_id=? AND revoked_at IS NULL").run(now, principalId);
    appendAuditV1(db, { actor, role, action: "principal.revoke", targetRef: principalId, decision: "allowed", ts: now });
    return { revoked: true, principalId };
  });
}

function scopeMatches(grantScope, resourceScope) {
  if (grantScope === "*") return true;
  if (!resourceScope) return false;
  if (grantScope === resourceScope) return true;
  if (resourceScope.startsWith(grantScope + ":")) return true;
  if (resourceScope.startsWith(grantScope + "/")) return true;
  return grantScope.split(",").map((s) => s.trim()).some((g) => g === resourceScope || (g !== "" && resourceScope.startsWith(g + ":")));
}

function capMatches(caps, action, requiredCapability) {
  if (caps.includes("*")) return true;
  const checks = [action, requiredCapability].filter(Boolean);
  return checks.every((c) => caps.includes(c) || caps.includes(c.split(":")[0]) || caps.includes(c.split(".")[0] + ".*"));
}

export function authenticateToken(db, { token, url, now = Date.now() } = {}) {
  if (url !== undefined) assertNoTokenInUrl(url);
  if (!token || typeof token !== "string" || !token.startsWith(TOKEN_PREFIX)) throw v1Error("AUTH_REQUIRED", "bearer session token required");
  const tokenHash = hashText(`token:${token}`);
  const row = db.prepare("SELECT * FROM ioais_v1_auth_sessions WHERE token_hash=?").get(tokenHash);
  if (!row) throw v1Error("AUTH_DENIED", "invalid session token");
  if (row.revoked_at !== null) throw v1Error("AUTH_DENIED", "session revoked");
  if (row.expires_at <= now) throw v1Error("AUTH_EXPIRED", "session expired");
  const device = db.prepare("SELECT * FROM ioais_v1_devices WHERE id=?").get(row.device_id);
  if (!device || device.status !== "active") throw v1Error("AUTH_DENIED", "device revoked");
  return resolvePrincipalContext(db, { ownerScope: row.owner_scope, sessionId: row.id, deviceId: row.device_id, now });
}

export function resolvePrincipalContext(db, { ownerScope = "owner", sessionId = null, deviceId = null, now = Date.now(), principalId = null } = {}) {
  const owners = principalId
    ? db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").all(principalId)
    : db.prepare("SELECT * FROM ioais_v1_principals WHERE owner_scope=? AND status='active' ORDER BY CASE principal_kind WHEN 'owner' THEN 0 ELSE 1 END, created_at, id").all(ownerScope);
  if (!owners.length) throw v1Error("AUTHZ_DENIED", "no active principal for owner scope");
  // Owner session resolves to the owner principal; scoped tokens resolve to an explicit principal.
  const p = principalId ? owners[0] : owners.find((x) => x.principal_kind === "owner") ?? owners[0];
  if (p.status !== "active") throw v1Error("AUTHZ_DENIED", "principal inactive");
  if (p.expires_at !== null && p.expires_at <= now) throw v1Error("AUTH_EXPIRED", "principal expired");
  const grants = db.prepare("SELECT * FROM ioais_v1_principal_grants WHERE principal_id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)").all(p.id, now);
  if (!grants.length) throw v1Error("AUTHZ_DENIED", "no active grant");
  const roles = [...new Set(grants.map((g) => g.role))];
  const capabilities = [...new Set(grants.flatMap((g) => JSON.parse(g.capabilities_json || "[]")))];
  const scopes = grants.map((g) => g.resource_scope);
  return {
    principalId: p.id, kind: p.principal_kind, ownerScope: p.owner_scope, roles, capabilities,
    grants, resourceScopes: scopes, sessionId, deviceId, derivedServerSide: true,
  };
}

export function authorize(db, { principalId, action, resourceScope = "*", ownerScope = "owner", now = Date.now(), requiredCapability = null, auditDeny = true, actorRole = "principal" }) {
  let p = null, reason = null;
  try {
    if (!principalId) throw v1Error("AUTH_REQUIRED", "principal required");
    p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
    if (!p) { reason = "unknown_principal"; throw v1Error("AUTHZ_DENIED", "unknown principal"); }
    if (p.status !== "active") { reason = "principal_inactive"; throw v1Error("AUTHZ_DENIED", "principal inactive"); }
    if (p.owner_scope !== ownerScope) { reason = "owner_scope_mismatch"; throw v1Error("AUTHZ_DENIED", "owner scope mismatch"); }
    if (p.expires_at !== null && p.expires_at <= now) { reason = "principal_expired"; throw v1Error("AUTH_EXPIRED", "principal expired"); }
    if (OWNER_ONLY_ACTIONS.has(action) && p.principal_kind !== "owner") { reason = "owner_only_action"; throw v1Error("AUTHZ_DENIED", "owner action required"); }
    const grants = db.prepare("SELECT * FROM ioais_v1_principal_grants WHERE principal_id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)").all(principalId, now);
    if (!grants.length) { reason = "no_active_grant"; throw v1Error("AUTHZ_DENIED", "no active grant"); }
    const ok = grants.some((g) => scopeMatches(g.resource_scope, resourceScope) && capMatches(JSON.parse(g.capabilities_json || "[]"), action, requiredCapability));
    if (!ok) { reason = "capability_or_scope_denied"; throw v1Error("AUTHZ_DENIED", `action ${action} denied`); }
    return { allowed: true, principalId, action, resourceScope, roles: [...new Set(grants.map((g) => g.role))] };
  } catch (e) {
    if (auditDeny) {
      try {
        appendAuditV1(db, { actor: principalId ?? "anonymous", role: p?.principal_kind ?? actorRole, action: "authz.deny", targetRef: action, decision: "denied", detail: { action, resourceScope, reason: reason ?? e.code ?? "denied" }, ts: now });
      } catch {}
    }
    throw e;
  }
}

export function requireOwner(db, { principalId, action, ownerScope = "owner", now = Date.now(), resourceScope = "*" }) {
  const p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
  if (!p || p.principal_kind !== "owner" || p.status !== "active" || p.owner_scope !== ownerScope) throw v1Error("AUTHZ_DENIED", "owner principal required");
  return authorize(db, { principalId, action, ownerScope, now, resourceScope });
}

export { ROLE_CAPS, OWNER_ONLY_ACTIONS, PAIRING_FAIL_LIMIT };
