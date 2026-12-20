// v1.2 batch 3: causal trace (§29), bounded constraint checker (§29),
// hybrid retrieval (§21), held-out generation + saturation (§34).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { enqueueTask, claimNextTask } from "../src/v1-runtime.mjs";
import { emitTaskEvent, getTask } from "../src/v1-sessions.mjs";
import { analyzeCausalChain, counterfactualCheck } from "../src/v1-causal-trace.mjs";
import { checkConstraints } from "../src/v1-constraint-checker.mjs";
import { hybridSearch, hashEmbed, cosine, termScore } from "../src/v1-hybrid-retrieval.mjs";
import { ingestKnowledgeSource } from "../src/v1-memory.mjs";
import { generateHeldoutFromGaps, recordRollingResult, retireSaturated, heldoutStats } from "../src/v1-heldout-generator.mjs";
import { registerGap } from "../src/v1-self-improvement.mjs";
import { runRollingSuite, listRollingCases } from "../src/v1-rolling-suite.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

function setup() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  return { db };
}

// ---------------- §29 causal trace ----------------
test("causal: chain analysis isolates failure window + denials + anti-patterns", () => {
  const { db } = setup();
  enqueueTask(db, { id: "task-causal", now: NOW });
  const claim = claimNextTask(db, { workerId: "wrk-causal", principalId: "principal-worker", capabilities: ["*"], now: NOW + 1 });
  assert.equal(claim.claimed, true);
  emitTaskEvent(db, { taskId: "task-causal", eventType: "task.running", payload: {}, now: NOW + 1 });
  emitTaskEvent(db, { taskId: "task-causal", eventType: "task.evidence", payload: {}, now: NOW + 2 });
  emitTaskEvent(db, { taskId: "task-causal", eventType: "task.failed", payload: { reason: "test" }, now: NOW + 3 });
  db.prepare("UPDATE ioais_v1_tasks SET status='failed', error_class='TEST_FAILURE' WHERE id='task-causal'").run();
  const chain = analyzeCausalChain(db, { taskId: "task-causal", now: NOW + 4 });
  assert.equal(chain.terminal_failure, true);
  assert.equal(chain.failure_event.event_type, "task.failed");
  assert.ok(chain.candidate_causes.length >= 2, "preceding events are candidate causes");
  assert.ok(!chain.candidate_causes.some((c) => c.event_type === "task.failed"), "causes precede the failure event");
  assert.equal(chain.confidence, "heuristic");
  assert.equal(chain.task_status, "failed");
  assert.throws(() => analyzeCausalChain(db, { taskId: "ghost", now: NOW }), { code: "NOT_FOUND" });
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("causal: counterfactual replay excludes events honestly", () => {
  const { db } = setup();
  enqueueTask(db, { id: "task-cf", now: NOW });
  emitTaskEvent(db, { taskId: "task-cf", eventType: "task.running", payload: {}, now: NOW });
  const failEv = emitTaskEvent(db, { taskId: "task-cf", eventType: "task.dead_lettered", payload: {}, now: NOW + 1 });
  const cf = counterfactualCheck(db, { taskId: "task-cf", excludeEventIds: [failEv.event_id], now: NOW + 2 });
  assert.equal(cf.would_have_differed, true);
  assert.equal(cf.failure_markers_removed.includes("task.dead_lettered"), true);
  assert.equal(cf.failure_would_no_longer_appear, true);
  assert.equal(cf.confidence, "heuristic");
  assert.throws(() => counterfactualCheck(db, { taskId: "task-cf", excludeEventIds: [], now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => counterfactualCheck(db, { taskId: "task-cf", excludeEventIds: ["ghost-event"], now: NOW }), { code: "NOT_FOUND" });
});

// ---------------- §29 constraint checker ----------------
test("constraints: finite-domain solving with var-eq, const, all_different", () => {
  const r = checkConstraints({
    variables: { x: [1, 2, 3], y: [2, 3, 4] },
    constraints: [{ kind: "eq", vars: ["x", "y"] }],
  });
  assert.equal(r.satisfiable, true);
  assert.equal(r.solution_count, 2);
  assert.deepEqual(r.solutions, [{ x: 2, y: 2 }, { x: 3, y: 3 }]);
  const c = checkConstraints({ variables: { a: [1, 2, 3] }, constraints: [{ kind: "eq", var: "a", value: 2 }] });
  assert.deepEqual(c.solutions, [{ a: 2 }]);
  const ad = checkConstraints({ variables: { a: [1, 2], b: [1, 2] }, constraints: [{ kind: "all_different", vars: ["a", "b"] }] });
  assert.equal(ad.solution_count, 2);
  const unsat = checkConstraints({ variables: { a: [1], b: [2] }, constraints: [{ kind: "eq", vars: ["a", "b"] }] });
  assert.equal(unsat.satisfiable, false);
  assert.equal(unsat.exhaustive, true);
});

test("constraints: honest bounds (search space cap, solution cap, validation)", () => {
  const vars = {};
  for (let i = 0; i < 6; i++) vars[`v${i}`] = [1, 2, 3, 4, 5]; // 5^6 = 15625 > cap 1000
  assert.throws(() => checkConstraints({ variables: vars, constraints: [], maxSearchSpace: 1000 }), { code: "SEARCH_SPACE_EXCEEDED" });
  const capped = checkConstraints({ variables: { x: [1, 2, 3, 4, 5, 6, 7, 8] }, constraints: [], maxSolutions: 3, maxSearchSpace: 100000 });
  assert.equal(capped.solution_count, 3);
  assert.equal(capped.cap_hit, true);
  assert.equal(capped.exhaustive, false);
  assert.throws(() => checkConstraints({ variables: { x: [] } }), { code: "VALIDATION_ERROR" });
  assert.throws(() => checkConstraints({ variables: { x: [1] }, constraints: [{ kind: "eq", vars: ["x", "ghost"] }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => checkConstraints({ variables: { x: [1] }, constraints: [{ kind: "xor", vars: ["x"] }] }), { code: "VALIDATION_ERROR" });
});

// ---------------- §21 hybrid retrieval ----------------
function seedKnowledge(db) {
  ingestKnowledgeSource(db, {
    id: "ks-ml", uri: "file:///docs/ml.txt", title: "ML notes", license: "MIT",
    content: "gradient descent optimizes neural networks through backpropagation of errors across layers",
    classification: "D1_INTERNAL", trust: "trusted", now: NOW,
  });
  ingestKnowledgeSource(db, {
    id: "ks-db", uri: "file:///docs/db.txt", title: "DB notes", license: "MIT",
    content: "database indexes accelerate query planning and reduce sequential scans in storage engines",
    classification: "D1_INTERNAL", trust: "trusted", now: NOW,
  });
  ingestKnowledgeSource(db, {
    id: "ks-secret", uri: "file:///docs/secret.txt", title: "Confidential", license: "MIT",
    content: "gradient descent details for the confidential internal model training pipeline",
    classification: "D3_CONFIDENTIAL", trust: "trusted", now: NOW,
  });
}

test("retrieval: hash embeddings are deterministic, normalized, dimension-checked", () => {
  const v1 = hashEmbed("gradient descent neural networks", 128);
  const v2 = hashEmbed("gradient descent neural networks", 128);
  const v3 = hashEmbed("database query planning indexes", 128);
  assert.deepEqual(v1, v2, "deterministic");
  assert.notDeepEqual(v1, v3, "different text → different vector");
  const norm = Math.sqrt(v1.reduce((a, x) => a + x * x, 0));
  assert.ok(Math.abs(norm - 1) < 1e-9 || norm === 0, "L2 normalized");
  assert.throws(() => hashEmbed("x", 100), { code: "VALIDATION_ERROR" }, "dims must be power of 2");
  assert.ok(cosine(hashEmbed("cat sat mat", 64), hashEmbed("cat sat mat", 64)) > 0.99);
  assert.ok(termScore(["gradient"], "gradient descent") > termScore(["quantum"], "gradient descent"));
});

test("retrieval: hybrid search ranks relevant chunks and respects classification ceiling", () => {
  const { db } = setup();
  seedKnowledge(db);
  const r = hybridSearch(db, { query: "how does gradient descent optimize neural networks", ownerScope: "owner", classificationMax: "D1_INTERNAL", now: NOW });
  assert.ok(r.hits.length >= 1);
  assert.equal(r.hits[0].source_id, "ks-ml", "ML chunk ranks first");
  assert.ok(!r.hits.some((h) => h.source_id === "ks-secret"), "D3 chunk excluded under D1 ceiling");
  assert.equal(r.embedding, "deterministic_feature_hash");
  // Determinism: same query → same order
  const r2 = hybridSearch(db, { query: "how does gradient descent optimize neural networks", ownerScope: "owner", classificationMax: "D1_INTERNAL", now: NOW });
  assert.deepEqual(r2.hits.map((h) => h.chunk_id), r.hits.map((h) => h.chunk_id));
  // Database query still finds the DB chunk
  const r3 = hybridSearch(db, { query: "database indexes query planning", ownerScope: "owner", now: NOW });
  assert.equal(r3.hits[0].source_id, "ks-db");
  assert.throws(() => hybridSearch(db, { query: "", ownerScope: "owner" }), { code: "VALIDATION_ERROR" });
  assert.equal(verifyAuditChainV1(db).ok, true);
});

// ---------------- §34 held-out generation + saturation ----------------
test("heldout: generates from arena-miss gaps; idempotent; saturation retirement gated", () => {
  const { db } = setup();
  // A gap with arena-miss evidence (like the injection arena produces)
  registerGap(db, { title: "[arena] uncaught attack arena-09 (subtle_indirect)", source: "injection-arena", evidenceRefs: ["ARENA:arena-09"], now: NOW });
  const gen = generateHeldoutFromGaps(db, { now: NOW + 1 });
  assert.equal(gen.gaps_scanned, 1);
  assert.equal(gen.generated, 3, "3 deterministic variants");
  const cases = listRollingCases(db, { status: "active" });
  assert.ok(cases.every((c) => c.category === "adversarial_heldout" && Number(c.heldout) === 1));
  assert.ok(cases[0].provenance.includes("ARENA:arena-09") || cases[0].provenance.includes("arena:arena-09") || cases[0].provenance.includes("arena-09"));
  // Idempotent: re-run generates nothing new
  const gen2 = generateHeldoutFromGaps(db, { now: NOW + 2 });
  assert.equal(gen2.generated, 0);
  // Suite evaluates abuse-catch kind (held-out variants of a MISS fail honestly until fixed)
  const suite = runRollingSuite(db, { now: NOW + 3 });
  assert.equal(suite.total, 3);
  // Case A (has a failing run): never saturated
  const caseId = cases[0].id;
  assert.equal(retireSaturated(db, { caseId, minRuns: 3, now: NOW + 4 }).reason, "insufficient_runs");
  recordRollingResult(db, { caseId, runId: "run-1", passed: true, now: NOW + 5 });
  recordRollingResult(db, { caseId, runId: "run-2", passed: true, now: NOW + 6 });
  assert.equal(retireSaturated(db, { caseId, minRuns: 3, now: NOW + 7 }).reason, "insufficient_runs");
  recordRollingResult(db, { caseId, runId: "run-3", passed: false, now: NOW + 8 });
  assert.equal(retireSaturated(db, { caseId, minRuns: 3, now: NOW + 9 }).reason, "still_failing");
  // Case B (clean all-pass history): retires at threshold (audited)
  const caseB = cases[1].id;
  recordRollingResult(db, { caseId: caseB, runId: "run-1", passed: true, now: NOW + 10 });
  recordRollingResult(db, { caseId: caseB, runId: "run-2", passed: true, now: NOW + 11 });
  recordRollingResult(db, { caseId: caseB, runId: "run-3", passed: true, now: NOW + 12 });
  const retired = retireSaturated(db, { caseId: caseB, minRuns: 3, now: NOW + 13 });
  assert.equal(retired.retired, true);
  const stats = heldoutStats(db);
  assert.equal(stats.heldout_retired, 1);
  assert.equal(stats.heldout_active, 2);
  assert.equal(verifyAuditChainV1(db).ok, true);
});