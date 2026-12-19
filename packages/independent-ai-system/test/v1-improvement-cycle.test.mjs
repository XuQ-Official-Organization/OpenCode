// v1 improvement cycle runner: gap detection, adoption surfacing, integrity.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { recordBenchmarkClaim } from "../src/v1-ops.mjs";
import { registerGap, recordExperiment, listGaps, verifyImprovementChain } from "../src/v1-self-improvement.mjs";
import { listOwnerQueue } from "../src/v1-owner-queue.mjs";
import { runImprovementCycle } from "../src/v1-improvement-cycle.mjs";

const NOW = 1_800_000_000_000;

function setup() {
  const { db } = openV1MemoryStore();
  return { db };
}

test("improvement cycle: registers gaps from blocked benchmark claims", () => {
  const { db } = setup();
  recordBenchmarkClaim(db, { suite: "tail-latency", claim: "p99 tail under exhaustion", evidence: {}, status: "blocked", now: NOW });
  recordBenchmarkClaim(db, { suite: "tier-a-core", claim: "pass rate", evidence: { measured_value: 1 }, status: "verified_internal", now: NOW });
  const report = runImprovementCycle(db, { now: NOW + 1 });
  assert.equal(report.claims_scanned, 2);
  assert.equal(report.gap_sources, 1);
  assert.equal(report.gaps_registered, 1);
  const gaps = listGaps(db, { limit: 10 });
  assert.equal(gaps.length, 1);
  assert.ok(gaps[0].title.includes("tail-latency") || gaps[0].evidence_refs_json.includes("BENCH:"));
  // Idempotent: second cycle registers no duplicate gap for the same claim
  const report2 = runImprovementCycle(db, { now: NOW + 2 });
  assert.equal(report2.gaps_registered, 0);
  assert.equal(listGaps(db, { limit: 10 }).length, 1);
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("improvement cycle: suite filter restricts scanned claims", () => {
  const { db } = setup();
  recordBenchmarkClaim(db, { suite: "suite-a", claim: "a blocked", evidence: {}, status: "blocked", now: NOW });
  recordBenchmarkClaim(db, { suite: "suite-b", claim: "b blocked", evidence: {}, status: "blocked", now: NOW });
  const report = runImprovementCycle(db, { suite: "suite-a", now: NOW + 1 });
  assert.equal(report.claims_scanned, 1);
  assert.equal(report.gaps_registered, 1);
  // suite-b gap registered on a later unfiltered cycle
  const report2 = runImprovementCycle(db, { now: NOW + 2 });
  assert.equal(report2.gaps_registered, 1);
});

test("improvement cycle: surfaces passing+cleared experiments to owner queue", () => {
  const { db } = setup();
  const gap = registerGap(db, { title: "gap for adoption", evidenceRefs: ["EV-1"], now: NOW });
  const exp = recordExperiment(db, { gapId: gap.id, hypothesis: "improve tail", result: { measured: 0.99 }, passed: true, securityCleared: true, now: NOW + 1 });
  const report = runImprovementCycle(db, { now: NOW + 2 });
  assert.equal(report.adoptions_surfaced, 1);
  const queue = listOwnerQueue(db, { status: "pending", kind: "improvement_adoption" });
  assert.equal(queue.length, 1);
  assert.ok(queue[0].title.includes("adoption awaiting owner approval"));
  assert.equal(JSON.parse(queue[0].detail_json).experiment_id, exp.id);
  // Idempotent: second cycle does not duplicate the queue item
  const report2 = runImprovementCycle(db, { now: NOW + 3 });
  assert.equal(report2.adoptions_surfaced, 0);
  assert.equal(listOwnerQueue(db, { status: "pending", kind: "improvement_adoption" }).length, 1);
});

test("improvement cycle: failing/uncleared experiments are NOT surfaced", () => {
  const { db } = setup();
  const gap = registerGap(db, { title: "gap X", evidenceRefs: ["EV-2"], now: NOW });
  recordExperiment(db, { gapId: gap.id, hypothesis: "h1", result: {}, passed: false, securityCleared: true, now: NOW + 1 });
  recordExperiment(db, { gapId: gap.id, hypothesis: "h2", result: {}, passed: true, securityCleared: false, now: NOW + 2 });
  const report = runImprovementCycle(db, { now: NOW + 3 });
  assert.equal(report.adoptions_surfaced, 0);
  assert.equal(listOwnerQueue(db, { status: "pending", kind: "improvement_adoption" }).length, 0);
});

test("improvement cycle: maxGaps bounds registration; invalid bounds rejected", () => {
  const { db } = setup();
  for (let i = 0; i < 5; i++) recordBenchmarkClaim(db, { suite: "s", claim: `c${i}`, evidence: {}, status: "blocked", now: NOW + i });
  assert.throws(() => runImprovementCycle(db, { maxGaps: 0, now: NOW + 10 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => runImprovementCycle(db, { maxGaps: 101, now: NOW + 10 }), { code: "VALIDATION_ERROR" });
  const report = runImprovementCycle(db, { maxGaps: 2, now: NOW + 11 });
  assert.equal(report.gaps_registered, 2);
  // Remaining sources register on the next cycle
  const report2 = runImprovementCycle(db, { maxGaps: 10, now: NOW + 12 });
  assert.equal(report2.gaps_registered, 3);
});

test("improvement cycle: chain verification is reported; audit-chained", () => {
  const { db } = setup();
  recordBenchmarkClaim(db, { suite: "s", claim: "blocked claim", evidence: {}, status: "blocked", now: NOW });
  const report = runImprovementCycle(db, { now: NOW + 1 });
  assert.equal(report.chain.ok, true);
  assert.ok(report.cycle_id.startsWith("cycle-"));
  const cycles = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='improvement.cycle' AND decision='completed'").get();
  assert.equal(Number(cycles.c), 1);
  assert.equal(verifyImprovementChain(db).ok, true);
});