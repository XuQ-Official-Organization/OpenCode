import type { Env } from "../types";

type CountRow = { status?: string; priority?: string; provider_key?: string; resource_type?: string; count: number };

export interface AnalyticsOverview {
  generatedAt: string;
  totals: {
    tasks: number;
    openTasks: number;
    overdueTasks: number;
    agents: number;
    knowledgeDocuments: number;
    orchestrationPlans: number;
    taskRuns: number;
    providerConnections: number;
    discoveredResources: number;
    activityEvents7d: number;
  };
  tasksByStatus: CountRow[];
  tasksByPriority: CountRow[];
  agentsByStatus: CountRow[];
  knowledgeByStatus: CountRow[];
  plansByStatus: CountRow[];
  runsByStatus: CountRow[];
  connectionsByProvider: CountRow[];
  resourcesByProvider: CountRow[];
}

export async function getAnalyticsOverview(env: Env, ownerId: string): Promise<AnalyticsOverview> {
  const [
    tasksByStatus, tasksByPriority, overdue, agentsByStatus, knowledgeByStatus,
    plansByStatus, runsByStatus, connectionsByProvider, resourcesByProvider,
    taskEvents, taskRunEvents, agentEvents, knowledgeEvents, orchestrationEvents, providerAuditEvents,
    aiOfficeEvents, conversationEvents, automationEvents, aiProviderEvents, mcpEvents,
    monitoringIncidentEvents, adminAuditEvents, approvalEvents
  ] = await Promise.all([
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM tasks WHERE owner_id = ? GROUP BY status ORDER BY status").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT priority, COUNT(*) AS count FROM tasks WHERE owner_id = ? GROUP BY priority ORDER BY priority").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM tasks WHERE owner_id = ? AND due_at IS NOT NULL AND julianday(due_at) < julianday('now') AND status NOT IN ('completed','cancelled')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM agent_profiles WHERE owner_id = ? GROUP BY status ORDER BY status").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM knowledge_documents WHERE owner_id = ? GROUP BY status ORDER BY status").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM orchestration_plans WHERE owner_id = ? GROUP BY status ORDER BY status").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT status, COUNT(*) AS count FROM task_runs WHERE owner_id = ? GROUP BY status ORDER BY status").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT provider_key, status, COUNT(*) AS count FROM provider_connections WHERE owner_id = ? GROUP BY provider_key, status ORDER BY provider_key, status").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT provider_key, resource_type, COUNT(*) AS count FROM resource_inventory WHERE owner_id = ? GROUP BY provider_key, resource_type ORDER BY provider_key, resource_type").bind(ownerId).all<CountRow>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM task_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM task_run_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM agent_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM knowledge_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM orchestration_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM audit_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM ai_office_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM conversation_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM automation_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM ai_provider_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM mcp_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM monitoring_incident_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM admin_audit_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM action_approval_events WHERE owner_id = ? AND created_at >= datetime('now','-7 days')").bind(ownerId).first<{ count: number }>()
  ]);
  const sum = (rows: CountRow[]) => rows.reduce((total, row) => total + Number(row.count || 0), 0);
  const taskCount = sum(tasksByStatus.results);
  const openTasks = tasksByStatus.results
    .filter((row) => row.status !== "completed" && row.status !== "cancelled")
    .reduce((total, row) => total + Number(row.count || 0), 0);
  return {
    generatedAt: new Date().toISOString(),
    totals: {
      tasks: taskCount,
      openTasks,
      overdueTasks: Number(overdue?.count || 0),
      agents: sum(agentsByStatus.results),
      knowledgeDocuments: sum(knowledgeByStatus.results),
      orchestrationPlans: sum(plansByStatus.results),
      taskRuns: sum(runsByStatus.results),
      providerConnections: sum(connectionsByProvider.results),
      discoveredResources: sum(resourcesByProvider.results),
      activityEvents7d: Number(taskEvents?.count || 0) + Number(agentEvents?.count || 0) +
        Number(knowledgeEvents?.count || 0) + Number(orchestrationEvents?.count || 0) +
        Number(taskRunEvents?.count || 0) + Number(providerAuditEvents?.count || 0) +
        Number(aiOfficeEvents?.count || 0) + Number(conversationEvents?.count || 0) +
        Number(automationEvents?.count || 0) + Number(aiProviderEvents?.count || 0) +
        Number(mcpEvents?.count || 0) + Number(monitoringIncidentEvents?.count || 0) +
        Number(adminAuditEvents?.count || 0) + Number(approvalEvents?.count || 0)
    },
    tasksByStatus: tasksByStatus.results,
    tasksByPriority: tasksByPriority.results,
    agentsByStatus: agentsByStatus.results,
    knowledgeByStatus: knowledgeByStatus.results,
    plansByStatus: plansByStatus.results,
    runsByStatus: runsByStatus.results,
    connectionsByProvider: connectionsByProvider.results,
    resourcesByProvider: resourcesByProvider.results
  };
}

export interface ProjectAnalyticsRecord {
  project_id: string;
  project_name: string;
  project_status: string;
  total_tasks: number;
  open_tasks: number;
  blocked_tasks: number;
  overdue_tasks: number;
  completed_tasks: number;
  cancelled_tasks: number;
  completion_rate: number | null;
  last_task_activity: string | null;
}

/** Owner-scoped project metrics derived from canonical project and Task Engine records. */
export async function getProjectAnalytics(env: Env, ownerId: string): Promise<ProjectAnalyticsRecord[]> {
  const result = await env.DB.prepare(
    `SELECT p.id AS project_id, p.name AS project_name, p.status AS project_status,
      COUNT(t.id) AS total_tasks,
      SUM(CASE WHEN t.id IS NOT NULL AND t.status NOT IN ('completed','cancelled') THEN 1 ELSE 0 END) AS open_tasks,
      SUM(CASE WHEN t.status = 'blocked' THEN 1 ELSE 0 END) AS blocked_tasks,
      SUM(CASE WHEN t.due_at IS NOT NULL AND julianday(t.due_at) < julianday('now') AND t.status NOT IN ('completed','cancelled') THEN 1 ELSE 0 END) AS overdue_tasks,
      SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) AS completed_tasks,
      SUM(CASE WHEN t.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_tasks,
      MAX(t.updated_at) AS last_task_activity
     FROM projects p
     LEFT JOIN tasks t ON t.workspace_id = p.id AND t.owner_id = p.owner_id
     WHERE p.owner_id = ?
     GROUP BY p.id, p.name, p.status, p.sort_order
     ORDER BY p.sort_order, p.name COLLATE NOCASE`
  ).bind(ownerId).all<{
    project_id: string; project_name: string; project_status: string;
    total_tasks: number; open_tasks: number; blocked_tasks: number;
    overdue_tasks: number; completed_tasks: number; cancelled_tasks: number;
    last_task_activity: string | null;
  }>();
  return result.results.map((row) => {
    const total = Number(row.total_tasks || 0);
    const completed = Number(row.completed_tasks || 0);
    const cancelled = Number(row.cancelled_tasks || 0);
    const eligible = total - cancelled;
    return {
      ...row,
      total_tasks: total,
      open_tasks: Number(row.open_tasks || 0),
      blocked_tasks: Number(row.blocked_tasks || 0),
      overdue_tasks: Number(row.overdue_tasks || 0),
      completed_tasks: completed,
      cancelled_tasks: cancelled,
      completion_rate: eligible > 0 ? Math.round((completed / eligible) * 1000) / 10 : null
    };
  });
}
