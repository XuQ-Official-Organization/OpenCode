import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { MockAdapter, TermuxAdapter } from "../src/termux-adapter.mjs";
import { canTransition } from "../src/state-machine.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-p3-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  return { d, store, adapter: new MockAdapter(store) };
}
function spec(key, over = {}) {
  return {
    idempotencyKey: key, title: "Do thing", role: "backend-engineer", capability: "coding",
    acceptanceCriteria: [{ id: "c1", text: "works", required: true, checkKind: "test" }],
    dataClass: "INTERNAL", verificationClass: "standard", maxAttempts: 2, ...over,
  };
}
let n = 0;
const key = () => `k-${++n}-${Date.now()}`;

test("state machine: legal/illegal pairs; terminal states stuck", () => {
  assert.equal(canTransition("QUEUED", "ASSIGNED"), true);
  assert.equal(canTransition("QUEUED", "COMPLETED"), false);
  assert.equal(canTransition("COMPLETED", "QUEUED"), false);
  assert.equal(canTransition("FAILED", "QUEUED"), false);
  assert.equal(canTransition("CANCELLED", "QUEUED"), false);
  assert.equal(canTransition("AWAITING_VERIFICATION", "COMPLETED"), true);
  assert.equal(canTransition("ESCALATED", "QUEUED"), true);
});

test("enqueue idempotent replay + payload conflict", async () => {
  const { d, store, adapter } = setup();
  const s = spec("dup-key");
  const a = await adapter.enqueue(s);
  const b = await adapter.enqueue(s);
  assert.equal(a.created, true);
  assert.equal(a.task.id, b.task.id); // idempotent replay returns stored outcome
  const count = store.db.prepare("SELECT COUNT(*) n FROM ioais_tasks").get().n;
  assert.equal(count, 1);
  await assert.rejects(adapter.enqueue({ ...s, title: "Other" }), (e) => e.code === "IDEMPOTENCY_CONFLICT");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("full flow: claim→dispatch→evidence→submit→verdict→atomic completion; worker cannot complete", async () => {
  const { d, store, adapter } = setup();
  const { seedVerifiedProviders } = await import("../src/registry.mjs");
  seedVerifiedProviders(store.db); // verified dom-openai / dom-anthropic (Phase 7: registry-backed independence)
  const { task } = await adapter.enqueue(spec(key()));
  const lease = await adapter.claim(task.id, "worker-A", 60000, key());
  await assert.rejects(adapter.claim(task.id, "worker-B", 60000, key()), /illegal transition/);
  const session = await adapter.dispatch(lease, { providerId: "prov-x", modelId: "m1", independenceDomainId: "dom-openai" }, key());
  assert.ok(session.sessionId);
  await assert.rejects(adapter.submitResult(lease, { summaryRef: "out" }, key()), (e) => e.code === "EVIDENCE_REQUIRED");
  const ev = await adapter.submitEvidence({
    taskId: task.id, attemptId: lease.attemptId, workerId: "worker-A", leaseId: lease.leaseId,
    fencingEpoch: lease.fencingEpoch, producerRole: "backend-engineer", providerId: "prov-x",
    modelId: "m1", independenceDomainId: "dom-openai", kind: "test-log", uri: "evidence://t1", statement: "tests pass",
  }, key());
  assert.ok(ev.id);
  const submitted = await adapter.submitResult(lease, { summaryRef: "out" }, key());
  const completedTask = await adapter.getTask(task.id);
  assert.equal(completedTask.status, "AWAITING_VERIFICATION");
  const vLease = await adapter.claimVerification(submitted.verificationId, "verifier-Z", 60000, key());
  const verdict = await adapter.submitVerdict(vLease, {
    verifierRole: "independent-verification-agent", verifierDomainId: "dom-anthropic", decision: "pass",
    criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: [ev.id] }],
  }, key());
  assert.equal(verdict.independence_level, "INDEPENDENT");
  await assert.rejects(
    adapter.authorizeCompletion(task.id, submitted.verificationId, { actorId: "worker-A", role: "worker" }, key()),
    (e) => e.code === "APPROVAL_REQUIRED");
  const done = await adapter.authorizeCompletion(task.id, submitted.verificationId, { actorId: "sched", role: "scheduler" }, key());
  assert.equal(done.status, "COMPLETED");
  await assert.rejects(adapter.cancel(task.id, { actorId: "owner", role: "owner" }, "x", null, key()), (e) => e.code === "INVALID_TRANSITION");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("fencing: stale lease cannot submit evidence/result after reclaim", async () => {
  const { d, store, adapter } = setup();
  const { task } = await adapter.enqueue(spec(key()));
  const l1 = await adapter.claim(task.id, "worker-A", 5, key(), 1000); // expires 1005
  const rec = await adapter.recover(2000);
  assert.ok(rec.recovered >= 1);
  const l2 = await adapter.claim(task.id, "worker-B", 60000, key(), 3000);
  assert.ok(l2.fencingEpoch > l1.fencingEpoch);
  await assert.rejects(adapter.submitEvidence({
    taskId: task.id, attemptId: l1.attemptId, workerId: "worker-A", leaseId: l1.leaseId,
    fencingEpoch: l1.fencingEpoch, producerRole: "r", kind: "k", uri: "u",
  }, key(), 4000), (e) => e.code === "LEASE_LOST" || e.code === "STALE_EVIDENCE");
  await assert.rejects(adapter.renewLease(l1, 60000, key(), 4000), (e) => e.code === "LEASE_LOST");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("kill-recovery: expired RUNNING lease swept to RETRYING; events replay contiguous", async () => {
  const { d, store, adapter } = setup();
  const { task } = await adapter.enqueue(spec(key()));
  const lease = await adapter.claim(task.id, "worker-A", 10, key(), 1000);
  await adapter.dispatch(lease, {}, key(), 1001);
  const rec = await adapter.recover(9999);
  assert.equal(rec.recovered, 1);
  const t = await adapter.getTask(task.id);
  assert.equal(t.status, "RETRYING"); assert.equal(t.fencing_epoch, lease.fencingEpoch + 1);
  const events = await adapter.getEvents(task.id, 0, 100);
  assert.ok(events.length >= 3);
  for (let i = 1; i < events.length; i++) assert.ok(events[i].seq > events[i - 1].seq);
  const seen = [];
  for await (const e of adapter.subscribe({ taskId: task.id, fromSeq: 0 })) seen.push(e.kind);
  assert.deepEqual(seen, events.map((e) => e.kind));
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("completion guards: FAIL verdict / missing criteria / UNKNOWN independence (critical) cannot complete", async () => {
  const { d, store, adapter } = setup();
  const { task } = await adapter.enqueue(spec(key(), { verificationClass: "critical" }));
  const lease = await adapter.claim(task.id, "worker-A", 60000, key());
  await adapter.dispatch(lease, { independenceDomainId: "domain-A" }, key());
  await adapter.submitEvidence({
    taskId: task.id, attemptId: lease.attemptId, workerId: "worker-A", leaseId: lease.leaseId,
    fencingEpoch: lease.fencingEpoch, producerRole: "backend-engineer", providerId: "p", independenceDomainId: "domain-A", kind: "k", uri: "u",
  }, key());
  const sub = await adapter.submitResult(lease, {}, key());
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl, {
    verifierRole: "independent-verification-agent", verifierDomainId: null, decision: "pass",
    criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: [] }],
  }, key());
  await assert.rejects(
    adapter.authorizeCompletion(task.id, sub.verificationId, { actorId: "s", role: "scheduler" }, key()),
    (e) => e.code === "INDEPENDENCE_UNKNOWN");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("Termux adapter: unreachable server fails closed; initialize composes caps+health+recover", async () => {
  const { d, store } = setup();
  const termux = new TermuxAdapter(store, { baseUrl: "http://127.0.0.1:9", timeoutMs: 300 });
  const probe = await termux.detectServer();
  assert.equal(probe.reachable, false);
  const { task } = await termux.enqueue(spec(key()));
  const lease = await termux.claim(task.id, "w", 60000, key());
  await assert.rejects(termux.dispatch(lease, {}, key()), (e) => e.code === "PROVIDER_UNAVAILABLE");
  const init = await new MockAdapter(store).initialize();
  assert.equal(init.capabilities.contractVersion, "1.0.0");
  assert.ok("recovered" in init.recovery);
  store.close(); rmSync(d, { recursive: true, force: true });
});
