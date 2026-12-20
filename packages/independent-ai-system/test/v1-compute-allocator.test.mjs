// UTAK Option 2b — difficulty-aware test-time compute allocator.
// Synthetic / $0 / local: allocation is policy (more local orchestration work
// within free-tier quotas), never paid spend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { enqueueTask, claimNextTask } from "../src/v1-runtime.mjs";
import { runPatchPipeline } from "../src/v1-patch-pipeline.mjs";
import { scoreTaskDifficulty, tierForScore, allocateCompute, pipelineBudgetFor, DIFFICULTY_TIERS } from "../src/v1-compute-allocator.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

test("scoring: easy task scores low, hard task scores high; bounded 0..100", () => {
  const easy = scoreTaskDifficulty({ criteriaCount: 1, dataClass: "D0_PUBLIC", capability: "coding", textLength: 100 });
  const hard = scoreTaskDifficulty({ criteriaCount: 8, dataClass: "D3_CONFIDENTIAL", capability: "reasoning", recentFailures: 4, recentSuccesses: 1, textLength: 40_000 });
  assert.ok(easy <= 33, `easy should be light tier, got ${easy}`);
  assert.ok(hard > 66, `hard should be heavy tier, got ${hard}`);
  const clamped = scoreTaskDifficulty({ criteriaCount: 1000, dataClass: "D4_SECRET", capability: "reasoning", recentFailures: 100, recentSuccesses: 0, textLength: 1_000_000 });
  assert.equal(clamped, 100, "score clamps at 100 (30+30+12+20+15=107 raw)");
  assert.equal(scoreTaskDifficulty({}), scoreTaskDifficulty({}), "deterministic");
});

test("scoring: validates inputs", () => {
  assert.throws(() => scoreTaskDifficulty({ criteriaCount: -1 }), (e) => e.code === "VALIDATION_ERROR");
  assert.throws(() => scoreTaskDifficulty({ recentFailures: 1.5 }), (e) => e.code === "VALIDATION_ERROR");
});

test("tiers: boundary-inclusive mapping score → tier", () => {
  assert.equal(tierForScore(0).tier, "light");
  assert.equal(tierForScore(33).tier, "light");
  assert.equal(tierForScore(34).tier, "standard");
  assert.equal(tierForScore(66).tier, "standard");
  assert.equal(tierForScore(67).tier, "heavy");
  assert.equal(tierForScore(100).tier, "heavy");
  assert.throws(() => tierForScore(101), (e) => e.code === "VALIDATION_ERROR");
  assert.throws(() => tierForScore(-1), (e) => e.code === "VALIDATION_ERROR");
});

test("allocation: light stays cheap; heavy earns more drafts/retries/context (bounded)", () => {
  const light = allocateCompute({ criteriaCount: 1, dataClass: "D0_PUBLIC", capability: "coding" });
  const heavy = allocateCompute({ criteriaCount: 8, dataClass: "D3_CONFIDENTIAL", capability: "reasoning", recentFailures: 5, textLength: 30_000 });
  assert.equal(light.tier, "light");
  assert.equal(light.drafts, 1);
  assert.equal(light.maxRetries, 0);
  assert.equal(heavy.tier, "heavy");
  assert.equal(heavy.drafts, DIFFICULTY_TIERS.heavy.drafts);
  assert.ok(heavy.drafts > light.drafts, "harder task earns more drafts");
  assert.ok(heavy.contextBudget.maxBytes > light.contextBudget.maxBytes, "harder task earns more context");
  // $0 boundedness: every tier is capped (no unbounded allocation exists)
  for (const tier of Object.values(DIFFICULTY_TIERS)) {
    assert.ok(tier.drafts <= 5 && tier.maxRetries <= 2 && tier.contextBudget.maxBytes <= 200_000);
  }
});

test("pipelineBudgetFor: audits and returns runPatchPipeline-consumable params", () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const out = pipelineBudgetFor(db, { criteriaCount: 2, dataClass: "D1_INTERNAL", capability: "coding" }, { taskId: "task-alloc", now: NOW });
  assert.equal(out.pipeline.contextBudget.maxBytes, out.allocation.contextBudget.maxBytes);
  assert.equal(typeof out.pipeline.maxRetries, "number");
  const audit = db.prepare("SELECT * FROM ioais_v1_audit WHERE action='compute.allocate' ORDER BY seq DESC").all();
  assert.ok(audit.length >= 1, "allocation audited");
});

test("end-to-end: allocator-derived budget runs the real six-gate pipeline", () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  enqueueTask(db, { id: "task-alloc-e2e", title: "allocated task", capability: "coding", dataClass: "D1_INTERNAL", now: NOW });
  const claim = claimNextTask(db, { workerId: "wrk-alloc", principalId: "principal-worker", capabilities: ["*"], now: NOW + 1 });
  assert.equal(claim.claimed, true);
  const { pipeline } = pipelineBudgetFor(db, { criteriaCount: 6, dataClass: "D2_PERSONAL", capability: "reasoning", recentFailures: 2, textLength: 10_000 }, { taskId: "task-alloc-e2e", now: NOW + 2 });
  const passRunner = () => ({ passed: true, output: "ok" });
  const result = runPatchPipeline(db, {
    taskId: "task-alloc-e2e", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: { files: [{ path: "src/f.mjs", content: "export const x = 1;" }] }, allowedPaths: ["src/"],
    runners: { typecheck: passRunner, tests: passRunner, verifier: passRunner },
    verifierPrincipal: "principal-verifier",
    contextBudget: pipeline.contextBudget, maxRetries: pipeline.maxRetries,
    now: NOW + 3,
  });
  assert.equal(result.status, "completed", JSON.stringify(result));
  const gates = result.gates.map((g) => g.gate);
  assert.ok(gates.includes("typecheck") && gates.includes("tests") && gates.includes("verifier"));
});
