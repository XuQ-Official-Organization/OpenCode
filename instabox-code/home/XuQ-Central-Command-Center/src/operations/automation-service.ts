import type { Env } from "../types";

export type AutomationWorkflowStatus = "draft" | "ready" | "paused" | "archived";
export type AutomationTriggerType = "manual" | "schedule" | "event";
export type AutomationRisk = "read" | "internal_write" | "provider_write" | "external_execution" | "paid_ai";
export const AUTOMATION_WORKFLOW_TRANSITIONS: Record<AutomationWorkflowStatus, readonly AutomationWorkflowStatus[]> = {
  draft: ["ready", "paused", "archived"], ready: ["paused", "archived"],
  paused: ["ready", "archived"], archived: []
};
export const canTransitionAutomationWorkflow = (from: AutomationWorkflowStatus, to: AutomationWorkflowStatus): boolean =>
  from === to || AUTOMATION_WORKFLOW_TRANSITIONS[from].includes(to);

const ACTION_RISKS: Record<string, AutomationRisk> = {
  "task.create": "internal_write",
  "task.update": "internal_write",
  "agent.assign": "internal_write",
  "approval.request": "internal_write",
  "orchestrator.plan": "internal_write",
  "knowledge.read": "read",
  "provider.read": "read",
  "provider.write": "provider_write",
  "mcp.call": "external_execution",
  "ai.invoke_paid": "paid_ai"
};
export interface AutomationStepInput {
  action_type: string;
  payload?: Record<string, unknown>;
  condition?: Record<string, unknown>;
  timeout_ms?: number;
  retry_limit?: number;
  depends_on?: number[];
}
interface NormalizedStep {
  action_type: string;
  risk_level: AutomationRisk;
  payload: Record<string, unknown>;
  condition: Record<string, unknown>;
  timeout_ms: number;
  retry_limit: number;
  depends_on: number[];
}
export interface AutomationDependencyAnalysis {
  step_count: number;
  execution_order: number[];
  steps: Array<{ step_number: number; depends_on: number[]; status: "ready" | "blocked"; reason: string | null }>;
  valid: boolean;
}
export function analyzeAutomationDependencies(steps: Array<{ depends_on?: number[]; risk_level?: AutomationRisk }>): AutomationDependencyAnalysis {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 25) throw new Error("automation_steps_invalid");
  const incoming = steps.map((step, index) => {
    const deps = step.depends_on ?? [];
    if (!Array.isArray(deps) || deps.length > 24 || deps.some((dep) => !Number.isInteger(dep) || dep < 1 || dep > steps.length || dep === index + 1) || new Set(deps).size !== deps.length) {
      throw new Error("automation_dependencies_invalid");
    }
    return [...deps].sort((a, b) => a - b);
  });
  const remainingDependencies = incoming.map((deps) => new Set(deps));
  const dependents: number[][] = Array.from({ length: steps.length }, () => []);
  for (let number = 1; number <= steps.length; number += 1) {
    for (const dependency of incoming[number - 1]) dependents[dependency - 1].push(number);
  }
  // Stable Kahn queue: initially ready steps keep their original order; newly
  // unblocked steps are appended instead of re-sorting the entire ready set.
  const ready = incoming.map((deps, index) => deps.length === 0 ? index + 1 : 0).filter((number) => number > 0);
  const order: number[] = [];
  while (ready.length) {
    const next = ready.shift()!;
    order.push(next);
    for (const dependent of dependents[next - 1]) {
      const pending = remainingDependencies[dependent - 1];
      pending.delete(next);
      if (pending.size === 0) ready.push(dependent);
    }
  }
  if (order.length !== steps.length) throw new Error("automation_dependency_cycle");
  const byNumber = new Map(order.map((number) => [number, steps[number - 1]]));
  const blocked = new Set<number>();
  const analysisSteps = order.map((number) => {
    const deps = incoming[number - 1];
    const blockedDependency = deps.find((dep) => blocked.has(dep) || (byNumber.get(dep)?.risk_level ?? "read") !== "read");
    const ownRiskRequiresApproval = (byNumber.get(number)?.risk_level ?? "read") !== "read";
    const status = blockedDependency || ownRiskRequiresApproval ? "blocked" as const : "ready" as const;
    if (status === "blocked") blocked.add(number);
    const reason = blockedDependency
      ? "Depends on a step requiring approval or blocked by a prerequisite."
      : ownRiskRequiresApproval
        ? "This step requires approval and remains blocked in dry-run analysis."
        : null;
    return { step_number: number, depends_on: deps, status, reason };
  });
  return { step_count: steps.length, execution_order: order, steps: analysisSteps, valid: true };
}
const normalizeSteps = (input: AutomationStepInput[]): NormalizedStep[] => {
  if (!Array.isArray(input) || input.length < 1 || input.length > 25) throw new Error("automation_steps_invalid");
  const normalized = input.map((step) => {
    if (!step || typeof step.action_type !== "string" || !Object.hasOwn(ACTION_RISKS, step.action_type)) {
      throw new Error("automation_action_invalid");
    }
    const payload = step.payload && typeof step.payload === "object" && !Array.isArray(step.payload) ? step.payload : {};
    const condition = step.condition && typeof step.condition === "object" && !Array.isArray(step.condition) ? step.condition : {};
    if (JSON.stringify(payload).length > 4000 || JSON.stringify(condition).length > 1000) throw new Error("automation_step_payload_invalid");
    const timeout = step.timeout_ms ?? 30000;
    const retries = step.retry_limit ?? 0;
    if (!Number.isInteger(timeout) || timeout < 100 || timeout > 120000) throw new Error("automation_timeout_invalid");
    if (!Number.isInteger(retries) || retries < 0 || retries > 3) throw new Error("automation_retry_invalid");
    return {
      action_type: step.action_type,
      risk_level: ACTION_RISKS[step.action_type]!,
      payload,
      condition,
      timeout_ms: timeout,
      retry_limit: retries,
      depends_on: step.depends_on === undefined ? [] : Array.isArray(step.depends_on) ? step.depends_on : (() => { throw new Error("automation_dependencies_invalid"); })()
    };
  });
  analyzeAutomationDependencies(normalized);
  return normalized;
};
const validateAutomationReferences = async (env: Env, ownerId: string, steps: NormalizedStep[]): Promise<void> => {
  for (const step of steps) {
    const payload = step.payload;
    if (step.action_type === "task.create") {
      const title = payload.title;
      if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 120) {
        throw new Error("automation_task_title_invalid");
      }
    }
    if (step.action_type === "task.update") {
      const taskId = payload.task_id;
      if (typeof taskId !== "string" || !taskId.trim()) throw new Error("automation_task_reference_invalid");
      const task = await env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?")
        .bind(taskId, ownerId).first<{ id: string }>();
      if (!task) throw new Error("automation_task_not_found");
    }
    if (step.action_type === "agent.assign") {
      const taskId = payload.task_id;
      const agentId = payload.agent_id;
      if (typeof taskId !== "string" || !taskId.trim() || typeof agentId !== "string" || !agentId.trim()) {
        throw new Error("automation_assignment_reference_invalid");
      }
      const [task, agent] = await Promise.all([
        env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?").bind(taskId, ownerId).first<{ id: string }>(),
        env.DB.prepare("SELECT id FROM agent_profiles WHERE id = ? AND owner_id = ? AND status = 'available'").bind(agentId, ownerId).first<{ id: string }>()
      ]);
      if (!task) throw new Error("automation_task_not_found");
      if (!agent) throw new Error("automation_agent_not_available");
    }
    if (step.action_type === "orchestrator.plan") {
      const planId = payload.plan_id;
      if (typeof planId !== "string" || !planId.trim()) throw new Error("automation_plan_reference_invalid");
      const plan = await env.DB.prepare("SELECT id FROM orchestration_plans WHERE id = ? AND owner_id = ? AND status IN ('draft','ready')")
        .bind(planId, ownerId).first<{ id: string }>();
      if (!plan) throw new Error("automation_plan_not_found");
    }
    if (step.action_type === "approval.request" && payload.task_id !== undefined) {
      if (typeof payload.task_id !== "string" || !payload.task_id.trim()) throw new Error("automation_task_reference_invalid");
      const task = await env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?")
        .bind(payload.task_id, ownerId).first<{ id: string }>();
      if (!task) throw new Error("automation_task_not_found");
    }
  }
};

export async function createAutomationWorkflow(
  env: Env, ownerId: string, actorId: string,
  input: { name: string; description?: string; steps: AutomationStepInput[] }
): Promise<Record<string, unknown>> {
  const name = input.name.trim();
  const description = (input.description ?? "").trim();
  if (name.length < 1 || name.length > 120) throw new Error("automation_name_invalid");
  if (description.length > 2000) throw new Error("automation_description_invalid");
  const steps = normalizeSteps(input.steps);
  await validateAutomationReferences(env, ownerId, steps);
  const definition = { schema_version: 2, steps };
  const definitionJson = JSON.stringify(definition);
  const definitionHash = await hashDefinition(definitionJson);
  const workflowId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO automation_workflows (id, owner_id, name, description, status, current_version, created_by) VALUES (?, ?, ?, ?, 'draft', 1, ?)"
    ).bind(workflowId, ownerId, name, description, actorId),
    env.DB.prepare(
      "INSERT INTO automation_versions (id, owner_id, workflow_id, version_number, definition_json, definition_hash, created_by) VALUES (?, ?, ?, 1, ?, ?, ?)"
    ).bind(versionId, ownerId, workflowId, definitionJson, definitionHash, actorId),
    env.DB.prepare(
      "INSERT INTO automation_triggers (id, owner_id, workflow_id, trigger_type, config_json, enabled, created_by) VALUES (?, ?, ?, 'manual', '{}', 0, ?)"
    ).bind(crypto.randomUUID(), ownerId, workflowId, actorId),
    env.DB.prepare(
      "INSERT INTO automation_events (id, owner_id, workflow_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, workflowId, actorId, "automation.workflow.created",
      JSON.stringify({ version: 1, step_count: steps.length }))
  ]);
  const workflow = await env.DB.prepare("SELECT * FROM automation_workflows WHERE id = ? AND owner_id = ?")
    .bind(workflowId, ownerId).first<Record<string, unknown>>();
  if (!workflow) throw new Error("automation_create_failed");
  return workflow;
}

async function hashDefinition(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createAutomationVersion(
  env: Env, ownerId: string, actorId: string, workflowId: string, stepInputs: AutomationStepInput[]
): Promise<Record<string, unknown>> {
  const workflow = await env.DB.prepare(
    "SELECT current_version, status FROM automation_workflows WHERE id = ? AND owner_id = ?"
  ).bind(workflowId, ownerId).first<{ current_version: number; status: AutomationWorkflowStatus }>();
  if (!workflow) throw new Error("automation_workflow_not_found");
  if (!["draft", "paused"].includes(workflow.status)) throw new Error("automation_version_requires_paused_workflow");
  const steps = normalizeSteps(stepInputs);
  await validateAutomationReferences(env, ownerId, steps);
  const definitionJson = JSON.stringify({ schema_version: 2, steps });
  const definitionHash = await hashDefinition(definitionJson);
  const nextVersion = workflow.current_version + 1;
  const versionId = crypto.randomUUID();
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE automation_workflows SET current_version = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND current_version = ? AND status IN ('draft','paused')"
    ).bind(nextVersion, workflowId, ownerId, workflow.current_version),
    env.DB.prepare(
      "INSERT INTO automation_versions (id, owner_id, workflow_id, version_number, definition_json, definition_hash, created_by) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(versionId, ownerId, workflowId, nextVersion, definitionJson, definitionHash, actorId),
    env.DB.prepare(
      "INSERT INTO automation_events (id, owner_id, workflow_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'automation.workflow.version.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, workflowId, actorId, JSON.stringify({ version: nextVersion, step_count: steps.length }))
  ]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("automation_version_conflict");
  return await env.DB.prepare(
    "SELECT * FROM automation_versions WHERE id = ? AND owner_id = ? AND workflow_id = ?"
  ).bind(versionId, ownerId, workflowId).first<Record<string, unknown>>() ?? {};
}

export async function listAutomationWorkflows(env: Env, ownerId: string): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT w.*, v.definition_json, v.definition_hash, (SELECT COUNT(*) FROM automation_runs r WHERE r.owner_id = w.owner_id AND r.workflow_id = w.id) AS run_count, (SELECT COUNT(*) FROM automation_triggers t WHERE t.owner_id = w.owner_id AND t.workflow_id = w.id AND t.enabled = 1) AS enabled_trigger_count FROM automation_workflows w JOIN automation_versions v ON v.owner_id = w.owner_id AND v.workflow_id = w.id AND v.version_number = w.current_version WHERE w.owner_id = ? ORDER BY w.updated_at DESC LIMIT 100"
  ).bind(ownerId).all<Record<string, unknown>>();
  return result.results;
}

export async function updateAutomationWorkflowStatus(
  env: Env, ownerId: string, actorId: string, workflowId: string, status: AutomationWorkflowStatus
): Promise<Record<string, unknown> | null> {
  if (!["draft", "ready", "paused", "archived"].includes(status)) throw new Error("automation_status_invalid");
  const current = await env.DB.prepare("SELECT status FROM automation_workflows WHERE id = ? AND owner_id = ?")
    .bind(workflowId, ownerId).first<{ status: AutomationWorkflowStatus }>();
  if (!current) return null;
  if (status !== current.status && !canTransitionAutomationWorkflow(current.status, status)) throw new Error("automation_status_transition_invalid");
  if (status !== current.status) {
    const results = await env.DB.batch([
      env.DB.prepare("UPDATE automation_workflows SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ?")
        .bind(status, workflowId, ownerId, current.status),
      env.DB.prepare(
        "INSERT INTO automation_events (id, owner_id, workflow_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
      ).bind(crypto.randomUUID(), ownerId, workflowId, actorId, "automation.workflow.status.changed",
        JSON.stringify({ from: current.status, to: status }))
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("automation_status_conflict");
  }
  return await env.DB.prepare("SELECT * FROM automation_workflows WHERE id = ? AND owner_id = ?")
    .bind(workflowId, ownerId).first<Record<string, unknown>>();
}

export interface AutomationScheduleConfig {
  frequency: "daily" | "weekly" | "monthly";
  time_utc: string;
  day_of_week?: number;
  day_of_month?: number;
}
export interface AutomationScheduleTriggerRecord {
  id: string;
  workflow_id: string;
  workflow_name: string;
  config_json: string;
}
export interface AutomationScheduleConflict {
  schedule_key: string;
  frequency: AutomationScheduleConfig["frequency"];
  time_utc: string;
  trigger_a: { id: string; workflow_id: string; workflow_name: string };
  trigger_b: { id: string; workflow_id: string; workflow_name: string };
}
export const normalizeAutomationScheduleConfig = (value: unknown): AutomationScheduleConfig => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("automation_schedule_config_invalid");
  const config = value as Record<string, unknown>;
  const allowed = ["frequency", "time_utc", "day_of_week", "day_of_month"];
  if (Object.keys(config).some((key) => !allowed.includes(key))) throw new Error("automation_schedule_config_invalid");
  if (!["daily", "weekly", "monthly"].includes(String(config.frequency))) throw new Error("automation_schedule_config_invalid");
  if (typeof config.time_utc !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(config.time_utc)) {
    throw new Error("automation_schedule_config_invalid");
  }
  const normalized: AutomationScheduleConfig = {
    frequency: config.frequency as AutomationScheduleConfig["frequency"],
    time_utc: config.time_utc
  };
  if (normalized.frequency === "weekly") {
    if (!Number.isInteger(config.day_of_week) || Number(config.day_of_week) < 0 || Number(config.day_of_week) > 6 ||
      config.day_of_month !== undefined) throw new Error("automation_schedule_config_invalid");
    normalized.day_of_week = Number(config.day_of_week);
  } else if (normalized.frequency === "monthly") {
    if (!Number.isInteger(config.day_of_month) || Number(config.day_of_month) < 1 || Number(config.day_of_month) > 28 ||
      config.day_of_week !== undefined) throw new Error("automation_schedule_config_invalid");
    normalized.day_of_month = Number(config.day_of_month);
  } else if (config.day_of_week !== undefined || config.day_of_month !== undefined) {
    throw new Error("automation_schedule_config_invalid");
  }
  return normalized;
};
const automationScheduleKey = (config: AutomationScheduleConfig): string =>
  [config.frequency, config.time_utc,
    config.frequency === "weekly" ? config.day_of_week : "",
    config.frequency === "monthly" ? config.day_of_month : ""].join("|");
export const findAutomationScheduleConflicts = (
  triggers: AutomationScheduleTriggerRecord[], workflowId?: string
): { conflicts: AutomationScheduleConflict[]; invalid_schedule_count: number; conflict_count: number; conflicts_truncated: boolean } => {
  const normalized = triggers.flatMap((trigger) => {
    try {
      const config = normalizeAutomationScheduleConfig(JSON.parse(trigger.config_json));
      return [{ trigger, config, key: automationScheduleKey(config) }];
    } catch { return []; }
  }).sort((a, b) => a.trigger.id.localeCompare(b.trigger.id));
  const groups = new Map<string, typeof normalized>();
  for (const item of normalized) {
    const group = groups.get(item.key) ?? [];
    group.push(item);
    groups.set(item.key, group);
  }
  const conflicts: AutomationScheduleConflict[] = [];
  let conflict_count = 0;
  for (const [key, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (workflowId) {
      const targetCount = group.filter((item) => item.trigger.workflow_id === workflowId).length;
      conflict_count += targetCount * (group.length - targetCount) + targetCount * (targetCount - 1) / 2;
    } else {
      conflict_count += group.length * (group.length - 1) / 2;
    }
    for (let i = 0; i < group.length && conflicts.length < 100; i += 1) {
      for (let j = i + 1; j < group.length && conflicts.length < 100; j += 1) {
        const a = group[i]!;
        const b = group[j]!;
        if (workflowId && a.trigger.workflow_id !== workflowId && b.trigger.workflow_id !== workflowId) continue;
        conflicts.push({
          schedule_key: key,
          frequency: a.config.frequency,
          time_utc: a.config.time_utc,
          trigger_a: { id: a.trigger.id, workflow_id: a.trigger.workflow_id, workflow_name: a.trigger.workflow_name },
          trigger_b: { id: b.trigger.id, workflow_id: b.trigger.workflow_id, workflow_name: b.trigger.workflow_name }
        });
      }
    }
  }
  return {
    conflicts,
    invalid_schedule_count: triggers.length - normalized.length,
    conflict_count,
    conflicts_truncated: conflict_count > conflicts.length
  };
};
export async function getAutomationScheduleConflicts(
  env: Env, ownerId: string, workflowId: string
): Promise<{
  conflicts: AutomationScheduleConflict[];
  conflict_count: number;
  conflicts_truncated: boolean;
  analysis_truncated: boolean;
  scanned_schedule_count: number;
  invalid_schedule_count: number;
}> {
  const workflow = await env.DB.prepare("SELECT id FROM automation_workflows WHERE id = ? AND owner_id = ?")
    .bind(workflowId, ownerId).first<{ id: string }>();
  if (!workflow) throw new Error("automation_workflow_not_found");
  const result = await env.DB.prepare(
    "SELECT t.id, t.workflow_id, w.name AS workflow_name, t.config_json FROM automation_triggers t JOIN automation_workflows w ON w.id = t.workflow_id AND w.owner_id = t.owner_id WHERE t.owner_id = ? AND t.trigger_type = 'schedule' ORDER BY CASE WHEN t.workflow_id = ? THEN 0 ELSE 1 END, t.id LIMIT 1001"
  ).bind(ownerId, workflowId).all<AutomationScheduleTriggerRecord>();
  const rows = result.results ?? [];
  const analysisTruncated = rows.length > 1000;
  const analysis = findAutomationScheduleConflicts(rows.slice(0, 1000), workflowId);
  return {
    conflicts: analysis.conflicts,
    conflict_count: analysis.conflict_count,
    conflicts_truncated: analysis.conflicts_truncated,
    analysis_truncated: analysisTruncated,
    scanned_schedule_count: Math.min(rows.length, 1000),
    invalid_schedule_count: analysis.invalid_schedule_count
  };
}
export async function getAutomationDependencyAnalysis(env: Env, ownerId: string, workflowId: string): Promise<AutomationDependencyAnalysis> {
  const workflow = await env.DB.prepare(
    "SELECT v.definition_json FROM automation_workflows w JOIN automation_versions v ON v.owner_id = w.owner_id AND v.workflow_id = w.id AND v.version_number = w.current_version WHERE w.id = ? AND w.owner_id = ?"
  ).bind(workflowId, ownerId).first<{ definition_json: string }>();
  if (!workflow) throw new Error("automation_workflow_not_found");
  let parsed: { steps?: AutomationStepInput[] };
  try { parsed = JSON.parse(workflow.definition_json); } catch { throw new Error("automation_definition_invalid"); }
  const steps = normalizeSteps(parsed.steps ?? []);
  return analyzeAutomationDependencies(steps);
}

export async function createAutomationTrigger(
  env: Env, ownerId: string, actorId: string, workflowId: string,
  triggerType: AutomationTriggerType, config: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (!["manual", "schedule", "event"].includes(triggerType)) throw new Error("automation_trigger_invalid");
  if (JSON.stringify(config).length > 2000) throw new Error("automation_trigger_config_invalid");
  if (triggerType === "schedule") normalizeAutomationScheduleConfig(config);
  const workflow = await env.DB.prepare("SELECT id FROM automation_workflows WHERE id = ? AND owner_id = ?")
    .bind(workflowId, ownerId).first<{ id: string }>();
  if (!workflow) throw new Error("automation_workflow_not_found");
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO automation_triggers (id, owner_id, workflow_id, trigger_type, config_json, enabled, created_by) VALUES (?, ?, ?, ?, ?, 0, ?)"
    ).bind(id, ownerId, workflowId, triggerType, JSON.stringify(config), actorId),
    env.DB.prepare(
      "INSERT INTO automation_events (id, owner_id, workflow_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, workflowId, actorId, "automation.trigger.created",
      JSON.stringify({ trigger_id: id, trigger_type: triggerType, enabled: false }))
  ]);
  return await env.DB.prepare("SELECT * FROM automation_triggers WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>() ?? {};
}

export async function planAutomationRun(
  env: Env, ownerId: string, actorId: string, workflowId: string, idempotencyKey: string
): Promise<Record<string, unknown>> {
  const key = idempotencyKey.trim();
  if (key.length < 1 || key.length > 128) throw new Error("automation_idempotency_invalid");
  const existing = await env.DB.prepare(
    "SELECT * FROM automation_runs WHERE owner_id = ? AND idempotency_key = ?"
  ).bind(ownerId, key).first<Record<string, unknown>>();
  if (existing) {
    if (existing.workflow_id !== workflowId) throw new Error("automation_idempotency_conflict");
    return existing;
  }
  const workflow = await env.DB.prepare(
    "SELECT w.id, w.status, w.current_version, v.id AS version_id, v.definition_json FROM automation_workflows w JOIN automation_versions v ON v.owner_id = w.owner_id AND v.workflow_id = w.id AND v.version_number = w.current_version WHERE w.id = ? AND w.owner_id = ?"
  ).bind(workflowId, ownerId).first<{ id: string; status: AutomationWorkflowStatus; current_version: number; version_id: string; definition_json: string }>();
  if (!workflow) throw new Error("automation_workflow_not_found");
  if (workflow.status !== "ready") throw new Error("automation_workflow_not_ready");
  let parsed: { steps?: AutomationStepInput[] };
  try { parsed = JSON.parse(workflow.definition_json); } catch { throw new Error("automation_definition_invalid"); }
  const steps = normalizeSteps(parsed.steps ?? []);
  await validateAutomationReferences(env, ownerId, steps);
  const requiresApproval = steps.some((step) => step.risk_level !== "read");
  const runId = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO automation_runs (id, owner_id, workflow_id, version_id, version_number, status, execution_mode, idempotency_key, step_count, requires_approval, created_by) VALUES (?, ?, ?, ?, ?, 'planned', 'dry_run', ?, ?, ?, ?)"
    ).bind(runId, ownerId, workflowId, workflow.version_id, workflow.current_version, key, steps.length, requiresApproval ? 1 : 0, actorId),
    ...steps.map((step, index) => env.DB.prepare(
      "INSERT INTO automation_run_steps (id, owner_id, run_id, step_number, action_type, risk_level, timeout_ms, retry_limit, condition_json, payload_json, dependency_json, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), ownerId, runId, index + 1, step.action_type, step.risk_level, step.timeout_ms, step.retry_limit,
      JSON.stringify(step.condition), JSON.stringify(step.payload), JSON.stringify(step.depends_on), step.risk_level === "read" ? "planned" : "blocked")),
    env.DB.prepare(
      "INSERT INTO automation_events (id, owner_id, workflow_id, run_id, actor_id, event_type, details_json) VALUES (?, ?, ?, ?, ?, 'automation.run.planned', ?)"
    ).bind(crypto.randomUUID(), ownerId, workflowId, runId, actorId, JSON.stringify({ step_count: steps.length, requires_approval: requiresApproval, execution_mode: "dry_run" }))
  ];
  try { await env.DB.batch(statements); }
  catch {
    const raced = await env.DB.prepare("SELECT * FROM automation_runs WHERE owner_id = ? AND idempotency_key = ?")
      .bind(ownerId, key).first<Record<string, unknown>>();
    if (raced && raced.workflow_id === workflowId) return raced;
    if (raced) throw new Error("automation_idempotency_conflict");
    throw new Error("automation_run_plan_failed");
  }
  return await env.DB.prepare("SELECT * FROM automation_runs WHERE id = ? AND owner_id = ?")
    .bind(runId, ownerId).first<Record<string, unknown>>() ?? {};
}

export async function listAutomationVersions(
  env: Env, ownerId: string, workflowId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, workflow_id, version_number, definition_json, definition_hash, created_by, created_at FROM automation_versions WHERE owner_id = ? AND workflow_id = ? ORDER BY version_number DESC LIMIT 50"
  ).bind(ownerId, workflowId).all<Record<string, unknown>>();
  return result.results;
}

export async function listAutomationEvents(
  env: Env, ownerId: string, workflowId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, workflow_id, run_id, actor_id, event_type, details_json, created_at FROM automation_events WHERE owner_id = ? AND workflow_id = ? ORDER BY created_at DESC, id DESC LIMIT 100"
  ).bind(ownerId, workflowId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { ...row, details };
  });
}

export interface AutomationPerformanceAnalytics {
  window_days: number;
  workflows: { total: number; draft: number; ready: number; paused: number; archived: number };
  runs: { total: number; planned: number; cancelled: number; approval_required: number };
  steps: { total: number; planned: number; blocked: number; cancelled: number; by_risk: Array<{ risk_level: string; count: number; blocked: number }> };
  daily: Array<{ day: string; total: number; planned: number; cancelled: number }>;
  generated_at: string;
}

/**
 * Read-only analytics over workflow definitions and dry-run plans.
 * This intentionally reports planning volume and blocked-risk composition,
 * not execution throughput or runtime performance.
 */
export async function getAutomationPerformanceAnalytics(
  env: Env, ownerId: string, requestedWindowDays = 30
): Promise<AutomationPerformanceAnalytics> {
  const windowDays = Number.isInteger(requestedWindowDays)
    ? Math.min(90, Math.max(7, requestedWindowDays))
    : 30;
  const since = "-" + windowDays + " days";
  const [workflowRows, runTotals, stepRows, dailyRows] = await Promise.all([
    env.DB.prepare(
      "SELECT status, COUNT(*) AS count FROM automation_workflows WHERE owner_id = ? GROUP BY status"
    ).bind(ownerId).all<{ status: string; count: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'planned' THEN 1 ELSE 0 END) AS planned, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled, SUM(CASE WHEN requires_approval = 1 THEN 1 ELSE 0 END) AS approval_required FROM automation_runs WHERE owner_id = ? AND created_at >= datetime('now', ?)"
    ).bind(ownerId, since).first<{ total: number; planned: number; cancelled: number; approval_required: number }>(),
    env.DB.prepare(
      "SELECT s.risk_level, s.status, COUNT(*) AS count FROM automation_run_steps s JOIN automation_runs r ON r.id = s.run_id AND r.owner_id = s.owner_id WHERE s.owner_id = ? AND r.created_at >= datetime('now', ?) GROUP BY s.risk_level, s.status ORDER BY s.risk_level, s.status"
    ).bind(ownerId, since).all<{ risk_level: string; status: string; count: number }>(),
    env.DB.prepare(
      "SELECT date(created_at) AS day, COUNT(*) AS total, SUM(CASE WHEN status = 'planned' THEN 1 ELSE 0 END) AS planned, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled FROM automation_runs WHERE owner_id = ? AND created_at >= datetime('now', ?) GROUP BY date(created_at) ORDER BY day DESC LIMIT 90"
    ).bind(ownerId, since).all<{ day: string; total: number; planned: number; cancelled: number }>()
  ]);
  const workflowCounts = { draft: 0, ready: 0, paused: 0, archived: 0 };
  for (const row of workflowRows.results) {
    if (Object.hasOwn(workflowCounts, row.status)) workflowCounts[row.status as keyof typeof workflowCounts] = Number(row.count) || 0;
  }
  const byRisk = new Map<string, { risk_level: string; count: number; blocked: number }>();
  let stepTotal = 0, plannedSteps = 0, blockedSteps = 0, cancelledSteps = 0;
  for (const row of stepRows.results) {
    const count = Number(row.count) || 0;
    stepTotal += count;
    if (row.status === "planned") plannedSteps += count;
    if (row.status === "blocked") blockedSteps += count;
    if (row.status === "cancelled") cancelledSteps += count;
    const risk = byRisk.get(row.risk_level) ?? { risk_level: row.risk_level, count: 0, blocked: 0 };
    risk.count += count;
    if (row.status === "blocked") risk.blocked += count;
    byRisk.set(row.risk_level, risk);
  }
  const runs = {
    total: Number(runTotals?.total) || 0,
    planned: Number(runTotals?.planned) || 0,
    cancelled: Number(runTotals?.cancelled) || 0,
    approval_required: Number(runTotals?.approval_required) || 0
  };
  return {
    window_days: windowDays,
    workflows: {
      total: Object.values(workflowCounts).reduce((sum, count) => sum + count, 0),
      ...workflowCounts
    },
    runs,
    steps: {
      total: stepTotal,
      planned: plannedSteps,
      blocked: blockedSteps,
      cancelled: cancelledSteps,
      by_risk: [...byRisk.values()].sort((a, b) => a.risk_level.localeCompare(b.risk_level))
    },
    daily: dailyRows.results.map((row) => ({
      day: String(row.day ?? ""),
      total: Number(row.total) || 0,
      planned: Number(row.planned) || 0,
      cancelled: Number(row.cancelled) || 0
    })).reverse(),
    generated_at: new Date().toISOString()
  };
}

export async function listAutomationRuns(
  env: Env, ownerId: string, workflowId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT * FROM automation_runs WHERE owner_id = ? AND workflow_id = ? ORDER BY created_at DESC LIMIT 50"
  ).bind(ownerId, workflowId).all<Record<string, unknown>>();
  return result.results;
}

export async function listAutomationRunSteps(
  env: Env, ownerId: string, runId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT * FROM automation_run_steps WHERE owner_id = ? AND run_id = ? ORDER BY step_number"
  ).bind(ownerId, runId).all<Record<string, unknown>>();
  return result.results;
}

export async function cancelAutomationRun(
  env: Env, ownerId: string, actorId: string, runId: string
): Promise<Record<string, unknown> | null> {
  const current = await env.DB.prepare("SELECT * FROM automation_runs WHERE id = ? AND owner_id = ?")
    .bind(runId, ownerId).first<Record<string, unknown> & { status: "planned" | "cancelled"; workflow_id: string }>();
  if (!current) return null;
  if (current.status === "cancelled") return current;
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE automation_runs SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = 'planned'")
      .bind(runId, ownerId),
    env.DB.prepare(
      "INSERT INTO automation_events (id, owner_id, workflow_id, run_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, current.workflow_id, runId, actorId, "automation.run.cancelled", "{}")
  ]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("automation_run_status_conflict");
  return await env.DB.prepare("SELECT * FROM automation_runs WHERE id = ? AND owner_id = ?")
    .bind(runId, ownerId).first<Record<string, unknown>>();
}
