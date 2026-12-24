import type { Env } from "../types";

export type AgentStatus = "draft" | "available" | "paused" | "archived";
export type AgentType = "ai" | "human" | "system";
export type AgentOperatingMode = "manual_only" | "approval_required";
export type AssignmentStatus = "proposed" | "accepted" | "declined" | "cancelled" | "completed";

export interface AgentRecord {
  id: string;
  owner_id: string;
  display_name: string;
  role: string;
  description: string;
  agent_type: AgentType;
  status: AgentStatus;
  provider_key: string | null;
  model_key: string | null;
  capabilities_json: string;
  operating_mode: AgentOperatingMode;
  created_at: string;
  updated_at: string;
}

export interface CreateAgentInput {
  displayName: string;
  role: string;
  description?: string;
  agentType?: AgentType;
  providerKey?: string | null;
  modelKey?: string | null;
  capabilities?: string[];
  operatingMode?: AgentOperatingMode;
}

export const AGENT_STATUSES = new Set<AgentStatus>(["draft", "available", "paused", "archived"]);
export const AGENT_TYPES = new Set<AgentType>(["ai", "human", "system"]);
export const AGENT_OPERATING_MODES = new Set<AgentOperatingMode>(["manual_only", "approval_required"]);
export const ASSIGNMENT_STATUSES = new Set<AssignmentStatus>(["proposed", "accepted", "declined", "cancelled", "completed"]);
export const ASSIGNMENT_TRANSITIONS: Record<AssignmentStatus, readonly AssignmentStatus[]> = {
  proposed: ["accepted", "declined", "cancelled"],
  accepted: ["completed", "cancelled"],
  declined: [],
  cancelled: [],
  completed: []
};

export const AGENT_STATUS_TRANSITIONS: Record<AgentStatus, readonly AgentStatus[]> = {
  draft: ["available", "paused", "archived"],
  available: ["paused", "archived"],
  paused: ["available", "archived"],
  archived: []
};
export const canTransitionAgentStatus = (from: AgentStatus, to: AgentStatus): boolean => from === to || AGENT_STATUS_TRANSITIONS[from].includes(to);
export const canTransitionAssignmentStatus = (from: AssignmentStatus, to: AssignmentStatus): boolean => from === to || ASSIGNMENT_TRANSITIONS[from].includes(to);

export async function listAgents(env: Env, ownerId: string): Promise<AgentRecord[]> {
  const result = await env.DB.prepare(
    "SELECT * FROM agent_profiles WHERE owner_id = ? ORDER BY CASE status WHEN 'available' THEN 0 WHEN 'draft' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, display_name"
  ).bind(ownerId).all<AgentRecord>();
  return result.results;
}

export async function createAgent(
  env: Env, ownerId: string, actorId: string, input: CreateAgentInput
): Promise<AgentRecord> {
  const displayName = input.displayName.trim();
  const role = input.role.trim();
  const description = (input.description ?? "").trim();
  const agentType = input.agentType ?? "ai";
  const operatingMode = input.operatingMode ?? "manual_only";
  const providerKey = input.providerKey?.trim() || null;
  const modelKey = input.modelKey?.trim() || null;
  const capabilities = Array.isArray(input.capabilities)
    ? [...new Set(input.capabilities.map((item) => item.trim()).filter(Boolean))].slice(0, 20)
    : [];
  if (displayName.length < 1 || displayName.length > 100) throw new Error("agent_name_invalid");
  if (role.length < 1 || role.length > 80) throw new Error("agent_role_invalid");
  if (description.length > 2000) throw new Error("agent_description_invalid");
  if (!AGENT_TYPES.has(agentType)) throw new Error("agent_type_invalid");
  if (!AGENT_OPERATING_MODES.has(operatingMode)) throw new Error("agent_mode_invalid");
  if (providerKey && !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(providerKey)) throw new Error("agent_provider_invalid");
  if (modelKey && !/^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(modelKey)) throw new Error("agent_model_invalid");
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO agent_profiles (id, owner_id, display_name, role, description, agent_type, provider_key, model_key, capabilities_json, operating_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, ownerId, displayName, role, description, agentType, providerKey, modelKey, JSON.stringify(capabilities), operatingMode),
    env.DB.prepare(
      "INSERT INTO agent_events (id, owner_id, agent_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, "agent.created",
      JSON.stringify({ agent_type: agentType, status: "draft", operating_mode: operatingMode, capabilities }))
  ]);
  const agent = await env.DB.prepare("SELECT * FROM agent_profiles WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<AgentRecord>();
  if (!agent) throw new Error("agent_create_failed");
  return agent;
}

export async function updateAgentStatus(
  env: Env, ownerId: string, actorId: string, agentId: string, status: AgentStatus
): Promise<AgentRecord | null> {
  if (!AGENT_STATUSES.has(status)) throw new Error("agent_status_invalid");
  const current = await env.DB.prepare("SELECT * FROM agent_profiles WHERE id = ? AND owner_id = ?")
    .bind(agentId, ownerId).first<AgentRecord>();
  if (!current) return null;
  if (!canTransitionAgentStatus(current.status, status)) throw new Error("agent_status_transition_invalid");
  if (status !== current.status) {
    const results = await env.DB.batch([
      env.DB.prepare(
        "UPDATE agent_profiles SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?"
      ).bind(status, agentId, ownerId, current.status),
      env.DB.prepare(
        "INSERT INTO agent_events (id, owner_id, agent_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
      ).bind(crypto.randomUUID(), ownerId, agentId, actorId, "agent.status.changed",
        JSON.stringify({ from: current.status, to: status }))
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("agent_status_conflict");
  }
  return await env.DB.prepare("SELECT * FROM agent_profiles WHERE id = ? AND owner_id = ?")
    .bind(agentId, ownerId).first<AgentRecord>();
}

export async function listAgentAssignments(
  env: Env, ownerId: string, taskId?: string
): Promise<Array<Record<string, unknown>>> {
  const result = taskId
    ? await env.DB.prepare(
      "SELECT x.id, x.task_id, x.agent_id, a.display_name AS agent_name, x.status, x.notes, x.assigned_by, x.created_at, x.updated_at FROM agent_assignments x JOIN tasks t ON t.id = x.task_id JOIN agent_profiles a ON a.id = x.agent_id WHERE x.owner_id = ? AND x.task_id = ? AND t.owner_id = ? AND a.owner_id = ? ORDER BY x.created_at DESC"
    ).bind(ownerId, taskId, ownerId, ownerId).all<Record<string, unknown>>()
    : await env.DB.prepare(
      "SELECT x.id, x.task_id, x.agent_id, a.display_name AS agent_name, x.status, x.notes, x.assigned_by, x.created_at, x.updated_at FROM agent_assignments x JOIN tasks t ON t.id = x.task_id JOIN agent_profiles a ON a.id = x.agent_id WHERE x.owner_id = ? AND t.owner_id = ? AND a.owner_id = ? ORDER BY x.created_at DESC LIMIT 100"
    ).bind(ownerId, ownerId, ownerId).all<Record<string, unknown>>();
  return result.results;
}

export async function assignAgentToTask(
  env: Env, ownerId: string, actorId: string, taskId: string, agentId: string, notes = ""
): Promise<Record<string, unknown>> {
  const [task, agent] = await Promise.all([
    env.DB.prepare("SELECT id, status FROM tasks WHERE id = ? AND owner_id = ?").bind(taskId, ownerId).first<{ id: string; status: string }>(),
    env.DB.prepare("SELECT id, status FROM agent_profiles WHERE id = ? AND owner_id = ?").bind(agentId, ownerId).first<{ id: string; status: AgentStatus }>()
  ]);
  if (!task || !agent) throw new Error("agent_assignment_target_not_found");
  if (task.status === "completed" || task.status === "cancelled") throw new Error("agent_assignment_task_terminal");
  if (task.status === "blocked") throw new Error("agent_assignment_task_blocked");
  if (agent.status !== "available") throw new Error("agent_not_available");
  const open = await env.DB.prepare(
    "SELECT id FROM agent_assignments WHERE owner_id = ? AND task_id = ? AND status IN ('proposed','accepted')"
  ).bind(ownerId, taskId).first<{ id: string }>();
  if (open) throw new Error("task_already_assigned");
  const assignmentId = crypto.randomUUID();
  try {
    // The database trigger records the assignment event in the same transaction as this insert.
    await env.DB.prepare(
      "INSERT INTO agent_assignments (id, owner_id, task_id, agent_id, status, assigned_by, updated_by, notes) VALUES (?, ?, ?, ?, 'proposed', ?, ?, ?)"
    ).bind(assignmentId, ownerId, taskId, agentId, actorId, actorId, notes.trim().slice(0, 1000)).run();
  } catch (error) {
    const raced = await env.DB.prepare(
      "SELECT id FROM agent_assignments WHERE owner_id = ? AND task_id = ? AND status IN ('proposed','accepted')"
    ).bind(ownerId, taskId).first<{ id: string }>();
    if (raced) throw new Error("task_already_assigned");
    const databaseMessage = error instanceof Error ? error.message : String(error);
    if (databaseMessage.includes("agent assignment task is blocked")) {
      throw new Error("agent_assignment_task_blocked");
    }
    throw error;
  }
  const assignment = await env.DB.prepare(
    "SELECT x.id, x.task_id, x.agent_id, a.display_name AS agent_name, x.status, x.notes, x.assigned_by, x.created_at, x.updated_at FROM agent_assignments x JOIN agent_profiles a ON a.id = x.agent_id WHERE x.id = ? AND x.owner_id = ? AND a.owner_id = ?"
  ).bind(assignmentId, ownerId, ownerId).first<Record<string, unknown>>();
  if (!assignment) throw new Error("agent_assignment_failed");
  return assignment;
}

export async function updateAgentAssignment(
  env: Env, ownerId: string, actorId: string, assignmentId: string, status: AssignmentStatus
): Promise<Record<string, unknown> | null> {
  if (!ASSIGNMENT_STATUSES.has(status)) throw new Error("agent_assignment_status_invalid");
  const current = await env.DB.prepare(
    "SELECT id, task_id, agent_id, status FROM agent_assignments WHERE id = ? AND owner_id = ?"
  ).bind(assignmentId, ownerId).first<{ id: string; task_id: string; agent_id: string; status: AssignmentStatus }>();
  if (!current) return null;
  if (status !== current.status && !canTransitionAssignmentStatus(current.status, status)) {
    throw new Error("agent_assignment_transition_invalid");
  }
  if (status !== current.status) {
    // The database status trigger appends the audit event in this same atomic update.
    const result = await env.DB.prepare(
      "UPDATE agent_assignments SET status = ?, updated_at = CURRENT_TIMESTAMP, updated_by = ? WHERE id = ? AND owner_id = ? AND status = ?"
    ).bind(status, actorId, assignmentId, ownerId, current.status).run();
    if ((result.meta?.changes ?? 0) !== 1) throw new Error("agent_assignment_conflict");
  }
  return await env.DB.prepare(
    "SELECT x.id, x.task_id, x.agent_id, a.display_name AS agent_name, x.status, x.notes, x.assigned_by, x.created_at, x.updated_at FROM agent_assignments x JOIN agent_profiles a ON a.id = x.agent_id WHERE x.id = ? AND x.owner_id = ? AND a.owner_id = ?"
  ).bind(assignmentId, ownerId, ownerId).first<Record<string, unknown>>();
}

export async function listAgentEvents(
  env: Env, ownerId: string, limitInput = 50, offsetInput = 0
): Promise<Array<Record<string, unknown>>> {
  const limit = Number.isSafeInteger(limitInput) ? Math.min(Math.max(limitInput, 1), 100) : 50;
  const offset = Number.isSafeInteger(offsetInput) ? Math.min(Math.max(offsetInput, 0), 1_000_000) : 0;
  const result = await env.DB.prepare(
    "SELECT id, agent_id, task_id, assignment_id, actor_id, event_type, details_json, created_at FROM agent_events WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?"
  ).bind(ownerId, limit, offset).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { ...row, details };
  });
}

export interface AgentPerformanceRecord {
  agent_id: string;
  agent_name: string;
  agent_status: AgentStatus;
  total_assignments: number;
  open_assignments: number;
  completed_assignments: number;
  declined_assignments: number;
  cancelled_assignments: number;
  resolved_assignments: number;
  completion_rate: number | null;
  last_assignment_activity: string | null;
}

/**
 * Assignment-outcome reporting only. It does not infer model quality, execution
 * latency, or autonomous agent performance because no agent execution telemetry
 * is currently collected by this manual-only workspace.
 */
export async function getAgentPerformanceOverview(
  env: Env, ownerId: string
): Promise<AgentPerformanceRecord[]> {
  const result = await env.DB.prepare(
    `SELECT a.id AS agent_id, a.display_name AS agent_name, a.status AS agent_status,
      COUNT(x.id) AS total_assignments,
      SUM(CASE WHEN x.status IN ('proposed','accepted') THEN 1 ELSE 0 END) AS open_assignments,
      SUM(CASE WHEN x.status = 'completed' THEN 1 ELSE 0 END) AS completed_assignments,
      SUM(CASE WHEN x.status = 'declined' THEN 1 ELSE 0 END) AS declined_assignments,
      SUM(CASE WHEN x.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_assignments,
      MAX(x.updated_at) AS last_assignment_activity
     FROM agent_profiles a
     LEFT JOIN agent_assignments x ON x.agent_id = a.id AND x.owner_id = a.owner_id
     WHERE a.owner_id = ?
     GROUP BY a.id, a.display_name, a.status
     ORDER BY a.display_name COLLATE NOCASE`
  ).bind(ownerId).all<{
    agent_id: string; agent_name: string; agent_status: AgentStatus;
    total_assignments: number; open_assignments: number; completed_assignments: number;
    declined_assignments: number; cancelled_assignments: number; last_assignment_activity: string | null;
  }>();
  return result.results.map((row) => {
    const completed = Number(row.completed_assignments || 0);
    const declined = Number(row.declined_assignments || 0);
    const cancelled = Number(row.cancelled_assignments || 0);
    const resolved = completed + declined + cancelled;
    return {
      ...row,
      total_assignments: Number(row.total_assignments || 0),
      open_assignments: Number(row.open_assignments || 0),
      completed_assignments: completed,
      declined_assignments: declined,
      cancelled_assignments: cancelled,
      resolved_assignments: resolved,
      completion_rate: resolved ? Math.round((completed / resolved) * 1000) / 10 : null
    };
  });
}

export interface TaskRoutingCandidate {
  agent_id: string;
  agent_name: string;
  role: string;
  open_assignments: number;
  matched_capabilities: string[];
  match_score: number;
  recommended: boolean;
  recommendation_reason: string;
}

export interface TaskRoutingPreview {
  task: { id: string; title: string; description: string; priority: string; status: string };
  candidate_count: number;
  suggested_agent_id: string | null;
  candidates: TaskRoutingCandidate[];
  routing_mode: "preview_only";
  automatic_assignment: false;
  execution_allowed: false;
  generated_at: string;
}

const normalizeRoutingText = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function buildTaskRoutingPreview(
  task: { id: string; title: string; description: string; priority: string; status: string },
  agents: readonly { id: string; display_name: string; role: string; capabilities_json: string }[],
  openAssignmentCounts: ReadonlyMap<string, number>
): TaskRoutingPreview {
  const taskText = " " + normalizeRoutingText(task.title + " " + task.description) + " ";
  const candidates = agents.map((agent) => {
    let capabilities: unknown = [];
    try { capabilities = JSON.parse(agent.capabilities_json || "[]"); } catch { capabilities = []; }
    const declared = Array.isArray(capabilities)
      ? capabilities.filter((item): item is string => typeof item === "string").slice(0, 20)
      : [];
    const matchedCapabilities = declared.filter((capability) => {
      const normalized = normalizeRoutingText(capability);
      return normalized.length > 0 && taskText.includes(" " + normalized + " ");
    });
    const role = normalizeRoutingText(agent.role);
    const roleMatch = role.length > 0 && taskText.includes(" " + role + " ");
    const openAssignments = openAssignmentCounts.get(agent.id) ?? 0;
    const matchScore = matchedCapabilities.length * 10 + (roleMatch ? 2 : 0);
    const reason = matchedCapabilities.length
      ? "Matched declared capabilities: " + matchedCapabilities.join(", ") + (roleMatch ? "; role also matches." : ".")
      : roleMatch
        ? "Role text matches the task; no declared capability matched."
        : "No exact declared capability or role match; workload is only a tie-breaker.";
    return {
      agent_id: agent.id,
      agent_name: agent.display_name,
      role: agent.role,
      open_assignments: openAssignments,
      matched_capabilities: matchedCapabilities,
      match_score: matchScore,
      recommended: false,
      recommendation_reason: reason
    };
  }).sort((a, b) => b.match_score - a.match_score || a.open_assignments - b.open_assignments ||
    a.agent_name.localeCompare(b.agent_name));
  const recommended = candidates.find((item) => item.match_score > 0);
  if (recommended) recommended.recommended = true;
  return {
    task,
    candidate_count: candidates.length,
    suggested_agent_id: recommended?.agent_id ?? null,
    candidates,
    routing_mode: "preview_only",
    automatic_assignment: false,
    execution_allowed: false,
    generated_at: new Date().toISOString()
  };
}

export async function getTaskRoutingPreview(
  env: Env, ownerId: string, taskId: string
): Promise<TaskRoutingPreview> {
  const task = await env.DB.prepare(
    "SELECT id, title, description, priority, status FROM tasks WHERE id = ? AND owner_id = ?"
  ).bind(taskId, ownerId).first<{ id: string; title: string; description: string; priority: string; status: string }>();
  if (!task) throw new Error("task_not_found");
  const [agents, assignments] = await Promise.all([
    env.DB.prepare(
      "SELECT id, display_name, role, capabilities_json FROM agent_profiles WHERE owner_id = ? AND status = 'available' ORDER BY display_name"
    ).bind(ownerId).all<{ id: string; display_name: string; role: string; capabilities_json: string }>(),
    env.DB.prepare(
      "SELECT agent_id, COUNT(*) AS open_assignments FROM agent_assignments WHERE owner_id = ? AND status IN ('proposed','accepted') GROUP BY agent_id"
    ).bind(ownerId).all<{ agent_id: string; open_assignments: number }>()
  ]);
  const load = new Map(assignments.results.map((item) => [item.agent_id, Number(item.open_assignments || 0)]));
  return buildTaskRoutingPreview(task, agents.results, load);
}
