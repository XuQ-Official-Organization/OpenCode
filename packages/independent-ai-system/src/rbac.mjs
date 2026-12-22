// Centralized RBAC (single permission system). No per-module auth.
export const ROLES = ["owner", "administrator", "operator", "viewer", "worker", "verifier", "scheduler"];

const PERMISSIONS = {
  owner: ["*"],
  administrator: ["identity.manage", "project.manage", "task.manage", "approval.request", "memory.manage", "audit.read"],
  operator: ["task.manage", "approval.request", "memory.manage", "audit.read", "provider.probe"],
  viewer: ["task.read", "memory.read", "audit.read", "approval.read"],
  worker: ["task.execute.leased"],
  verifier: ["verification.execute.leased"],
  scheduler: ["task.enqueue", "task.claim", "verification.request", "completion.authorize"],
};

export function rolesOf(db, identityId, scope = "global") {
  return db.prepare("SELECT role FROM ioais_memberships WHERE identity_id=? AND scope=?").all(identityId, scope).map((r) => r.role);
}
export function permissionsOf(db, identityId, scope = "global") {
  const set = new Set();
  for (const role of rolesOf(db, identityId, scope)) for (const p of PERMISSIONS[role] ?? []) set.add(p);
  return set;
}
export function can(db, identityId, permission, scope = "global") {
  const perms = permissionsOf(db, identityId, scope);
  return perms.has("*") || perms.has(permission);
}
export function requirePermission(db, identityId, permission, scope = "global") {
  if (!can(db, identityId, permission, scope)) {
    const e = new Error(`identity ${identityId} lacks permission ${permission}`);
    e.code = "APPROVAL_REQUIRED"; e.permission = permission; throw e;
  }
}
export function grant(db, { identityId, role, scope = "global", grantedBy = null, now = Date.now() }) {
  if (!ROLES.includes(role)) throw new Error(`unknown role ${role}`);
  db.prepare("INSERT OR IGNORE INTO ioais_memberships(identity_id,role,scope,granted_by,created_at) VALUES (?,?,?,?,?)")
    .run(identityId, role, scope, grantedBy, now);
}
