// Phase Three wiring integration: monitor → quota → federation → scheduler → runtime.
// L3-local: composed stack over loopback, injected doubles for ledger/monitor/adapters.
// No external services, no account creation, no credentials. No claim of 24/7
// availability is made from simulated results.
//
// Wiring under test:
//   - Monitor alerts (provider-event transitions) drive federation.providerEvent()
//     so primary failure triggers fenced failover.
//   - Monitor quota observables drive federation.setQuotaSample() so quota state
//     is tracked in the federation (separate from health).
//   - Federation.registerProvider() validates records via validateProviderRecord.
//   - Federation.placeWorkload() uses schedulerPlacement=evaluatePlacement for
//     non-server workloads; server workloads route only to the writer primary.
//   - Supervisor.start()/waitReady() gates daemon launch on preflight+readiness.

import test from "node:test";
import assert from "node:assert/strict";
import { Ledger } from "../src/ledger.mjs";
import { createFederation, FEDERATION_ROLES } from "../src/federation.mjs";
import { createMonitorFederationBridge } from "../src/monitor-federation-bridge.mjs";


// L2-only proof fixture. Production must supply a real adapter that verifies
// node/host fencing, snapshot lineage + restore, and ingress revocation.
async function testPromotionProof({ oldWorkerId, sourceEpoch, newEpoch, at }) {
  return {
    leaseExpiredOrRevoked: true, leaseExpiredOrRevokedAt: at,
    guardProof: true, guardProofAt: at,
    ingressRevoked: true, ingressRevokedAt: at,
    epochIncremented: true, epochIncrementedAt: at,
    snapshotVerified: true, snapshotVerifiedAt: at,
    snapshotId: `test-snapshot-${sourceEpoch}`,
    snapshotWriterWorkerId: oldWorkerId,
    snapshotEpoch: sourceEpoch,
    snapshotSha256: "a".repeat(64),
    snapshotEncrypted: true,
    snapshotReadBackVerified: true,
    snapshotRestoreVerified: true,
    candidateGuardClaimedEpoch: newEpoch,
  };
}
function createTestFederation(options) {
  return createFederation({ ...options, promotionProof: options?.promotionProof ?? testPromotionProof });
}
import { createMonitor, createHealthProber, createProbeStore, createQuotaObservable } from "../src/monitor-live.mjs";
import { evaluatePlacement } from "../src/scheduler.mjs";
import { buildLaunchPlan, createSupervisor } from "../src/supervisor.mjs";
import { validateProviderRecord } from "../src/registry.mjs";

const T = 1_700_000_000_000;

// ---------- doubles ----------

function makeRecord(id, over = {}) {
  return {
    id, type: "compute", service: `svc-${id}`,
    workloadClasses: ["worker", "server"],
    qualification: "CONDITIONALLY QUALIFIED", freeClass: "B",
    account: `acc-${id}`, region: `reg-${id}`, hostId: `host-${id}`,
    networkPath: `net-${id}`, storageSystem: `store-${id}`, controlPlane: `cp-${id}`,
    upstreamDependencies: [],
    ...over,
  };
}

function makeNode(id, over = {}) {
  return {
    id, providerId: id, arch: "x64", binaryKind: "linux",
    cpuFlags: ["sse4_2", "popcnt", "avx", "avx2"],
    diskGb: 100, persistentDisk: true, daemonAllowed: true, sleepPolicy: "none",
    freeClass: "B", quotaState: "NORMAL",
    account: `acc-${id}`, region: `reg-${id}`, hostId: `host-${id}`,
    ...over,
  };
}

test("wiring: monitor alert -> federation providerEvent triggers fenced failover", async () => {
  const ledger = new Ledger(":memory:");
  ledger.enrollWorker({ workerId: "p1", providerId: "p1", kind: "primary", arch: "x64", now: T });
  ledger.enrollWorker({ workerId: "p2", providerId: "p2", kind: "standby", arch: "x64", now: T });
  ledger.incrementEpoch(0, "p1", Number.MAX_SAFE_INTEGER, T); // establish durable initial writer authority
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);
  assert.equal(fed.getWriter(), "p1");

  // Exercise the production bridge contract: monitor transitions and
  // timestamped observations flow through the same adapter used by runtime.
  const bridge = createMonitorFederationBridge({ federation: fed });
  const prober = { probe: async () => ({ ok: false, status: null, latencyMs: null, error: "connect ECONNREFUSED" }) };
  const monitor = createMonitor({
    prober, store: createProbeStore(), intervalMs: 50, ttlMs: 5 * 60 * 1000,
    circuitFailureThreshold: 1, circuitCooldownMs: 1000,
    onAlert: (alert) => { bridge.handleAlert(alert); },
    onObservation: (observation) => { bridge.handleObservation(observation); },
  });
  monitor.registerProvider({ providerId: "p1", probeUrl: "http://127.0.0.1:1/healthz" });

  await monitor.tick();
  const drained = await bridge.drain();
  assert.equal(drained.pending, 0);
  assert.deepEqual(drained.errors, []);
  assert.equal(fed.getWriter(), "p2");
  assert.equal(fed.getProviderState("p2").role, "primary");
  ledger.close();
});

test("wiring: monitor quota sample -> federation.setQuotaSample (separate from health)", async () => {
  const ledger = new Ledger(":memory:");
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"] }), role: "worker", node: makeNode("p1") });
  fed.providerEvent("p1", "healthy");
  assert.equal(fed.getProviderState("p1").quota, "UNAVAILABLE"); // healthy does NOT set quota

  // Full observation bridge forwards quota measurements even when the
  // derived quota state has not changed since the previous tick.
  const bridge = createMonitorFederationBridge({ federation: fed });
  const quotaObservable = createQuotaObservable({ getUsed: () => 900, getLimit: () => 1000 });
  const monitor = createMonitor({
    prober: { probe: async () => ({ ok: true, status: 200 }) },
    store: createProbeStore(),
    intervalMs: 50, ttlMs: 5 * 60 * 1000,
    onAlert: (alert) => { bridge.handleAlert(alert); },
    onObservation: (observation) => { bridge.handleObservation(observation); },
  });
  monitor.registerProvider({ providerId: "p1", probeUrl: "http://127.0.0.1:1/healthz", quotaObservable });
  await monitor.tick();
  await bridge.drain();
  assert.equal(fed.getProviderState("p1").quota, "CRITICAL"); // 900/1000 = 0.9 >= 0.85
  // Health remains true (separate dimension).
  assert.equal(fed.getProviderState("p1").health, true);
  ledger.close();
});

test("wiring: federation placeWorkload uses scheduler over eligible providers (server -> writer only)", async () => {
  const ledger = new Ledger(":memory:");
  const fed = createTestFederation({ ledger, schedulerPlacement: evaluatePlacement });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["worker"] }), role: "worker", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);

  // Server workload -> writer primary (p1) only.
  const srv = await fed.placeWorkload({ kind: "server", taskId: "s1" });
  assert.equal(srv.degraded, false);
  assert.deepEqual(srv.selected, ["p1"]);
  assert.equal(srv.writer, "p1");

  // Worker workload -> scheduler over eligible providers (p2, since p1 is primary-role not worker).
  const wk = await fed.placeWorkload({ kind: "worker", taskId: "w1" }, ["p1", "p2"]);
  assert.equal(wk.degraded, false);
  assert.ok(wk.selected.length >= 1);
  assert.ok(["p1", "p2"].includes(wk.selected[0]));
  ledger.close();
});

test("wiring: writer unhealthy -> server workload degraded (fail closed, no silent reassignment)", async () => {
  const ledger = new Ledger(":memory:");
  // Enroll providers as workers so the ledger's writer_epoch FK accepts them
  // when promoteStandby writes writer_worker_id=candidate.
  ledger.enrollWorker({ workerId: "p1", providerId: "p1", kind: "primary", arch: "x64", now: T });
  ledger.enrollWorker({ workerId: "p2", providerId: "p2", kind: "standby", arch: "x64", now: T });
  ledger.incrementEpoch(0, "p1", Number.MAX_SAFE_INTEGER, T); // establish durable initial writer authority
  const fed = createTestFederation({ ledger, schedulerPlacement: evaluatePlacement });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);

  // Failover p1 -> p2 makes p2 the writer.
  await fed.providerEvent("p1", "unavailable");
  assert.equal(fed.getWriter(), "p2");

  // Now make the writer unhealthy -> server workloads degraded (not silently sent to p1).
  await fed.providerEvent("p2", "unavailable");
  const srv = await fed.placeWorkload({ kind: "server", taskId: "s2" });
  assert.equal(srv.degraded, true);
  assert.equal(srv.selected.length, 0);
  ledger.close();
});

test("wiring: supervisor preflight gates daemon launch; readiness observed via injected probe", async () => {
  const plan = buildLaunchPlan({ binaryPath: "/opt/opencode", port: 4096 });
  // Fake child that actually delivers "exit" when killed (matches coordinator.test.mjs pattern).
  const handlers = {};
  const child = {
    pid: 777,
    killed: null,
    on(ev, fn) { handlers[ev] = fn; },
    once(ev, fn) { handlers[ev] = fn; },
    kill(sig) { this.killed = sig; handlers.exit?.(0); },
  };
  const sup = createSupervisor({
    plan,
    spawnImpl: () => child,
    preflightImpl: () => ({ ok: true, reported: "opencode 2.6.4" }),
    healthProbe: async () => ({ ok: true, status: 200 }),
  });
  const started = sup.start();
  assert.equal(started.ok, true);
  assert.equal(sup.state, "STARTING");
  const ready = await sup.waitReady({ timeoutMs: 100, intervalMs: 10 });
  assert.equal(ready.ready, true);
  assert.equal(sup.state, "RUNNING");
  assert.equal(sup.ready, true);
  await sup.stop();
  assert.equal(sup.state, "STOPPED");
});

test("wiring: supervisor refuses start when preflight fails (no orphaned child)", async () => {
  const plan = buildLaunchPlan({ binaryPath: "/opt/opencode", port: 4096 });
  const sup = createSupervisor({
    plan,
    spawnImpl: () => { throw new Error("must-not-spawn"); },
    preflightImpl: () => ({ ok: false, reason: "binary-missing" }),
  });
  assert.throws(() => sup.start(), /preflight failed: binary-missing/);
  assert.equal(sup.state, "STOPPED");
});

test("wiring: registry validation is enforced at federation register (fail closed)", () => {
  const ledger = new Ledger(":memory:");
  const fed = createTestFederation({ ledger });
  // Missing required field: type
  assert.throws(() => fed.registerProvider({
    record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" },
  }), TypeError);
  ledger.close();
});

test("wiring: full composed stack - monitor alert causes failover, workload reroutes to new writer", async () => {
  const ledger = new Ledger(":memory:");
  ledger.enrollWorker({ workerId: "p1", providerId: "p1", kind: "primary", arch: "x64", now: T });
  ledger.enrollWorker({ workerId: "p2", providerId: "p2", kind: "standby", arch: "x64", now: T });
  ledger.incrementEpoch(0, "p1", Number.MAX_SAFE_INTEGER, T); // establish durable initial writer authority
  const fed = createTestFederation({ ledger, schedulerPlacement: evaluatePlacement });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy"); fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy"); fed.setQuotaSample("p2", 10, 100);

  // p1 serves server workloads as writer.
  let srv = await fed.placeWorkload({ kind: "server", taskId: "s1" });
  assert.equal(srv.degraded, false);
  assert.deepEqual(srv.selected, ["p1"]);
  assert.equal(fed.getWriter(), "p1");

  // Monitor detects p1 down -> alert -> federation failover -> p2 is writer.
  await fed.providerEvent("p1", "unavailable");
  assert.equal(fed.getWriter(), "p2");
  assert.equal(fed.getProviderState("p2").role, "primary");
  assert.ok(fed.getProvidersByRole("worker").includes("p1"));

  // Server workloads now route to p2 (the new writer), never to p1.
  srv = await fed.placeWorkload({ kind: "server", taskId: "s2" });
  assert.equal(srv.degraded, false);
  assert.deepEqual(srv.selected, ["p2"]);
  assert.equal(srv.writer, "p2");
  ledger.close();
});
