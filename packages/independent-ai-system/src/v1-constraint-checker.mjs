// v1 bounded constraint checker (§29): a small deterministic solver for
// finite-domain variables and simple constraints — honest replacement for
// "trust the LLM's arithmetic" on bounded problems (scheduling, allocation,
// small puzzles). NOT a full Z3/SAT integration (external dependency decision,
// FEATURE_ROADMAP): search space is capped and the cap is reported.
import { v1Error } from "./contracts.mjs";

export const CONSTRAINT_KINDS = ["eq", "neq", "lt", "gt", "leq", "geq", "all_different"];

function validateConstraint(c) {
  if (!c || !CONSTRAINT_KINDS.includes(c.kind)) throw v1Error("VALIDATION_ERROR", `unknown constraint kind ${String(c?.kind).slice(0, 30)}`);
  if (c.kind === "all_different") {
    if (!Array.isArray(c.vars) || c.vars.length < 2) throw v1Error("VALIDATION_ERROR", "all_different needs >= 2 vars");
    return c;
  }
  if (c.var !== undefined && c.value !== undefined) return c;
  if (Array.isArray(c.vars) && c.vars.length === 2) return c;
  throw v1Error("VALIDATION_ERROR", "constraint needs {var,value} or {vars:[a,b]}");
}

function satisfies(c, assignment) {
  if (c.kind === "all_different") {
    const vals = c.vars.map((v) => assignment[v]);
    return new Set(vals).size === vals.length;
  }
  const a = c.var !== undefined ? assignment[c.var] : assignment[c.vars[0]];
  const b = c.var !== undefined ? c.value : assignment[c.vars[1]];
  switch (c.kind) {
    case "eq": return a === b;
    case "neq": return a !== b;
    case "lt": return a < b;
    case "gt": return a > b;
    case "leq": return a <= b;
    case "geq": return a >= b;
    default: return false;
  }
}

// Brute-force over the cartesian product with a hard search-space cap.
// Deterministic: same inputs → same solution order.
export function checkConstraints({ variables = {}, constraints = [], maxSolutions = 10, maxSearchSpace = 200_000 } = {}) {
  const names = Object.keys(variables);
  if (!names.length) throw v1Error("VALIDATION_ERROR", "at least one variable required");
  for (const n of names) {
    const domain = variables[n];
    if (!Array.isArray(domain) || !domain.length || domain.length > 100) throw v1Error("VALIDATION_ERROR", `domain for ${n} must be a 1..100 array`);
    if (domain.some((v) => !Number.isFinite(v))) throw v1Error("VALIDATION_ERROR", `domain for ${n} must contain finite numbers`);
  }
  if (!Number.isInteger(maxSolutions) || maxSolutions < 1 || maxSolutions > 1000) throw v1Error("VALIDATION_ERROR", "maxSolutions must be 1..1000");
  const checked = constraints.map(validateConstraint);
  for (const c of checked) {
    const vars = c.kind === "all_different" ? c.vars : c.var !== undefined ? [c.var] : c.vars;
    for (const v of vars) if (!names.includes(v)) throw v1Error("VALIDATION_ERROR", `constraint references unknown variable ${v}`);
  }
  const space = names.reduce((acc, n) => acc * variables[n].length, 1);
  if (space > maxSearchSpace) throw v1Error("SEARCH_SPACE_EXCEEDED", `search space ${space} exceeds cap ${maxSearchSpace} (bounded checker; use a solver integration for bigger problems)`);
  const solutions = [];
  const assignment = {};
  const search = (depth) => {
    if (solutions.length >= maxSolutions) return;
    if (depth === names.length) {
      if (checked.every((c) => satisfies(c, assignment))) solutions.push({ ...assignment });
      return;
    }
    const name = names[depth];
    for (const value of variables[name]) {
      assignment[name] = value;
      search(depth + 1);
      if (solutions.length >= maxSolutions) return;
    }
  };
  search(0);
  return {
    satisfiable: solutions.length > 0,
    solutions,
    solution_count: solutions.length,
    search_space: space,
    cap_hit: solutions.length >= maxSolutions,
    exhaustive: solutions.length < maxSolutions,
    variables: names,
    constraints_checked: checked.length,
  };
}