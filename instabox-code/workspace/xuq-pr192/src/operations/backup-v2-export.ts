import type { Env } from "../types";
import {
  BACKUP_V2_FORMAT,
  BACKUP_V2_VERSION,
  createBackupV2ManifestEntry,
  validateBackupV2Envelope
} from "./backup-v2-validation";

type Row = Record<string, unknown>;

const readRows = async (env: Env, sql: string, ownerId: string): Promise<Row[]> => {
  const result = await env.DB.prepare(sql).bind(ownerId).all<Row>();
  return result.results;
};

const excludedEntry = (category: string, count: number, reason: string) => ({
  category,
  reason: count > 0 ? `Excluded ${count} record(s): ${reason}` : reason
});

/**
 * Builds a read-only, owner-scoped v2 backup. Only explicitly portable,
 * non-executable records are exported. This function never writes to D1,
 * contacts providers, or exports owner/credential/approval authority.
 */
export async function buildBackupV2Envelope(env: Env, ownerId: string): Promise<Record<string, unknown>> {
  const [
    projects,
    shortcuts,
    allTasks,
    allAgents,
    allKnowledge,
    taskTemplates,
    accountProfiles,
    preferences,
    notificationPreferences
  ] = await Promise.all([
    readRows(env, "SELECT id, name, description, notes, icon, color, sort_order, kind, parent_id, status FROM projects WHERE owner_id = ? ORDER BY sort_order, id", ownerId),
    readRows(env, "SELECT s.id, s.project_id, s.title, s.url, s.category, s.description, s.favorite, s.sort_order, s.environment, s.provider FROM shortcuts s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ? ORDER BY s.project_id, s.sort_order, s.id", ownerId),
    readRows(env, "SELECT id, workspace_id, title, description, priority, due_at, sort_order, status FROM tasks WHERE owner_id = ? ORDER BY created_at, id", ownerId),
    readRows(env, "SELECT id, display_name, role, description, agent_type, status, provider_key, model_key, capabilities_json, operating_mode FROM agent_profiles WHERE owner_id = ? ORDER BY display_name, id", ownerId),
    readRows(env, "SELECT id, title, description, content, source_type, source_url, status, tags_json, current_version FROM knowledge_documents WHERE owner_id = ? ORDER BY updated_at, id", ownerId),
    readRows(env, "SELECT id, title, description, priority, due_offset_days FROM task_templates WHERE owner_id = ? ORDER BY created_at, id", ownerId),
    readRows(env, "SELECT organization_display_name, contact_label, timezone FROM admin_account_profiles WHERE owner_id = ?", ownerId),
    readRows(env, "SELECT theme, density, date_format, default_landing_view FROM admin_preferences WHERE owner_id = ?", ownerId),
    readRows(env, "SELECT in_app_tasks, in_app_approvals, in_app_security, in_app_automation FROM admin_notification_preferences WHERE owner_id = ?", ownerId)
  ]);

  const tasks = allTasks.filter((row) => row.status === "inbox");
  const agents = allAgents.filter((row) => row.status === "draft" && row.operating_mode === "manual_only");
  const knowledge = allKnowledge.filter((row) => row.status === "draft" && row.current_version === 1);

  const datasets: Record<string, Row[]> = {
    projects,
    shortcuts,
    tasks,
    agent_profiles: agents,
    knowledge_documents: knowledge,
    task_templates: taskTemplates,
    admin_account_profiles: accountProfiles.slice(0, 1),
    admin_preferences: preferences.slice(0, 1),
    admin_notification_preferences: notificationPreferences.slice(0, 1)
  };

  const manifest: Record<string, Awaited<ReturnType<typeof createBackupV2ManifestEntry>>> = {};
  for (const [name, rows] of Object.entries(datasets)) {
    manifest[name] = await createBackupV2ManifestEntry(rows);
  }

  const excluded = [
    excludedEntry("task_lifecycle", allTasks.length - tasks.length, "Only inbox tasks are portable; active, completed, and cancelled task state is excluded."),
    excludedEntry("agent_lifecycle", allAgents.length - agents.length, "Only draft/manual-only agent profiles are portable; active profiles and assignments are excluded."),
    excludedEntry("knowledge_lifecycle", allKnowledge.length - knowledge.length, "Only draft version-1 documents are portable; published, archived, and versioned documents are excluded."),
    { category: "provider_credentials", reason: "Credentials, provider connections, and secret references are never exported." },
    { category: "provider_resource_inventory", reason: "Provider connections, synchronized external resource inventory, and credential references are not portable in this backup." },
    { category: "approvals_and_memberships", reason: "Approval decisions, memberships, and access authority are never exported." },
    { category: "collaboration_and_messaging", reason: "AI Office membership/resources, conversations, messages, and collaboration events are not included." },
    { category: "orchestration_and_monitoring", reason: "Central Agent intakes, orchestration plans, analytics snapshots, monitoring incidents, and operational events are not included." },
    { category: "automation_and_mcp", reason: "Executable automation definitions, triggers, credentials, and external MCP configuration are never exported." },
    { category: "audit_and_history", reason: "Append-only events, execution history, and audit records are never exported." }
  ];

  const envelope = {
    format: BACKUP_V2_FORMAT,
    version: BACKUP_V2_VERSION,
    created_at: new Date().toISOString(),
    source_app: "XûQ Central Command Center",
    schema_version: 23,
    manifest,
    datasets,
    excluded,
    compatibility: { minimum_schema_version: 23, maximum_schema_version: 23 }
  };

  const validation = await validateBackupV2Envelope(envelope);
  if (!validation.valid) {
    throw new Error("backup_export_validation_failed:" + validation.errors.join(","));
  }
  return envelope;
}
