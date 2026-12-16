import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { MockAdapter } from "../src/termux-adapter.mjs";
import { seedVerifiedProviders, transitionDomain } from "../src/registry.mjs";

let n = 0;
const key = () => `k7-${++n}-${Math.random().toString(36).slice(2, 10)}`;
const VERIFIER_ROLE = "independent-verification-agent";

function setup(seed = true) {
  const d = mkdtempSync(join(tmpdir(), "ioais-p7-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  if (seed) seedVerifiedProviders(store.db);
  return { d, store, adapter: new MockAdapter(store) };
}

// Drive a task to AWAITING_VERIFICATION with one evidence item (producer dom-openai).
async function drive(adapter, { requiresApproval = false, producerDomain = "dom-openai", workerId = "worker-A" } = {}) {
  const { task } = await adapter.enqueue({
    idempotencyKey: key(), title: "T", role: "backend-engineer", capability: "coding",
    acceptanceCriteria: [{ id: "c1", text: "works", required: true, checkKind: "test" }],
    dataClass: "INTERNAL", verificationClass: "standard", maxAttempts: 3, requiresApproval,
  });
  const lease = await adapter.claim(task.id, workerId, 60000, key());
  await adapter.dispatch(lease, { independenceDomainId: producerDomain }, key());
  const ev = await adapter.submitEvidence({
    taskId: task.id, attemptId: lease.attemptId, workerId, leaseId: lease.leaseId,
    fencingEpoch: lease.fencingEpoch, producerRole: "backend-engineer", kind: "test-log",
    uri: "evidence://t", statement: "pass", content: "test output",
  }, key());
  const sub = await adapter.submitResult(lease, {}, key());
  return { task, lease, ev, sub };
}
const passVerdict = (ev, over = {}) => ({
  verifierRole: VERIFIER_ROLE, verifierDomainId: "dom-anthropic", decision: "pass",
  criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: [ev.id] }], ...over,
});
const sched = { actorId: "sched", role: "scheduler" };

test("self-verification blocked at claim and at verdict (producer != verifier)", async () => {
  const { d, store, adapter } = setup();
  const { task, sub } = await drive(adapter);
  await assert.rejects(adapter.claimVerification(sub.verificationId, "worker-A", 60000, key()), (e) => e.code === "SELF_VERIFICATION_BLOCKED");
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await assert.rejects(
    adapter.submitVerdict({ ...vl, verifierId: "worker-A" }, passVerdict({ id: "x" }), key()),
    (e) => e.code === "SELF_VERIFICATION_BLOCKED");
  const t = await adapter.getTask(task.id);
  assert.equal(t.status, "AWAITING_VERIFICATION");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("only independent-verification-agent may submit verdicts (chief/worker roles rejected)", async () => {
  const { d, store, adapter } = setup();
  const { ev, sub } = await drive(adapter);
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  for (const role of ["backend-engineer", "chief-intelligence-orchestrator", "verifier", undefined]) {
    await assert.rejects(adapter.submitVerdict(vl, passVerdict(ev, { verifierRole: role }), key()),
      (e) => e.code === "VERIFICATION_REQUIRED", `role=${role}`);
  }
  const ok = await adapter.submitVerdict(vl, passVerdict(ev), key());
  assert.equal(ok.decision, "pass");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("unregistered/disputed domains never yield INDEPENDENT (UNKNOWN sticky at completion)", async () => {
  { // unregistered domains
    const { d, store, adapter } = setup(false);
    const { task, ev, sub } = await drive(adapter, { producerDomain: "ghost-A" });
    const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
    const v = await adapter.submitVerdict(vl, passVerdict(ev, { verifierDomainId: "ghost-B" }), key());
    assert.equal(v.independence_level, "UNKNOWN");
    await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, sched, key()), (e) => e.code === "INDEPENDENCE_UNKNOWN");
    store.close(); rmSync(d, { recursive: true, force: true });
  }
  { // registered but disputed verifier domain
    const { d, store, adapter } = setup();
    transitionDomain(store.db, "dom-anthropic", "disputed");
    const { task, ev, sub } = await drive(adapter);
    const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
    const v = await adapter.submitVerdict(vl, passVerdict(ev), key());
    assert.equal(v.independence_level, "UNKNOWN");
    await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, sched, key()), (e) => e.code === "INDEPENDENCE_UNKNOWN");
    store.close(); rmSync(d, { recursive: true, force: true });
  }
});

test("criterion pass must cite real, current-attempt, non-quarantined evidence", async () => {
  const { d, store, adapter } = setup();
  const { task, ev, sub } = await drive(adapter);
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl, passVerdict(ev, { criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: [] }] }), key());
  await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, sched, key()), (e) => e.code === "EVIDENCE_REQUIRED");
  assert.equal((await adapter.getTask(task.id)).status, "AWAITING_VERIFICATION");
  // fabricated evidence id
  const second = await drive(adapter);
  const vl2 = await adapter.claimVerification(second.sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl2, passVerdict(second.ev, { criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: ["ev-fabricated"] }] }), key());
  await assert.rejects(adapter.authorizeCompletion(second.task.id, second.sub.verificationId, sched, key()), (e) => e.code === "EVIDENCE_REQUIRED");
  // quarantined evidence cited
  const third = await drive(adapter);
  await adapter.quarantineEvidence(third.ev.id, { actorId: "sec-1", role: "security-engineer" }, key());
  const vl3 = await adapter.claimVerification(third.sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl3, passVerdict(third.ev), key());
  await assert.rejects(adapter.authorizeCompletion(third.task.id, third.sub.verificationId, sched, key()), (e) => e.code === "EVIDENCE_REQUIRED");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("quarantine before submitResult blocks submission (no accepted evidence)", async () => {
  const { d, store, adapter } = setup();
  const { task } = await adapter.enqueue({
    idempotencyKey: key(), title: "T", role: "backend-engineer", capability: "coding",
    acceptanceCriteria: [{ id: "c1", text: "works", required: true }], dataClass: "INTERNAL", verificationClass: "standard",
  });
  const lease = await adapter.claim(task.id, "worker-A", 60000, key());
  await adapter.dispatch(lease, { independenceDomainId: "dom-openai" }, key());
  const ev = await adapter.submitEvidence({
    taskId: task.id, attemptId: lease.attemptId, workerId: "worker-A", leaseId: lease.leaseId,
    fencingEpoch: lease.fencingEpoch, producerRole: "backend-engineer", kind: "k", uri: "evidence://q", content: "x",
  }, key());
  await assert.rejects(adapter.quarantineEvidence(ev.id, { actorId: "worker-A", role: "worker" }, key()), (e) => e.code === "RBAC_DENIED");
  await adapter.quarantineEvidence(ev.id, { actorId: "owner1", role: "owner" }, key());
  await assert.rejects(adapter.submitResult(lease, {}, key()), (e) => e.code === "EVIDENCE_REQUIRED");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("fail verdict cannot complete; handled verdict blocks then requeues for a fresh attempt", async () => {
  const { d, store, adapter } = setup();
  const { task, ev, sub } = await drive(adapter);
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl, passVerdict(ev, { decision: "fail", criteriaResults: [{ criterionId: "c1", result: "fail", evidenceIds: [ev.id] }] }), key());
  await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, sched, key()), (e) => e.code === "VERIFICATION_REQUIRED");
  const blocked = await adapter.handleFailedVerdict(task.id, sub.verificationId, sched, key());
  assert.equal(blocked.status, "BLOCKED");
  const requeued = await adapter.unblock(task.id, { actorId: "op", role: "operator" }, key());
  assert.equal(requeued.status, "QUEUED");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("security veto blocks completion; only security-engineer raises, only owner lifts", async () => {
  const { d, store, adapter } = setup();
  const { task, ev, sub } = await drive(adapter);
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl, passVerdict(ev), key());
  await assert.rejects(adapter.recordSecurityVeto(task.id, { reason: "x" }, { actorId: "op", role: "operator" }, key()), (e) => e.code === "RBAC_DENIED");
  const veto = await adapter.recordSecurityVeto(task.id, { reason: "secret-shaped output suspected", evidenceRef: ev.id, verificationId: sub.verificationId }, { actorId: "sec-1", role: "security-engineer" }, key());
  await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, sched, key()), (e) => e.code === "SECURITY_VETOED");
  await assert.rejects(adapter.liftSecurityVeto(veto.id, { actorId: "sec-1", role: "security-engineer" }, key()), (e) => e.code === "RBAC_DENIED");
  await adapter.liftSecurityVeto(veto.id, { actorId: "owner1", role: "owner" }, key());
  const done = await adapter.authorizeCompletion(task.id, sub.verificationId, sched, key());
  assert.equal(done.status, "COMPLETED");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("requires_approval: no completion without valid approval; no self-approval; approval single-use", async () => {
  const { d, store, adapter } = setup();
  const { task, ev, sub } = await drive(adapter, { requiresApproval: true });
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl, passVerdict(ev), key());
  await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, sched, key()), (e) => e.code === "APPROVAL_REQUIRED");
  const appr = await adapter.requestApproval(task.id, { action: "completion", requester: "owner1" }, { actorId: "owner1", role: "owner" }, key());
  await assert.rejects(adapter.decideApproval(appr.id, "approve", { actorId: "owner1", role: "owner" }, key()), (e) => e.code === "SELF_APPROVAL_BLOCKED");
  await assert.rejects(adapter.decideApproval(appr.id, "approve", { actorId: "op1", role: "operator" }, key()), (e) => e.code === "APPROVAL_REQUIRED");
  await adapter.decideApproval(appr.id, "approve", { actorId: "admin1", role: "administrator" }, key());
  const done = await adapter.authorizeCompletion(task.id, sub.verificationId, sched, key());
  assert.equal(done.status, "COMPLETED");
  const used = await adapter.getApproval(appr.id);
  assert.ok(used.used_at, "approval consumed at completion");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("expired approval does not authorize completion", async () => {
  const { d, store, adapter } = setup();
  const { task, ev, sub } = await drive(adapter, { requiresApproval: true });
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl, passVerdict(ev), key());
  const past = Date.now() - 100000;
  const appr = await adapter.requestApproval(task.id, { action: "completion", requester: "owner1", ttlMs: 1000 }, { actorId: "owner1", role: "owner" }, key(), past);
  await adapter.decideApproval(appr.id, "approve", { actorId: "admin1", role: "administrator" }, key(), past);
  await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, sched, key()), (e) => e.code === "APPROVAL_REQUIRED");
  store.close(); rmSync(d, { recursive: true, force: true });
});
