import type { Env } from "../types";

export interface DeleteProjectInput {
  ownerId: string;
  actorId: string;
  projectId: string;
  approvalId: string;
  now?: number;
}

export interface DeleteProjectResult {
  projectId: string;
  projectName: string;
  deletedShortcuts: number;
}

/**
 * Permanently delete an unreferenced leaf project only after an exact,
 * independently approved, one-use destructive approval. Approval consumption,
 * project deletion, and the append-only audit event share one D1 batch.
 */
export async function deleteProjectWithApproval(
  env: Env,
  input: DeleteProjectInput
): Promise<DeleteProjectResult> {
  const ownerId = input.ownerId.trim();
  const actorId = input.actorId.trim();
  const projectId = input.projectId.trim();
  const approvalId = input.approvalId.trim();
  if (!ownerId || !actorId || !projectId || !approvalId) {
    throw new Error("project_delete_approval_required");
  }

  const project = await env.DB.prepare(
    "SELECT id, name FROM projects WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(projectId, ownerId).first<{ id: string; name: string }>();
  if (!project) throw new Error("project_not_found");

  const [children, tasks, resources, dependencies, shortcuts] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS total FROM projects WHERE parent_id = ? AND owner_id = ?")
      .bind(projectId, ownerId).first<{ total: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM tasks WHERE workspace_id = ? AND owner_id = ?")
      .bind(projectId, ownerId).first<{ total: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM resource_inventory WHERE workspace_id = ? AND owner_id = ?")
      .bind(projectId, ownerId).first<{ total: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM project_dependencies WHERE owner_id = ? AND (project_id = ? OR depends_on_project_id = ?)")
      .bind(ownerId, projectId, projectId).first<{ total: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM shortcuts s JOIN projects p ON p.id = s.project_id WHERE p.id = ? AND p.owner_id = ?")
      .bind(projectId, ownerId).first<{ total: number }>()
  ]);

  const relationshipCounts = {
    children: Number(children?.total ?? 0),
    tasks: Number(tasks?.total ?? 0),
    resources: Number(resources?.total ?? 0),
    dependencies: Number(dependencies?.total ?? 0)
  };
  if (Object.values(relationshipCounts).some((count) => count > 0)) {
    throw new Error("project_delete_relationship_conflict");
  }

  const nowIso = new Date(input.now ?? Date.now()).toISOString();
  const deletedShortcuts = Number(shortcuts?.total ?? 0);
  const auditId = crypto.randomUUID();
  const details = JSON.stringify({
    project_name: project.name,
    deleted_shortcuts: deletedShortcuts,
    approval_id: approvalId,
    risk_level: "destructive",
    environment: "other"
  });

  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE action_approvals SET status = 'consumed', consumed_at = ?, consumed_by = ? " +
      "WHERE id = ? AND owner_id = ? AND requester_id = ? AND action = 'project.delete' " +
      "AND target_type = 'project' AND target_id = ? AND risk_level = 'destructive' " +
      "AND environment = 'other' AND status = 'approved' AND consumed_at IS NULL AND expires_at > ? " +
      "AND approver_id IS NOT NULL AND approver_id <> requester_id " +
      "AND EXISTS (SELECT 1 FROM organization_memberships approver JOIN organizations approver_org ON approver_org.id = approver.organization_id WHERE approver.organization_id = ? " +
      "AND approver.subject_id = action_approvals.approver_id AND approver.role = 'owner' AND approver.status = 'active' AND approver_org.status = 'active') " +
      "AND EXISTS (SELECT 1 FROM organization_memberships actor JOIN organizations actor_org ON actor_org.id = actor.organization_id WHERE actor.organization_id = ? " +
      "AND actor.subject_id = ? AND actor.status = 'active' AND actor_org.status = 'active') " +
      "AND EXISTS (SELECT 1 FROM projects WHERE id = ? AND owner_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM projects WHERE parent_id = ? AND owner_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM tasks WHERE workspace_id = ? AND owner_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM resource_inventory WHERE workspace_id = ? AND owner_id = ?) " +
      "AND NOT EXISTS (SELECT 1 FROM project_dependencies WHERE owner_id = ? AND (project_id = ? OR depends_on_project_id = ?))"
    ).bind(
      nowIso, actorId, approvalId, ownerId, actorId, projectId, nowIso,
      ownerId, ownerId, actorId, projectId, ownerId,
      projectId, ownerId, projectId, ownerId, projectId, ownerId,
      ownerId, projectId, projectId
    ),
    env.DB.prepare(
      "DELETE FROM projects WHERE id = ? AND owner_id = ? AND EXISTS (" +
      "SELECT 1 FROM action_approvals WHERE id = ? AND owner_id = ? AND requester_id = ? " +
      "AND action = 'project.delete' AND target_type = 'project' AND target_id = ? " +
      "AND risk_level = 'destructive' AND environment = 'other' AND status = 'consumed' AND consumed_by = ?)"
    ).bind(projectId, ownerId, approvalId, ownerId, actorId, projectId, actorId),
    env.DB.prepare(
      "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, correlation_id, details_json) " +
      "SELECT ?, ?, ?, 'project.deleted', 'project', ?, NULL, 'succeeded', NULL, ? WHERE changes() = 1"
    ).bind(auditId, ownerId, actorId, projectId, details)
  ]);

  if (Number(results[0]?.meta?.changes ?? 0) !== 1) {
    const [currentChildren, currentTasks, currentResources, currentDependencies] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS total FROM projects WHERE parent_id = ? AND owner_id = ?").bind(projectId, ownerId).first<{ total: number }>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM tasks WHERE workspace_id = ? AND owner_id = ?").bind(projectId, ownerId).first<{ total: number }>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM resource_inventory WHERE workspace_id = ? AND owner_id = ?").bind(projectId, ownerId).first<{ total: number }>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM project_dependencies WHERE owner_id = ? AND (project_id = ? OR depends_on_project_id = ?)").bind(ownerId, projectId, projectId).first<{ total: number }>()
    ]);
    if ([currentChildren, currentTasks, currentResources, currentDependencies].some((row) => Number(row?.total ?? 0) > 0)) {
      throw new Error("project_delete_relationship_conflict");
    }
    throw new Error("project_delete_approval_invalid");
  }
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) throw new Error("project_delete_conflict");
  if (Number(results[2]?.meta?.changes ?? 0) !== 1) throw new Error("project_delete_audit_failed");

  return { projectId, projectName: project.name, deletedShortcuts };
}
