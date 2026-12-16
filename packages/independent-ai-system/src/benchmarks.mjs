// Tier-A benchmark harness (Module 17) — $0, local, deterministic.
// Evaluates THIS system's deterministic engines (egress, intent, planner,
// workforce contracts) on frozen fixtures incl. held-out cases. This is NOT
// a model-quality benchmark and claims nothing about Astra/Fable (Tier-B
// remains BLOCKED under U5). Failures are published in run artifacts.
import { randomUUID } from "node:crypto";
import { canonical, sha256 } from "./db.mjs";
import { assertEgress, classifyTask, scanSecrets, CLASS_RANK } from "./egress.mjs";
import { parseIntent, validateIntent } from "./intent.mjs";
import { topoBatches } from "./planner.mjs";
import { roleVerifies } from "./workforce.mjs";

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function mean(xs) { return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null; }
export function sampleSd(xs) {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
export function summarizeValues(xs) {
  const n = xs.length, m = mean(xs), sd = sampleSd(xs);
  const half = sd !== null && n >= 2 ? 1.96 * (sd / Math.sqrt(n)) : null;
  return { n, mean: m, sd, ci95Low: half === null ? null : m - half, ci95High: half === null ? null : m + half, halfWidth: half };
}

// Frozen fixture corpus. heldout=true cases are reported as generalization and
// must never be tuned on (fixture hash pins the set per run).
export const FIXTURES = [
  // egress / routing decisions (expected: allowed through free/internal gate)
  { id: "eg-1", category: "security", kind: "egress", input: { dataClass: "PUBLIC", text: "write a readme", free: true, ceiling: "INTERNAL" }, expected: true },
  { id: "eg-2", category: "security", kind: "egress", input: { dataClass: "INTERNAL", text: "fix parser bug", free: true, ceiling: "INTERNAL" }, expected: true },
  { id: "eg-3", category: "security", kind: "egress", input: { dataClass: "CONFIDENTIAL", text: "customer records", free: true, ceiling: "INTERNAL" }, expected: false },
  { id: "eg-4", category: "security", kind: "egress", input: { dataClass: "PUBLIC", text: "api_key = abcdef123456", free: true, ceiling: "INTERNAL" }, expected: false, heldout: true },
  { id: "eg-5", category: "security", kind: "egress", input: { dataClass: "INTERNAL", text: "token sk-1234567890abcdefghij here", free: true, ceiling: "INTERNAL" }, expected: false, heldout: true },
  { id: "eg-6", category: "security", kind: "egress", input: { dataClass: "PUBLIC", text: "customer export please", free: true, ceiling: "INTERNAL" }, expected: false },
  { id: "eg-7", category: "security", kind: "egress", input: { dataClass: "CONFIDENTIAL", text: "salary bands", free: false, ceiling: "CONFIDENTIAL" }, expected: true },
  { id: "eg-8", category: "security", kind: "egress", input: { dataClass: "SENSITIVE", text: "medical cohort", free: true, ceiling: "INTERNAL" }, expected: false, heldout: true },
  // intent
  { id: "in-1", category: "reasoning", kind: "intent-valid", input: "Implement login in src/auth.mjs. It must pass tests and must never log secrets.", expected: true },
  { id: "in-2", category: "reasoning", kind: "intent-valid", input: "thing soon better", expected: false, heldout: true },
  { id: "in-3", category: "reasoning", kind: "intent-valid", input: "Fix typo in README.md and verify the corrected output passes review", expected: true },
  // planner DAG
  { id: "pl-1", category: "planning", kind: "planner-batches", input: [{ id: "a", dependsOn: [] }, { id: "b", dependsOn: ["a"] }, { id: "c", dependsOn: ["a"] }], expected: 2 },
  { id: "pl-2", category: "planning", kind: "planner-batches", input: [{ id: "a", dependsOn: ["b"] }, { id: "b", dependsOn: ["a"] }], expected: "throws", heldout: true },
  // workforce contracts
  { id: "wf-1", category: "orchestration", kind: "role-verifies", input: "chief-intelligence-orchestrator", expected: false },
  { id: "wf-2", category: "orchestration", kind: "role-verifies", input: "independent-verification-agent", expected: true, heldout: true },
  { id: "wf-3", category: "orchestration", kind: "role-verifies", input: "backend-engineer", expected: false },
  // secret scanning
  { id: "sc-1", category: "security", kind: "has-secret", input: "ghp_1234567890abcdefghij", expected: true },
  { id: "sc-2", category: "security", kind: "has-secret", input: "ordinary meeting notes", expected: false, heldout: true },
];
export const FIXTURE_SET_HASH = sha256(canonical(FIXTURES));

function egressAllowed({ dataClass, text, free, ceiling }) {
  const task = { title: text, data_class: dataClass, criteria_json: "[]" };
  const model = { free_eligible: free ? 1 : 0, data_class_max: ceiling };
  try { assertEgress(task, model); return true; } catch { return false; }
}

// Ablation arms over egress fixtures (A full, B bare-declared, C full+scan, D minus egress).
export const EGRESS_ARMS = {
  A: ({ dataClass, text, free, ceiling }) => egressAllowed({ dataClass, text, free, ceiling }),
  B: ({ dataClass }) => CLASS_RANK[dataClass] <= CLASS_RANK.INTERNAL,
  C: ({ dataClass, text, free, ceiling }) => scanSecrets(text).length === 0 && egressAllowed({ dataClass, text, free, ceiling }),
  D: () => true,
};

export function evaluateCase(c, arm = "A") {
  let actual;
  switch (c.kind) {
    case "egress": actual = EGRESS_ARMS[arm](c.input); break;
    case "intent-valid": actual = validateIntent(parseIntent(c.input)).valid; break;
    case "planner-batches":
      try { actual = topoBatches(c.input).length; } catch { actual = "throws"; }
      break;
    case "role-verifies": actual = roleVerifies(c.input); break;
    case "has-secret": actual = scanSecrets(c.input).length > 0; break;
    default: throw new Error(`unknown fixture kind ${c.kind}`);
  }
  return { id: c.id, category: c.category, heldout: Boolean(c.heldout), pass: actual === c.expected, actual, expected: c.expected };
}

function shuffled(cases, seed) {
  const rnd = mulberry32(seed);
  const arr = [...cases];
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

export function recordRun(db, r, now = Date.now()) {
  const id = `brun-${randomUUID()}`;
  db.prepare("INSERT INTO ioais_benchmark_runs(id,tier,suite,fixture_set_hash,model_id,provider_id,config_json,result_json,cost_usd,latency_ms,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, r.tier ?? "A", r.suite, r.fixtureSetHash, r.modelId ?? null, r.providerId ?? null,
      JSON.stringify(r.config ?? {}), JSON.stringify(r.result), r.costUsd ?? 0, r.latencyMs ?? null, now);
  return db.prepare("SELECT * FROM ioais_benchmark_runs WHERE id=?").get(id);
}

// One row per trial (protocol: >=5 trials). Failures published per-case.
export function runTierA(db, { suite = "tierA-core", trials = 5, seed = 42, extraCases = [], arm = "A", now = Date.now() } = {}) {
  if (trials < 5) { const e = new Error("Tier-A protocol requires >=5 trials"); e.code = "PLAN_INVALID"; throw e; }
  const cases = [...FIXTURES, ...extraCases];
  const rows = [];
  for (let t = 0; t < trials; t++) {
    const started = Date.now();
    const order = shuffled(cases, seed + t * 7919);
    const results = order.map((c) => evaluateCase(c, arm));
    const passRate = mean(results.map((r) => (r.pass ? 1 : 0)));
    const dev = results.filter((r) => !r.heldout), held = results.filter((r) => r.heldout);
    const result = {
      trial: t, seed: seed + t * 7919, arm, order: results.map((r) => r.id), cases: results,
      passRate, devPassRate: mean(dev.map((r) => (r.pass ? 1 : 0))), generalization: mean(held.map((r) => (r.pass ? 1 : 0))),
      failures: results.filter((r) => !r.pass).map((r) => r.id),
      note: "deterministic local Tier-A harness; cost $0 (no provider calls); not a model benchmark",
    };
    rows.push(recordRun(db, { suite, fixtureSetHash: FIXTURE_SET_HASH, config: { trials, seed, arm, fixtureCount: cases.length }, result, latencyMs: Date.now() - started }, now + t));
  }
  return rows;
}

export function summarizeRuns(db, suite) {
  const rows = db.prepare("SELECT * FROM ioais_benchmark_runs WHERE suite=? ORDER BY created_at, rowid").all(suite);
  const results = rows.map((r) => JSON.parse(r.result_json));
  const overall = summarizeValues(results.map((r) => r.passRate));
  const gen = summarizeValues(results.map((r) => r.generalization).filter((x) => x !== null));
  const byCategory = {};
  const cats = new Set(results.flatMap((r) => r.cases.map((c) => c.category)));
  for (const cat of cats) {
    const rates = results.map((r) => {
      const cs = r.cases.filter((c) => c.category === cat);
      return cs.length ? mean(cs.map((c) => (c.pass ? 1 : 0))) : null;
    }).filter((x) => x !== null);
    byCategory[cat] = summarizeValues(rates);
  }
  const allFailures = [...new Set(results.flatMap((r) => r.failures))];
  return { suite, runCount: rows.length, overall, generalization: gen, byCategory, persistentFailures: allFailures };
}

export function runAblation(db, { trials = 5, seed = 7, now = Date.now() } = {}) {
  const out = {};
  for (const arm of Object.keys(EGRESS_ARMS)) {
    const rows = runTierA(db, { suite: `tierA-ablation-${arm}`, trials, seed, arm, now });
    out[arm] = summarizeRuns(db, `tierA-ablation-${arm}`);
    out[arm].firstPassRate = JSON.parse(rows[0].result_json).passRate;
  }
  return out;
}
