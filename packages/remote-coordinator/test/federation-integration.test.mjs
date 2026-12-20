// Federation integration tests: simulated outages, quota exhaustion, provider
// restarts, recovery, and provider replacement. L2/L3-local: injected doubles,
// no external services, no account creation, no credentials. No claim of 24/7
// availability is made from simulated results.
//
// All provider records pass canonical registry validation.
// The ledger is MANDATORY — failover requires successful fencing epoch CAS.
// Health and quota are separate: use setQuotaSample() to assign quota state
// before testing failover/placement eligibility.

import test from "node:test";
import assert from "node:assert/strict";
import { createFederation, FEDERATION_ROLES, PROVIDER_EVENTS } from "../src/federation.mjs";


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
import { evaluatePlacement } from "../src/scheduler.mjs";

const T = 1_700_000_000_000;

function makeLedger({ epoch = 0, writerWorkerId = "p1" } = {}) {
  let currentEpoch = epoch;
  let currentWriterWorkerId = writerWorkerId;
  let currentLeaseExpiresAt = Number.MAX_SAFE_INTEGER;
  return {
    // Positive failover fixtures start with an explicit, enrolled writer lease.
    // Every successful epoch CAS must atomically advance both writer identity
    // and lease metadata, just like the durable ledger contract.
    getEpoch: () => ({
      epoch: currentEpoch,
      writer_worker_id: currentWriterWorkerId,
      lease_expires_at: currentLeaseExpiresAt,
    }),
    getWorkerForProvider: (providerId) => ({ worker_id: providerId, provider_id: providerId }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, now) => {
      if (expected !== currentEpoch) return { ok: false, changes: 0, epoch: currentEpoch };
      currentEpoch = expected + 1;
      currentWriterWorkerId = writerId;
      currentLeaseExpiresAt = leaseExpiresAt;
      return { ok: true, changes: 1, epoch: currentEpoch };
    },
  };
}

function makeRecord(id, over = {}) {
  return {
    id, type: "compute", service: `svc-${id}`, workloadClasses: ["worker", "server"],
    qualification: "CONDITIONALLY QUALIFIED", freeClass: "B",
    account: `acc-${id}`, region: `reg-${id}`, hostId: `host-${id}`,
    networkPath: `net-${id}`, storageSystem: `store-${id}`, controlPlane: `cp-${id}`,
    upstreamDependencies: [],
    ...over,
  };
}

function makeProvider({ id, role, healthy = true, quota = "NORMAL", circuit = "CLOSED", recordOver = {}, nodeOver = {} } = {}) {
  const record = makeRecord(id, recordOver);
  const node = {
    id, providerId: id, arch: "x64", binaryKind: "linux",
    cpuFlags: ["sse4_2", "popcnt", "avx", "avx2"],
    diskGb: 100, persistentDisk: true, daemonAllowed: true, sleepPolicy: "none",
    freeClass: "B", quotaState: quota === "NORMAL" ? "NORMAL" : quota,
    account: `acc-${id}`, region: `reg-${id}`, hostId: `host-${id}`,
    ...nodeOver,
  };
  return {
    record,
    adapter: {
      id: `adapter-${id}`, providerId: id,
      health: async () => ({ healthy, circuitState: circuit, quota: { used: 10, limit: 100 } }),
      quota: async () => ({ used: 10, limit: 100 }),
    },
    node,
    role,
  };
}

test("integration: full lifecycle - register primary + standby + worker + recovery", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger({ epoch: 1 }) });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "primary" }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby" }) });
  fed.registerProvider({ ...makeProvider({ id: "p3", role: "worker" }) });
  fed.registerProvider({ ...makeProvider({ id: "p4", role: "recovery" }) });

  assert.deepEqual(fed.getProvidersByRole("primary"), ["p1"]);
  assert.deepEqual(fed.getProvidersByRole("standby"), ["p2"]);
  assert.deepEqual(fed.getProvidersByRole("worker"), ["p3"]);
  assert.deepEqual(fed.getProvidersByRole("recovery"), ["p4"]);
  assert.equal((await fed.snapshot()).providerCount, 4);
});

test("integration: primary outage triggers failover to standby with fencing", async (t) => {
  const ledger = makeLedger({ epoch: 10 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "primary", healthy: true }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby", healthy: true }) });

  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100); // standby must be assignable for promotion

  // Primary goes down.
  const r = await fed.providerEvent("p1", "unavailable");
  assert.equal(r.promoted, true);
  assert.equal(r.newPrimary, "p2");
  assert.equal(r.oldPrimary, "p1");
  assert.equal(r.epoch, 11); // fencing epoch incremented
  assert.equal(fed.getWriter(), "p2");
  assert.equal(fed.getProviderState("p2").role, "primary");
  // Old primary demoted to worker.
  assert.ok(fed.getProvidersByRole("worker").includes("p1"));
});

test("integration: quota exhaustion on primary triggers failover", async (t) => {
  const ledger = makeLedger({ epoch: 5 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "primary", healthy: true, quota: "NORMAL" }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby", healthy: true, quota: "NORMAL" }) });

  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100); // standby must be eligible for failover

  const r = await fed.providerEvent("p1", "quota-exhausted");
  assert.equal(r.promoted, true);
  assert.equal(fed.getWriter(), "p2");
  assert.equal(fed.getProviderState("p1").quota, "EXHAUSTED");
});

test("integration: failover fail-closed when standby is also exhausted", async (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "primary" }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby", quota: "EXHAUSTED" }) });

  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 100, 100); // standby at EXHAUSTED

  const r = await fed.providerEvent("p1", "unavailable");
  assert.equal(r.promoted, false);
  assert.equal(r.reason, "no-eligible-standby");
  assert.equal(fed.getWriter(), "p1"); // writer unchanged when failover fails
});

test("integration: failover fail-closed when fencing CAS fails", async (t) => {
  const ledger = {
    getEpoch: () => ({ epoch: 7, writer_worker_id: "p1", lease_expires_at: Number.MAX_SAFE_INTEGER }),
    getWorkerForProvider: (providerId) => ({ worker_id: providerId, provider_id: providerId }),
    incrementEpoch: () => ({ ok: false, changes: 0, epoch: 7 }),
  };
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "primary" }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby", healthy: true }) });

  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100); // standby eligible → reaches fencing step

  const r = await fed.providerEvent("p1", "unavailable");
  assert.equal(r.promoted, false);
  assert.equal(r.reason, "fencing-epoch-cas-failed");
  assert.equal(fed.getWriter(), "p1"); // writer unchanged when fencing fails
});

test("integration: provider restart triggers re-qualification (quota/health reset)", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "worker", healthy: true, quota: "NORMAL" }) });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  let s = fed.getProviderState("p1");
  assert.equal(s.health, true);
  assert.equal(s.quota, "NORMAL");

  // Simulated restart: provider becomes unknown until re-probed.
  fed.providerEvent("p1", "restarted");
  s = fed.getProviderState("p1");
  assert.equal(s.health, false);
  assert.equal(s.quota, "UNAVAILABLE");
  assert.equal(s.lastEvent.event, "restarted");

  // After restart, provider must be re-probed and re-sampled before it can serve work.
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  s = fed.getProviderState("p1");
  assert.equal(s.health, true);
  assert.equal(s.quota, "NORMAL");
});

test("integration: provider replacement transfers roles and workloads", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ ...makeProvider({ id: "old", role: "standby" }) });
  fed.registerProvider({ ...makeProvider({ id: "new", role: "worker" }) });

  const r = fed.replaceProvider("old", makeRecord("replacement"), { id: "adapter-new", providerId: "replacement", health: async () => ({ healthy: true, circuitState: "CLOSED" }) }, "standby");
  assert.equal(r.ok, true);
  assert.equal(r.newProviderId, "replacement");
  assert.ok(fed.getProvidersByRole("standby").includes("replacement"));
  assert.ok(!fed.getProvidersByRole("standby").includes("old"));
  assert.equal(fed.getProviderState("old").replacedBy, "replacement");
  // New provider is registered independently.
  assert.ok(fed.providerIds().includes("replacement"));
});

test("integration: workload placement goes to writer primary only", async (t) => {
  const ledger = makeLedger({ epoch: 3, writerWorkerId: "p3" });
  const fed = createTestFederation({ ledger, schedulerPlacement: evaluatePlacement });
  // Register providers without a primary → no writer → server workload degraded.
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "worker" }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby" }) });

  let r = await fed.placeWorkload({ kind: "server", taskId: "s1" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);

  // Register p3 as primary → it becomes the writer → server workload goes to p3.
  fed.registerProvider({ ...makeProvider({ id: "p3", role: "primary" }) });
  fed.providerEvent("p3", "healthy");
  fed.setQuotaSample("p3", 10, 100); // writer must be assignable
  r = await fed.placeWorkload({ kind: "server", taskId: "s2" });
  assert.equal(r.degraded, false);
  assert.deepEqual(r.selected, ["p3"]);
  assert.equal(r.writer, "p3");
  assert.equal(r.fencingEpoch, 3);

  // Failover: p3 goes down, p2 (standby) becomes writer → server workload goes to p2.
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100); // standby must be healthy for promotion
  await fed.providerEvent("p3", "unavailable");
  r = await fed.placeWorkload({ kind: "server", taskId: "s3" });
  assert.equal(r.degraded, false);
  assert.deepEqual(r.selected, ["p2"]);
  assert.equal(r.writer, "p2");
  assert.equal(r.fencingEpoch, 4);
});

test("integration: unhealthy writer cannot accept server workloads", async (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createTestFederation({ ledger, schedulerPlacement: evaluatePlacement });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "primary" }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby" }) });

  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  await fed.providerEvent("p1", "unavailable"); // p2 becomes writer
  fed.setQuotaSample("p2", 10, 100);
  await fed.providerEvent("p2", "unavailable"); // writer now unhealthy

  const r = await fed.placeWorkload({ kind: "server", taskId: "s3" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);
});

test("integration: worker workloads distributed across eligible providers", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger({ epoch: 1 }), schedulerPlacement: evaluatePlacement });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "worker", healthy: true }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "worker", healthy: true }) });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);

  const r = await fed.placeWorkload({ kind: "worker", taskId: "w1" }, ["p1", "p2"]);
  assert.equal(r.degraded, false);
  assert.ok(r.selected.length >= 1);
  assert.ok(["p1", "p2"].includes(r.selected[0]));
});

test("integration: provider independence checked before backup/recovery pairing", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  // Same account/region/host => not independent.
  fed.registerProvider({ ...makeProvider({ id: "p1", recordOver: { account: "acc", region: "reg", hostId: "host", networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: [] } }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", recordOver: { account: "acc", region: "reg", hostId: "host", networkPath: "net-b", storageSystem: "store-b", controlPlane: "cp-b", upstreamDependencies: [] } }) });
  assert.equal(fed.areProvidersIndependent("p1", "p2"), false);

  // Different failure domains => independent.
  fed.registerProvider({ ...makeProvider({ id: "p3", recordOver: { account: "acc-b", region: "reg-b", hostId: "host-b", networkPath: "net-c", storageSystem: "store-c", controlPlane: "cp-c", upstreamDependencies: [] } }) });
  fed.registerProvider({ ...makeProvider({ id: "p4", recordOver: { account: "acc-c", region: "reg-c", hostId: "host-c", networkPath: "net-d", storageSystem: "store-d", controlPlane: "cp-d", upstreamDependencies: [] } }) });
  assert.equal(fed.areProvidersIndependent("p3", "p4"), true);
});

test("integration: snapshot reflects failover transitions", async (t) => {
  const ledger = makeLedger({ epoch: 7 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ ...makeProvider({ id: "p1", role: "primary" }) });
  fed.registerProvider({ ...makeProvider({ id: "p2", role: "standby" }) });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);
  await fed.providerEvent("p1", "unavailable");

  const snap = await fed.snapshot();
  assert.equal(snap.fencingEpoch, 8);
  assert.equal(snap.writerProviderId, "p2");
  // Writer (p2) is healthy but the only standby was promoted → no standby
  // remains, so system is DEGRADED (writer ok, no failover target).
  assert.equal(snap.health, "DEGRADED");
  assert.ok(Array.isArray(snap.transitions));
  assert.ok(snap.transitions.length > 0);
});

test("integration: PROVIDER_EVENTS and FEDERATION_ROLES exported", () => {
  assert.ok(PROVIDER_EVENTS.has("healthy"));
  assert.ok(PROVIDER_EVENTS.has("unavailable"));
  assert.ok(PROVIDER_EVENTS.has("quota-exhausted"));
  assert.ok(PROVIDER_EVENTS.has("quota-sample"));
  assert.ok(PROVIDER_EVENTS.has("restarted"));
  assert.ok(PROVIDER_EVENTS.has("replaced"));
  assert.ok(FEDERATION_ROLES.has("primary"));
  assert.ok(FEDERATION_ROLES.has("standby"));
  assert.ok(FEDERATION_ROLES.has("recovery"));
  assert.ok(FEDERATION_ROLES.has("worker"));
});
