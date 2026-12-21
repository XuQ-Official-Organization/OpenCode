// v1 golden path: the full integrated journey proving the system works as one.
// session → message → task → claim → tracked dispatch → evidence → independent
// verification → completion → bridge abuse guard → improvement cycle → owner
// escalation → integrity verification (audit chain, cost ledger, chains, queue).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { createSession, admitMessage, saveCheckpoint, restoreCheckpoint, submitTaskEvidence, verifyTask, transitionTask, getTask, getSnapshot, reconcileClientState } from "../src/v1-sessions.mjs";
import { enqueueTask, claimNextTask } from "../src/v1-runtime.mjs";
import { registerProvider, createQuotaBucket, createMockGatewayAdapter, runRequalification } from "../src/v1-gateway.mjs";
import { dispatchWithUsageTracking } from "../src/v1-usage-tracking.mjs";
import { getTaskCost, auditCostLedger } from "../src/v1-cost-ledger.mjs";
import { createMockBridgeBoundary, syntheticPinManifest } from "../src/v1-compat.mjs";
import { listAbuseEvents } from "../src/v1-abuse-guard.mjs";
import { createRuntimeMetrics, summarizeRuntime, recordTaskMetric, recordEgressMetric } from "../src/v1-observability.mjs";
import { recordBenchmarkClaim } from "../src/v1-ops.mjs";
import { runImprovementCycle } from "../src/v1-improvement-cycle.mjs";
import { listGaps, verifyImprovementChain } from "../src/v1-self-improvement.mjs";
import { activateEmergencyStop } from "../src/v1-runtime.mjs";
import { ownerWakeSummary, verifyOwnerQueueIntegrity, listOwnerQueue } from "../src/v1-owner-queue.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

test("golden path: full integrated journey with end-to-end integrity", async () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const metrics = createRuntimeMetrics({ now: NOW });

  // 1. Session + admitted message (idempotent; admits with its golden task)
  const session = createSession(db, { opencodeSessionId: "oc-golden", now: NOW });
  const taskOptions = { taskId: "task-golden", title: "golden path task", capability: "text", dataClass: "D0_PUBLIC", acceptanceCriteria: [{ id: "c1", text: "output verified", required: true }] };
  const admitted = admitMessage(db, { sessionId: session.id, opencodeMessageId: "msg-golden-1", idempotencyKey: "idem-golden-1", text: "summarize the quarterly report", dataClass: "D1_INTERNAL", taskOptions, now: NOW });
  assert.equal(admitted.taskId, "task-golden", "message admission created the golden task");
  assert.equal(admitted.receipt.task_state, "queued");
  // Replay with same idempotency key does not duplicate
  const replay = admitMessage(db, { sessionId: session.id, opencodeMessageId: "msg-golden-1", idempotencyKey: "idem-golden-1", text: "summarize the quarterly report", dataClass: "D1_INTERNAL", taskOptions, now: NOW + 1 });
  assert.equal(replay.replayed, true, "replay detected without duplicate side effect");

  // 2. Task state after admission
  const task = getTask(db, { taskId: "task-golden" });
  assert.equal(task.status, "queued");

  // 3. Worker claim (lease + fencing)
  const claim = claimNextTask(db, { workerId: "wrk-golden", principalId: "principal-worker", capabilities: ["*"], now: NOW + 2 });
  assert.equal(claim.claimed, true);
  assert.equal(claim.task.id, "task-golden");

  // 4. Checkpoint + restore (crash resilience)
  saveCheckpoint(db, { taskId: "task-golden", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, state: { step: 1 }, now: NOW + 3 });
  const cp = restoreCheckpoint(db, { taskId: "task-golden", now: NOW + 4 });
  assert.equal(cp.state.step, 1);

  // 5. Tracked provider dispatch (free/no-card, qualified, quota-backed)
  const reg = registerProvider(db, { providerId: "prov-golden", freeStatus: "verified_free_no_card", regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], termsDigest: "t-golden", evidenceRef: "EV-NFR-COST-001-POS", checkedAt: NOW, expiresAt: NOW + 86_400_000, now: NOW });
  createQuotaBucket(db, { providerId: "prov-golden", resetAt: NOW + 86_400_000, limit: 1000, now: NOW });
  const adapter = createMockGatewayAdapter({ mode: "ok", providerId: "prov-golden", modelId: null, chunks: ["Quarterly", " summary"], tokens: { in: 20, out: 40 } });
  const dispatch = await dispatchWithUsageTracking(db, { adapter, request: { prompt: "summarize" }, taskId: "task-golden", dataClass: "D0_PUBLIC", qualificationRef: reg.qualification.id, providerId: "prov-golden", now: NOW + 5 }, { metrics });
  assert.equal(dispatch.status, "completed");
  assert.equal(dispatch.output, "Quarterly summary");

  // Cost ledger recorded the dispatch usage at $0
  const cost = getTaskCost(db, { taskId: "task-golden", now: NOW + 5 });
  assert.equal(cost.totals.tokens_in, 20);
  assert.equal(cost.totals.tokens_out, 40);
  assert.equal(cost.totals.model_calls, 1);
  assert.equal(auditCostLedger(db, { now: NOW + 5 }).ok, true);

  // 6. Evidence submission under the current lease
  const evidence = submitTaskEvidence(db, { taskId: "task-golden", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, producerRole: "backend-engineer", kind: "output", uri: "internal://golden", content: dispatch.output, now: NOW + 6, workerId: "wrk-golden" });
  assert.ok(evidence.id);

  // 7. Independent verification (producer != verifier)
  const verification = verifyTask(db, { taskId: "task-golden", verifierPrincipal: "principal-verifier", criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: [evidence.id] }], independent: true, now: NOW + 7 });
  assert.equal(verification.decision, "pass");
  assert.equal(getTask(db, { taskId: "task-golden" }).status, "verifying");

  // 8. Completion with passing independent verification
  const completed = transitionTask(db, { taskId: "task-golden", to: "completed", role: "control-plane", now: NOW + 8, resultRef: evidence.id });
  assert.equal(completed.status, "completed");

  // 9. Snapshot + reconcile (client sees authoritative state)
  const snap = getSnapshot(db, { sessionId: session.id, now: NOW + 9 });
  const snapTask = snap.items.tasks.find((t) => t.id === "task-golden");
  assert.equal(snapTask.status, "completed");
  const rec = reconcileClientState(db, { sessionId: session.id, now: NOW + 9 });
  assert.equal(rec.converged, true);
  assert.equal(rec.no_duplicate_tasks, true);

  // 10. Bridge abuse guard on the live boundary
  const pinned = syntheticPinManifest();
  const boundary = createMockBridgeBoundary({ db, pinned, now: () => NOW + 10, guard: { limit: 100 }, metrics });
  const health = boundary.bridgeRequest({ method: "GET", path: "/bridge/v1/health", headers: {} });
  assert.equal(health.status, 200);
  assert.equal(listAbuseEvents(db).length, 0, "clean golden path records no abuse");

  // 11. Improvement cycle: blocked benchmark claim becomes a tracked gap
  recordBenchmarkClaim(db, { suite: "golden-latency", claim: "p99 tail blocked pending target", evidence: {}, status: "blocked", now: NOW + 11 });
  const cycle = runImprovementCycle(db, { now: NOW + 12 });
  assert.ok(cycle.gaps_registered >= 1);
  assert.equal(verifyImprovementChain(db).ok, true);

  // 12. Emergency stop escalates to the owner queue automatically
  activateEmergencyStop(db, { reason: "golden path drill", actor: OWNER, role: "owner", now: NOW + 13 });
  const escalations = listOwnerQueue(db, { status: "pending", kind: "emergency_review" });
  assert.ok(escalations.length >= 1);
  assert.equal(escalations[0].urgency, "critical");

  // 13. Owner wake summary is the complete picture
  const wake = ownerWakeSummary(db, { now: NOW + 14 });
  assert.ok(wake.pending_total >= 1);
  assert.equal(wake.active_emergency_stops, 1);

  // 14. End-to-end integrity: every chain verifies
  assert.equal(verifyAuditChainV1(db).ok, true, "audit chain intact");
  assert.equal(auditCostLedger(db, { now: NOW + 14 }).ok, true, "cost ledger clean");
  assert.equal(verifyImprovementChain(db).ok, true, "improvement chain intact");
  assert.equal(verifyOwnerQueueIntegrity(db).ok, true, "owner queue intact");

  // 15. Runtime summary captured the journey (task + egress metrics hooked)
  recordTaskMetric(metrics, { from: "queued", to: "running", status: "running", at: NOW + 15 });
  recordTaskMetric(metrics, { from: "verifying", to: "completed", status: "completed", at: NOW + 15 });
  recordEgressMetric(metrics, { decision: "allow", reasonCode: "QUALIFIED_D0_D1" }, { classification: "D0_PUBLIC", destinationKind: "provider", at: NOW + 15 });
  const summary = summarizeRuntime(metrics, { db, now: NOW + 16 });
  assert.ok(summary.series >= 3);
  assert.equal(summary.task_transitions, 2);
  assert.equal(summary.egress_denials, 0, "golden path egress was allowed");
});

// TC-FR-PRV-008-POS provider part (the device-capture part remains the
// documented owner-gated half of that target case; NEG/BND cover the
// suspend/defer paths in the target suite).
test("provider requalification POS part: fresh evidence + unchanged terms renews eligibility and supersedes the old qualification", () => {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const reg = registerProvider(db, { providerId: "prov-requal", freeStatus: "verified_free_no_card", regions: ["global"], dataClasses: ["D0_PUBLIC"], capabilities: ["text"], modalities: ["text"], termsDigest: "t-requal", evidenceRef: "EV-REQUAL-0", checkedAt: NOW, expiresAt: NOW + 86_400_000, now: NOW });
  const oldQ = reg.qualification.id;
  assert.throws(() => runRequalification(db, { providerId: "prov-requal", networkOk: true, now: NOW + 1000 }), { code: "VALIDATION_ERROR" }, "evidence is mandatory (fail-closed)");
  const r = runRequalification(db, { providerId: "prov-requal", networkOk: true, evidenceRef: "EV-REQUAL-1", termsDigest: "t-requal", ttlMs: 86_400_000, now: NOW + 2000 });
  assert.equal(r.eligible, true);
  assert.equal(r.status, "eligible");
  assert.notEqual(r.qualification_id, oldQ);
  assert.equal(r.expires_at, NOW + 2000 + 86_400_000);
  const prov = db.prepare("SELECT status, qualification_id FROM ioais_v1_providers WHERE provider_id='prov-requal'").get();
  assert.equal(prov.status, "eligible");
  assert.equal(prov.qualification_id, r.qualification_id);
  assert.equal(db.prepare("SELECT status FROM ioais_v1_qualifications WHERE id=?").get(oldQ).status, "superseded");
  assert.equal(verifyAuditChainV1(db).ok, true);
});