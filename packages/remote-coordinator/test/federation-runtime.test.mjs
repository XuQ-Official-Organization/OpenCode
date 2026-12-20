import test from "node:test";
import assert from "node:assert/strict";
import { createFederationRuntime } from "../src/federation-runtime.mjs";

const T = 1_700_000_000_000;
function fixture(overrides = {}) {
  const defaultLedger = {
    async getEpoch() { return { epoch: 7, writer_worker_id: "worker-a", lease_expires_at: T + 60_000 }; },
    async getWorkerForProvider(id) { return { worker_id: id === "provider-a" ? "worker-a" : "worker-b" }; },
  };
  // Preserve class instances (e.g. D1Ledger) and their prototype methods.
  // Spread only plain partial overrides used by the focused unit fixtures.
  const ledger = overrides.ledger && typeof overrides.ledger.getEpoch === "function"
    && typeof overrides.ledger.getWorkerForProvider === "function"
    ? overrides.ledger
    : { ...defaultLedger, ...overrides.ledger };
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
    async stopAndWait() { running = false; return { stopped: true }; },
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

test("runtime refuses startup when the authoritative writer is not monitored", async () => {
  const f = fixture({ monitor: { providerIds() { return ["provider-b"]; } } });
  assert.equal((await f.runtime.start()).reason, "writer-provider-not-monitored");
  assert.equal(f.running, false);
  assert.equal(f.runtime.state, "STOPPED");
});

test("runtime drains bridge on stop and re-verifies authority on restart", async () => {
  const f = fixture(); assert.equal((await f.runtime.start()).started, true);
  const stopped = await f.runtime.stop();
  assert.equal(stopped.stopped, true); assert.equal(stopped.bridge.pending, 0);
  assert.equal(f.drained, 1); assert.equal(f.running, false);
  assert.equal((await f.runtime.start()).started, true);
});

test("runtime contains monitor startup failures and drains partial-start work", async () => {
  const order = [];
  const f = fixture({
    monitor: {
      start() { throw new Error("secret"); },
      stopAndWait() { order.push("monitor-quiescent"); return { stopped: true }; },
    },
    bridge: { async drain() { order.push("bridge-drained"); return { pending: 0, errors: [] }; } },
  });
  assert.equal((await f.runtime.start()).reason, "monitor-start-failed");
  assert.equal(f.runtime.state, "STOPPED");
  assert.deepEqual(order, ["monitor-quiescent", "bridge-drained"]);
});

test("runtime resets lifecycle when an injected authority accessor unexpectedly throws", async () => {
  const f = fixture({ federation: { providerIds() { throw new Error("internal"); } } });
  const result = await f.runtime.start();
  assert.equal(result.started, false);
  assert.equal(result.reason, "runtime-authority-verification-failed");
  assert.equal(f.runtime.state, "STOPPED");
  assert.equal(f.running, false);
});


// Exercise the runtime boundary against the real D1Ledger implementation.
// The transport below is a local SQLite-backed D1 contract double (L2 only).
import { DatabaseSync } from "node:sqlite";
import { D1Ledger } from "../src/adapters/d1-ledger.mjs";

function localD1() {
  const db = new DatabaseSync(":memory:");
  const run = (sql, params = []) => {
    const statement = db.prepare(sql);
    // Use SQLite's prepared-statement metadata rather than SQL text matching:
    // CTEs and leading comments/whitespace must not misclassify reads as writes.
    if (statement.columns().length > 0) {
      return { results: statement.all(...params), meta: { changes: 0 } };
    }
    const result = statement.run(...params);
    return { results: [], meta: { changes: Number(result.changes) } };
  };
  return {
    async query(sql, params = []) { return run(sql, params); },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map((s) => run(s.sql, s.params ?? []));
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close() { db.close(); },
  };
}

test("runtime verifies real D1Ledger writer mapping and fails closed after worker revocation", async () => {
  const d1 = localD1();
  const ledger = new D1Ledger(d1);
  await ledger.init();
  await ledger.enrollWorker({ workerId: "worker-a", providerId: "provider-a", kind: "primary", arch: "arm64", now: T });
  await ledger.enrollWorker({ workerId: "worker-b", providerId: "provider-b", kind: "standby", arch: "x64", now: T });
  await d1.query(
    "UPDATE writer_epoch SET epoch=?, writer_worker_id=?, lease_expires_at=?, updated_at=? WHERE id=1",
    [7, "worker-a", T + 60_000, T],
  );
  const f = fixture({ ledger });
  assert.equal((await f.runtime.start()).started, true);
  await f.runtime.stop();
  const revocation = await ledger.revokeWorker("worker-a", T + 1);
  assert.equal(revocation.ok, true, "D1 transport must persist the worker revocation");
  assert.equal(await ledger.getWorkerForProvider("provider-a"), null,
    "revoked worker must no longer resolve as an active provider identity");
  const refused = await f.runtime.start();
  assert.equal(refused.started, false);
  assert.equal(refused.reason, "writer-authority-missing-or-expired",
    "D1Ledger's atomic authority read must reject a revoked writer before provider resolution");
  assert.equal(f.running, false);
  d1.close();
});


test("runtime refuses an authority epoch that changes during asynchronous provider resolution", async () => {
  let reads = 0;
  const f = fixture({ ledger: {
    async getEpoch() {
      reads += 1;
      return reads === 1
        ? { epoch: 7, writer_worker_id: "worker-a", lease_expires_at: T + 60_000 }
        : { epoch: 8, writer_worker_id: "worker-b", lease_expires_at: T + 60_000 };
    },
  } });
  const result = await f.runtime.start();
  assert.equal(reads, 2);
  assert.equal(result.started, false);
  assert.equal(result.reason, "writer-authority-changed-during-verification");
  assert.equal(f.running, false);
  assert.equal(f.runtime.state, "STOPPED");
});


test("runtime waits for monitor quiescence before draining federation bridge", async () => {
  const order = [];
  const f = fixture({
    monitor: {
      async stopAndWait() { order.push("monitor-quiescent"); return { stopped: true }; },
    },
    bridge: {
      async drain() { order.push("bridge-drained"); return { pending: 0, errors: [] }; },
    },
  });
  assert.equal((await f.runtime.start()).started, true);
  const result = await f.runtime.stop();
  assert.equal(result.stopped, true);
  assert.deepEqual(order, ["monitor-quiescent", "bridge-drained"]);
});


test("runtime refuses monitors that cannot prove quiescent shutdown", async () => {
  const f = fixture({ monitor: { stopAndWait: undefined } });
  const result = await f.runtime.start();
  assert.equal(result.started, false);
  assert.equal(result.reason, "monitor-quiescence-unsupported");
  assert.equal(f.runtime.state, "STOPPED");
  assert.equal(f.running, false);
});

test("runtime remains STOPPING when monitor quiescence cannot be confirmed", async () => {
  const f = fixture({ monitor: { async stopAndWait() { throw new Error("probe-still-active"); } } });
  assert.equal((await f.runtime.start()).started, true);
  const result = await f.runtime.stop();
  assert.equal(result.stopped, false);
  assert.equal(result.reason, "monitor-quiescence-failed");
  assert.equal(f.runtime.state, "STOPPING");
  assert.equal(f.drained, 0, "bridge must not drain while observations may still arrive");
});

test("runtime remains STOPPING when bridge drain is incomplete", async () => {
  const f = fixture({ bridge: { async drain() { return { pending: 1, errors: [] }; } } });
  assert.equal((await f.runtime.start()).started, true);
  const result = await f.runtime.stop();
  assert.equal(result.stopped, false);
  assert.equal(result.reason, "bridge-drain-incomplete");
  assert.equal(f.runtime.state, "STOPPING");
});


test("runtime can retry stop after monitor quiescence becomes available", async () => {
  let attempts = 0;
  const f = fixture({ monitor: {
    async stopAndWait() {
      attempts += 1;
      if (attempts === 1) throw new Error("transient");
      return { stopped: true };
    },
  } });
  assert.equal((await f.runtime.start()).started, true);
  assert.equal((await f.runtime.stop()).reason, "monitor-quiescence-failed");
  assert.equal(f.runtime.state, "STOPPING");
  assert.equal((await f.runtime.stop()).stopped, true);
  assert.equal(f.runtime.state, "STOPPED");
});


test("runtime refuses STOPPED after partial startup when bridge still has pending work", async () => {
  const f = fixture({
    monitor: { start() { throw new Error("start-after-scheduling"); } },
    bridge: { async drain() { return { pending: 1, errors: [] }; } },
  });
  const result = await f.runtime.start();
  assert.equal(result.started, false);
  assert.equal(result.reason, "bridge-drain-incomplete");
  assert.equal(f.runtime.state, "STOPPING");
});
