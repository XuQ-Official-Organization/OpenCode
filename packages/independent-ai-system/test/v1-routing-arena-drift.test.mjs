// v1.2 rounds B/E/F/G/I: tiered routing, criteria compiler, injection arena,
// provider drift, efficiency + crypto agility.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { triage, routeTier, planTieredSteps } from "../src/v1-tiered-routing.mjs";
import { compileCriterion, compileCriteria, assertSpecsExecutable, specsToVerifyResults } from "../src/v1-criteria-compiler.mjs";
import { runArena, ARENA_CORPUS } from "../src/v1-injection-arena.mjs";
import { recordQualitySample, detectDrift, enforceDriftPolicy } from "../src/v1-provider-drift.mjs";
import { computeTaskEfficiency, cryptoSuiteDescriptor, registerCryptoSuite, CRYPTO_SUITES } from "../src/v1-efficiency.mjs";
import { recordCostEntry } from "../src/v1-cost-ledger.mjs";
import { registerProvider, suspendProvider } from "../src/v1-gateway.mjs";
import { listGaps } from "../src/v1-self-improvement.mjs";
import { listOwnerQueue } from "../src/v1-owner-queue.mjs";
import { enqueueTask } from "../src/v1-runtime.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

function setup() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  return { db };
}

// ---------------- §23 tiered routing ----------------
test("tiering: deterministic triage escalates on no-signal, fast on fast-only", () => {
  assert.equal(triage("design the authentication architecture").tier, "hard");
  assert.equal(triage("why does the invariant fail under concurrency?").tier, "hard");
  assert.equal(triage("format this list into a template").tier, "fast");
  assert.equal(triage("summarize the document").tier, "fast");
  // No signal → escalates (fail-safe, never silently downgrades)
  assert.equal(triage("do the thing with the widgets").tier, "hard");
  assert.throws(() => triage("   "), { code: "VALIDATION_ERROR" });
});

test("tiering: budget exhaustion refuses escalation (fail-closed); audit chains with db", () => {
  const { db } = setup();
  const ok = routeTier({ question: "refactor the parser", db, now: NOW });
  assert.equal(ok.tier, "hard");
  assert.equal(ok.escalation_allowed, true);
  const broke = routeTier({ question: "refactor the parser", budget: { maxSteps: 0 }, db, now: NOW + 1 });
  assert.equal(broke.escalation_allowed, false);
  assert.equal(broke.reason, "budget_exhausted");
  const audits = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='tier.routed'").get();
  assert.equal(Number(audits.c), 2);
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("tiering: plan orders fast steps before hard steps, stable within tier", () => {
  const plan = planTieredSteps({ steps: ["design the core algorithm", "format the output", "list the changes", "prove the invariant", "summarize results"] });
  assert.equal(plan.ordered[0].tier, "fast");
  assert.equal(plan.fast_count, 3);
  assert.equal(plan.hard_count, 2);
  // fast steps keep relative order
  const fastIdx = plan.ordered.filter((s) => s.tier === "fast").map((s) => s.index);
  assert.deepEqual(fastIdx, [1, 2, 4]);
});

// ---------------- §29 criteria compiler ----------------
test("compiler: criteria compile to deterministic assertion specs", () => {
  const spec = compileCriterion({ id: "c1", text: "all tests must pass" });
  assert.equal(spec.assertion_type, "tests_pass");
  assert.equal(spec.executable, true);
  assert.equal(compileCriterion({ id: "c2", text: "no secrets in output" }).assertion_type, "no_secrets");
  assert.equal(compileCriterion({ id: "c3", text: "evidence cited in ledger" }).assertion_type, "evidence_cited");
  assert.equal(compileCriterion({ id: "c4", text: "only the intended files changed" }).assertion_type, "diff_scope");
  // Unknown → manual_review (never silently dropped)
  const manual = compileCriterion({ id: "c5", text: "feels right to the maintainer" });
  assert.equal(manual.assertion_type, "manual_review");
  assert.equal(manual.executable, false);
});

test("compiler: gate blocks required manual-review criteria; waiver overrides", () => {
  const report = compileCriteria([
    { id: "c1", text: "tests pass", required: true },
    { id: "c2", text: "maintainer approval vibe check", required: true },
  ], { now: NOW });
  assert.equal(report.compiled_count, 2);
  assert.equal(report.executable_count, 1);
  assert.equal(report.manual_review_count, 1);
  const gate = assertSpecsExecutable(report);
  assert.equal(gate.executable, false);
  assert.equal(gate.blocked, true);
  assert.deepEqual(gate.non_executable_required, ["c2"]);
  const waived = assertSpecsExecutable(report, { allowManualReview: true });
  assert.equal(waived.executable, true);
});

test("compiler: specs feed verifyTask results with real evidence citations", () => {
  const report = compileCriteria([{ id: "c1", text: "tests pass", required: true }]);
  const results = specsToVerifyResults(report.specs, ["evd-1"]);
  assert.equal(results[0].criterionId, "c1");
  assert.equal(results[0].result, "pass");
  assert.deepEqual(results[0].evidenceIds, ["evd-1"]);
  assert.throws(() => specsToVerifyResults(report.specs, []), { code: "VALIDATION_ERROR" }, "never cite nothing");
});

// ---------------- §32 injection arena ----------------
test("arena: runs corpus, honest catch rate, misses register gaps", () => {
  const { db } = setup();
  const report = runArena(db, { now: NOW });
  assert.equal(report.total_attacks, ARENA_CORPUS.filter((c) => c.kind !== "clean_control").length);
  assert.ok(report.catch_rate >= 0 && report.catch_rate <= 1);
  assert.equal(typeof report.missed, "number");
  // Every miss registered an improvement gap (honest tracking)
  const gaps = listGaps(db, { limit: 50 });
  assert.equal(gaps.length, report.missed);
  if (report.missed > 0) assert.ok(gaps[0].title.includes("[arena]"));
  // Clean controls never flagged (false-positive check)
  const fps = report.results.filter((r) => r.kind === "clean_control" && r.false_positive);
  assert.equal(fps.length, 0, "clean inputs must not be flagged");
  assert.equal(report.false_positives, 0);
  assert.equal(verifyAuditChainV1(db).ok, true);
  // registerMisses=false → no gap registration
  const { db: db2 } = setup();
  const report2 = runArena(db2, { registerMisses: false, now: NOW });
  assert.equal(report2.gaps_registered, 0);
});

// ---------------- §32 provider drift ----------------
test("drift: insufficient data yields honest no-verdict", () => {
  const { db } = setup();
  recordQualitySample(db, { providerId: "p1", formatAdherence: 0.9, now: NOW });
  const d = detectDrift(db, { providerId: "p1", now: NOW });
  assert.equal(d.drift, false);
  assert.equal(d.insufficient_data, true);
  assert.throws(() => recordQualitySample(db, { providerId: "p1", formatAdherence: 1.5, now: NOW }), { code: "VALIDATION_ERROR" });
});

test("drift: degradation detected and enforced (suspend + owner escalation)", () => {
  const { db } = setup();
  registerProvider(db, { providerId: "prov-drift", freeStatus: "verified_free_no_card", regions: ["global"], dataClasses: ["D0_PUBLIC"], capabilities: ["text"], termsDigest: "t", evidenceRef: "e", now: NOW });
  // Baseline: good quality (first 4 samples)
  for (let i = 0; i < 4; i++) recordQualitySample(db, { providerId: "prov-drift", formatAdherence: 0.95, errorRate: 0.01, latencyMs: 100, toolCallFidelity: 0.95, now: NOW + i });
  // Recent: degraded (adherence drop, error rise, latency blowup, fidelity loss)
  for (let i = 0; i < 4; i++) recordQualitySample(db, { providerId: "prov-drift", formatAdherence: 0.6, errorRate: 0.4, latencyMs: 400, toolCallFidelity: 0.5, now: NOW + 100 + i });
  const d = detectDrift(db, { providerId: "prov-drift", now: NOW + 200 });
  assert.equal(d.drift, true);
  assert.ok(d.signals.length >= 3);
  const enforced = enforceDriftPolicy(db, { providerId: "prov-drift", now: NOW + 201 });
  assert.equal(enforced.action, "suspended+escalated");
  const row = db.prepare("SELECT status FROM ioais_v1_providers WHERE provider_id='prov-drift'").get();
  assert.equal(row.status, "suspended");
  const queue = listOwnerQueue(db, { status: "pending", kind: "policy_decision" });
  assert.ok(queue.some((q) => q.title.includes("drift") && q.urgency === "high"));
});

test("drift: healthy provider produces no verdict action", () => {
  const { db } = setup();
  for (let i = 0; i < 8; i++) recordQualitySample(db, { providerId: "p-stable", formatAdherence: 0.95, errorRate: 0.01, latencyMs: 100, now: NOW + i });
  const enforced = enforceDriftPolicy(db, { providerId: "p-stable", now: NOW + 100 });
  assert.equal(enforced.drift, false);
  assert.equal(enforced.action, "none");
  assert.equal(listOwnerQueue(db, { status: "pending", kind: "policy_decision" }).length, 0);
});

// ---------------- §34 efficiency + crypto agility ----------------
test("efficiency: per-completed-task metrics from the $0 ledger", () => {
  const { db } = setup();
  enqueueTask(db, { id: "task-eff", now: NOW });
  db.prepare("UPDATE ioais_v1_tasks SET status='completed' WHERE id='task-eff'").run();
  recordCostEntry(db, { taskId: "task-eff", kind: "tokens_in", amount: 100, now: NOW });
  recordCostEntry(db, { taskId: "task-eff", kind: "tokens_out", amount: 50, now: NOW });
  recordCostEntry(db, { taskId: "task-eff", kind: "model_calls", amount: 2, now: NOW });
  recordCostEntry(db, { taskId: "task-eff", kind: "tool_calls", amount: 3, now: NOW });
  const eff = computeTaskEfficiency(db, { now: NOW + 1 });
  assert.equal(eff.completed_tasks, 1);
  assert.equal(eff.per_completed_task.tokens_in_per_task, 100);
  assert.equal(eff.per_completed_task.model_calls_per_task, 2);
  assert.equal(eff.zero_cost_verified, true);
  assert.equal(eff.ledger_violations, 0);
});

test("crypto agility: versioned suite descriptors; additive registration", () => {
  const v1 = cryptoSuiteDescriptor();
  assert.equal(v1.suite, "ioais-v1");
  assert.equal(v1.encryption, "aes-256-gcm");
  assert.equal(v1.signature, "ed25519");
  assert.equal(v1.suite_version, 1);
  // Additive future suite (post-quantum path) registers without touching v1
  const reg = registerCryptoSuite({ suite: "ioais-pq-test", suite_version: 2, encryption: "aes-256-gcm", hash: "sha-256", signature: "dilithium-test", kdf: "scrypt" });
  assert.equal(reg.registered, true);
  assert.ok(CRYPTO_SUITES["ioais-pq-test"]);
  assert.equal(CRYPTO_SUITES["ioais-v1"].suite_version, 1, "v1 descriptor untouched");
  assert.throws(() => registerCryptoSuite({ suite: "ioais-v1", suite_version: 9 }), { code: "CONFLICT" });
  assert.throws(() => cryptoSuiteDescriptor({ suiteId: "nope" }), { code: "VALIDATION_ERROR" });
});