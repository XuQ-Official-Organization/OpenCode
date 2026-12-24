import type { Env, WorkspaceRole } from "../types";

const WORKSPACE_ID = "xuq-central-command-center";

export type OrganizationBootstrapResult =
  | { status: "created"; organization_id: string }
  | { status: "already_initialized" }
  | { status: "not_authorized" }
  | { status: "unavailable" };

/**
 * One-time fail-closed bootstrap.
 *
 * Authorization is derived from the already-authenticated GitHub OAuth
 * session: the Worker verifies current active admin/owner membership in
 * XuQ-Official-Organization and assigns the owner role. A static subject
 * secret is deliberately not used because GitHub's numeric subject is the
 * authoritative, dynamically revalidated identity.
 */
export async function bootstrapXuqOrganization(
  env: Env,
  authenticatedSubject: string,
  authenticatedRole: WorkspaceRole
): Promise<OrganizationBootstrapResult> {
  if (authenticatedRole !== "owner" || !/^github:\d{1,20}$/.test(authenticatedSubject)) {
    return { status: "not_authorized" };
  }

  try {
    const existing = await env.DB.prepare(
      "SELECT id FROM organizations WHERE id = ? LIMIT 1"
    ).bind(WORKSPACE_ID).first<{ id: string }>();
    if (existing) return { status: "already_initialized" };

    const result = await env.DB.prepare(
      "INSERT INTO organizations (id, display_name, status, created_by_subject) SELECT ?, ?, 'active', ? WHERE NOT EXISTS (SELECT 1 FROM organizations WHERE id = ?)"
    ).bind(WORKSPACE_ID, "XûQ Central Command Center", authenticatedSubject, WORKSPACE_ID).run();

    if (Number(result.meta?.changes ?? 0) === 1) {
      return { status: "created", organization_id: WORKSPACE_ID };
    }

    const after = await env.DB.prepare(
      "SELECT id FROM organizations WHERE id = ? LIMIT 1"
    ).bind(WORKSPACE_ID).first<{ id: string }>();
    return after ? { status: "already_initialized" } : { status: "unavailable" };
  } catch {
    try {
      const after = await env.DB.prepare(
        "SELECT id FROM organizations WHERE id = ? LIMIT 1"
      ).bind(WORKSPACE_ID).first<{ id: string }>();
      return after ? { status: "already_initialized" } : { status: "unavailable" };
    } catch {
      return { status: "unavailable" };
    }
  }
}
