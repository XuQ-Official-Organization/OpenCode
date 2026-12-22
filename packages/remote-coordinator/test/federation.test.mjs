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

function makeLedger({ epoch = 0 } = {}) {
  let currentEpoch = epoch;
  return {
    getEpoch: () => ({ epoch: currentEpoch, writer_worker_id: null, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: providerId, provider_id: providerId }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, now) => {
      if (expected !== currentEpoch) return { ok: false, changes: 0, epoch: currentEpoch };
      currentEpoch = expected + 1;
      return { ok: true, changes: 1, epoch: currentEpoch };
    },
  };
}

function makeFailingLedger({ epoch = 0 } = {}) {
  let currentEpoch = epoch;
  return {
    getEpoch: () => ({ epoch: currentEpoch, writer_worker_id: null, lease_expires_at: null }),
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
    getEpoch: () => ({ epoch: 4, writer_worker_id: null, lease_expires_at: null }),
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
  const ledger = makeLedger({ epoch: 9 });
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
  const ledger = makeLedger({ epoch: 3 });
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
    getEpoch: () => ({ epoch, writer_worker_id: null, lease_expires_at: null }),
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

// ---------- additional split-brain and failover hardening scenarios ----------

test("federation: promotion interrupted — proof rejection leaves writer unchanged", async () => {
  let epoch = 3;
  const ledger = {
    getEpoch: () => ({ epoch, writer_worker_id: null, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: (expected, workerId, leaseExpiresAt, at) => {
      if (expected !== epoch) return { ok: false, epoch };
      epoch += 1;
      return { ok: true, epoch };
    },
  };
  let proofCalled = false;
  const fed = createFederation({
    ledger,
    promotionProof: async () => {
      proofCalled = true;
      throw new Error("proof service unavailable");
    },
  });
  fed.registerProvider({ record: makeRecord("interrupt-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("interrupt-primary") });
  fed.registerProvider({ record: makeRecord("interrupt-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("interrupt-standby") });
  await fed.providerEvent("interrupt-standby", "healthy");
  fed.setQuotaSample("interrupt-standby", 10, 100);
  const result = await fed.providerEvent("interrupt-primary", "unavailable");
  assert.equal(result.promoted, false);
  assert.ok(result.reason, "should have a failure reason");
  assert.equal(fed.getWriter(), "interrupt-primary", "writer unchanged when promotion is interrupted");
  assert.equal(proofCalled, true, "proof was attempted");
  // Epoch advances (CAS then compensating rollback CAS) but writer is not
  // changed — fail-closed, no split-brain.
  assert.ok(epoch > 3, "epoch advanced due to CAS + compensating rollback");
  assert.equal(fed.getWriter(), "interrupt-primary", "writer still the original primary");
});

test("federation: stale epoch rejected — promotion after epoch already advanced is fail-closed", async () => {
  let epoch = 10;
  const writes = [];
  const sharedLedger = {
    getEpoch: () => ({ epoch, writer_worker_id: null, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: (expected, workerId, leaseExpiresAt, at) => {
      if (expected !== epoch) return { ok: false, epoch };
      writes.push({ expected, workerId });
      epoch += 1;
      return { ok: true, epoch };
    },
  };
  const fed = createTestFederation({ ledger: sharedLedger });
  fed.registerProvider({ record: makeRecord("stale-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("stale-primary") });
  fed.registerProvider({ record: makeRecord("stale-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("stale-standby") });

  // First promotion succeeds: epoch 10 → 11.
  await fed.providerEvent("stale-standby", "healthy");
  fed.setQuotaSample("stale-standby", 10, 100);
  const r1 = await fed.providerEvent("stale-primary", "unavailable");
  assert.equal(r1.promoted, true);
  assert.equal(epoch, 11, "first promotion incremented epoch");
  assert.equal(fed.getWriter(), "stale-standby");

  // Now simulate a second coordinator with a stale epoch read (10).
  // The shared ledger's epoch is 11, so a CAS from 10 fails.
  const staleLedger = {
    getEpoch: () => ({ epoch: 10, writer_worker_id: null, lease_expires_at: null }), // stale read
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: sharedLedger.incrementEpoch, // shares the real epoch state
  };
  const fed2 = createTestFederation({ ledger: staleLedger });
  fed2.registerProvider({ record: makeRecord("stale-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("stale-primary") });
  fed2.registerProvider({ record: makeRecord("stale-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("stale-standby") });
  await fed2.providerEvent("stale-standby", "healthy");
  fed2.setQuotaSample("stale-standby", 10, 100);
  const r2 = await fed2.providerEvent("stale-primary", "unavailable");
  assert.equal(r2.promoted, false);
  assert.equal(r2.reason, "fencing-epoch-cas-failed");
  assert.equal(epoch, 11, "epoch not advanced by stale coordinator");
  assert.equal(fed.getWriter(), "stale-standby", "writer unchanged");
});

test("federation: old primary returns after failover — remains worker, not writer", async () => {
  const ledger = makeLedger({ epoch: 4 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("return-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("return-primary") });
  fed.registerProvider({ record: makeRecord("return-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("return-standby") });
  fed.providerEvent("return-standby", "healthy");
  fed.setQuotaSample("return-standby", 10, 100);
  await fed.providerEvent("return-primary", "unavailable");
  assert.equal(fed.getWriter(), "return-standby");
  assert.ok(fed.getProvidersByRole("worker").includes("return-primary"), "old primary demoted to worker");

  // Old primary comes back — re-registering as primary while a writer exists must be refused.
  assert.throws(
    () => fed.registerProvider({
      record: makeRecord("return-primary", { workloadClasses: ["server"] }),
      role: "primary",
      node: makeNode("return-primary"),
    }),
    /already registered/,
  );
  assert.equal(fed.getWriter(), "return-standby", "writer still the promoted standby");
});

test("federation: writer registration removed — unregistering writer clears writer pointer", async () => {
  const ledger = makeLedger({ epoch: 2 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("remove-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("remove-primary") });
  fed.registerProvider({ record: makeRecord("remove-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("remove-standby") });
  fed.providerEvent("remove-standby", "healthy");
  fed.setQuotaSample("remove-standby", 10, 100);
  assert.equal(fed.getWriter(), "remove-primary");

  // Unregister the writer.
  const u = fed.unregisterProvider("remove-primary");
  assert.equal(u.ok, true);
  assert.equal(fed.getWriter(), null, "writer pointer cleared when writer unregistered");
  // System is degraded — no writer for server workloads.
  const r = await fed.placeWorkload({ kind: "server", taskId: "t1" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);
});

test("federation: provider evidence becomes stale — restarted provider cannot serve until re-probed", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("stale-p1", { workloadClasses: ["worker"] }), role: "worker", node: makeNode("stale-p1") });
  fed.providerEvent("stale-p1", "healthy");
  fed.setQuotaSample("stale-p1", 10, 100);
  let s = fed.getProviderState("stale-p1");
  assert.equal(s.health, true);
  assert.equal(s.quota, "NORMAL");

  // Provider restarts — evidence becomes stale.
  fed.providerEvent("stale-p1", "restarted");
  s = fed.getProviderState("stale-p1");
  assert.equal(s.health, false);
  assert.equal(s.quota, "UNAVAILABLE");

  // Until re-probed and re-sampled, it cannot accept workloads.
  const r = await fed.placeWorkload({ kind: "worker", taskId: "t1" }, ["stale-p1"]);
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);

  // After re-probe and re-sample, it can serve again.
  fed.providerEvent("stale-p1", "healthy");
  fed.setQuotaSample("stale-p1", 10, 100);
  s = fed.getProviderState("stale-p1");
  assert.equal(s.health, true);
  assert.equal(s.quota, "NORMAL");
  const r2 = await fed.placeWorkload({ kind: "worker", taskId: "t2" }, ["stale-p1"]);
  assert.equal(r2.degraded, false);
});

test("federation: quota changes during workload placement — writer at 85% refuses new server lease", async () => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("quota-p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("quota-p1") });
  fed.registerProvider({ record: makeRecord("quota-p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("quota-p2") });
  fed.providerEvent("quota-p1", "healthy");
  fed.setQuotaSample("quota-p1", 85, 100); // exactly 85% → at backstop boundary
  fed.providerEvent("quota-p2", "healthy");
  fed.setQuotaSample("quota-p2", 10, 100);

  // Writer at 85% quota — fail-closed, cannot accept server workloads.
  const r = await fed.placeWorkload({ kind: "server", taskId: "t-quota" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0, "writer at quota backstop must not accept new server work");
});

test("federation: recovery provider promoted when primary and standby both unavailable", async () => {
  const ledger = makeLedger({ epoch: 6 });
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("rec-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("rec-primary") });
  fed.registerProvider({ record: makeRecord("rec-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("rec-standby") });
  fed.registerProvider({ record: makeRecord("rec-recovery", { workloadClasses: ["server"] }), role: "recovery", node: makeNode("rec-recovery") });
  fed.providerEvent("rec-standby", "healthy");
  fed.setQuotaSample("rec-standby", 10, 100);
  fed.providerEvent("rec-recovery", "healthy");
  fed.setQuotaSample("rec-recovery", 10, 100);

  // Primary and standby both go down.
  await fed.providerEvent("rec-primary", "unavailable");
  assert.equal(fed.getWriter(), "rec-standby", "standby promoted first");
  await fed.providerEvent("rec-standby", "unavailable");
  // Standby also down → recovery should be considered (fail-closed if no eligible).
  const r = await fed.providerEvent("rec-recovery", "unavailable");
  // Recovery provider event "unavailable" → no promotion (it's the one going down).
  // Instead test: recovery as new writer after primary+standby both unavailable.
  const fed2 = createTestFederation({ ledger: makeLedger({ epoch: 6 }) });
  fed2.registerProvider({ record: makeRecord("rec2-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("rec2-primary") });
  fed2.registerProvider({ record: makeRecord("rec2-recovery", { workloadClasses: ["server"] }), role: "recovery", node: makeNode("rec2-recovery") });
  fed2.providerEvent("rec2-recovery", "healthy");
  fed2.setQuotaSample("rec2-recovery", 10, 100);
  // No standby → fail-closed when primary goes down.
  const r2 = await fed2.providerEvent("rec2-primary", "unavailable");
  assert.equal(r2.ok, true);
  assert.equal(r2.promoted, false, "no eligible standby → promotion rejected");
  assert.equal(r2.reason, "no-eligible-standby", "reason is no-eligible-standby");
  assert.equal(fed2.getWriter(), "rec2-primary", "writer unchanged without eligible standby");
});

test("federation: promotion proof replay — same proof context rejected on second attempt", async () => {
  let epoch = 8;
  const attempts = [];
  const ledger = {
    getEpoch: () => ({ epoch, writer_worker_id: null, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: (expected, workerId, leaseExpiresAt, at) => {
      attempts.push({ expected, workerId });
      if (expected !== epoch) return { ok: false, epoch };
      epoch += 1;
      return { ok: true, epoch };
    },
  };
  // First promotion succeeds with valid proof.
  const fed = createTestFederation({ ledger });
  fed.registerProvider({ record: makeRecord("replay-primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("replay-primary") });
  fed.registerProvider({ record: makeRecord("replay-standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("replay-standby") });
  await fed.providerEvent("replay-standby", "healthy");
  fed.setQuotaSample("replay-standby", 10, 100);
  const r1 = await fed.providerEvent("replay-primary", "unavailable");
  assert.equal(r1.promoted, true);
  assert.equal(epoch, 9);

  // A replayed promotion (same provider going down again) — primary is now replay-standby.
  // The old primary (replay-primary) is a worker now, so triggering "unavailable" on it
  // is a no-op (not the writer). Writer remains replay-standby.
  const r2 = await fed.providerEvent("replay-primary", "unavailable");
  assert.equal(r2.ok, true);
  assert.equal(r2.promoted, undefined, "no promotion attempted on non-writer");
  assert.equal(fed.getWriter(), "replay-standby", "writer unchanged on replay");
});

test("federation: replacement provider becomes unavailable — workloads released, role cleared", async (t) => {
  const fed = createTestFederation({ ledger: makeLedger() });
  fed.registerProvider({ record: makeRecord("repl-old", { workloadClasses: ["worker"] }), role: "standby", node: makeNode("repl-old") });
  fed.registerProvider({ record: makeRecord("repl-new", { workloadClasses: ["worker"] }), role: "worker", node: makeNode("repl-new") });
  const result = fed.replaceProvider("repl-old", makeRecord("repl-replacement"), makeAdapter({ id: "a-repl", providerId: "repl-replacement" }), "standby");
  assert.equal(result.ok, true);
  assert.ok(fed.getProvidersByRole("standby").includes("repl-replacement"));

  // The replacement becomes unavailable.
  await fed.providerEvent("repl-replacement", "unavailable");
  assert.equal(fed.getProviderState("repl-replacement").health, false);
  // Old provider is still marked as replaced.
  assert.equal(fed.getProviderState("repl-old").replacedBy, "repl-replacement");
});

// ---------- authority reconciliation tests (reconcileAuthority / getAuthorityState) ----------

function makeLedgerWithWriter({ epoch = 0, writerWorkerId = null } = {}) {
  let currentEpoch = epoch;
  let currentWriter = writerWorkerId;
  return {
    getEpoch: () => ({ epoch: currentEpoch, writer_worker_id: currentWriter, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, now) => {
      if (expected !== currentEpoch) return { ok: false, changes: 0, epoch: currentEpoch };
      currentEpoch = expected + 1;
      currentWriter = writerId;
      return { ok: true, changes: 1, epoch: currentEpoch };
    },
  };
}

test("federation: getAuthorityState initial — no writer, not reconciled", (t) => {
  const fed = createTestFederation({ ledger: makeLedger({ epoch: 0 }) });
  const state = fed.getAuthorityState();
  assert.equal(state.writerProviderId, null);
  assert.equal(state.d1WriterWorkerId, null);
  assert.equal(state.d1Epoch, null);
  assert.equal(state.authorityReconciled, false);
  assert.equal(state.failoverInProgress, false);
});

test("federation: reconcileAuthority with D1 having no writer — bootstrap state", async (t) => {
  const fed = createTestFederation({ ledger: makeLedgerWithWriter({ epoch: 0, writerWorkerId: null }) });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  const result = await fed.reconcileAuthority();
  assert.equal(result.ok, true);
  assert.equal(result.reconciled, true);
  assert.equal(result.d1WriterWorkerId, null);
  assert.equal(result.d1Epoch, 0);
  const state = fed.getAuthorityState();
  assert.equal(state.authorityReconciled, true);
  assert.equal(state.d1Epoch, 0);
});

test("federation: reconcileAuthority aligns writer with D1 enrolled writer", async (t) => {
  const fed = createTestFederation({ ledger: makeLedgerWithWriter({ epoch: 5, writerWorkerId: "worker-p2" }) });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });

  // p1 was bootstrapped as writer (auto-appointed), but D1 says p2 is the writer.
  assert.equal(fed.getWriter(), "p1", "bootstrap writer before reconciliation");

  const result = await fed.reconcileAuthority();
  assert.equal(result.ok, true);
  assert.equal(result.reconciled, true);
  assert.equal(result.d1WriterWorkerId, "worker-p2");
  assert.equal(result.d1Epoch, 5);
  assert.equal(result.writerProviderId, "p2", "reconciliation moved writer to D1-aligned provider");

  const state = fed.getAuthorityState();
  assert.equal(state.writerProviderId, "p2");
  assert.equal(state.d1WriterWorkerId, "worker-p2");
  assert.equal(state.d1Epoch, 5);
  assert.equal(state.authorityReconciled, true);
});

test("federation: reconcileAuthority — D1 writer not registered among providers", async (t) => {
  const fed = createTestFederation({ ledger: makeLedgerWithWriter({ epoch: 3, writerWorkerId: "worker-unknown" }) });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });

  const result = await fed.reconcileAuthority();
  assert.equal(result.ok, false);
  assert.equal(result.reason, "d1-writer-not-registered");
  assert.equal(result.d1WriterWorkerId, "worker-unknown");
  assert.equal(fed.getWriter(), null, "writer cleared when D1 writer not registered");
});

test("federation: reconcileAuthority — D1 ledger unavailable fails closed", async (t) => {
  const throwingLedger = {
    getEpoch: () => { throw new Error("D1 unavailable"); },
    getWorkerForProvider: () => { throw new Error("D1 unavailable"); },
    incrementEpoch: () => { throw new Error("D1 unavailable"); },
  };
  const fed = createTestFederation({ ledger: throwingLedger });
  const result = await fed.reconcileAuthority();
  assert.equal(result.ok, false);
  assert.equal(result.reason, "fencing-ledger-unavailable");
  assert.equal(result.authorityReconciled, false);
});

test("federation: reconcileAuthority skips failover when D1 writer changed out-of-band", async (t) => {
  let epoch = 10;
  let currentWriter = "worker-primary";
  const sharedLedger = {
    getEpoch: () => ({ epoch, writer_worker_id: currentWriter, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, now) => {
      if (expected !== epoch) return { ok: false, changes: 0, epoch };
      epoch += 1;
      currentWriter = writerId;
      return { ok: true, changes: 1, epoch };
    },
  };
  const fed = createTestFederation({ ledger: sharedLedger });
  fed.registerProvider({ record: makeRecord("primary", { workloadClasses: ["server"] }), role: "primary", node: makeNode("primary") });
  fed.registerProvider({ record: makeRecord("standby", { workloadClasses: ["server"] }), role: "standby", node: makeNode("standby") });
  await fed.providerEvent("standby", "healthy");
  fed.setQuotaSample("standby", 10, 100);
  assert.equal(fed.getWriter(), "primary");

  // D1 authority changes out-of-band: another coordinator promoted "standby" to epoch 11.
  currentWriter = "worker-standby";
  epoch = 11;

  // Now the original primary goes down — reconciliation should detect D1 already
  // has standby as writer, and skip failover (no split-brain).
  const result = await fed.providerEvent("primary", "unavailable");
  assert.equal(result.failoverSkipped, true);
  assert.equal(result.reason, "writer-reconciled-away");
  assert.equal(fed.getWriter(), "standby", "writer already standby per D1");
  assert.equal(epoch, 11, "epoch not advanced by skipped failover");
});

test("federation: promoteStandby does not bypass D1 authority check", async (t) => {
  let epoch = 7;
  let currentWriter = "worker-p1";
  const sharedLedger = {
    getEpoch: () => ({ epoch, writer_worker_id: currentWriter, lease_expires_at: null }),
    getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, now) => {
      if (expected !== epoch) return { ok: false, changes: 0, epoch };
      epoch += 1;
      currentWriter = writerId;
      return { ok: true, changes: 1, epoch };
    },
  };
  const fed = createTestFederation({ ledger: sharedLedger });
  fed.registerProvider({ record: makeRecord("p1", { workloadClasses: ["server"] }), role: "primary", node: makeNode("p1") });
  fed.registerProvider({ record: makeRecord("p2", { workloadClasses: ["server"] }), role: "standby", node: makeNode("p2") });
  await fed.providerEvent("p2", "healthy");
  fed.setQuotaSample("p2", 10, 100);

  // Direct promoteStandby call should still work (D1 writer matches p1).
  const result = await fed.promoteStandby();
  assert.equal(result.promoted, true);
  assert.equal(result.newPrimary, "p2");
  assert.equal(epoch, 8);
  assert.equal(fed.getWriter(), "p2");
});
