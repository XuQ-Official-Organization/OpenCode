import test from "node:test";
import assert from "node:assert/strict";
import { createFederationRuntime } from "../src/federation-runtime.mjs";

const T = 1_700_000_000_000;
function fixture(overrides = {}) {
  const ledger = {
    async getEpoch() { return { epoch: 7, writer_worker_id: "worker-a", lease_expires_at: T + 60_000 }; },
    async getWorkerForProvider(id) { return { worker_id: id === "provider-a" ? "worker-a" : "worker-b" }; },
    ...overrides.ledger,
  };
  const federation = {
    getWriter() { return "provider-a"; },
    providerIds() { return ["provider-a", "provider-b"]; },
    async snapshot() { return { writerProviderId: "provider-a", fencingEpoch: 7 }; },
    ...overrides.federation,
  };
  let running = false;
  const monitor = {
    start() { running = true; return { started: true }; },
    stop() { running = false; return { stopped: true }; },
    providerIds() { return ["provider-a", "provider-b"]; },
    snapshot() { return { running }; },
    ...overrides.monitor,
  };
  let drained = 0;
  const bridge = { async drain() { drained += 1; return { pending: 0, errors: [] }; }, ...overrides.bridge };
  return { runtime: createFederationRuntime({ ledger, federation, monitor, bridge, now: () => T }),
    get running() { return running; }, get drained() { return drained; } };
}

test("runtime verifies exact durable writer identity before starting monitor", async () => {
  const f = fixture(); const result = await f.runtime.start();
  assert.equal(result.started, true); assert.equal(result.authority.epoch, 7);
  assert.equal(result.authority.writerProviderId, "provider-a"); assert.equal(f.running, true);
  assert.equal(f.runtime.state, "RUNNING");
});

test("runtime refuses missing, expired, and unavailable authority", async (t) => {
  const cases = [
    ["missing", { async getEpoch() { return null; } }],
    ["expired", { async getEpoch() { return { epoch: 7, writer_worker_id: "worker-a", lease_expires_at: T }; } }],
    ["unavailable", { async getEpoch() { throw new Error("secret-bearing"); } }],
  ];
  for (const [name, ledger] of cases) await t.test(name, async () => {
    const f = fixture({ ledger }); const result = await f.runtime.start();
    assert.equal(result.started, false); assert.equal(f.running, false); assert.equal(f.runtime.state, "STOPPED");
  });
});

test("runtime refuses ambiguous worker identity and federation writer disagreement", async (t) => {
  await t.test("ambiguous", async () => {
    const f = fixture({ ledger: { async getWorkerForProvider() { return { worker_id: "worker-a" }; } } });
    assert.equal((await f.runtime.start()).reason, "writer-identity-ambiguous-or-unmapped"); assert.equal(f.running, false);
  });
  await t.test("writer mismatch", async () => {
    const f = fixture({ federation: { getWriter() { return "provider-b"; } } });
    assert.equal((await f.runtime.start()).reason, "federation-writer-does-not-match-ledger"); assert.equal(f.running, false);
  });
});

test("runtime refuses monitor entries absent from federation registry", async () => {
  const f = fixture({ monitor: { providerIds() { return ["unregistered"]; } } });
  assert.equal((await f.runtime.start()).reason, "monitor-provider-not-enrolled-in-federation");
  assert.equal(f.running, false);
});

test("runtime drains bridge on stop and re-verifies authority on restart", async () => {
  const f = fixture(); assert.equal((await f.runtime.start()).started, true);
  const stopped = await f.runtime.stop();
  assert.equal(stopped.stopped, true); assert.equal(stopped.bridge.pending, 0);
  assert.equal(f.drained, 1); assert.equal(f.running, false);
  assert.equal((await f.runtime.start()).started, true);
});

test("runtime contains monitor startup failures", async () => {
  const f = fixture({ monitor: { start() { throw new Error("secret"); }, stop() { return { stopped: true }; } } });
  assert.equal((await f.runtime.start()).reason, "monitor-start-failed");
  assert.equal(f.runtime.state, "STOPPED");
});
