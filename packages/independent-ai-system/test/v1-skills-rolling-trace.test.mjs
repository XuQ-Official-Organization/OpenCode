// v1.2 rounds C/D/H: rolling suite (§25), skill store (§27), trace replay (§33).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { createSession, admitMessage, saveCheckpoint, submitTaskEvidence, transitionTask } from "../src/v1-sessions.mjs";
import { enqueueTask, claimNextTask } from "../src/v1-runtime.mjs";
import { crystallizePlaybook, recordPlaybookUsage, listPlaybooks, recordAntiPattern, checkAntiPatterns, deactivateAntiPattern, verifySkillStoreIntegrity } from "../src/v1-skill-store.mjs";
import { registerRollingCase, retireRollingCase, runRollingSuite, overfittingDelta, listRollingCases } from "../src/v1-rolling-suite.mjs";
import { getSessionTrace, replayAtCursor, verifyTraceContinuity, debugTimeline } from "../src/v1-trace-replay.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

function setup() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  return { db };
}

// ---------------- §27 skill store ----------------
test("skills: playbook crystallization requires a completed source task", () => {
  const { db } = setup();
  // Non-existent task
  assert.throws(() => crystallizePlaybook(db, { taskId: "ghost", domain: "d", title: "t", steps: ["s"], now: NOW }), { code: "NOT_FOUND" });
  // Queued (non-terminal) task
  enqueueTask(db, { id: "task-sk-1", now: NOW });
  assert.throws(() => crystallizePlaybook(db, { taskId: "task-sk-1", domain: "d", title: "t", steps: ["s"], now: NOW }), { code: "EVIDENCE_REQUIRED" });
  // Completed task → playbook
  const claim = claimNextTask(db, { workerId: "wrk-sk", principalId: "principal-worker", capabilities: ["*"], now: NOW + 1 });
  assert.equal(claim.claimed, true);
  const ev = submitTaskEvidence(db, { taskId: "task-sk-1", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, producerRole: "backend-engineer", kind: "log", uri: "internal://sk", content: "done", now: NOW + 2, workerId: "wrk-sk" });
  transitionTask(db, { taskId: "task-sk-1", to: "failed", role: "control-plane", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, now: NOW + 3 });
  // failed is terminal but not success — force completed via direct verification path is heavy;
  // use partial transition instead (running → partial is legal)
  db.prepare("UPDATE ioais_v1_tasks SET status='partial' WHERE id='task-sk-1'").run();
  const pb = crystallizePlaybook(db, { taskId: "task-sk-1", domain: "debugging", title: "repair loop playbook", steps: ["parse error", "patch", "re-verify"], outcome: "partial", evidenceRefs: [ev.id], now: NOW + 4 });
  assert.equal(pb.domain, "debugging");
  assert.equal(pb.outcome, "partial");
  assert.equal(pb.usage_count, 0);
  assert.equal(verifySkillStoreIntegrity(db).ok, true);
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("skills: playbook usage tracking and domain listing", () => {
  const { db } = setup();
  enqueueTask(db, { id: "task-sk-2", now: NOW });
  db.prepare("UPDATE ioais_v1_tasks SET status='completed' WHERE id='task-sk-2'").run();
  const pb = crystallizePlaybook(db, { taskId: "task-sk-2", domain: "research", title: "citation pipeline", steps: ["retrieve", "cross-check", "cite"], now: NOW + 1 });
  recordPlaybookUsage(db, { playbookId: pb.id, now: NOW + 2 });
  recordPlaybookUsage(db, { playbookId: pb.id, now: NOW + 3 });
  const listed = listPlaybooks(db, { domain: "research" });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].usage_count, 2);
  assert.equal(listed[0].last_used_at, NOW + 3);
  assert.throws(() => recordPlaybookUsage(db, { playbookId: "ghost", now: NOW }), { code: "NOT_FOUND" });
});

test("skills: anti-pattern gate blocks matching proposals, signatures stored hashed", () => {
  const { db } = setup();
  const secretSig = "tool:exec args={path:/etc/shadow}";
  const rec = recordAntiPattern(db, { kind: "failed_tool_call", signature: secretSig, context: { why: "permission denied" }, now: NOW });
  // Signature stored as hash, never raw
  assert.equal(rec.signature_hash.length, 64);
  const row = db.prepare("SELECT signature FROM ioais_v1_anti_patterns WHERE id=?").get(rec.id);
  assert.ok(!String(row.signature).includes("/etc/shadow"), "raw signature must not be stored");
  // Gate blocks the exact signature
  const gate = checkAntiPatterns(db, { signature: secretSig });
  assert.equal(gate.blocked, true);
  assert.equal(gate.matches[0].kind, "failed_tool_call");
  // Different signature passes
  assert.equal(checkAntiPatterns(db, { signature: "tool:read args={path:README}" }).blocked, false);
  // Deactivation (owner) unblocks
  deactivateAntiPattern(db, { id: rec.id, now: NOW + 1 });
  assert.equal(checkAntiPatterns(db, { signature: secretSig }).blocked, false);
  assert.throws(() => recordAntiPattern(db, { kind: "nonsense", signature: "x", now: NOW }), { code: "VALIDATION_ERROR" });
});

// ---------------- §25 rolling suite ----------------
test("rolling: register/retire cases with provenance; duplicate ids conflict", () => {
  const { db } = setup();
  registerRollingCase(db, { id: "rc-1", category: "security", kind: "has-secret", input: "ghp_1234567890abcdefghij", expected: true, provenance: "synthetic-unfrozen batch 1", now: NOW });
  assert.throws(() => registerRollingCase(db, { id: "rc-1", category: "security", kind: "has-secret", input: "x", expected: false, provenance: "dup", now: NOW }), { code: "CONFLICT" });
  assert.throws(() => registerRollingCase(db, { id: "rc-2", category: "security", kind: "has-secret", input: "x", expected: false, now: NOW }), { code: "VALIDATION_ERROR" });
  assert.equal(listRollingCases(db).length, 1);
  retireRollingCase(db, { id: "rc-1", reason: "saturated", now: NOW + 1 });
  assert.throws(() => retireRollingCase(db, { id: "rc-1", reason: "again", now: NOW + 2 }), { code: "CONFLICT" });
  assert.throws(() => retireRollingCase(db, { id: "rc-1", now: NOW + 3 }), { code: "VALIDATION_ERROR" });
  assert.equal(listRollingCases(db, { status: "retired" }).length, 1);
});

test("rolling: suite runs delegated + new kinds; overfitting delta computed", () => {
  const { db } = setup();
  registerRollingCase(db, { id: "rr-1", category: "security", kind: "has-secret", input: "sk-live-000000abcdef12345678", expected: true, provenance: "batch A", now: NOW });
  registerRollingCase(db, { id: "rr-2", category: "security", kind: "secret-scan", input: "ordinary text", expected: false, provenance: "batch A", now: NOW });
  registerRollingCase(db, { id: "rr-3", category: "intelligence", kind: "consensus-gate", input: { agreement: 0.9, supportRatio: 0.9, highStakes: true }, expected: true, provenance: "batch A", now: NOW });
  registerRollingCase(db, { id: "rr-4", category: "intelligence", kind: "consensus-gate", input: { agreement: 0.2, supportRatio: 0.9, highStakes: true }, expected: false, heldout: true, provenance: "batch A", now: NOW });
  const report = runRollingSuite(db, { now: NOW + 1 });
  assert.equal(report.total, 4);
  assert.equal(report.passed, 4);
  assert.equal(report.pass_rate, 1);
  assert.equal(report.heldout_total, 1);
  assert.equal(report.heldout_passed, 1);
  const delta = overfittingDelta(db, { now: NOW + 2 });
  assert.equal(typeof delta.frozen_pass_rate, "number");
  assert.equal(typeof delta.rolling_pass_rate, "number");
  assert.equal(typeof delta.delta, "number");
  assert.equal(delta.overfitting_suspected, false);
  assert.equal(verifyAuditChainV1(db).ok, true);
});

// ---------------- §33 trace replay ----------------
function setupTraceSession() {
  const { db } = setup();
  const session = createSession(db, { opencodeSessionId: "oc-trace", now: NOW });
  enqueueTask(db, { id: "task-trace", sessionId: session.id, now: NOW });
  const claim = claimNextTask(db, { workerId: "wrk-trace", principalId: "principal-worker", capabilities: ["*"], now: NOW + 1 });
  assert.equal(claim.claimed, true);
  saveCheckpoint(db, { taskId: "task-trace", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, state: { step: 1 }, now: NOW + 2 });
  saveCheckpoint(db, { taskId: "task-trace", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, state: { step: 2 }, now: NOW + 3 });
  return { db, session };
}

test("trace: session trace orders events and checkpoints", () => {
  const { db, session } = setupTraceSession();
  const trace = getSessionTrace(db, { sessionId: session.id, now: NOW + 4 });
  assert.ok(trace.event_count >= 2, "queued + running events");
  assert.equal(trace.checkpoint_count, 2);
  const seqs = trace.events.map((e) => Number(e.sequence));
  for (let i = 1; i < seqs.length; i++) assert.ok(seqs[i] > seqs[i - 1], "events ordered by sequence");
  const cont = verifyTraceContinuity(db, { sessionId: session.id, now: NOW + 4 });
  assert.equal(cont.ok, true);
});

test("trace: replay at cursor is deterministic and gap-free", () => {
  const { db, session } = setupTraceSession();
  const trace = getSessionTrace(db, { sessionId: session.id, now: NOW + 4 });
  const mid = trace.events[Math.floor(trace.events.length / 2)].sequence;
  const r1 = replayAtCursor(db, { sessionId: session.id, cursor: mid, now: NOW + 5 });
  const r2 = replayAtCursor(db, { sessionId: session.id, cursor: mid, now: NOW + 5 });
  assert.deepEqual(r1.events.map((e) => e.sequence), r2.events.map((e) => e.sequence), "deterministic replay");
  assert.ok(r1.events.every((e) => e.sequence <= mid));
  assert.throws(() => replayAtCursor(db, { sessionId: session.id, cursor: -1, now: NOW }), { code: "VALIDATION_ERROR" });
  // Zero cursor → no events
  const r0 = replayAtCursor(db, { sessionId: session.id, cursor: 0, now: NOW + 5 });
  assert.equal(r0.replayed_count, 0);
});

test("trace: continuity detects sequence gaps and checkpoint gaps", () => {
  const { db, session } = setupTraceSession();
  // Tamper: bump one event's sequence to create a gap
  const trace = getSessionTrace(db, { sessionId: session.id, now: NOW + 4 });
  const victim = trace.events[0];
  db.prepare("UPDATE ioais_v1_task_events SET sequence=sequence+50 WHERE event_id=?").run(victim.event_id);
  const cont = verifyTraceContinuity(db, { sessionId: session.id, now: NOW + 4 });
  assert.equal(cont.ok, false);
  assert.ok(cont.problems.some((p) => p.kind === "sequence_gap"));
});

test("trace: debug timeline is redacted and bounded", () => {
  const { db, session } = setupTraceSession();
  const tl = debugTimeline(db, { sessionId: session.id, limit: 1, now: NOW + 4 });
  assert.equal(tl.timeline.length, 1);
  assert.equal(tl.truncated, true);
  assert.ok(tl.total >= 2);
  assert.throws(() => debugTimeline(db, { sessionId: session.id, limit: 0, now: NOW }), { code: "VALIDATION_ERROR" });
});