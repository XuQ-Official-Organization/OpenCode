import type { Env } from "../types";

export type AgentPermissionKey =
  | "tasks.read" | "tasks.assign" | "knowledge.read" | "provider.read"
  | "provider.write" | "mcp.call" | "ai.invoke_paid";
export type AgentPermissionStatus = "requested" | "approved" | "revoked" | "blocked";
export type AgentTrustDecision = "trusted" | "conditional" | "restricted";
export type AgentRecoveryStatus = "open" | "investigating" | "retry_planned" | "resolved" | "closed";

const permissionKeys = new Set<AgentPermissionKey>([
  "tasks.read", "tasks.assign", "knowledge.read", "provider.read",
  "provider.write", "mcp.call", "ai.invoke_paid"
]);
const safelyApprovablePermissions = new Set<AgentPermissionKey>([
  "tasks.read", "tasks.assign", "knowledge.read", "provider.read"
]);
const recoveryTransitions: Record<AgentRecoveryStatus, readonly AgentRecoveryStatus[]> = {
  open: ["investigating", "closed"],
  investigating: ["retry_planned", "resolved", "closed"],
  retry_planned: ["investigating", "resolved", "closed"],
  resolved: [],
  closed: []
};

export interface AgentGovernanceOverview {
  versions: Array<Record<string, unknown>>;
  permissions: Array<Record<string, unknown>>;
  trustAssessments: Array<Record<string, unknown>>;
  recoveryCases: Array<Record<string, unknown>>;
  executionEnabled: false;
  effectivePermissions: false;
  automaticRecoveryEnabled: false;
}

export async function getAgentGovernanceOverview(env: Env, ownerId: string): Promise<AgentGovernanceOverview> {
  const [versions, permissions, trustAssessments, recoveryCases] = await Promise.all([
    env.DB.prepare("SELECT v.*, a.display_name AS agent_name FROM agent_versions v JOIN agent_profiles a ON a.id = v.agent_id AND a.owner_id = v.owner_id WHERE v.owner_id = ? ORDER BY v.created_at DESC, v.version_number DESC LIMIT 200").bind(ownerId).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT p.*, a.display_name AS agent_name FROM agent_permission_grants p JOIN agent_profiles a ON a.id = p.agent_id AND a.owner_id = p.owner_id WHERE p.owner_id = ? ORDER BY p.updated_at DESC LIMIT 200").bind(ownerId).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT t.*, a.display_name AS agent_name FROM agent_trust_assessments t JOIN agent_profiles a ON a.id = t.agent_id AND a.owner_id = t.owner_id WHERE t.owner_id = ? ORDER BY t.assessed_at DESC LIMIT 200").bind(ownerId).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT r.*, a.display_name AS agent_name FROM agent_recovery_cases r JOIN agent_profiles a ON a.id = r.agent_id AND a.owner_id = r.owner_id WHERE r.owner_id = ? ORDER BY r.updated_at DESC LIMIT 200").bind(ownerId).all<Record<string, unknown>>()
  ]);
  return {
    versions: versions.results, permissions: permissions.results,
    trustAssessments: trustAssessments.results, recoveryCases: recoveryCases.results,
    executionEnabled: false, effectivePermissions: false, automaticRecoveryEnabled: false
  };
}

export async function createAgentVersion(
  env: Env, ownerId: string, actorId: string, agentId: string,
  input: { displayName?: string; role?: string; description?: string; capabilities?: string[]; agentType?: "ai" | "human" | "system"; providerKey?: string | null; modelKey?: string | null; operatingMode?: "manual_only" | "approval_required"; changeNote: string }
): Promise<Record<string, unknown>> {
  const current = await env.DB.prepare("SELECT * FROM agent_profiles WHERE id = ? AND owner_id = ?")
    .bind(agentId, ownerId).first<Record<string, unknown>>();
  if (!current) throw new Error("agent_not_found");
  if (current.status === "archived") throw new Error("agent_archived");
  const displayName = (input.displayName ?? String(current.display_name)).trim();
  const role = (input.role ?? String(current.role)).trim();
  const description = (input.description ?? String(current.description)).trim();
  const capabilities = input.capabilities ?? (() => {
    try { const value = JSON.parse(String(current.capabilities_json || "[]")); return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : []; }
    catch { return []; }
  })();
  const cleanCapabilities = [...new Set(capabilities.map((x) => x.trim()).filter(Boolean))].slice(0, 20);
  const agentType = input.agentType ?? String(current.agent_type) as "ai" | "human" | "system";
  const providerKey = input.providerKey === undefined ? current.provider_key as string | null : input.providerKey?.trim() || null;
  const modelKey = input.modelKey === undefined ? current.model_key as string | null : input.modelKey?.trim() || null;
  const operatingMode = input.operatingMode ?? String(current.operating_mode) as "manual_only" | "approval_required";
  if (!["ai", "human", "system"].includes(agentType)) throw new Error("agent_type_invalid");
  if (!["manual_only", "approval_required"].includes(operatingMode)) throw new Error("agent_mode_invalid");
  if (providerKey && !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(providerKey)) throw new Error("agent_provider_invalid");
  if (modelKey && !/^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(modelKey)) throw new Error("agent_model_invalid");
  const changeNote = input.changeNote.trim();
  if (!displayName || displayName.length > 100) throw new Error("agent_name_invalid");
  if (!role || role.length > 80) throw new Error("agent_role_invalid");
  if (description.length > 2000) throw new Error("agent_description_invalid");
  if (changeNote.length < 1 || changeNote.length > 500) throw new Error("agent_version_note_invalid");
  if (cleanCapabilities.some((x) => x.length > 80)) throw new Error("agent_capability_invalid");
  const snapshot = {
    display_name: displayName, role, description, agent_type: agentType,
    provider_key: providerKey, model_key: modelKey,
    capabilities_json: JSON.stringify(cleanCapabilities), operating_mode: operatingMode
  };
  const versionId = crypto.randomUUID();
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE agent_profiles SET display_name = ?, role = ?, description = ?, agent_type = ?, provider_key = ?, model_key = ?, capabilities_json = ?, operating_mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND updated_at = ? AND display_name = ? AND role = ? AND description = ? AND agent_type = ? AND provider_key IS ? AND model_key IS ? AND capabilities_json = ? AND operating_mode = ? AND status <> 'archived'")
      .bind(displayName, role, description, agentType, providerKey, modelKey, JSON.stringify(cleanCapabilities), operatingMode, agentId, ownerId, current.updated_at, current.display_name, current.role, current.description, current.agent_type, current.provider_key, current.model_key, current.capabilities_json, current.operating_mode),
    env.DB.prepare("INSERT INTO agent_versions (id, owner_id, agent_id, version_number, profile_snapshot_json, change_note, created_by) SELECT ?, ?, ?, COALESCE(MAX(version_number),0)+1, ?, ?, ? FROM agent_versions WHERE owner_id = ? AND agent_id = ? AND changes() = 1")
      .bind(versionId, ownerId, agentId, JSON.stringify(snapshot), changeNote, actorId, ownerId, agentId),
    env.DB.prepare("INSERT INTO agent_events (id, owner_id, agent_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'agent.version.created', ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), ownerId, agentId, actorId, JSON.stringify({ version_id: versionId, change_note: changeNote }))
  ]);
  if ((results[0]?.meta?.changes ?? 0) !== 1 || (results[1]?.meta?.changes ?? 0) !== 1) throw new Error("agent_version_conflict");
  return await env.DB.prepare("SELECT * FROM agent_versions WHERE id = ? AND owner_id = ?")
    .bind(versionId, ownerId).first<Record<string, unknown>>() ?? {};
}

export async function restoreAgentVersion(
  env: Env,
  ownerId: string,
  actorId: string,
  agentId: string,
  versionId: string,
  changeNote: string
): Promise<Record<string, unknown>> {
  const source = await env.DB.prepare(
    "SELECT version_number, profile_snapshot_json FROM agent_versions WHERE id = ? AND owner_id = ? AND agent_id = ? LIMIT 1"
  ).bind(versionId, ownerId, agentId).first<{ version_number: number; profile_snapshot_json: string }>();
  if (!source) throw new Error("agent_version_not_found");

  let snapshot: Record<string, unknown>;
  try {
    const parsed = JSON.parse(source.profile_snapshot_json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    snapshot = parsed as Record<string, unknown>;
  } catch {
    throw new Error("agent_version_snapshot_invalid");
  }

  const displayName = typeof snapshot.display_name === "string" ? snapshot.display_name : "";
  const role = typeof snapshot.role === "string" ? snapshot.role : "";
  const description = typeof snapshot.description === "string" ? snapshot.description : "";
  let capabilities: string[];
  try {
    const parsed = JSON.parse(typeof snapshot.capabilities_json === "string" ? snapshot.capabilities_json : "[]");
    if (!Array.isArray(parsed) || parsed.some((value) => typeof value !== "string")) throw new Error("invalid");
    capabilities = parsed;
  } catch {
    throw new Error("agent_version_snapshot_invalid");
  }

  const agentType = snapshot.agent_type;
  const operatingMode = snapshot.operating_mode;
  const providerKey = snapshot.provider_key;
  const modelKey = snapshot.model_key;
  if (!["ai", "human", "system"].includes(String(agentType)) ||
      !["manual_only", "approval_required"].includes(String(operatingMode)) ||
      !(providerKey === null || typeof providerKey === "string") ||
      !(modelKey === null || typeof modelKey === "string")) {
    throw new Error("agent_version_snapshot_invalid");
  }
  const note = changeNote.trim();
  if (!note || note.length > 400) throw new Error("agent_version_note_invalid");
  const restoreNote = `Restore from version ${source.version_number}: ${note}`;
  return createAgentVersion(env, ownerId, actorId, agentId, {
    displayName, role, description, capabilities,
    agentType: agentType as "ai" | "human" | "system",
    providerKey: providerKey as string | null,
    modelKey: modelKey as string | null,
    operatingMode: operatingMode as "manual_only" | "approval_required",
    changeNote: restoreNote
  });
}

export async function requestAgentPermission(
  env: Env, ownerId: string, actorId: string, agentId: string,
  permission: AgentPermissionKey, justification: string
): Promise<Record<string, unknown>> {
  if (!permissionKeys.has(permission)) throw new Error("agent_permission_invalid");
  if (justification.trim().length < 1 || justification.trim().length > 500) throw new Error("agent_permission_justification_invalid");
  const agent = await env.DB.prepare("SELECT id FROM agent_profiles WHERE id = ? AND owner_id = ?").bind(agentId, ownerId).first();
  if (!agent) throw new Error("agent_not_found");
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO agent_permission_grants (id, owner_id, agent_id, permission_key, status, justification, created_by) VALUES (?, ?, ?, ?, 'requested', ?, ?)")
    .bind(id, ownerId, agentId, permission, justification.trim(), actorId).run();
  return await env.DB.prepare("SELECT * FROM agent_permission_grants WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<Record<string, unknown>>() ?? {};
}

export async function reviewAgentPermission(
  env: Env, ownerId: string, actorId: string, permissionId: string, status: AgentPermissionStatus
): Promise<Record<string, unknown> | null> {
  if (!["approved", "revoked", "blocked"].includes(status)) throw new Error("agent_permission_status_invalid");
  const current = await env.DB.prepare("SELECT * FROM agent_permission_grants WHERE id = ? AND owner_id = ?")
    .bind(permissionId, ownerId).first<{ permission_key: AgentPermissionKey; status: AgentPermissionStatus }>();
  if (!current) return null;
  if (status === "approved" && !safelyApprovablePermissions.has(current.permission_key)) throw new Error("agent_permission_execution_disabled");
  if (current.status === "blocked" || current.status === "revoked") throw new Error("agent_permission_terminal");
  const result = await env.DB.prepare("UPDATE agent_permission_grants SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?")
    .bind(status, actorId, permissionId, ownerId, current.status).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("agent_permission_conflict");
  return await env.DB.prepare("SELECT * FROM agent_permission_grants WHERE id = ? AND owner_id = ?").bind(permissionId, ownerId).first<Record<string, unknown>>();
}

export async function createAgentTrustAssessment(
  env: Env, ownerId: string, actorId: string, agentId: string,
  input: { identityVerified: boolean; profileReviewed: boolean; capabilitiesReviewed: boolean; permissionsReviewed: boolean; historyReviewed: boolean; riskLevel: "low" | "medium" | "high"; rationale: string }
): Promise<Record<string, unknown>> {
  const agent = await env.DB.prepare("SELECT id FROM agent_profiles WHERE id = ? AND owner_id = ?").bind(agentId, ownerId).first();
  if (!agent) throw new Error("agent_not_found");
  if (!["low", "medium", "high"].includes(input.riskLevel)) throw new Error("agent_trust_risk_invalid");
  const rationale = input.rationale.trim();
  if (!rationale || rationale.length > 1000) throw new Error("agent_trust_rationale_invalid");
  const allReviewed = input.identityVerified && input.profileReviewed && input.capabilitiesReviewed && input.permissionsReviewed && input.historyReviewed;
  const decision: AgentTrustDecision = input.riskLevel === "high" ? "restricted" : allReviewed && input.riskLevel === "low" ? "trusted" : "conditional";
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO agent_trust_assessments (id, owner_id, agent_id, identity_verified, profile_reviewed, capabilities_reviewed, permissions_reviewed, history_reviewed, risk_level, decision, rationale, assessed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, ownerId, agentId, Number(input.identityVerified), Number(input.profileReviewed), Number(input.capabilitiesReviewed), Number(input.permissionsReviewed), Number(input.historyReviewed), input.riskLevel, decision, rationale, actorId).run();
  return await env.DB.prepare("SELECT * FROM agent_trust_assessments WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<Record<string, unknown>>() ?? {};
}

export async function createAgentRecoveryCase(
  env: Env, ownerId: string, actorId: string, agentId: string,
  input: { assignmentId?: string | null; failureCategory: string; summary: string }
): Promise<Record<string, unknown>> {
  if (!["availability", "assignment", "configuration", "provider", "security", "other"].includes(input.failureCategory)) throw new Error("agent_recovery_category_invalid");
  const summary = input.summary.trim();
  if (!summary || summary.length > 2000) throw new Error("agent_recovery_summary_invalid");
  const agent = await env.DB.prepare("SELECT id FROM agent_profiles WHERE id = ? AND owner_id = ?").bind(agentId, ownerId).first();
  if (!agent) throw new Error("agent_not_found");
  if (input.assignmentId) {
    const assignment = await env.DB.prepare("SELECT id FROM agent_assignments WHERE id = ? AND agent_id = ? AND owner_id = ?").bind(input.assignmentId, agentId, ownerId).first();
    if (!assignment) throw new Error("agent_recovery_assignment_not_found");
  }
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO agent_recovery_cases (id, owner_id, agent_id, assignment_id, failure_category, summary, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, ownerId, agentId, input.assignmentId ?? null, input.failureCategory, summary, actorId, actorId).run();
  return await env.DB.prepare("SELECT * FROM agent_recovery_cases WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<Record<string, unknown>>() ?? {};
}

export async function updateAgentRecoveryCase(
  env: Env, ownerId: string, actorId: string, caseId: string,
  input: { status: AgentRecoveryStatus; resolutionNote?: string }
): Promise<Record<string, unknown> | null> {
  if (!Object.hasOwn(recoveryTransitions, input.status)) throw new Error("agent_recovery_status_invalid");
  const current = await env.DB.prepare("SELECT status FROM agent_recovery_cases WHERE id = ? AND owner_id = ?")
    .bind(caseId, ownerId).first<{ status: AgentRecoveryStatus }>();
  if (!current) return null;
  if (input.status !== current.status && !recoveryTransitions[current.status].includes(input.status)) throw new Error("agent_recovery_transition_invalid");
  const note = (input.resolutionNote ?? "").trim();
  if (note.length > 1000) throw new Error("agent_recovery_resolution_invalid");
  const result = await env.DB.prepare("UPDATE agent_recovery_cases SET status = ?, resolution_note = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?")
    .bind(input.status, note, actorId, caseId, ownerId, current.status).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("agent_recovery_conflict");
  return await env.DB.prepare("SELECT * FROM agent_recovery_cases WHERE id = ? AND owner_id = ?").bind(caseId, ownerId).first<Record<string, unknown>>();
}
