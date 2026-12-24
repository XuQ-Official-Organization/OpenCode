import type { Env } from "../types";

export type OrganizationRole = "owner" | "administrator" | "operator" | "viewer";
export type OrganizationPermission = "organization:read" | "organization:operate" | "organization:administer" | "organization:own";

export interface ActiveOrganizationMembership {
  organization_id: string;
  organization_name: string;
  subject_id: string;
  role: OrganizationRole;
  membership_status: "active";
  organization_status: "active";
}

/**
 * List every active tenant membership belonging to the verified Access subject.
 * This is the safe discovery path for accounts that belong to multiple tenants.
 */
export async function listActiveOrganizationMemberships(
  env: Env,
  authenticatedSubjectId: string
): Promise<ActiveOrganizationMembership[]> {
  if (!authenticatedSubjectId || authenticatedSubjectId.length > 255) return [];
  const result = await env.DB.prepare(
    "SELECT o.id AS organization_id, o.display_name AS organization_name, o.status AS organization_status, m.subject_id, m.role, m.status AS membership_status FROM organizations o JOIN organization_memberships m ON m.organization_id = o.id WHERE m.subject_id = ? AND o.status = 'active' AND m.status = 'active' ORDER BY o.display_name, o.id LIMIT 100"
  ).bind(authenticatedSubjectId).all<{
    organization_id: string;
    organization_name: string;
    organization_status: string;
    subject_id: string;
    role: string;
    membership_status: string;
  }>();
  return result.results
    .filter((row) => row.organization_status === "active" && row.membership_status === "active" && Object.hasOwn(ROLE_PERMISSIONS, row.role))
    .map((row) => ({
      organization_id: row.organization_id,
      organization_name: row.organization_name,
      subject_id: row.subject_id,
      role: row.role as OrganizationRole,
      membership_status: "active" as const,
      organization_status: "active" as const
    }));
}

/**
 * Resolve the authenticated subject's tenant without trusting a browser-supplied
 * organization ID. A subject with zero or multiple active organizations has no
 * implicit tenant context and must be handled by an explicit tenant-selection
 * flow; never silently choose the first matching organization.
 */
export async function resolveUniqueActiveOrganizationMembership(
  env: Env,
  authenticatedSubjectId: string
): Promise<ActiveOrganizationMembership | null> {
  if (!authenticatedSubjectId || authenticatedSubjectId.length > 255) return null;

  const result = await env.DB.prepare(
    "SELECT o.id AS organization_id, o.display_name AS organization_name, o.status AS organization_status, m.subject_id, m.role, m.status AS membership_status FROM organizations o JOIN organization_memberships m ON m.organization_id = o.id WHERE m.subject_id = ? AND o.status = 'active' AND m.status = 'active' ORDER BY o.id LIMIT 2"
  ).bind(authenticatedSubjectId).all<{
    organization_id: string;
    organization_name: string;
    organization_status: string;
    subject_id: string;
    role: string;
    membership_status: string;
  }>();

  if (result.results.length !== 1) return null;
  const row = result.results[0]!;
  if (!Object.hasOwn(ROLE_PERMISSIONS, row.role)) return null;

  return {
    organization_id: row.organization_id,
    organization_name: row.organization_name,
    subject_id: row.subject_id,
    role: row.role as OrganizationRole,
    membership_status: "active",
    organization_status: "active"
  };
}

const ROLE_PERMISSIONS: Record<OrganizationRole, readonly OrganizationPermission[]> = {
  owner: ["organization:read", "organization:operate", "organization:administer", "organization:own"],
  administrator: ["organization:read", "organization:operate", "organization:administer"],
  operator: ["organization:read", "organization:operate"],
  viewer: ["organization:read"]
};

/**
 * Resolve membership only from the verified Access subject supplied by the
 * authentication boundary. Never accept a browser-supplied subject identifier.
 * Suspended organizations and all non-active memberships fail closed.
 */
export async function resolveActiveOrganizationMembership(
  env: Env,
  organizationId: string,
  authenticatedSubjectId: string
): Promise<ActiveOrganizationMembership | null> {
  if (!organizationId || organizationId.length > 80 ||
      !authenticatedSubjectId || authenticatedSubjectId.length > 255) return null;

  const row = await env.DB.prepare(
    "SELECT o.id AS organization_id, o.display_name AS organization_name, o.status AS organization_status, m.subject_id, m.role, m.status AS membership_status FROM organizations o JOIN organization_memberships m ON m.organization_id = o.id WHERE o.id = ? AND m.subject_id = ? LIMIT 1"
  ).bind(organizationId, authenticatedSubjectId).first<{
    organization_id: string;
    organization_name: string;
    organization_status: string;
    subject_id: string;
    role: string;
    membership_status: string;
  }>();

  if (!row || row.organization_status !== "active" || row.membership_status !== "active" ||
      !Object.hasOwn(ROLE_PERMISSIONS, row.role)) return null;

  return {
    organization_id: row.organization_id,
    organization_name: row.organization_name,
    subject_id: row.subject_id,
    role: row.role as OrganizationRole,
    membership_status: "active",
    organization_status: "active"
  };
}

export function organizationRoleAllows(
  role: OrganizationRole,
  permission: OrganizationPermission
): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** Resolve and authorize in one fail-closed operation for future tenant routes. */
export async function authorizeOrganizationPermission(
  env: Env,
  organizationId: string,
  authenticatedSubjectId: string,
  permission: OrganizationPermission
): Promise<ActiveOrganizationMembership | null> {
  const membership = await resolveActiveOrganizationMembership(env, organizationId, authenticatedSubjectId);
  if (!membership || !organizationRoleAllows(membership.role, permission)) return null;
  return membership;
}


export interface OrganizationMemberRecord {
  subject_id: string;
  role: OrganizationRole;
  status: "invited" | "active" | "suspended" | "revoked";
  invited_by_subject: string | null;
  joined_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function listOrganizationMembers(
  env: Env,
  organizationId: string,
  authenticatedSubjectId: string
): Promise<OrganizationMemberRecord[]> {
  const actor = await authorizeOrganizationPermission(
    env, organizationId, authenticatedSubjectId, "organization:administer"
  );
  if (!actor) throw new Error("organization_permission_denied");
  const result = await env.DB.prepare(
    "SELECT subject_id, role, status, invited_by_subject, joined_at, created_at, updated_at FROM organization_memberships WHERE organization_id = ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'administrator' THEN 1 WHEN 'operator' THEN 2 ELSE 3 END, created_at, subject_id LIMIT 500"
  ).bind(organizationId).all<OrganizationMemberRecord>();
  return result.results;
}

export async function updateOrganizationMembership(
  env: Env,
  input: {
    organizationId: string;
    actorSubjectId: string;
    targetSubjectId: string;
    role: OrganizationRole;
    status: "active" | "suspended" | "revoked";
  }
): Promise<boolean> {
  const actor = await authorizeOrganizationPermission(
    env, input.organizationId, input.actorSubjectId, "organization:administer"
  );
  if (!actor) throw new Error("organization_permission_denied");
  if (!input.targetSubjectId || input.targetSubjectId.length > 255 ||
      !["owner", "administrator", "operator", "viewer"].includes(input.role) ||
      !["active", "suspended", "revoked"].includes(input.status)) {
    throw new Error("organization_membership_update_invalid");
  }

  const target = await env.DB.prepare(
    "SELECT subject_id, role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ? LIMIT 1"
  ).bind(input.organizationId, input.targetSubjectId).first<{
    subject_id: string; role: string; status: string;
  }>();
  if (!target || target.status === "invited" || target.status === "revoked") return false;

  if (actor.role !== "owner") {
    if (target.role === "owner" || target.role === "administrator" ||
        input.role === "owner" || input.role === "administrator") {
      throw new Error("organization_membership_role_forbidden");
    }
    if (input.actorSubjectId === input.targetSubjectId) {
      throw new Error("organization_membership_self_change_forbidden");
    }
  }

  try {
    const results = await env.DB.batch([
      env.DB.prepare(
        "UPDATE organization_memberships SET role = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE organization_id = ? AND subject_id = ? AND status IN ('active','suspended') AND role = ? AND status = ? AND EXISTS (SELECT 1 FROM organization_memberships actor JOIN organizations org ON org.id = actor.organization_id WHERE actor.organization_id = ? AND actor.subject_id = ? AND actor.status = 'active' AND org.status = 'active' AND (actor.role = 'owner' OR (actor.role = 'administrator' AND actor.subject_id <> ? AND organization_memberships.role NOT IN ('owner','administrator') AND ? NOT IN ('owner','administrator'))))"
      ).bind(input.role, input.status, input.organizationId, input.targetSubjectId, target.role, target.status, input.organizationId, input.actorSubjectId, input.targetSubjectId, input.role),
      env.DB.prepare(
        "INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, target_subject, details_json) SELECT ?, ?, ?, 'organization.membership.updated', ?, ? WHERE changes() = 1"
      ).bind(
        crypto.randomUUID(), input.organizationId, input.actorSubjectId, input.targetSubjectId,
        JSON.stringify({ previous_role: target.role, previous_status: target.status, role: input.role, status: input.status })
      )
    ]);
    if (Number(results[0]?.meta?.changes ?? 0) !== 1) return false;
    if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
      throw new Error("organization_membership_audit_failed");
    }
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("organization must retain at least one active owner")) {
      throw new Error("organization_last_owner_required");
    }
    throw error;
  }
}

export async function listOrganizationAuditEvents(
  env: Env,
  organizationId: string,
  authenticatedSubjectId: string
): Promise<Array<Record<string, unknown>>> {
  const actor = await authorizeOrganizationPermission(
    env, organizationId, authenticatedSubjectId, "organization:administer"
  );
  if (!actor) throw new Error("organization_permission_denied");
  const result = await env.DB.prepare(
    "SELECT id, actor_subject, event_type, target_subject, details_json, created_at FROM organization_audit_events WHERE organization_id = ? ORDER BY created_at DESC, id DESC LIMIT 200"
  ).bind(organizationId).all<Record<string, unknown>>();
  return result.results.map((event) => {
    let details: unknown = {};
    try {
      const parsed = JSON.parse(String(event.details_json ?? "{}"));
      details = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch { details = {}; }
    return { ...event, details };
  });
}
