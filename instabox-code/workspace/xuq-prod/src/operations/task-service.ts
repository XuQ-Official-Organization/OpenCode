import type { Env } from "../types";
import { ownsProject } from "../db";

export type TaskStatus = "inbox" | "ready" | "in_progress" | "blocked" | "completed" | "cancelled";
export type TaskPriority = "low" | "normal" | "high" | "urgent";

export interface TaskRecord {
  id: string;
  owner_id: string;
  workspace_id: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigned_agent_id: string | null;
  due_at: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  priority?: TaskPriority;
  workspaceId?: string | null;
  dueAt?: string | null;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  workspaceId?: string | null;
  dueAt?: string | null;
}

export const TASK_STATUSES = new Set<TaskStatus>(["inbox", "ready", "in_progress", "blocked", "completed", "cancelled"]);
export const TASK_PRIORITIES = new Set<TaskPriority>(["low", "normal", "high", "urgent"]);
export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  inbox: ["ready", "in_progress", "cancelled"],
  ready: ["inbox", "in_progress", "blocked", "cancelled"],
  in_progress: ["ready", "blocked", "completed", "cancelled"],
  blocked: ["ready", "in_progress", "cancelled"],
  completed: ["ready"],
  cancelled: ["inbox"]
};

export const canTransitionTaskStatus = (from: TaskStatus, to: TaskStatus): boolean => from === to || TASK_TRANSITIONS[from].includes(to);

export type TaskRunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export interface TaskRunRecord {
  id: string;
  owner_id: string;
  task_id: string;
  execution_mode: "manual" | "agent" | "automation";
  status: TaskRunStatus;
  idempotency_key: string | null;
  started_at: string | null;
  finished_at: string | null;
  result_summary: string;
  error_code: string | null;
  retry_of_run_id?: string | null;
  attempt_number?: number;
  created_at: string;
  updated_at: string;
}
export const TASK_RUN_STATUSES = new Set<TaskRunStatus>(["queued", "running", "succeeded", "failed", "cancelled"]);
export const TASK_RUN_TRANSITIONS: Record<TaskRunStatus, readonly TaskRunStatus[]> = {
  queued: ["running", "cancelled"],
  running: ["succeeded", "failed", "cancelled"],
  succeeded: [],
  failed: [],
  cancelled: []
};
export const canTransitionTaskRunStatus = (from: TaskRunStatus, to: TaskRunStatus): boolean =>
  from === to || TASK_RUN_TRANSITIONS[from].includes(to);

export async function listTaskRuns(
  env: Env, ownerId: string, taskId: string
): Promise<TaskRunRecord[]> {
  const result = await env.DB.prepare(
    "SELECT * FROM task_runs WHERE owner_id = ? AND task_id = ? ORDER BY created_at DESC LIMIT 50"
  ).bind(ownerId, taskId).all<TaskRunRecord>();
  return result.results;
}

export async function createManualTaskRun(
  env: Env, ownerId: string, actorId: string, taskId: string, idempotencyKey?: string
): Promise<TaskRunRecord> {
  const task = await env.DB.prepare(
    "SELECT id, status FROM tasks WHERE id = ? AND owner_id = ?"
  ).bind(taskId, ownerId).first<{ id: string; status: TaskStatus }>();
  if (!task) throw new Error("task_run_task_not_found");
  if (task.status === "completed" || task.status === "cancelled") throw new Error("task_run_task_terminal");
  const suppliedKey = idempotencyKey?.trim() || null;
  if (suppliedKey && suppliedKey.length > 128) throw new Error("task_run_idempotency_invalid");
  if (suppliedKey) {
    const existing = await env.DB.prepare(
      "SELECT * FROM task_runs WHERE owner_id = ? AND idempotency_key = ?"
    ).bind(ownerId, suppliedKey).first<TaskRunRecord>();
    if (existing) {
      if (existing.task_id !== taskId || existing.execution_mode !== "manual") throw new Error("task_run_idempotency_conflict");
      return existing;
    }
  }
  const key = suppliedKey || crypto.randomUUID();
  const id = crypto.randomUUID();
  try {
    const statements = [
      env.DB.prepare(
        "INSERT INTO task_runs (id, owner_id, task_id, execution_mode, status, idempotency_key) VALUES (?, ?, ?, 'manual', 'queued', ?)"
      ).bind(id, ownerId, taskId, key),
      env.DB.prepare(
        "INSERT INTO task_run_events (id, owner_id, task_id, run_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1"
      ).bind(crypto.randomUUID(), ownerId, taskId, id, actorId, "task_run.created",
        JSON.stringify({ execution_mode: "manual", status: "queued" }))
    ];
    const results = await env.DB.batch(statements);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("task_run_create_failed");
  } catch (error) {
    const existing = await env.DB.prepare(
      "SELECT * FROM task_runs WHERE owner_id = ? AND idempotency_key = ?"
    ).bind(ownerId, key).first<TaskRunRecord>();
    if (existing) {
      if (existing.task_id === taskId && existing.execution_mode === "manual") return existing;
      throw new Error("task_run_idempotency_conflict");
    }
    throw error;
  }
  const run = await env.DB.prepare(
    "SELECT * FROM task_runs WHERE id = ? AND owner_id = ? AND task_id = ?"
  ).bind(id, ownerId, taskId).first<TaskRunRecord>();
  if (!run) throw new Error("task_run_create_failed");
  return run;
}

export const MAX_TASK_RUN_ATTEMPTS = 5;

export async function retryFailedTaskRun(
  env: Env, ownerId: string, actorId: string, runId: string
): Promise<TaskRunRecord> {
  const previous = await env.DB.prepare(
    "SELECT * FROM task_runs WHERE id = ? AND owner_id = ?"
  ).bind(runId, ownerId).first<TaskRunRecord>();
  if (!previous) throw new Error("task_run_not_found");
  if (previous.execution_mode !== "manual") throw new Error("task_run_execution_disabled");
  if (previous.status !== "failed") throw new Error("task_run_retry_not_failed");
  const attemptNumber = Number(previous.attempt_number ?? 1) + 1;
  if (!Number.isInteger(attemptNumber) || attemptNumber > MAX_TASK_RUN_ATTEMPTS) {
    throw new Error("task_run_retry_limit_reached");
  }
  const existing = await env.DB.prepare(
    "SELECT * FROM task_runs WHERE owner_id = ? AND retry_of_run_id = ?"
  ).bind(ownerId, runId).first<TaskRunRecord>();
  if (existing) {
    if (existing.task_id !== previous.task_id || existing.execution_mode !== "manual" ||
        Number(existing.attempt_number ?? 1) !== attemptNumber) {
      throw new Error("task_run_retry_integrity_conflict");
    }
    return existing;
  }
  const task = await env.DB.prepare(
    "SELECT id, status FROM tasks WHERE id = ? AND owner_id = ?"
  ).bind(previous.task_id, ownerId).first<{ id: string; status: TaskStatus }>();
  if (!task) throw new Error("task_run_task_not_found");
  if (task.status === "completed" || task.status === "cancelled") throw new Error("task_run_task_terminal");
  const retryId = crypto.randomUUID();
  const retryKey = "task-retry:" + previous.id + ":" + attemptNumber;
  try {
    const results = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO task_runs (id, owner_id, task_id, execution_mode, status, idempotency_key, retry_of_run_id, attempt_number) VALUES (?, ?, ?, 'manual', 'queued', ?, ?, ?)"
      ).bind(retryId, ownerId, previous.task_id, retryKey, previous.id, attemptNumber),
      env.DB.prepare(
        "INSERT INTO task_run_events (id, owner_id, task_id, run_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1"
      ).bind(crypto.randomUUID(), ownerId, previous.task_id, retryId, actorId, "task_run.retry.created",
        JSON.stringify({ retry_of_run_id: previous.id, attempt_number: attemptNumber, previous_error_code: previous.error_code }))
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("task_run_retry_create_failed");
  } catch (error) {
    const raced = await env.DB.prepare(
      "SELECT * FROM task_runs WHERE owner_id = ? AND retry_of_run_id = ?"
    ).bind(ownerId, runId).first<TaskRunRecord>();
    if (raced) {
      if (raced.task_id !== previous.task_id || raced.execution_mode !== "manual" ||
          Number(raced.attempt_number ?? 1) !== attemptNumber) {
        throw new Error("task_run_retry_integrity_conflict");
      }
      return raced;
    }
    throw error;
  }
  const retry = await env.DB.prepare(
    "SELECT * FROM task_runs WHERE id = ? AND owner_id = ? AND task_id = ?"
  ).bind(retryId, ownerId, previous.task_id).first<TaskRunRecord>();
  if (!retry) throw new Error("task_run_retry_create_failed");
  return retry;
}

export async function updateTaskRunStatus(
  env: Env, ownerId: string, actorId: string, runId: string,
  status: TaskRunStatus, resultSummary = "", errorCode: string | null = null
): Promise<TaskRunRecord | null> {
  if (!TASK_RUN_STATUSES.has(status)) throw new Error("task_run_status_invalid");
  const current = await env.DB.prepare(
    "SELECT * FROM task_runs WHERE id = ? AND owner_id = ?"
  ).bind(runId, ownerId).first<TaskRunRecord & { execution_mode: "manual" | "agent" | "automation" }>();
  if (!current) return null;
  if (current.execution_mode !== "manual") throw new Error("task_run_execution_disabled");
  if (!canTransitionTaskRunStatus(current.status, status)) throw new Error("task_run_transition_invalid");
  if (resultSummary.length > 2000) throw new Error("task_run_summary_invalid");
  if (errorCode && !/^[a-z0-9_.-]{1,80}$/i.test(errorCode)) throw new Error("task_run_error_code_invalid");
  if (status !== current.status) {
    const started = status === "running" ? "started_at = COALESCE(started_at, CURRENT_TIMESTAMP)," : "";
    const finished = ["succeeded", "failed", "cancelled"].includes(status) ? "finished_at = CURRENT_TIMESTAMP," : "";
    const update = env.DB.prepare(
      "UPDATE task_runs SET status = ?, result_summary = ?, error_code = ?, " + started + " " + finished + " updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ? AND execution_mode = 'manual'"
    ).bind(status, resultSummary.trim(), errorCode, runId, ownerId, current.status);
    const event = env.DB.prepare(
      "INSERT INTO task_run_events (id, owner_id, task_id, run_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(
      crypto.randomUUID(), ownerId, current.task_id, runId, actorId, "task_run.status.changed",
      JSON.stringify({ from: current.status, to: status, error_code: errorCode })
    );
    // D1 batch is transactional: the status update and its audit event commit or roll back together.
    const results = await env.DB.batch([update, event]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("task_run_status_conflict");
  }
  return await env.DB.prepare(
    "SELECT * FROM task_runs WHERE id = ? AND owner_id = ?"
  ).bind(runId, ownerId).first<TaskRunRecord>();
}

export async function listTaskRunEvents(
  env: Env, ownerId: string, runId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, task_id, run_id, actor_id, event_type, details_json, created_at FROM task_run_events WHERE owner_id = ? AND run_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(ownerId, runId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { ...row, details };
  });
}

export async function listTasks(
  env: Env, ownerId: string, status?: TaskStatus | null, limit = 100
): Promise<TaskRecord[]> {
  const requestedLimit = Number.isFinite(limit) ? Math.trunc(limit) : 100;
  const safeLimit = Math.max(1, Math.min(100, requestedLimit));
  if (status && !TASK_STATUSES.has(status)) throw new Error("task_status_invalid");
  const query = status
    ? "SELECT * FROM tasks WHERE owner_id = ? AND status = ? ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, sort_order, updated_at DESC LIMIT ?"
    : "SELECT * FROM tasks WHERE owner_id = ? ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, sort_order, updated_at DESC LIMIT ?";
  const result = status
    ? await env.DB.prepare(query).bind(ownerId, status, safeLimit).all<TaskRecord>()
    : await env.DB.prepare(query).bind(ownerId, safeLimit).all<TaskRecord>();
  return result.results;
}

export async function createTask(
  env: Env, ownerId: string, actorId: string, input: CreateTaskInput
): Promise<TaskRecord> {
  const title = input.title.trim();
  const description = (input.description ?? "").trim();
  const priority = input.priority ?? "normal";
  const workspaceId = input.workspaceId ?? null;
  const dueAt = input.dueAt ?? null;
  if (title.length < 1 || title.length > 120) throw new Error("task_title_invalid");
  if (description.length > 4000) throw new Error("task_description_invalid");
  if (!TASK_PRIORITIES.has(priority)) throw new Error("task_priority_invalid");
  if (workspaceId && !(await ownsProject(env, ownerId, workspaceId))) throw new Error("task_workspace_not_found");
  if (dueAt && (!Number.isFinite(Date.parse(dueAt)) || new Date(dueAt).toISOString() !== dueAt)) throw new Error("task_due_date_invalid");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO tasks (id, owner_id, workspace_id, title, description, status, priority, due_at) VALUES (?, ?, ?, ?, ?, 'inbox', ?, ?)"
    ).bind(id, ownerId, workspaceId, title, description, priority, dueAt),
    env.DB.prepare(
      "INSERT INTO task_events (id, owner_id, task_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, "task.created",
      JSON.stringify({ status: "inbox", priority, workspace_id: workspaceId }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("task_create_failed");
  const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<TaskRecord>();
  if (!task) throw new Error("task_create_failed");
  return task;
}

export async function updateTask(
  env: Env, ownerId: string, actorId: string, taskId: string, input: UpdateTaskInput
): Promise<TaskRecord | null> {
  const current = await env.DB.prepare("SELECT * FROM tasks WHERE id = ? AND owner_id = ?")
    .bind(taskId, ownerId).first<TaskRecord>();
  if (!current) return null;
  const nextStatus = input.status ?? current.status;
  const nextPriority = input.priority ?? current.priority;
  if (!TASK_STATUSES.has(nextStatus)) throw new Error("task_status_invalid");
  if (!TASK_PRIORITIES.has(nextPriority)) throw new Error("task_priority_invalid");
  if (!canTransitionTaskStatus(current.status, nextStatus)) throw new Error("task_transition_invalid");
  const title = input.title === undefined ? current.title : input.title.trim();
  const description = input.description === undefined ? current.description : input.description.trim();
  const workspaceId = input.workspaceId === undefined ? current.workspace_id : input.workspaceId;
  const dueAt = input.dueAt === undefined ? current.due_at : input.dueAt;
  if (title.length < 1 || title.length > 120) throw new Error("task_title_invalid");
  if (description.length > 4000) throw new Error("task_description_invalid");
  if (workspaceId && !(await ownsProject(env, ownerId, workspaceId))) throw new Error("task_workspace_not_found");
  if (dueAt && (!Number.isFinite(Date.parse(dueAt)) || new Date(dueAt).toISOString() !== dueAt)) throw new Error("task_due_date_invalid");
  const completedAt = nextStatus === "completed" ? (current.completed_at ?? new Date().toISOString()) : null;
  const changed: Record<string, unknown> = {};
  if (title !== current.title) changed.title = true;
  if (description !== current.description) changed.description = true;
  if (nextStatus !== current.status) changed.status = { from: current.status, to: nextStatus };
  if (nextPriority !== current.priority) changed.priority = { from: current.priority, to: nextPriority };
  if (workspaceId !== current.workspace_id) changed.workspace_id = workspaceId;
  if (dueAt !== current.due_at) changed.due_at = dueAt;
  const update = env.DB.prepare(
    "UPDATE tasks SET workspace_id = ?, title = ?, description = ?, status = ?, priority = ?, due_at = ?, completed_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = ? AND priority = ? AND title = ? AND description = ? AND workspace_id IS ? AND due_at IS ? AND completed_at IS ? AND updated_at = ?"
  ).bind(
    workspaceId, title, description, nextStatus, nextPriority, dueAt, completedAt,
    taskId, ownerId, current.status, current.priority, current.title, current.description,
    current.workspace_id, current.due_at, current.completed_at, current.updated_at
  );
  const statements = [update];
  if (Object.keys(changed).length) {
    statements.push(env.DB.prepare(
      "INSERT INTO task_events (id, owner_id, task_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, taskId, actorId, "task.updated", JSON.stringify(changed)));
  }
  // The task write and its audit event are committed or rolled back as one D1 transaction.
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("task_update_conflict");
  return await env.DB.prepare("SELECT * FROM tasks WHERE id = ? AND owner_id = ?")
    .bind(taskId, ownerId).first<TaskRecord>();
}

export async function addTaskDependency(
  env: Env, ownerId: string, actorId: string, taskId: string, dependsOnTaskId: string
): Promise<void> {
  if (taskId === dependsOnTaskId) throw new Error("task_dependency_cycle");
  const [task, blocker] = await Promise.all([
    env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?").bind(taskId, ownerId).first<{ id: string }>(),
    env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?").bind(dependsOnTaskId, ownerId).first<{ id: string }>()
  ]);
  if (!task || !blocker) throw new Error("task_not_found");
  const statements = [
    env.DB.prepare(
      "INSERT OR IGNORE INTO task_dependencies (id, owner_id, task_id, depends_on_task_id) SELECT ?, ?, ?, ? WHERE NOT EXISTS (WITH RECURSIVE reachable(id) AS (SELECT depends_on_task_id FROM task_dependencies WHERE owner_id = ? AND task_id = ? UNION SELECT d.depends_on_task_id FROM task_dependencies d JOIN reachable r ON d.task_id = r.id WHERE d.owner_id = ?) SELECT 1 FROM reachable WHERE id = ?)"
    ).bind(crypto.randomUUID(), ownerId, taskId, dependsOnTaskId, ownerId, dependsOnTaskId, ownerId, taskId),
    env.DB.prepare(
      "INSERT INTO task_events (id, owner_id, task_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, taskId, actorId, "task.dependency.added",
      JSON.stringify({ depends_on_task_id: dependsOnTaskId }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) === 0) {
    const existing = await env.DB.prepare(
      "SELECT id FROM task_dependencies WHERE owner_id = ? AND task_id = ? AND depends_on_task_id = ?"
    ).bind(ownerId, taskId, dependsOnTaskId).first<{ id: string }>();
    if (existing) return;
    throw new Error("task_dependency_cycle");
  }
}

export async function listTaskDependencies(
  env: Env, ownerId: string, taskId: string
): Promise<Array<{ id: string; title: string; status: TaskStatus }>> {
  const result = await env.DB.prepare(
    "SELECT t.id, t.title, t.status FROM task_dependencies d JOIN tasks t ON t.id = d.depends_on_task_id WHERE d.owner_id = ? AND d.task_id = ? AND t.owner_id = ? ORDER BY t.title"
  ).bind(ownerId, taskId, ownerId).all<{ id: string; title: string; status: TaskStatus }>();
  return result.results;
}

export async function listTaskEvents(
  env: Env, ownerId: string, taskId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT e.id, e.task_id, e.actor_id, e.event_type, e.details_json, e.created_at FROM task_events e JOIN tasks t ON t.id = e.task_id WHERE e.owner_id = ? AND e.task_id = ? AND t.owner_id = ? ORDER BY e.created_at DESC, e.id DESC LIMIT 100"
  ).bind(ownerId, taskId, ownerId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { id: row.id, task_id: row.task_id, actor_id: row.actor_id, event_type: row.event_type, details, created_at: row.created_at };
  });
}
