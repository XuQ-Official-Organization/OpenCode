// Free compute adapter (WS-03 compute). L2: injected doubles, no external
// calls, no credentials. Fail-closed: undeclared capabilities throw
// UnsupportedCapability; health failures map to healthy=false.

import test from "node:test";
import assert from "node:assert/strict";
import {
  createComputeAdapter, defaultHealthProbe, defaultQuotaSample,
  COMPUTE_OPERATIONS,
} from "../src/adapters/free-compute.mjs";
import { UnsupportedCapability } from "../src/adapters.mjs";

const T = 1_700_000_000_000;

function rec(over = {}) {
  return { id: "p1", type: "compute", service: "svc", workloadClasses: ["worker"],
    qualification: "CONDITIONALLY QUALIFIED", freeClass: "B",
    account: "a", region: "r", hostId: "h", ...over };
}

test("free compute: create adapter with declared capabilities", () => {
  const impl = { health: async () => ({ healthy: true }) };
  const adapter = createComputeAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true, quota: true },
    impl,
  });
  assert.equal(adapter.id, "a1");
  assert.equal(adapter.providerId, "p1");
  assert.deepEqual(adapter.capabilities, ["health", "quota"]);
});

test("free compute: health capability is mandatory", () => {
  assert.throws(() => createComputeAdapter({
    id: "a1", providerId: "p1", capabilities: { quota: true },
    impl: { quota: async () => ({}) },
  }), TypeError);
});

test("free compute: unknown operation rejected at construction", () => {
  assert.throws(() => createComputeAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true, "not-an-op": true },
    impl: { health: async () => ({}) },
  }), TypeError);
});

test("free compute: undeclared capability throws UnsupportedCapability at call time", async () => {
  const adapter = createComputeAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true },
    impl: { health: async () => ({ healthy: true }) },
  });
  await assert.rejects(() => adapter.quota(), UnsupportedCapability);
  await assert.rejects(() => adapter.deploy(), UnsupportedCapability);
  await assert.rejects(() => adapter.shutdown(), UnsupportedCapability);
});

test("free compute: declared op without impl throws UnsupportedCapability", async () => {
  const adapter = createComputeAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true, deploy: true },
    impl: { health: async () => ({ healthy: true }) },
  });
  await assert.rejects(() => adapter.deploy(), UnsupportedCapability);
});

test("free compute: defaultHealthProbe normalizes healthy result", async () => {
  const impl = { health: async () => ({ healthy: true, circuitState: "CLOSED" }) };
  const r = await defaultHealthProbe(impl);
  assert.equal(r.healthy, true);
  assert.ok(Number.isFinite(r.latencyMs) && r.latencyMs >= 0);
  assert.equal(r.error, null);
});

test("free compute: defaultHealthProbe treats OPEN circuit as unhealthy", async () => {
  const impl = { health: async () => ({ healthy: true, circuitState: "OPEN" }) };
  const r = await defaultHealthProbe(impl);
  assert.equal(r.healthy, false);
});

test("free compute: defaultHealthProbe maps impl failure to healthy=false, never throws", async () => {
  const impl = { health: async () => { throw new Error("connection refused") } };
  const r = await defaultHealthProbe(impl);
  assert.equal(r.healthy, false);
  assert.ok(r.error);
});

test("free compute: defaultHealthProbe handles non-object health result", async () => {
  const impl = { health: async () => "not-an-object" };
  const r = await defaultHealthProbe(impl);
  assert.equal(r.healthy, false);
  assert.equal(r.error, "malformed-health");
});

test("free compute: defaultQuotaSample derives quota state", async () => {
  const impl = { quota: async () => ({ used: 70, limit: 100 }) };
  assert.equal(await defaultQuotaSample(impl), "WARNING");
});

test("free compute: defaultQuotaSample returns UNAVAILABLE on unmeasurable", async () => {
  const impl = { quota: async () => ({}) };
  assert.equal(await defaultQuotaSample(impl), "UNAVAILABLE");
});

test("free compute: defaultQuotaSample never throws on impl failure", async () => {
  const impl = { quota: async () => { throw new Error("gone") } };
  assert.equal(await defaultQuotaSample(impl), "UNAVAILABLE");
});

test("free compute: COMPUTE_OPERATIONS includes expected ops", () => {
  assert.ok(COMPUTE_OPERATIONS.includes("health"));
  assert.ok(COMPUTE_OPERATIONS.includes("deploy"));
  assert.ok(COMPUTE_OPERATIONS.includes("shutdown"));
  assert.ok(COMPUTE_OPERATIONS.includes("quota"));
});