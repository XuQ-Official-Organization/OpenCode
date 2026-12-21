import test from "node:test";
import assert from "node:assert/strict";
import { createFederationComposition } from "../src/federation-composition.mjs";

const NOW = 1_800_000_000_000;

function provider(id = "provider-a", role = "primary") {
  return {
    record: {
      id, type: "compute", service: "Test provider",
      workloadClasses: ["server", "worker"], qualification: "VERIFIED",
      freeClass: "A", account: "acct-" + id, region: "region-" + id,
      hostId: "host-" + id, networkPath: "network-" + id,
      storageSystem: "storage-" + id, controlPlane: "control-" + id,
      upstreamDependencies: [],
    },
    adapter: { async health() { return { ok: true }; } },
    node: {
      id: "node-" + id, providerId: id, account: "acct-" + id,
      region: "region-" + id, hostId: "host-" + id, arch: "x64",
      cpuFlags: ["sse4_2", "popcnt", "avx", "avx2"], binaryKind: "linux",
      diskGb: 30, persistentDisk: true, daemonAllowed: true,
      sleepPolicy: "none", freeClass: "A", quotaState: "NORMAL",
      persistenceVerified: true,
    },
    role,
    probeUrl: "https://" + id + ".example.test/healthz",
  };
}

function fixture({ definitions = [provider()], ledgerOverrides = {}, monitorOverrides = {}, promotionProof } = {}) {
  const ledger = {
    async getEpoch() {
      return { epoch: 3, writer_worker_id: "worker-a", lease_expires_at: NOW + 60_000 };
    },
    async getWorkerForProvider(id) { return id === "provider-a" ? { worker_id: "worker-a" } : null; },
    async incrementEpoch() { throw new Error("not expected in composition test"); },
    ...ledgerOverrides,
  };
  let callbacks;
  const registered = [];
  let running = false;
  const composition = createFederationComposition({
    ledger, providers: definitions, promotionProof, now: () => NOW,
    monitorFactory(options) {
      callbacks = options;
      return {
        registerProvider({ providerId }) { registered.push(providerId); },
        start() { running = true; return { started: true }; },
        stop() { running = false; return { stopped: true }; },
        async stopAndWait() { running = false; return { stopped: true }; },
        providerIds() { return [...registered]; },
        snapshot() { return { running, providerIds: [...registered] }; },
        ...monitorOverrides,
      };
    },
  });
  return { composition, ledger, registered, get callbacks() { return callbacks; }, get running() { return running; } };
}

test("composition registers only explicit providers and verifies D1 writer before monitor start", async () => {
  const f = fixture();
  assert.deepEqual(f.registered, ["provider-a"]);
  assert.equal(f.composition.federation.getWriter(), "provider-a");
  assert.equal(f.composition.promotionEnabled, false);
  const started = await f.composition.start();
  assert.equal(started.started, true);
  assert.equal(started.authority.writerProviderId, "provider-a");
  assert.equal(f.running, true);
  await f.composition.stop();
  assert.equal(f.running, false);
});

test("composition bridges monitor health and quota observations into federation state", async () => {
  const f = fixture();
  assert.equal((await f.composition.start()).started, true);
  f.callbacks.onAlert({
    type: "provider-circuit-transition", providerId: "provider-a",
    from: "OPEN", to: "CLOSED", at: NOW,
  });
  f.callbacks.onObservation({
    providerId: "provider-a", at: NOW,
    quota: { used: 10, limit: 100 },
  });
  const drained = await f.composition.bridge.drain();
  assert.equal(drained.pending, 0);
  const state = f.composition.federation.getProviderState("provider-a");
  assert.equal(state.health, true);
  assert.equal(state.circuit.state, "CLOSED");
  assert.equal(state.quota, "NORMAL");
  await f.composition.stop();
});

test("composition refuses a D1 writer that does not map to the explicit primary", async () => {
  const f = fixture({ ledgerOverrides: {
    async getEpoch() {
      return { epoch: 3, writer_worker_id: "different-worker", lease_expires_at: NOW + 60_000 };
    },
  } });
  const result = await f.composition.start();
  assert.equal(result.started, false);
  assert.equal(result.reason, "writer-identity-ambiguous-or-unmapped");
  assert.equal(f.running, false);
});

test("composition requires exactly one primary before constructing a monitor", () => {
  let factoryCalled = false;
  assert.throws(() => createFederationComposition({
    ledger: { getEpoch() {}, getWorkerForProvider() {}, incrementEpoch() {} },
    providers: [provider("a", "primary"), provider("b", "primary")],
    monitorFactory() { factoryCalled = true; },
  }), /exactly one initial primary/);
  assert.equal(factoryCalled, false);
});

test("composition rejects insecure non-loopback provider probes", () => {
  const p = provider();
  p.probeUrl = "http://provider-a.example.test/healthz";
  assert.throws(() => fixture({ definitions: [p] }), /HTTPS/);
});

test("composition requires measured node identity to match provider identity", () => {
  const p = provider();
  p.node.providerId = "other-provider";
  assert.throws(() => fixture({ definitions: [p] }), /node providerId must match/);
});

test("composition requires unique provider identities and explicit adapters", () => {
  const p = provider();
  const duplicate = provider();
  assert.throws(() => fixture({ definitions: [p, duplicate] }), /duplicate provider id/);
  const missingAdapter = provider();
  missingAdapter.adapter = null;
  assert.throws(() => fixture({ definitions: [missingAdapter] }), /explicit health adapter/);
});

test("composition refuses unverified provider records even when node measurements pass", () => {
  const p = provider();
  p.record.qualification = "UNVERIFIED";
  assert.throws(() => fixture({ definitions: [p] }), /not verified and cost-policy eligible/);
});

test("composition refuses a primary whose measured node cannot serve the daemon role", () => {
  const p = provider();
  p.node.sleepPolicy = "scale-to-zero";
  assert.throws(() => fixture({ definitions: [p] }), /does not meet measured compute and persistence requirements/);
});

test("composition refuses a primary without restore-tested persistence evidence", () => {
  const p = provider();
  p.node.persistenceVerified = false;
  assert.throws(() => fixture({ definitions: [p] }), /does not meet measured compute and persistence requirements/);
});
