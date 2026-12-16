// Strategic Planning + Task Decomposition (Modules 03–04): DAG, criteria compiler.
import { randomUUID } from "node:crypto";
import { reasoningPipeline } from "./reasoning.mjs";

export function compileCriteria(intent, explicit) {
  if (Array.isArray(explicit) && explicit.length) {
    return explicit.map((c, i) => ({ id: c.id ?? `c${i + 1}`, text: c.text, required: c.required !== false, checkKind: c.checkKind ?? "review" }));
  }
  const criteria = [{ id: "c1", text: `objective achieved: ${intent.objective}`, required: true, checkKind: "review" }];
  intent.constraints.forEach((c, i) => criteria.push({ id: `c${i + 2}`, text: `constraint honored: ${c}`, required: true, checkKind: "review" }));
  const haystack = [intent.text ?? "", intent.objective ?? "", ...(intent.constraints ?? [])].join(" ");
  if (/\btests?\b/i.test(haystack)) criteria.push({ id: `c${criteria.length + 1}`, text: "tests executed and passing (evidence attached)", required: true, checkKind: "test" });
  return criteria;
}

// Steps: [{id,title,dependsOn[],capability,role?}] → topo batches; cycles ⇒ PLAN_INVALID.
export function topoBatches(steps) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  for (const s of steps) for (const d of s.dependsOn ?? []) if (!byId.has(d)) { const e = new Error(`unknown dependency ${d}`); e.code = "PLAN_INVALID"; throw e; }
  const done = new Set(), batches = [], remaining = new Map(steps.map((s) => [s.id, s]));
  while (remaining.size) {
    const ready = [...remaining.values()].filter((s) => (s.dependsOn ?? []).every((d) => done.has(d)));
    if (!ready.length) { const e = new Error("circular dependency in plan"); e.code = "PLAN_INVALID"; throw e; }
    batches.push(ready.map((s) => s.id));
    for (const s of ready) { done.add(s.id); remaining.delete(s.id); }
  }
  return batches;
}

export function buildPlan(text, { steps: explicitSteps, criteria, role = "senior-software-engineer", capability = "coding", dataClass = "INTERNAL", verificationClass = "standard" } = {}) {
  const reasoning = reasoningPipeline(text);
  const criteriaCompiled = compileCriteria(reasoning.intent, criteria);
  let steps = explicitSteps;
  if (!steps) {
    steps = reasoning.subproblems.map((sp, i) => ({
      id: `step-${i + 1}`, title: sp.text, dependsOn: i === 0 ? [] : [`step-${i}`],
      capability, role, files: reasoning.intent.files,
    }));
    // File-independent subproblem parts may parallelize: chain only file steps.
    if (reasoning.intent.files.length <= 1) steps = steps.map((s, i) => ({ ...s, dependsOn: [] }));
  }
  const batches = topoBatches(steps); // validates DAG
  return {
    reasoning, criteria: criteriaCompiled, steps, batches,
    estimates: { taskCount: steps.length, parallelWidth: Math.max(...batches.map((b) => b.length), 0), complexity: reasoning.intent.complexity },
    risks: reasoning.alternatives.flatMap((a) => a.risks ?? []),
  };
}

export function planToTaskSpecs(plan, { idPrefix = "plan", workspace = null, filesOwned = [] } = {}) {
  return plan.steps.map((s) => ({
    id: `${idPrefix}-${s.id}-${randomUUID().slice(0, 8)}`,
    title: s.title, role: s.role ?? "senior-software-engineer", capability: s.capability ?? "coding",
    dependsOn: [], // filled by orchestrator after enqueue (ids resolved there)
    acceptanceCriteria: plan.criteria, dataClass: "INTERNAL", verificationClass: "standard",
    workspace, filesOwned,
  }));
}
