// Multi-provider federation coordinator (WS-02/WS-04/WS-05/WS-08/WS-12).
// L2: injected doubles for ledger, monitor, and adapters; no external calls,
// no account creation, no credentials, no live provider verification.

import test from "node:test";
import assert from "node:assert/strict";
import { createFederation, FEDERATION_ROLES, PROVIDER_EVENTS } from "../src/federation.mjs";
import { evaluatePlacement } from "../src/scheduler.mjs";

const T = 1_700_000_000_000;

// ---------- test doubles ----------

function makeLedger({ epoch = 0, writerWorkerId = null } = {}) {
  let currentEpoch = epoch;
  return {
    getEpoch: () => ({ epoch: currentEpoch, writer_worker_id: writerWorkerId, lease_expires_at: null }),
    incrementEpoch: (expected, writerId, leaseExpiresAt, now) => {
      if (expected !== currentEpoch) return { ok: false, changes: 0, epoch: currentEpoch };
      currentEpoch = expected + 1;
      return { ok: true, changes: 1, epoch: currentEpoch };
    },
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

function makeAdapter({ id, providerId, healthy = true, quota = "NORMAL", failHealth = false, snapshotFn = null } = {}) {
  return {
    id, providerId,
    health: async () => ({ healthy: !failHealth, circuitState: failHealth ? "OPEN" : "CLOSED", quota: { used: 10, limit: 100 } }),
    quota: async () => ({ used: 10, limit: 100 }),
    snapshot: snapshotFn || (async () => ({ ok: true })),
    capabilities: ["health", "quota", "snapshot"],
  };
}

// ---------- registration ----------

test("federation: register and unregister providers", (t) => {
  const fed = createFederation({ ledger: makeLedger(), monitor: makeMonitor() });
  const r = fed.registerProvider({
    record: { id: "p1", service: "svc-1", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" },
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
  const fed = createFederation();
  const r = fed.unregisterProvider("nope");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "provider-not-found");
});

test("federation: register duplicate provider throws", (t) => {
  const fed = createFederation();
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" } });
  assert.throws(() => fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" } }), Error);
});

// ---------- roles ----------

test("federation: assign and query roles", (t) => {
  const fed = createFederation();
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r", hostId: "h2" }, role: "standby" });
  fed.registerProvider({ record: { id: "p3", service: "s", workloadClasses: ["backup"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "c", region: "r", hostId: "h3" }, role: "recovery" });

  assert.deepEqual(fed.getProvidersByRole("primary"), ["p1"]);
  assert.deepEqual(fed.getProvidersByRole("standby"), ["p2"]);
  assert.deepEqual(fed.getProvidersByRole("recovery"), ["p3"]);
  assert.deepEqual(fed.getProvidersByRole("worker"), []);
});

test("federation: unknown role throws", (t) => {
  const fed = createFederation();
  assert.throws(() => fed.getProvidersByRole("master"), TypeError);
});

// ---------- provider events ----------

test("federation: provider event updates health/quota state", (t) => {
  const fed = createFederation();
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" } });
  const before = fed.getProviderState("p1");
  assert.equal(before.health, false);
  assert.equal(before.quota, "UNAVAILABLE");

  fed.providerEvent("p1", "healthy");
  const after = fed.getProviderState("p1");
  assert.equal(after.health, true);
  assert.equal(after.quota, "NORMAL");
  assert.equal(after.lastEvent.event, "healthy");
});

test("federation: unknown provider event is rejected", (t) => {
  const fed = createFederation();
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" } });
  const r = fed.providerEvent("p1", "exploded");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "unknown-provider-event");
});

test("federation: event on unknown provider returns not-found", (t) => {
  const fed = createFederation();
  const r = fed.providerEvent("nope", "healthy");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "provider-not-found");
});

// ---------- failover ----------

test("federation: failover promotes standby when primary goes unavailable", async (t) => {
  const ledger = makeLedger({ epoch: 5 });
  const fed = createFederation({ ledger });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });
  fed.providerEvent("p2", "healthy"); // standby must be eligible for promotion
  assert.equal(fed.getWriter(), "p1");

  const result = fed.providerEvent("p1", "unavailable");
  assert.equal(result.promoted, true);
  assert.equal(result.newPrimary, "p2");
  assert.equal(result.epoch, 6); // fencing epoch incremented
  assert.equal(fed.getWriter(), "p2");
  assert.equal(fed.getProviderState("p2").role, "primary");
  // Old primary is now a worker (still alive).
  assert.ok(fed.getProvidersByRole("worker").includes("p1"));
});

test("federation: failover fail-closed when no eligible standby", async (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createFederation({ ledger });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  // Standby exists but is unhealthy.
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });
  fed.providerEvent("p2", "unavailable");

  const result = fed.providerEvent("p1", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "no-eligible-standby");
  assert.equal(fed.getWriter(), "p1"); // writer unchanged when failover fails
});

test("federation: quota-exhausted primary triggers failover", async (t) => {
  const ledger = makeLedger({ epoch: 3 });
  const fed = createFederation({ ledger });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });
  fed.providerEvent("p2", "healthy"); // standby must be eligible for failover

  const result = fed.providerEvent("p1", "quota-exhausted");
  assert.equal(result.promoted, true);
  assert.equal(fed.getWriter(), "p2");
  assert.equal(result.epoch, 4);
});

test("federation: fencing epoch CAS failure blocks failover", async (t) => {
  // Ledger that rejects epoch increments.
  const ledger = {
    getEpoch: () => ({ epoch: 9, writer_worker_id: null }),
    incrementEpoch: () => ({ ok: false, changes: 0, epoch: 9 }),
  };
  const fed = createFederation({ ledger });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });
  fed.providerEvent("p2", "healthy"); // standby must be eligible for failover

  const result = fed.providerEvent("p1", "unavailable");
  assert.equal(result.promoted, false);
  assert.equal(result.reason, "fencing-epoch-cas-failed");
  assert.equal(fed.getWriter(), "p1"); // writer unchanged when fencing fails
});

test("federation: replacement transfers roles and workloads", (t) => {
  const fed = createFederation();
  fed.registerProvider({ record: { id: "old", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "standby" });
  fed.registerProvider({ record: { id: "new", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "c", region: "r2", hostId: "h2" }, role: "worker" });

  const result = fed.replaceProvider("old", { id: "new-replacement", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "d", region: "r3", hostId: "h3" }, makeAdapter({ id: "a3", providerId: "new-replacement" }), "standby");
  assert.equal(result.ok, true);
  assert.equal(result.newProviderId, "new-replacement");
  assert.ok(fed.getProvidersByRole("standby").includes("new-replacement"));
  assert.ok(!fed.getProvidersByRole("standby").includes("old"));
  assert.equal(fed.getProviderState("old").replacedBy, "new-replacement");
});

test("federation: replacement of unknown provider throws", (t) => {
  const fed = createFederation();
  assert.throws(() => fed.replaceProvider("nope", { id: "x", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, makeAdapter(), "worker"), Error);
});

// ---------- placement ----------

test("federation: placeWorkload sends server workload to writer primary only", (t) => {
  const fed = createFederation({ ledger: makeLedger({ epoch: 2 }) });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });

  // No writer yet → degraded.
  let r = fed.placeWorkload({ kind: "server", taskId: "t1" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);

  // Promote p1 to writer via failover path: set writer directly by making p1 healthy and available.
  // Simulate: p1 is the only primary and healthy.
  fed.providerEvent("p1", "healthy");
  // Manually set writer for test (promoteStandby would need a standby-to-primary flow).
  // Instead test with writer set by promoteStandby. Use a ledger-backed promotion.
  const fed2 = createFederation({ ledger: makeLedger({ epoch: 7 }) });
  fed2.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed2.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });
  fed2.providerEvent("p2", "healthy"); // standby eligible for promotion
  fed2.providerEvent("p1", "unavailable"); // triggers failover → p2 becomes writer
  r = fed2.placeWorkload({ kind: "server", taskId: "t2" });
  assert.equal(r.degraded, false);
  assert.deepEqual(r.selected, ["p2"]);
  assert.equal(r.writer, "p2");
  assert.equal(r.fencingEpoch, 8);
});

test("federation: placeWorkload writer not assignable → degraded", (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createFederation({ ledger });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });
  fed.providerEvent("p1", "unavailable"); // p2 becomes writer via failover
  // Now make the writer unhealthy.
  fed.providerEvent("p2", "unavailable");
  const r = fed.placeWorkload({ kind: "server", taskId: "t3" });
  assert.equal(r.degraded, true);
  assert.equal(r.selected.length, 0);
});

test("federation: placeWorkload non-server uses scheduler over eligible providers", (t) => {
  const ledger = makeLedger({ epoch: 1 });
  const fed = createFederation({ ledger, schedulerPlacement: evaluatePlacement });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "worker" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "worker" });
  fed.providerEvent("p1", "healthy");
  fed.providerEvent("p2", "healthy");

  const r = fed.placeWorkload({ kind: "worker", taskId: "t4" }, ["p1", "p2"]);
  assert.equal(r.degraded, false);
  assert.ok(r.selected.length >= 1);
  assert.ok(["p1", "p2"].includes(r.selected[0]));
});

test("federation: placeWorkload unknown kind throws", (t) => {
  const fed = createFederation();
  assert.throws(() => fed.placeWorkload({ kind: "not-a-kind" }), TypeError);
});

// ---------- workload tracking ----------

test("federation: releaseWorkload and releaseProviderWorkloads", (t) => {
  const fed = createFederation();
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "worker" });
  fed.providerEvent("p1", "healthy");
  fed.placeWorkload({ kind: "worker", taskId: "w1" }, ["p1"]);
  assert.equal(fed.getProviderState("p1").workloads, 1);

  fed.releaseWorkload("p1", "w1");
  assert.equal(fed.getProviderState("p1").workloads, 0);

  fed.placeWorkload({ kind: "worker", taskId: "w2" }, ["p1"]);
  fed.placeWorkload({ kind: "worker", taskId: "w3" }, ["p1"]);
  assert.equal(fed.getProviderState("p1").workloads, 2);
  const rel = fed.releaseProviderWorkloads("p1");
  assert.equal(rel.released, 2);
  assert.equal(fed.getProviderState("p1").workloads, 0);
});

// ---------- snapshot ----------

test("federation: snapshot reflects roles, writer, provider states", (t) => {
  const ledger = makeLedger({ epoch: 42 });
  const fed = createFederation({ ledger });
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["server"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r", hostId: "h" }, role: "primary" });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2" }, role: "standby" });
  fed.providerEvent("p1", "healthy");
  fed.providerEvent("p2", "healthy");

  const snap = fed.snapshot();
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

test("federation: empty federation snapshot is UNAVAILABLE", (t) => {
  const fed = createFederation();
  const snap = fed.snapshot();
  assert.equal(snap.health, "UNAVAILABLE");
  assert.equal(snap.providerCount, 0);
  assert.equal(snap.writerProviderId, null);
});

// ---------- independence ----------

test("federation: areProvidersIndependent uses registry rule", (t) => {
  const fed = createFederation();
  fed.registerProvider({ record: { id: "p1", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r1", hostId: "h1", networkPath: "n1", storageSystem: "s1", controlPlane: "c1", upstreamDependencies: [] } });
  fed.registerProvider({ record: { id: "p2", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "b", region: "r2", hostId: "h2", networkPath: "n2", storageSystem: "s2", controlPlane: "c2", upstreamDependencies: [] } });
  assert.equal(fed.areProvidersIndependent("p1", "p2"), true);

  fed.registerProvider({ record: { id: "p3", service: "s", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B", account: "a", region: "r1", hostId: "h1", networkPath: "n1", storageSystem: "s1", controlPlane: "c1", upstreamDependencies: [] } });
  assert.equal(fed.areProvidersIndependent("p1", "p3"), false); // same everything
  assert.equal(fed.areProvidersIndependent("p1", "nope"), false); // unknown
});