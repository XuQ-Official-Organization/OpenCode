import type { Env } from "../types";

export type OrchestrationStatus = "draft" | "ready" | "completed" | "cancelled";
export interface OrchestrationPlan {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  status: OrchestrationStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  step_count?: number;
}
export interface OrchestrationStep {
  id: string;
  plan_id: string;
  task_id: string;
  task_title: string;
  task_status: string;
  position: number;
}
export const ORCHESTRATION_STATUSES = new Set<OrchestrationStatus>(["draft", "ready", "completed", "cancelled"]);
export const ORCHESTRATION_TRANSITIONS: Record<OrchestrationStatus, readonly OrchestrationStatus[]> = {
  draft: ["ready", "cancelled"],
  ready: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};
export const canTransitionOrchestrationStatus = (from: OrchestrationStatus, to: OrchestrationStatus): boolean =>
  from === to || ORCHESTRATION_TRANSITIONS[from].includes(to);

export async function listOrchestrationPlans(
  env: Env, ownerId: string
): Promise<Array<OrchestrationPlan & { steps: OrchestrationStep[] }>> {
  const plans = await env.DB.prepare(
    "SELECT p.*, COUNT(s.id) AS step_count FROM (SELECT * FROM orchestration_plans WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100) p LEFT JOIN orchestration_plan_steps s ON s.owner_id = p.owner_id AND s.plan_id = p.id GROUP BY p.id ORDER BY p.updated_at DESC"
  ).bind(ownerId).all<OrchestrationPlan>();
  if (plans.results.length === 0) return [];
  const steps = await env.DB.prepare(
    "SELECT s.id, s.plan_id, s.task_id, t.title AS task_title, t.status AS task_status, s.position FROM orchestration_plan_steps s JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id WHERE s.owner_id = ? AND s.plan_id IN (SELECT id FROM orchestration_plans WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100) ORDER BY s.plan_id, s.position"
  ).bind(ownerId, ownerId).all<OrchestrationStep>();
  const grouped = new Map<string, OrchestrationStep[]>();
  for (const step of steps.results) {
    const items = grouped.get(step.plan_id) ?? [];
    items.push(step);
    grouped.set(step.plan_id, items);
  }
  return plans.results.map((plan) => ({ ...plan, steps: grouped.get(plan.id) ?? [] }));
}

export async function createOrchestrationPlan(
  env: Env, ownerId: string, actorId: string, titleInput: string,
  descriptionInput: string, taskIdsInput: string[]
): Promise<OrchestrationPlan> {
  const title = titleInput.trim();
  const description = descriptionInput.trim();
  const taskIds = [...new Set(taskIdsInput.map((id) => id.trim()).filter(Boolean))];
  if (title.length < 1 || title.length > 120) throw new Error("orchestration_title_invalid");
  if (description.length > 2000) throw new Error("orchestration_description_invalid");
  if (taskIds.length < 1 || taskIds.length > 50 || taskIds.length !== taskIdsInput.length) {
    throw new Error("orchestration_tasks_invalid");
  }
  const placeholders = taskIds.map(() => "?").join(",");
  const tasks = await env.DB.prepare(
    "SELECT id, title, status FROM tasks WHERE owner_id = ? AND id IN (" + placeholders + ")"
  ).bind(ownerId, ...taskIds).all<{ id: string; title: string; status: string }>();
  if (tasks.results.length !== taskIds.length) throw new Error("orchestration_task_not_found");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO orchestration_plans (id, owner_id, title, description, status, created_by) VALUES (?, ?, ?, ?, 'draft', ?)"
    ).bind(id, ownerId, title, description, actorId),
    ...taskIds.map((taskId, position) => env.DB.prepare(
      "INSERT INTO orchestration_plan_steps (id, owner_id, plan_id, task_id, position) VALUES (?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), ownerId, id, taskId, position)),
    env.DB.prepare(
      "INSERT INTO orchestration_events (id, owner_id, plan_id, actor_id, event_type, details_json) VALUES (?, ?, ?, ?, 'orchestration.plan.created', ?)"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ task_count: taskIds.length, status: "draft" }))
  ];
  await env.DB.batch(statements);
  const plan = await env.DB.prepare(
    "SELECT * FROM orchestration_plans WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<OrchestrationPlan>();
  if (!plan) throw new Error("orchestration_create_failed");
  return plan;
}

async function validatePlanReadiness(env: Env, ownerId: string, planId: string): Promise<void> {
  const steps = await env.DB.prepare(
    "SELECT s.task_id, s.position, t.status FROM orchestration_plan_steps s JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id WHERE s.owner_id = ? AND s.plan_id = ? AND t.owner_id = ? ORDER BY s.position"
  ).bind(ownerId, planId, ownerId).all<{ task_id: string; position: number; status: string }>();
  if (steps.results.length === 0) throw new Error("orchestration_plan_empty");
  const positions = new Map(steps.results.map((step) => [step.task_id, step.position]));
  if (steps.results.some((step) => step.status === "cancelled")) throw new Error("orchestration_task_cancelled");
  if (steps.results.some((step) => step.status === "blocked")) throw new Error("orchestration_task_blocked");
  const taskIds = steps.results.map((step) => step.task_id);
  const placeholders = taskIds.map(() => "?").join(",");
  const dependencies = await env.DB.prepare(
    "SELECT d.task_id, d.depends_on_task_id, blocker.status AS blocker_status FROM task_dependencies d JOIN tasks blocker ON blocker.id = d.depends_on_task_id AND blocker.owner_id = d.owner_id WHERE d.owner_id = ? AND d.task_id IN (" + placeholders + ") AND blocker.owner_id = ?"
  ).bind(ownerId, ...taskIds, ownerId).all<{ task_id: string; depends_on_task_id: string; blocker_status: string }>();
  for (const dependency of dependencies.results) {
    const currentPosition = positions.get(dependency.task_id);
    const dependencyPosition = positions.get(dependency.depends_on_task_id);
    if (dependencyPosition !== undefined && currentPosition !== undefined) {
      if (dependencyPosition >= currentPosition) throw new Error("orchestration_dependency_order_invalid");
    } else if (dependency.blocker_status !== "completed") {
      throw new Error("orchestration_external_dependency_unresolved");
    }
  }
}


export interface OrchestrationSimulationTask {
  task_id: string;
  task_title: string;
  task_status: string;
  position: number;
}
export interface OrchestrationSimulationDependency {
  task_id: string;
  depends_on_task_id: string;
  blocker_title: string;
  blocker_status: string;
}
export interface OrchestrationSimulationIssue {
  code: "task_cancelled" | "task_blocked" | "dependency_order_invalid" | "external_dependency_unresolved";
  task_id: string;
  dependency_task_id?: string;
  message: string;
}
export interface OrchestrationSimulationStep extends OrchestrationSimulationTask {
  state: "completed" | "ordered" | "waiting" | "blocked";
  waiting_for: string[];
  blockers: string[];
}
export interface OrchestrationSimulation {
  plan_id: string;
  plan_title: string;
  plan_status: OrchestrationStatus;
  simulated_at: string;
  step_count: number;
  ordered_count: number;
  waiting_count: number;
  blocked_count: number;
  completed_count: number;
  can_mark_ready: boolean;
  can_complete: boolean;
  issues: OrchestrationSimulationIssue[];
  steps: OrchestrationSimulationStep[];
}

export function buildOrchestrationSimulation(
  plan: Pick<OrchestrationPlan, "id" | "title" | "status">,
  tasks: OrchestrationSimulationTask[],
  dependencies: OrchestrationSimulationDependency[],
  simulatedAt = new Date().toISOString()
): OrchestrationSimulation {
  const positions = new Map(tasks.map((task) => [task.task_id, task.position]));
  const taskById = new Map(tasks.map((task) => [task.task_id, task]));
  const issues: OrchestrationSimulationIssue[] = [];
  const steps = [...tasks].sort((a, b) => a.position - b.position).map((task) => {
    const blockers: string[] = [];
    const waitingFor: string[] = [];
    if (task.task_status === "cancelled") {
      blockers.push("Task is cancelled and cannot participate in a ready plan.");
      issues.push({ code: "task_cancelled", task_id: task.task_id, message: blockers[blockers.length - 1] });
    } else if (task.task_status === "blocked") {
      blockers.push("Task is blocked and must be unblocked before the plan can be readied.");
      issues.push({ code: "task_blocked", task_id: task.task_id, message: blockers[blockers.length - 1] });
    }
    for (const dependency of dependencies.filter((item) => item.task_id === task.task_id)) {
      const dependencyPosition = positions.get(dependency.depends_on_task_id);
      if (dependencyPosition !== undefined) {
        if (dependencyPosition >= task.position) {
          const message = "An in-plan dependency is ordered after its dependent task.";
          blockers.push(message);
          issues.push({ code: "dependency_order_invalid", task_id: task.task_id, dependency_task_id: dependency.depends_on_task_id, message });
        } else if (taskById.get(dependency.depends_on_task_id)?.task_status !== "completed") {
          waitingFor.push(dependency.depends_on_task_id);
        }
      } else if (dependency.blocker_status !== "completed") {
        const message = "An external dependency is not completed.";
        blockers.push(message);
        issues.push({ code: "external_dependency_unresolved", task_id: task.task_id, dependency_task_id: dependency.depends_on_task_id, message });
      }
    }
    const state: OrchestrationSimulationStep["state"] = blockers.length ? "blocked"
      : task.task_status === "completed" ? "completed"
      : waitingFor.length ? "waiting" : "ordered";
    return { ...task, state, waiting_for: waitingFor, blockers };
  });
  const blockedCount = steps.filter((step) => step.state === "blocked").length;
  const waitingCount = steps.filter((step) => step.state === "waiting").length;
  const completedCount = steps.filter((step) => step.state === "completed").length;
  const orderedCount = steps.filter((step) => step.state === "ordered").length;
  return {
    plan_id: plan.id, plan_title: plan.title, plan_status: plan.status,
    simulated_at: simulatedAt, step_count: steps.length,
    ordered_count: orderedCount, waiting_count: waitingCount,
    blocked_count: blockedCount, completed_count: completedCount,
    can_mark_ready: plan.status === "draft" && steps.length > 0 && blockedCount === 0,
    can_complete: plan.status === "ready" && steps.length > 0 && completedCount === steps.length,
    issues, steps
  };
}

export async function simulateOrchestrationPlan(
  env: Env, ownerId: string, planId: string
): Promise<OrchestrationSimulation | null> {
  const plan = await env.DB.prepare(
    "SELECT id, title, status FROM orchestration_plans WHERE id = ? AND owner_id = ?"
  ).bind(planId, ownerId).first<Pick<OrchestrationPlan, "id" | "title" | "status">>();
  if (!plan) return null;
  const tasks = await env.DB.prepare(
    "SELECT s.task_id, s.position, t.title AS task_title, t.status AS task_status FROM orchestration_plan_steps s JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id WHERE s.owner_id = ? AND s.plan_id = ? ORDER BY s.position"
  ).bind(ownerId, planId).all<OrchestrationSimulationTask>();
  const taskIds = tasks.results.map((task) => task.task_id);
  let dependencies: OrchestrationSimulationDependency[] = [];
  if (taskIds.length) {
    const placeholders = taskIds.map(() => "?").join(",");
    const result = await env.DB.prepare(
      "SELECT d.task_id, d.depends_on_task_id, blocker.title AS blocker_title, blocker.status AS blocker_status FROM task_dependencies d JOIN tasks blocker ON blocker.id = d.depends_on_task_id AND blocker.owner_id = d.owner_id WHERE d.owner_id = ? AND d.task_id IN (" + placeholders + ")"
    ).bind(ownerId, ...taskIds).all<OrchestrationSimulationDependency>();
    dependencies = result.results;
  }
  return buildOrchestrationSimulation(plan, tasks.results, dependencies);
}

export async function updateOrchestrationPlanStatus(
  env: Env, ownerId: string, actorId: string, planId: string, status: OrchestrationStatus
): Promise<OrchestrationPlan | null> {
  if (!ORCHESTRATION_STATUSES.has(status)) throw new Error("orchestration_status_invalid");
  const current = await env.DB.prepare(
    "SELECT * FROM orchestration_plans WHERE id = ? AND owner_id = ?"
  ).bind(planId, ownerId).first<OrchestrationPlan>();
  if (!current) return null;
  if (!canTransitionOrchestrationStatus(current.status, status)) throw new Error("orchestration_transition_invalid");
  if (status === "ready") await validatePlanReadiness(env, ownerId, planId);
  if (status === "completed") {
    const pending = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM orchestration_plan_steps s JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id WHERE s.owner_id = ? AND s.plan_id = ? AND t.owner_id = ? AND t.status <> 'completed'"
    ).bind(ownerId, planId, ownerId).first<{ count: number }>();
    if ((pending?.count ?? 0) > 0) throw new Error("orchestration_tasks_incomplete");
  }
  if (status !== current.status) {
    const eventId = crypto.randomUUID();
    // Repeat readiness predicates inside the write statement so task/dependency changes
    // between preflight validation and the status transition cannot bypass the guard.
    const readinessGuard = status === "ready"
      ? `AND EXISTS (
          SELECT 1 FROM orchestration_plan_steps s WHERE s.owner_id = ? AND s.plan_id = ?
        )
        AND NOT EXISTS (
          SELECT 1 FROM orchestration_plan_steps s
          JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id
          WHERE s.owner_id = ? AND s.plan_id = ? AND t.status IN ('cancelled', 'blocked')
        )
        AND NOT EXISTS (
          SELECT 1
          FROM task_dependencies d
          JOIN orchestration_plan_steps current_step
            ON current_step.owner_id = d.owner_id AND current_step.plan_id = ? AND current_step.task_id = d.task_id
          LEFT JOIN orchestration_plan_steps blocker_step
            ON blocker_step.owner_id = d.owner_id AND blocker_step.plan_id = current_step.plan_id
            AND blocker_step.task_id = d.depends_on_task_id
          JOIN tasks blocker ON blocker.id = d.depends_on_task_id AND blocker.owner_id = d.owner_id
          WHERE d.owner_id = ?
            AND ((blocker_step.id IS NOT NULL AND blocker_step.position >= current_step.position)
              OR (blocker_step.id IS NULL AND blocker.status <> 'completed'))
        )`
      : status === "completed"
        ? `AND EXISTS (
            SELECT 1 FROM orchestration_plan_steps s WHERE s.owner_id = ? AND s.plan_id = ?
          )
          AND NOT EXISTS (
            SELECT 1 FROM orchestration_plan_steps s
            JOIN tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id
            WHERE s.owner_id = ? AND s.plan_id = ? AND t.status <> 'completed'
          )`
        : "";
    const guardBindings = status === "ready"
      ? [ownerId, planId, ownerId, planId, planId, ownerId]
      : status === "completed" ? [ownerId, planId, ownerId, planId] : [];
    const results = await env.DB.batch([
      env.DB.prepare(
        "UPDATE orchestration_plans SET status = ?, updated_at = CURRENT_TIMESTAMP, completed_at = CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id = ? AND owner_id = ? AND status = ?" + readinessGuard
      ).bind(status, status, planId, ownerId, current.status, ...guardBindings),
      env.DB.prepare(
        "INSERT INTO orchestration_events (id, owner_id, plan_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'orchestration.plan.status.changed', ? WHERE changes() = 1"
      ).bind(eventId, ownerId, planId, actorId, JSON.stringify({ from: current.status, to: status }))
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("orchestration_status_conflict");
  }
  return await env.DB.prepare(
    "SELECT * FROM orchestration_plans WHERE id = ? AND owner_id = ?"
  ).bind(planId, ownerId).first<OrchestrationPlan>();
}

export async function listOrchestrationEvents(
  env: Env, ownerId: string, planId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, plan_id, actor_id, event_type, details_json, created_at FROM orchestration_events WHERE owner_id = ? AND plan_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(ownerId, planId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { ...row, details };
  });
}
