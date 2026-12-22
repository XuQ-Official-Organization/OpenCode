// Free storage adapter (WS-03 storage). L2: injected doubles, no external
// calls, no credentials. Fail-closed: undeclared capabilities throw
// UnsupportedCapability; health failures map to healthy=false.

import test from "node:test";
import assert from "node:assert/strict";
import {
  createStorageAdapter, defaultStorageHealthProbe, STORAGE_OPERATIONS,
} from "../src/adapters/free-storage.mjs";
import { UnsupportedCapability } from "../src/adapters.mjs";

function rec(over = {}) {
  return { id: "p1", type: "storage", service: "svc", workloadClasses: ["backup"],
    qualification: "CONDITIONALLY QUALIFIED", freeClass: "C",
    account: "a", region: "r", hostId: "h", ...over };
}

test("free storage: create adapter with declared capabilities", () => {
  const impl = { health: async () => ({ healthy: true }) };
  const adapter = createStorageAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true, snapshot: true, restore: true },
    impl,
  });
  assert.equal(adapter.id, "a1");
  assert.equal(adapter.providerId, "p1");
  assert.deepEqual(adapter.capabilities, ["health", "snapshot", "restore"]);
});

test("free storage: health capability is mandatory", () => {
  assert.throws(() => createStorageAdapter({
    id: "a1", providerId: "p1", capabilities: { snapshot: true },
    impl: { snapshot: async () => ({}) },
  }), TypeError);
});

test("free storage: unknown operation rejected at construction", () => {
  assert.throws(() => createStorageAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true, "not-an-op": true },
    impl: { health: async () => ({}) },
  }), TypeError);
});

test("free storage: undeclared capability throws UnsupportedCapability at call time", async () => {
  const adapter = createStorageAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true },
    impl: { health: async () => ({ healthy: true }) },
  });
  await assert.rejects(() => adapter.snapshot(), UnsupportedCapability);
  await assert.rejects(() => adapter.restore(), UnsupportedCapability);
});

test("free storage: declared op without impl throws UnsupportedCapability", async () => {
  const adapter = createStorageAdapter({
    id: "a1", providerId: "p1",
    capabilities: { health: true, snapshot: true },
    impl: { health: async () => ({ healthy: true }) },
  });
  await assert.rejects(() => adapter.snapshot(), UnsupportedCapability);
});

test("free storage: defaultStorageHealthProbe normalizes healthy result", async () => {
  const impl = { health: async () => ({ healthy: true }) };
  const r = await defaultStorageHealthProbe(impl);
  assert.equal(r.healthy, true);
  assert.ok(Number.isFinite(r.latencyMs) && r.latencyMs >= 0);
});

test("free storage: defaultStorageHealthProbe maps failure to healthy=false", async () => {
  const impl = { health: async () => { throw new Error("unreachable") } };
  const r = await defaultStorageHealthProbe(impl);
  assert.equal(r.healthy, false);
  assert.equal(r.error, "network");
});

test("free storage: STORAGE_OPERATIONS includes expected ops", () => {
  assert.ok(STORAGE_OPERATIONS.includes("health"));
  assert.ok(STORAGE_OPERATIONS.includes("snapshot"));
  assert.ok(STORAGE_OPERATIONS.includes("restore"));
  assert.ok(STORAGE_OPERATIONS.includes("delete"));
});