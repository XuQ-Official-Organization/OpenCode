// Multi-provider federation coordinator (WS-02/WS-04/WS-05/WS-08/WS-12).
// L2: injected doubles for ledger, monitor, and adapters; no external calls,
// no account creation, no credentials, no live provider verification.
//
// All provider records pass canonical registry validation (validateProviderRecord).
// The ledger is MANDATORY — no standby may become an active writer without
// successful fencing epoch CAS.
// Health and quota are separate: "healthy" does not reset quota to NORMAL.
// Use setQuotaSample() to assign a quota state before testing failover/placement.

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

// ---------- test doubles ----------

function makeLedger({ epoch = 0, writerWorkerId = "p1" } = {}) {
  let currentEpoch = epoch;
  return {
    getEpoch: () => ({ epoch: currentEpoch, writer_worker_id: writerWorkerId, lease_expires_at: T + 60_000 }),
    getWorkerForProvider: (providerId) => ({ worker_id: providerId, provider_id: providerId }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, now) => {
      if (expected !== currentEpoch) return { ok: false, changes: 0, epoch: currentEpoch };
      currentEpoch = expected + 1;
      return { ok: true, changes: 1, epoch: currentEpoch };
    },
  };
}

function makeFailingLedger({ epoch = 0, writerWorkerId = "p1" } = {}) {
  let currentEpoch = epoch;
  return {
    getEpoch: () => ({ epoch: currentEpoch, writer_worker_id: writerWorkerId, lease_expires_at: T + 60_000 }),
    getWorkerForProvider: (providerId) => ({ worker_id: providerId, provider_id: providerId }),
    incrementEpoch: () => ({ ok: false, changes: 0, epoch: currentEpoch }),
  };
}

function makeMonitor() {
  const providers = new Map();
  return {
    registerProvider: ({ providerId, probeUrl, quotaObservable }) => {
      providers.set(providerId, { providerId, probeUrl, quotaObservable });
      return { ok: true };
    },
    snapshot: () => ({
      at: T,
      providerStates: new Map(providers.keys().map((id) => [id, { healthy: true, quotaState: "NORMAL", probeAgeMs: 0, source: "probe-ok" }])),
      circuitStates: new Map(providers.keys().map((id) => [id, { state: "CLOSED", consecutiveFailures: 0, lastFailureAt: null, retryAfterAt: null, reason: "below-threshold" }])),
      health: { healthy: true, state: "HEALTHY", reasons: [] },
    }),
    providerIds: () => [...providers.keys()],
  };
}

function makeAdapter({ id, providerId, healthy = true, failHealth = false, snapshotFn = null } = {}) {
  return {
    id, providerId,
    health: async () => ({ healthy: !failHealth, circuitState: failHealth ? "OPEN" : "CLOSED", quota: { used: 10, limit: 100 } }),
    quota: async () => ({ used: 10, limit: 100 }),
    snapshot: snapshotFn || (async () => ({ ok: true })),
    capabilities: ["health", "quota", "snapshot"],
  };
}

// A fully valid registry record for tests (all REQUIRED fields present).
function makeRecord(id, over = {}) {
  return {
    id,
    type: "compute",
    service: `svc-${id}`,
    workloadClasses: ["worker", "server"],
    qualification: "CONDITIONALLY QUALIFIED",
    freeClass: "B",
    account: `acc-${id}`,
    region: `reg-${id}`,
    hostId: `host-${id}`,
    networkPath: `net-${id}`,
    storageSystem: `store-${id}`,
    controlPlane: `cp-${id}`,
    upstreamDependencies: [],
    ...over,
  };
}

// Qualified Linux node for daemon-capable providers.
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

// ---------- constructor ----------

test("federation: constructor requires a ledger", (t) => {
  assert.throws(() => createFederation(), TypeError);
  assert.throws(() => createTestFederation({ ledger: null }), TypeError);
  assert.throws(() => createTestFederation({ ledger: {} }), TypeError);
  const fed = createTestFederation({ ledger: makeLedger() });
  assert.ok(fed);
});

test("federation: constructor rejects invalid monitor", (t) => {
  assert.throws(() => createTestFederation({ ledger: makeLedger(), monitor: {} }), TypeError);
});

// ---------- registration ----------

test("federation: register and unregister providers", (t) => {
  const fed = createTestFederation({ ledger: makeLedger(), monitor: makeMonitor() });
  const r = fed.registerProvider({
    record: makeRecord("p1", { type: "compute", workloadClasses: ["worker"] }),
    adapter: makeAdapter({ id: "a1", providerId: "p1" }),
    role: "worker",
  });
  assert.equal(r.ok, true);
  assert.equal(fed.getProviderState("p1").role, "worker");
  assert.ok(fed.providerIds().includes("p1"));

  const u = fed.unregisterProvider("p1");
  assert.equal(u.ok, true);
  assert.equal(fed.getProviderState("p1"), null);
  assert.ok(!fed.providerIds().includes("p1"));
});

test("federation: unregister unknown provider returns not-found", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  const r = fed.unregisterProvider("nope");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "provider-not-found");
});

test("federation: register duplicate provider throws", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"]}) });
  assert.throws(() => fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"]}) }), Error);
});

test("federation: register rejects malformed record (validateProviderRecord)", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  // Missing required field: type
  assert.throws(() => fed.registerProvider({
    record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" },
  }), TypeError);
  // Invalid qualification
  assert.throws(() => fed.registerProvider({
    record: makeRecord("p1", { qualification: "NOT-A-REAL-QUAL" }),
  }), TypeError);
  // Note: forbidden free classes (E/G/H/I) are rejected by evaluateNodeQualification,
  // not by validateProviderRecord (which only checks FREE_CLASSES membership).
});

// ---------- roles ----------

test("federation: assign and query roles", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary" });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["worker"] }), role: "standby" });
  fed.registerProvider({ record: makeRecord("p3", { workloadClasses: ["backup"] }), role: "recovery" });

  assert.deepEqual(fed.getProvidersByRole("primary"), ["p1"]);
  assert.deepEqual(fed.getProvidersByRole("standby"), ["p2"]);
  assert.deepEqual(fed.getProvidersByRole("recovery"), ["p3"]);
  assert.deepEqual(fed.getProvidersByRole("worker"), []);
});

test("federation: unknown role throws", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  assert.throws(() => fed.getProvidersByRole("master"), TypeError);
});

// ---------- provider events ----------

test("federation: provider event updates health/quota state", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"]}) });
  const before = fed.getProviderState("p1");
  assert.equal(before.health, false);
  assert.equal(before.quota, "UNAVAILABLE");

  fed.providerEvent("p1", "healthy");
  const after = fed.getProviderState("p1");
  assert.equal(after.health, true);
  // Quota is NOT reset by "healthy" — remains UNAVAILABLE until explicitly sampled.
  assert.equal(after.quota, "UNAVAILABLE");
  assert.equal(after.lastEvent.event, "healthy");
});

test("federation: quota-sample updates quota independently of health", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"]}) });
  fed.providerEvent("p1", "healthy");
  assert.equal(fed.getProviderState("p1").quota, "UNAVAILABLE");

  fed.setQuotaSample("p1", 70, 100);
  assert.equal(fed.getProviderState("p1").quota, "WARNING");
  // Health remains true from the "healthy" event.
  assert.equal(fed.getProviderState("p1").health, true);
});

test("federation: unknown provider event is rejected", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"]}) });
  const r = await fed.providerEvent("p1", "exploded");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "unknown-provider-event");
});

test("federation: event on unknown provider returns not-found", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  const r = await fed.providerEvent("nope", "healthy");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "provider-not-found");
});

// ---------- failover ----------

test("federation: failover promotes standby when primary goes unavailable", async (t) => {
  const ledger = makeLedger({ epoch: 5 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100); // standby must be assignable for promotion
  assert.equal(fed.getWriter(), "p1");

  const result = await fed.providerEvent("p1", "unavailable");
  assert.equal(result.promoted, true);
  assert.equal(result.newPrimary, "p2");
  assert.equal(result.oldPrimary, "p1"); // old writer captured before ownership change
  assert.equal(result.epoch, 6); // fencing epoch incremented
  assert.equal(fed.getWriter(), "p2");
  assert.equal(fed.getProviderState("p2").role, "primary");
  // Old primary is now a worker (still alive).
  assert.ok(fed.getProvidersByRole("worker").includes("p1"));
});

test("federation: failover refuses when durable epoch has no exact active writer identity", async () => {
  let casCalls = 0;
  const ledger = {
    getEpoch: () => ({ epoch: 4, writer_worker_id: null, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: providerId, provider_id: providerId }),
    incrementEpoch: () => { casCalls += 1; return { ok: true, epoch: 5 }; },
  };
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  await fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);

  const result = await fed.providerEvent("p1", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "old-writer-not-enrolled-or-stale");
  assert.equal(casCalls, 0, "missing authoritative writer identity must block the epoch CAS");
  assert.equal(fed.getWriter(), "p1");
});

test("federation: failover fail-closed when no eligible standby", async (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  // Standby exists but is unhealthy.
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  await fed.providerEvent("p2", "unavailable");

  const result = await fed.providerEvent("p1", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "no-eligible-standby");
  assert.equal(fed.getWriter(), "p1"); // writer unchanged when failover fails
});

test("federation: quota-exhausted primary triggers failover", async (t) => {
  const ledger = makeLedger({ epoch: 3 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100); // standby must be eligible for failover

  const result = await fed.providerEvent("p1", "quota-exhausted");
  assert.equal(result.promoted, true);
  assert.equal(fed.getWriter(), "p2");
  assert.equal(result.epoch, 4);
});

test("federation: fencing epoch CAS failure blocks failover", async (t) => {
  const ledger = makeFailingLedger({ epoch: 9 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100); // standby must be eligible for failover

  const result = await fed.providerEvent("p1", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "fencing-epoch-cas-failed");
  assert.equal(fed.getWriter(), "p1"); // writer unchanged when fencing fails
});

test("federation: replacement transfers roles and workloads", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("old", { workloadClasses: ["worker"] }), role: "standby", node: makeNode("old") });
  fed.registerProvider({ record: makeRecord("new", { workloadClasses: ["worker"] }), role: "worker", node: makeNode("new") });

  const result = fed.replaceProvider(
    "old",
    makeRecord("new-replacement"),
    makeAdapter({ id: "a3", providerId: "new-replacement" }),
    "standby"
  );
  assert.equal(result.ok, true);
  assert.equal(result.newProviderId, "new-replacement");
  assert.ok(fed.getProvidersByRole("standby").includes("new-replacement"));
  assert.ok(!fed.getProvidersByRole("standby").includes("old"));
  assert.equal(fed.getProviderState("old").replacedBy, "new-replacement");
});

test("federation: replacement of unknown provider throws", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  assert.throws(() => fed.replaceProvider("nope", makeRecord("x"), makeAdapter(), "worker"), Error);
});

test("federation: replacing the current session writer is refused without a fenced promotion", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2"), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  assert.equal(fed.getWriter(), "p1");

  assert.throws(
    () => fed.replaceProvider(
      "p1",
      makeRecord("p1r"),
      makeAdapter({ id: "a-r", providerId: "p1r" }),
      "primary",
      makeNode("p1r"),
    ),
    /cannot replace the current session writer/,
  );

  // Fully unchanged: old still writer, replacement never registered, roles intact.
  assert.equal(fed.getWriter(), "p1");
  assert.deepEqual(fed.getProvidersByRole("primary"), ["p1"]);
  assert.ok(!fed.providerIds().includes("p1r"));
  assert.equal(fed.getProviderState("p1").replacedBy, null);

  // Fail-closed: server placement still targets the existing writer (no stale dead target).
  return fed.placeWorkload({ kind: "server", taskId: "t1" }).then((r) => {
    assert.equal(r.degraded, false);
    assert.deepEqual(r.selected, ["p1"]);
  });
});

test("federation: registering a replacement primary while a writer exists is refused", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2"), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  assert.equal(fed.getWriter(), "p1");

  assert.throws(
    () => fed.replaceProvider(
      "p2",
      makeRecord("p2r"),
      makeAdapter({ id: "a-r2", providerId: "p2r" }),
      "primary",
      makeNode("p2r"),
    ),
    /cannot register a new primary/,
  );

  assert.equal(fed.getWriter(), "p1");
  assert.deepEqual(fed.getProvidersByRole("primary"), ["p1"]);
  assert.ok(!fed.providerIds().includes("p2r"));
  assert.equal(fed.getProviderState("p2").replacedBy, null);
});

// ---------- placement ----------

test("federation: placeWorkload sends server workload to writer primary only", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger({ epoch: 2 }) });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["worker"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100); // writer must be assignable

  let r = await fed.placeWorkload({ kind: "server", taskId: "t1" });
  assert.equal(r.degraded, false);
  assert.deepEqual(r.selected, ["p1"]);
  assert.equal(r.writer, "p1");
  assert.equal(r.fencingEpoch, 2);
});

test("federation: placeWorkload writer not assignable → degraded", async (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({
    record: makeRecord("p1", { workloadClasses: ["server"] }),
    role: "primary",
    node: makeNode("p1"),
  });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);
  // Failover: p1 goes down → p2 becomes writer
  await fed.providerEvent("p1", "unavailable");
  // Now make the writer (p2) unhealthy.
  await fed.providerEvent("p2", "unavailable");
  const r = await fed.placeWorkload({ kind: "server", taskId: "t3" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);
});

test("federation: placeWorkload non-server uses scheduler over eligible providers", async (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createTestFederation({ ledger, schedulerPlacement: evaluatePlacement });
  fed.registerProvider({
    record: makeRecord("p1", { workloadClasses: ["worker"] }),
    role: "worker",
    node: makeNode("p1"),
  });
  fed.registerProvider({
    record: makeRecord("p2", { workloadClasses: ["worker"] }),
    role: "worker",
    node: makeNode("p2"),
  });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);

  const r = await fed.placeWorkload({ kind: "worker", taskId: "t4" }, ["p1", "p2"]);
  assert.equal(r.degraded, false);
  assert.ok(r.selected.length >= 1);
  assert.ok(["p1", "p2"].includes(r.selected[0]));
});

test("federation: placeWorkload unknown kind throws", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  await assert.rejects(() => fed.placeWorkload({ kind: "not-a-kind" }), TypeError);
});

test("federation: placeWorkload unqualified provider cannot serve server workload", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger({ epoch: 1 }) });
  // Register p1 as primary WITHOUT node qualification → fail-closed, cannot serve server.
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary" });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  const r = await fed.placeWorkload({ kind: "server", taskId: "t5" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);
});

// ---------- workload tracking ----------

test("federation: releaseWorkload and releaseProviderWorkloads", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({
    record: makeRecord("p1", { workloadClasses: ["worker"] }),
    role: "worker",
    node: makeNode("p1"),
  });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  await fed.placeWorkload({ kind: "worker", taskId: "w1" }, ["p1"]);
  assert.equal(fed.getProviderState("p1").workloads, 1);

  fed.releaseWorkload("p1", "w1");
  assert.equal(fed.getProviderState("p1").workloads, 0);

  await fed.placeWorkload({ kind: "worker", taskId: "w2" }, ["p1"]);
  await fed.placeWorkload({ kind: "worker", taskId: "w3" }, ["p1"]);
  assert.equal(fed.getProviderState("p1").workloads, 2);
  const rel = fed.releaseProviderWorkloads("p1");
  assert.equal(rel.released, 2);
  assert.equal(fed.getProviderState("p1").workloads, 0);
});

// ---------- snapshot ----------

test("federation: snapshot reflects roles, writer, provider states", async (t) => {
  const ledger = makeLedger({ epoch: 42 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({
    record: makeRecord("p1", { workloadClasses: ["server"] }),
    role: "primary",
    node: makeNode("p1"),
  });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["worker"] }), role: "standby", node: makeNode("p2") });
  fed.providerEvent("p1", "healthy");
  fed.setQuotaSample("p1", 10, 100);
  fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);

  const snap = await fed.snapshot();
  assert.equal(snap.fencingEpoch, 42);
  assert.equal(snap.writerProviderId, "p1"); // primary registered → writer elected
  assert.deepEqual(snap.roles.primary, ["p1"]);
  assert.deepEqual(snap.roles.standby, ["p2"]);
  assert.ok(snap.providerStates.get("p1"));
  assert.ok(snap.providerStates.get("p2"));
  assert.ok(snap.circuitStates.get("p1"));
  assert.equal(typeof snap.health, "string");
  assert.equal(snap.providerCount, 2);
  assert.ok(Array.isArray(snap.transitions));
});

test("federation: empty federation snapshot is UNAVAILABLE", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  const snap = await fed.snapshot();
  assert.equal(snap.health, "UNAVAILABLE");
  assert.equal(snap.providerCount, 0);
  assert.equal(snap.writerProviderId, null);
});

// ---------- independence ----------

test("federation: areProvidersIndependent uses registry rule", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"], account: "a", region: "r1", hostId: "h1", networkPath: "n1", storageSystem: "s1", controlPlane: "c1", upstreamDependencies: [] }) });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["worker"], account: "b", region: "r2", hostId: "h2", networkPath: "n2", storageSystem: "s2", controlPlane: "c2", upstreamDependencies: [] }) });
  assert.equal(fed.areProvidersIndependent("p1", "p2"), true);

  fed.registerProvider({ record: makeRecord("p3", { workloadClasses: ["worker"], account: "a", region: "r1", hostId: "h1", networkPath: "n1", storageSystem: "s1", controlPlane: "c1", upstreamDependencies: [] }) });
  assert.equal(fed.areProvidersIndependent("p1", "p3"), false); // same everything
  assert.equal(fed.areProvidersIndependent("p1", "nope"), false); // unknown
});

// ---------- setQuotaSample ----------

test("federation: setQuotaSample updates quota state", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["worker"]}) });
  const r = fed.setQuotaSample("p1", 70, 100);
  assert.equal(r.ok, true);
  assert.equal(r.quotaState, "WARNING");
  assert.equal(fed.getProviderState("p1").quota, "WARNING");
});

test("federation: setQuotaSample on unknown provider returns not-found", (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  const r = fed.setQuotaSample("nope", 10, 100);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "provider-not-found");
});

// ---------- PROVIDER_EVENTS and FEDERATION_ROLES ----------

test("federation: PROVIDER_EVENTS and FEDERATION_ROLES exported", () => {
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


test("federation: degraded health event does not fabricate quota evidence", async () => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("p-health", { workloadClasses: ["worker"] }) });

  const before = fed.getProviderState("p-health");
  assert.equal(before.quota, "UNAVAILABLE");

  const result = await fed.providerEvent("p-health", "degraded");
  assert.equal(result.ok, true);
  const after = fed.getProviderState("p-health");
  assert.equal(after.health, true);
  assert.equal(after.circuit.state, "HALF_OPEN");
  assert.equal(after.quota, "UNAVAILABLE");
});


test("federation: failover lease expiry and checkpoint IDs use injected clock", async () => {
  let observed;
  const clock = () => T + 1234;
  const ledger = {
    getEpoch: () => ({ epoch: 4, writer_worker_id: "clock-primary", lease_expires_at: T + 60_000 }),
    getWorkerForProvider: (providerId) => ({ worker_id: providerId, provider_id: providerId }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, at) => {
      observed = { expected, writerId, leaseExpiresAt, at };
      return { ok: true, changes: 1, epoch: expected + 1 };
    },
  };
  const fed = createTestFederation({ ledger, now: clock });
  fed.registerProvider({ record: makeRecord("clock-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("clock-primary") });
  fed.registerProvider({ record: makeRecord("clock-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("clock-standby") });
  await fed.providerEvent("clock-standby", "healthy");
  fed.setQuotaSample("clock-standby", 10, 100);
  const result = await fed.providerEvent("clock-primary", "unavailable");
  assert.equal(result.promoted, true);
  assert.equal(observed.at, T + 1234);
  assert.equal(observed.leaseExpiresAt, T + 1234 + 300_000);
});


test("federation: promotion resolves provider ID to enrolled worker ID before D1 epoch CAS", async () => {
  let writerWorkerId = null;
  const ledger = {
    getEpoch: async () => ({ epoch: 12, writer_worker_id: "worker-old", lease_expires_at: T + 1000 }),
    getWorkerForProvider: async (providerId) => ({ worker_id: providerId === "provider-standby" ? "worker-standby" : "worker-old", provider_id: providerId }),
    incrementEpoch: async (expected, workerId) => {
      writerWorkerId = workerId;
      return { ok: true, changes: 1, epoch: expected + 1 };
    },
  };
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("provider-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("provider-primary") });
  fed.registerProvider({ record: makeRecord("provider-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("provider-standby") });
  await fed.providerEvent("provider-standby", "healthy");
  fed.setQuotaSample("provider-standby", 10, 100);
  const result = await fed.providerEvent("provider-primary", "unavailable");
  assert.equal(result.promoted, true);
  assert.equal(result.newPrimary, "provider-standby");
  assert.equal(writerWorkerId, "worker-standby");
});


test("federation: failover refuses without real promotion proof provider before epoch CAS", async () => {
  const ledger = makeLedger({ epoch: 9, writerWorkerId: "proof-primary" });
  const fed = createFederation({ ledger });
  fed.registerProvider({ record: makeRecord("proof-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("proof-primary") });
  fed.registerProvider({ record: makeRecord("proof-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("proof-standby") });
  await fed.providerEvent("proof-standby", "healthy");
  fed.setQuotaSample("proof-standby", 10, 100);
  const before = ledger.getEpoch().epoch;
  const result = await fed.providerEvent("proof-primary", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "promotion-proof-provider-unavailable");
  assert.equal(ledger.getEpoch().epoch, before, "no epoch CAS without the proof integration");
  assert.equal(fed.getWriter(), "proof-primary", "ownership must not mutate on a denied promotion");
});

test("federation: invalid restore lineage proof never announces the standby as writer", async () => {
  const ledger = makeLedger({ epoch: 3, writerWorkerId: "lineage-primary" });
  const fed = createFederation({ ledger, promotionProof: async ({ oldWorkerId, sourceEpoch, newEpoch, at }) => ({
    leaseExpiredOrRevoked: true, leaseExpiredOrRevokedAt: at,
    guardProof: true, guardProofAt: at,
    ingressRevoked: true, ingressRevokedAt: at,
    epochIncremented: true, epochIncrementedAt: at,
    snapshotVerified: true, snapshotVerifiedAt: at,
    snapshotId: "wrong-lineage", snapshotWriterWorkerId: oldWorkerId,
    snapshotEpoch: sourceEpoch - 1, snapshotSha256: "b".repeat(64),
    snapshotEncrypted: true, snapshotReadBackVerified: true,
    snapshotRestoreVerified: true, candidateGuardClaimedEpoch: newEpoch,
  }) });
  fed.registerProvider({ record: makeRecord("lineage-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("lineage-primary") });
  fed.registerProvider({ record: makeRecord("lineage-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("lineage-standby") });
  await fed.providerEvent("lineage-standby", "healthy");
  fed.setQuotaSample("lineage-standby", 10, 100);
  const result = await fed.providerEvent("lineage-primary", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "snapshot-lineage-or-restore-proof-invalid");
  assert.equal(fed.getWriter(), "lineage-primary");
});


test("federation: failed restore proof compensates epoch and fences intermediate candidate", async () => {
  let epoch = 5;
  const writes = [];
  const ledger = {
    getEpoch: () => ({ epoch, writer_worker_id: "worker-rollback-primary", lease_expires_at: T + 60_000 }),
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: (expected, workerId, leaseExpiresAt, at) => {
      if (expected !== epoch) return { ok: false, epoch };
      writes.push({ expected, workerId, leaseExpiresAt, at });
      epoch += 1;
      return { ok: true, epoch };
    },
  };
  const fed = createFederation({ ledger, promotionProof: async ({ oldWorkerId, sourceEpoch, newEpoch, at }) => ({
    leaseExpiredOrRevoked: true, leaseExpiredOrRevokedAt: at,
    guardProof: true, guardProofAt: at,
    ingressRevoked: true, ingressRevokedAt: at,
    epochIncremented: true, epochIncrementedAt: at,
    snapshotVerified: true, snapshotVerifiedAt: at,
    snapshotId: "bad-lineage", snapshotWriterWorkerId: oldWorkerId,
    snapshotEpoch: sourceEpoch - 1, snapshotSha256: "c".repeat(64),
    snapshotEncrypted: true, snapshotReadBackVerified: true,
    snapshotRestoreVerified: true, candidateGuardClaimedEpoch: newEpoch,
  }) });
  fed.registerProvider({ record: makeRecord("rollback-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("rollback-primary") });
  fed.registerProvider({ record: makeRecord("rollback-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("rollback-standby") });
  await fed.providerEvent("rollback-standby", "healthy");
  fed.setQuotaSample("rollback-standby", 10, 100);
  const result = await fed.providerEvent("rollback-primary", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "snapshot-lineage-or-restore-proof-invalid");
  assert.equal(result.rollbackEpoch, 7);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].workerId, "worker-rollback-standby");
  assert.equal(writes[1].expected, 6);
  assert.equal(writes[1].workerId, "worker-rollback-primary");
  assert.equal(writes[1].leaseExpiresAt, writes[1].at, "compensating writer lease is already expired");
  assert.equal(epoch, 7);
  assert.equal(fed.getWriter(), "rollback-primary");
});

test("federation: promotion refuses standby in the same failure domain before epoch CAS", async () => {
  const ledger = makeLedger({ epoch: 3, writerWorkerId: "ind-primary" });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("ind-primary"), role: "primary", node: makeNode("ind-primary") });
  fed.registerProvider({
    record: makeRecord("ind-standby", { hostId: "host-ind-primary" }),
    role: "standby", node: makeNode("ind-standby", { hostId: "host-ind-primary" }),
  });
  await fed.providerEvent("ind-standby", "healthy");
  fed.setQuotaSample("ind-standby", 1, 100);
  const result = await fed.providerEvent("ind-primary", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "standby-not-independent");
  assert.equal(ledger.getEpoch().epoch, 3, "independence must be checked before epoch CAS");
});

test("federation: recovery replication is stamped with the promoted writer epoch", async () => {
  const ledger = makeLedger({ epoch: 3, writerWorkerId: "epoch-primary" });
  let received = null;
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("epoch-primary"), role: "primary", node: makeNode("epoch-primary") });
  fed.registerProvider({ record: makeRecord("epoch-standby"), role: "standby", node: makeNode("epoch-standby") });
  fed.registerProvider({
    record: makeRecord("epoch-recovery"), role: "recovery", node: makeNode("epoch-recovery"),
    adapter: {
      health: async () => true,
      snapshot: async (input) => {
        received = input;
        return {
          ok: true,
          sourceProviderId: input.sourceProviderId,
          targetProviderId: input.targetProviderId,
          sourceEpoch: input.sourceEpoch,
          snapshotId: input.snapshotId,
          sha256: "d".repeat(64),
          encrypted: true,
          durable: true,
          readBackVerified: true,
          restoreVerified: true,
        };
      },
    },
  });
  await fed.providerEvent("epoch-standby", "healthy");
  fed.setQuotaSample("epoch-standby", 1, 100);
  const result = await fed.providerEvent("epoch-primary", "unavailable");
  assert.equal(result.promoted, true);
  assert.equal(result.epoch, 4);
  assert.equal(received.sourceEpoch, 4);
});

test("federation: { ok: true } alone is not recovery replication evidence", async () => {
  const ledger = makeLedger({ epoch: 3, writerWorkerId: "rep-primary" });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("rep-primary"), role: "primary", node: makeNode("rep-primary") });
  fed.registerProvider({ record: makeRecord("rep-standby"), role: "standby", node: makeNode("rep-standby") });
  fed.registerProvider({
    record: makeRecord("rep-recovery"), role: "recovery", node: makeNode("rep-recovery"),
    adapter: { health: async () => true, snapshot: async () => ({ ok: true }) },
  });
  await fed.providerEvent("rep-standby", "healthy");
  fed.setQuotaSample("rep-standby", 1, 100);
  const result = await fed.providerEvent("rep-primary", "unavailable");
  assert.equal(result.promoted, true);
  assert.equal(result.replication.replicated, 0);
  assert.equal(result.replication.errors[0].reason, "snapshot-evidence-incomplete");
});
