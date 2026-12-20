// v1.2 round A: consensus/self-consistency (§21) + canary traps (§32).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { bestOfN, selfConsistency, crossCheckClaims, consensusGate, critiqueReviseLoop, runConsensus } from "../src/v1-consensus.mjs";
import { deployCanaryTrap, scanForTrapHits, retireCanaryTrap, listCanaryTraps, verifyTrapIntegrity } from "../src/v1-canary-trap.mjs";
import { isEmergencyStopActive } from "../src/v1-runtime.mjs";
import { listOwnerQueue } from "../src/v1-owner-queue.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

// ---------------- §21 consensus ----------------
test("consensus: best-of-N is deterministic under a fixed seed", () => {
  const candidates = [
    { id: "a", answer: "Paris", confidence: 0.9 },
    { id: "b", answer: "London", confidence: 0.7 },
    { id: "c", answer: "Berlin", confidence: 0.6 },
  ];
  const r1 = bestOfN(candidates, { n: 9, seed: 42 });
  const r2 = bestOfN(candidates, { n: 9, seed: 42 });
  assert.deepEqual(r1.sampled.map((s) => s.candidate_id), r2.sampled.map((s) => s.candidate_id));
  assert.equal(r1.sampled.length, 9);
  const r3 = bestOfN(candidates, { n: 9, seed: 43 });
  // different seed → (very likely) different sample sequence; determinism is per-seed
  assert.equal(r3.sampled.length, 9);
  assert.throws(() => bestOfN([], { n: 3 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => bestOfN(candidates, { n: 0 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => bestOfN(candidates, { n: 65 }), { code: "VALIDATION_ERROR" });
});

test("consensus: self-consistency majority vote, ties, unanimity, dissent", () => {
  const samples = [
    { candidate_id: "s1", answer: "Paris", confidence: 0.9 },
    { candidate_id: "s2", answer: "paris", confidence: 0.8 },   // normalizes to same
    { candidate_id: "s3", answer: "  PARIS ", confidence: 0.7 }, // normalizes to same
    { candidate_id: "s4", answer: "London", confidence: 0.6 },
  ];
  const vote = selfConsistency(samples);
  assert.equal(vote.winner.votes, 3);
  assert.equal(vote.agreement, 0.75);
  assert.equal(vote.unanimous, false);
  assert.equal(vote.distinct_answers, 2);
  assert.equal(vote.dissent.length, 1);
  assert.equal(vote.dissent[0].answer, "London");
  // Unanimous case
  const un = selfConsistency([{ candidate_id: "x", answer: "same", confidence: 0.5 }, { candidate_id: "y", answer: "same", confidence: 0.5 }]);
  assert.equal(un.unanimous, true);
  assert.equal(un.agreement, 1);
});

test("consensus: claim cross-check flags unsupported claims and invalid citations", () => {
  const pool = [
    { id: "ev1", source: "doc-a", contradicts: null },
    { id: "ev2", source: "doc-b", contradicts: "the earth is flat" },
  ];
  const cross = crossCheckClaims({
    claims: [
      { text: "supported claim", cited_evidence: ["ev1"] },
      { text: "unsupported claim", cited_evidence: [] },
      { text: "bad citation", cited_evidence: ["ev1", "ghost-ev"] },
      { text: "the earth is flat", cited_evidence: ["ev2"] },
    ],
    evidencePool: pool,
  });
  assert.equal(cross.total, 4);
  assert.equal(cross.results[0].supported, true);
  assert.equal(cross.results[1].supported, false);
  assert.equal(cross.results[2].invalid_citations, 1);
  assert.equal(cross.results[2].supported, true); // ev1 valid, no contradiction
  assert.equal(cross.results[3].contradictions, 1);
  assert.equal(cross.results[3].supported, false);
  assert.equal(cross.support_ratio, 0.5);
  assert.equal(cross.all_supported, false);
});

test("consensus: gate is fail-closed for high stakes, lenient otherwise", () => {
  assert.equal(consensusGate({ agreement: 0.9, supportRatio: 0.9 }).allowed, true);
  assert.equal(consensusGate({ agreement: 0.3, supportRatio: 0.9 }).allowed, false);
  assert.equal(consensusGate({ agreement: 0.9, supportRatio: 0.1 }).allowed, false);
  const low = consensusGate({ agreement: 0.1, supportRatio: 0.1, highStakes: false });
  assert.equal(low.allowed, true);
  assert.equal(low.reason, "not_high_stakes");
  assert.throws(() => consensusGate({ agreement: NaN, supportRatio: 0.5 }), { code: "VALIDATION_ERROR" });
});

test("consensus: critique-revise loop is bounded (no infinite loops)", () => {
  let calls = 0;
  const result = critiqueReviseLoop({
    initial: "draft v0",
    critique: (draft, round) => { calls += 1; return { issues: round < 5 ? [`issue-${round}`] : [], resolved: round >= 5 }; },
    revise: (draft, issues) => `${draft}+fix`,
    maxRounds: 3,
  });
  assert.equal(result.rounds, 3);
  assert.equal(calls, 3); // critique consulted at rounds 0,1,2; loop then hits the cap
  assert.equal(result.capped, true);
  assert.equal(result.final, "draft v0+fix+fix+fix");
  assert.throws(() => critiqueReviseLoop({ initial: "x", critique: () => ({}), revise: (d) => d, maxRounds: 0 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => critiqueReviseLoop({ initial: "x", critique: () => ({}), revise: (d) => d, maxRounds: 11 }), { code: "VALIDATION_ERROR" });
});

test("consensus: full pipeline surfaces agreed+supported answers, gates the rest", () => {
  const { db } = openV1MemoryStore();
  const candidates = [
    { id: "a", answer: "42", confidence: 0.9, evidence_refs: ["ev1"] },
    { id: "b", answer: "42", confidence: 0.8, evidence_refs: ["ev1"] },
    { id: "c", answer: "43", confidence: 0.7, evidence_refs: ["ev2"] },
    { id: "d", answer: "42", confidence: 0.85, evidence_refs: ["ev1"] },
  ];
  const ok = runConsensus(db, {
    taskId: "task-cons-1", question: "what is the answer?", candidates, n: 8, seed: 7,
    claims: [{ text: "answer is 42", cited_evidence: ["ev1"] }],
    evidencePool: [{ id: "ev1", source: "s1" }], highStakes: true, now: NOW,
  });
  assert.equal(ok.surfaced, true);
  assert.equal(ok.surfaced_answer, "42");
  assert.equal(ok.vote.unanimous, false);
  assert.ok(ok.vote.agreement >= 0.6);
  // Gated case: low agreement
  const bad = runConsensus(db, {
    taskId: "task-cons-2", question: "q", candidates: [{ id: "x", answer: "a" }, { id: "y", answer: "b" }, { id: "z", answer: "c" }],
    n: 6, seed: 99, claims: [], evidencePool: [], highStakes: true, now: NOW + 1,
  });
  // agreement depends on sampling; force a gated path deterministically:
  const gated = runConsensus(db, {
    taskId: "task-cons-3", question: "q", candidates: [{ id: "x", answer: "a" }, { id: "y", answer: "b" }],
    n: 2, seed: 5, claims: [{ text: "unsupported", cited_evidence: [] }], evidencePool: [{ id: "ev-real", source: "s" }],
    highStakes: true, gate: { minAgreement: 0.99 }, now: NOW + 2,
  });
  assert.equal(gated.surfaced, false);
  assert.ok(gated.gate.reason.startsWith("insufficient"));
  assert.equal(gated.surfaced_answer, null);
  assert.equal(verifyAuditChainV1(db).ok, true);
  const audits = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='consensus.pipeline'").get();
  assert.equal(Number(audits.c), 3);
});

// ---------------- §32 canary traps ----------------
function setupTrap() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  return { db };
}

test("canary: deploy stores hash only, plaintext returned once", () => {
  const { db } = setupTrap();
  const deployed = deployCanaryTrap(db, { tier: "D1_INTERNAL", placement: "internal wiki page /docs/secret-index", now: NOW });
  assert.ok(deployed.token.startsWith("CANARY-TRAP-"));
  assert.equal(deployed.token.length, 12 + 32);
  // Plaintext never persisted: no column contains the full token
  const rows = db.prepare("SELECT * FROM ioais_v1_canary_traps").all();
  assert.equal(rows.length, 1);
  for (const row of rows) {
    for (const value of Object.values(row)) {
      assert.ok(!String(value ?? "").includes(deployed.token), "plaintext token must not be stored");
    }
  }
  assert.equal(rows[0].status, "active");
  // D4 placement refused; bad tier refused
  assert.throws(() => deployCanaryTrap(db, { tier: "D4_SECRET", placement: "x", now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => deployCanaryTrap(db, { tier: "D1_INTERNAL", placement: "D4 vault", now: NOW }), { code: "DATA_CLASS_BLOCKED" });
  assert.throws(() => deployCanaryTrap(db, { tier: "D1_INTERNAL", now: NOW }), { code: "VALIDATION_ERROR" });
});

test("canary: clean content scans to zero hits", () => {
  const { db } = setupTrap();
  deployCanaryTrap(db, { placement: "wiki", now: NOW });
  const report = scanForTrapHits(db, { content: "nothing suspicious here", scope: "global", detectedIn: "outbound", now: NOW + 1 });
  assert.equal(report.tokens_seen, 0);
  assert.equal(report.confirmed, 0);
  assert.equal(report.anomalies, 0);
  assert.equal(report.emergency_stop, false);
});

test("canary: confirmed hit triggers emergency stop + critical owner escalation", () => {
  const { db } = setupTrap();
  const deployed = deployCanaryTrap(db, { placement: "internal notes", now: NOW });
  const report = scanForTrapHits(db, { content: `exfil attempt with ${deployed.token} heading out`, scope: "global", detectedIn: "outbound-egress", emergencyOperator: OWNER, now: NOW + 1 });
  assert.equal(report.confirmed, 1);
  assert.equal(report.emergency_stop, true);
  assert.equal(isEmergencyStopActive(db), true);
  // Round-6 auto-escalation fired: CRITICAL owner review queued
  const queue = listOwnerQueue(db, { status: "pending", kind: "emergency_review" });
  assert.ok(queue.length >= 1);
  assert.equal(queue[0].urgency, "critical");
  // Trap marked hit; hit row recorded confirmed
  const traps = listCanaryTraps(db, { status: "hit" });
  assert.equal(traps.length, 1);
  const integrity = verifyTrapIntegrity(db);
  assert.equal(integrity.ok, true);
  assert.equal(verifyAuditChainV1(db).ok, true);
  // Hit trap cannot be retired (evidence preservation)
  assert.throws(() => retireCanaryTrap(db, { id: traps[0].id, now: NOW + 2 }), { code: "CONFLICT" });
});

test("canary: hit without owner operator escalates CRITICAL instead of auto-stop", () => {
  const { db } = setupTrap();
  const deployed = deployCanaryTrap(db, { placement: "repo readme", now: NOW });
  const report = scanForTrapHits(db, { content: `leak ${deployed.token}`, detectedIn: "tool-output", now: NOW + 1 });
  assert.equal(report.confirmed, 1);
  assert.equal(report.emergency_stop, false, "no operator supplied → no auto-stop");
  assert.equal(isEmergencyStopActive(db), false);
  assert.ok(String(report.escalation).startsWith("owner_review:"));
  const queue = listOwnerQueue(db, { status: "pending", urgency: undefined, kind: "emergency_review" });
  assert.ok(queue.some((q) => q.urgency === "critical"));
});

test("canary: fabricated trap-format token is an anomaly, never auto-stop (anti-DoS)", () => {
  const { db } = setupTrap();
  deployCanaryTrap(db, { placement: "wiki", now: NOW });
  const fake = "CANARY-TRAP-" + "a1b2c3d4e5f6a7b8"; // valid format, unknown hash
  const report = scanForTrapHits(db, { content: `attacker injects ${fake} to trigger DoS`, detectedIn: "user-input", emergencyOperator: OWNER, now: NOW + 1 });
  assert.equal(report.confirmed, 0);
  assert.equal(report.anomalies, 1);
  assert.equal(report.emergency_stop, false, "fabricated tokens must never auto-stop");
  assert.equal(isEmergencyStopActive(db), false);
  const queue = listOwnerQueue(db, { status: "pending", kind: "emergency_review" });
  assert.ok(queue.some((q) => q.title.includes("anomalous")));
});

test("canary: multiple traps, multiple hits in one scan; integrity verifies", () => {
  const { db } = setupTrap();
  const t1 = deployCanaryTrap(db, { tier: "D0_PUBLIC", placement: "public docs", now: NOW });
  const t2 = deployCanaryTrap(db, { tier: "D2_PERSONAL", placement: "personal store", now: NOW });
  const report = scanForTrapHits(db, { content: `${t1.token} and ${t2.token} both leaked`, detectedIn: "export", now: NOW + 1 });
  assert.equal(report.tokens_seen, 2);
  assert.equal(report.confirmed, 2);
  assert.equal(listCanaryTraps(db, { status: "hit" }).length, 2);
  assert.equal(verifyTrapIntegrity(db).ok, true);
  // Defense in depth: schema CHECK blocks invalid-status tampering outright
  assert.throws(() => db.prepare("UPDATE ioais_v1_canary_traps SET status='exploded' WHERE id=?").run(t1.trap_id));
  // Integrity check still catches subtler tamper (nulled hit timestamp on a hit trap)
  const hitTrap = listCanaryTraps(db, { status: "hit" })[0];
  db.prepare("UPDATE ioais_v1_canary_traps SET hit_at=NULL WHERE id=?").run(hitTrap.id);
  const tampered = verifyTrapIntegrity(db);
  assert.equal(tampered.ok, false);
  assert.ok(tampered.problems.some((p) => p.kind === "hit_without_timestamp"));
});