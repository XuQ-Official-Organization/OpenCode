// v1 zero-code workflow builder (§33): declarative DAG specs compile into the
// EXISTING task-graph machinery (validateTaskGraph/topoBatches/enqueueTask) —
// no bypass, no parallel task system. Budget and approval gates are compiled
// into every step. Cycle/dangling detection happens at compile time (before
// any task is created); materialization re-validates through the graph API.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";
import { enqueueTask } from "./v1-runtime.mjs";
import { validateTaskGraph, topoBatches } from "./v1-sessions.mjs";

export function compileWorkflow(spec) {
  if (!spec || typeof spec !== "object") throw v1Error("VALIDATION_ERROR", "workflow spec required");
  const { name, steps } = spec;
  if (!name || typeof name !== "string") throw v1Error("VALIDATION_ERROR", "workflow name required");
  if (!Array.isArray(steps) || !steps.length) throw v1Error("VALIDATION_ERROR", "at least one step required");
  const ids = new Set();
  for (const s of steps) {
    if (!s?.id || typeof s.id !== "string") throw v1Error("VALIDATION_ERROR", "every step needs an id");
    if (ids.has(s.id)) throw v1Error("VALIDATION_ERROR", `duplicate step id ${s.id}`);
    ids.add(s.id);
  }
  for (const s of steps) {
    for (const dep of s.dependsOn ?? []) {
      if (!ids.has(dep)) throw v1Error("VALIDATION_ERROR", `dangling dependency ${dep} on step ${s.id}`);
      if (dep === s.id) throw v1Error("VALIDATION_ERROR", `step ${s.id} depends on itself`);
    }
  }
  // Cycle detection (deterministic DFS)
  const state = new Map(); // id → 0 unvisited, 1 in-stack, 2 done
  const visit = (id) => {
    if (state.get(id) === 1) throw v1Error("VALIDATION_ERROR", `workflow cycle at ${id}`);
    if (state.get(id) === 2) return;
    state.set(id, 1);
    const step = steps.find((s) => s.id === id);
    for (const dep of step.dependsOn ?? []) visit(dep);
    state.set(id, 2);
  };
  for (const s of steps) visit(s.id);
  // topoBatches/validateTaskGraph consume {node_id, dependencies} node shapes.
  const nodes = steps.map((s) => ({ node_id: s.id, dependencies: s.dependsOn ?? [] }));
  const batches = topoBatches(nodes);
  return {
    compiled: true, name: redactSafe(name, { maxLen: 120 }),
    steps: steps.map((s) => ({
      id: s.id,
      capability: s.capability ?? "general",
      dependsOn: s.dependsOn ?? [],
      criteria: Array.isArray(s.criteria) && s.criteria.length ? s.criteria : [{ id: `${s.id}-c1`, text: "verified evidence", required: true }],
      requiresApproval: Boolean(s.requiresApproval),
      budget: s.budget ?? {},
    })),
    batches,
    parallelism: batches.map((b) => b.length),
    step_count: steps.length,
  };
}

// Materialize a compiled workflow: create real tasks through enqueueTask and
// register the DAG through validateTaskGraph (the existing, audited path).
export function materializeWorkflow(db, { workflowId = newId("wf"), spec, sessionId = null, ownerScope = "owner", now = Date.now(), actor = "principal-owner" } = {}) {
  const compiled = compileWorkflow(spec);
  return tx(db, () => {
    const taskIds = new Map(); // step id → task id
    for (const step of compiled.steps) {
      const task = enqueueTask(db, {
        ownerScope, sessionId,
        title: `[${compiled.name}] ${step.id}`,
        capability: step.capability,
        criteria: step.criteria,
        requiresApproval: step.requiresApproval,
        now, actor,
      });
      taskIds.set(step.id, task.id);
    }
    // Wire the DAG through the existing graph validator (cycles rejected there too).
    const graphId = newId("graph");
    const nodes = compiled.steps.map((s) => ({ node_id: taskIds.get(s.id), dependencies: (s.dependsOn ?? []).map((d) => taskIds.get(d)) }));
    const firstTaskId = taskIds.get(compiled.steps[0].id);
    validateTaskGraph(db, { taskId: firstTaskId, graphId, nodes, now, actor });
    appendAuditV1(db, { actor, role: "owner", action: "workflow.materialize", targetRef: workflowId, decision: "created", detail: { name: compiled.name, tasks: taskIds.size, batches: compiled.batches.length }, ts: now });
    return {
      workflow_id: workflowId, graph_id: graphId, compiled,
      task_ids: Object.fromEntries(taskIds),
      batches: compiled.batches.map((b) => b.map((stepId) => taskIds.get(stepId))),
    };
  });
}