// Provider registry tests (WS-02): record validation, independence rule,
// and eligible provider filtering. Pure logic — no I/O, no external calls.
import test from "node:test";
import assert from "node:assert/strict";
import { validateProviderRecord, areIndependent, eligibleProviders, FREE_CLASSES, STRICT_FORBIDDEN_CLASSES, QUALIFICATIONS } from "../src/registry.mjs";

function baseRecord(over = {}) {
  return {
    id: "p1",
    type: "compute",
    service: "svc-1",
    workloadClasses: ["worker", "server"],
    qualification: "CONDITIONALLY QUALIFIED",
    freeClass: "B",
    account: "acc-1",
    region: "reg-1",
    hostId: "host-1",
    networkPath: "net-1",
    storageSystem: "store-1",
    controlPlane: "cp-1",
    upstreamDependencies: [],
    ...over,
  };
}

// ---------- validateProviderRecord ----------

test("registry: validateProviderRecord accepts a complete valid record", () => {
  const r = validateProviderRecord(baseRecord());
  assert.equal(r.id, "p1");
  assert.equal(r.qualification, "CONDITIONALLY QUALIFIED");
});

test("registry: validateProviderRecord rejects null/non-object", () => {
  assert.throws(() => validateProviderRecord(null), TypeError);
  assert.throws(() => validateProviderRecord(undefined), TypeError);
  assert.throws(() => validateProviderRecord("string"), TypeError);
  assert.throws(() => validateProviderRecord(42), TypeError);
  assert.throws(() => validateProviderRecord([1, 2]), TypeError);
});

test("registry: validateProviderRecord rejects missing required scalar fields", () => {
  const fields = ["id", "type", "service", "qualification", "freeClass", "account", "region", "hostId"];
  for (const field of fields) {
    const rec = { ...baseRecord(), [field]: "" };
    assert.throws(() => validateProviderRecord(rec), TypeError);
    const rec2 = { ...baseRecord(), [field]: null };
    assert.throws(() => validateProviderRecord(rec2), TypeError);
    const rec3 = { ...baseRecord(), [field]: undefined };
    assert.throws(() => validateProviderRecord(rec3), TypeError);
    const rec4 = { ...baseRecord(), [field]: "   " };
    assert.throws(() => validateProviderRecord(rec4), TypeError);
  }
});

test("registry: validateProviderRecord rejects unknown qualification", () => {
  assert.throws(() => validateProviderRecord(baseRecord({ qualification: "UNKNOWN" })), TypeError);
  assert.throws(() => validateProviderRecord(baseRecord({ qualification: "" })), TypeError);
});

test("registry: validateProviderRecord rejects unknown freeClass", () => {
  assert.throws(() => validateProviderRecord(baseRecord({ freeClass: "Z" })), TypeError);
  assert.throws(() => validateProviderRecord(baseRecord({ freeClass: "" })), TypeError);
});

test("registry: validateProviderRecord rejects empty/invalid workloadClasses", () => {
  assert.throws(() => validateProviderRecord(baseRecord({ workloadClasses: [] })), TypeError);
  assert.throws(() => validateProviderRecord(baseRecord({ workloadClasses: "worker" })), TypeError);
  assert.throws(() => validateProviderRecord(baseRecord({ workloadClasses: ["", "server"] })), TypeError);
  assert.throws(() => validateProviderRecord(baseRecord({ workloadClasses: [42] })), TypeError);
});

test("registry: FREE_CLASSES and STRICT_FORBIDDEN_CLASSES constants", () => {
  assert.ok(FREE_CLASSES.has("A"));
  assert.ok(FREE_CLASSES.has("B"));
  assert.ok(FREE_CLASSES.has("C"));
  assert.ok(FREE_CLASSES.has("D"));
  assert.ok(FREE_CLASSES.has("E"));
  assert.ok(FREE_CLASSES.has("F"));
  assert.ok(FREE_CLASSES.has("G"));
  assert.ok(FREE_CLASSES.has("H"));
  assert.ok(FREE_CLASSES.has("I"));
  assert.ok(STRICT_FORBIDDEN_CLASSES.has("E"));
  assert.ok(STRICT_FORBIDDEN_CLASSES.has("G"));
  assert.ok(STRICT_FORBIDDEN_CLASSES.has("H"));
  assert.ok(STRICT_FORBIDDEN_CLASSES.has("I"));
  assert.ok(!STRICT_FORBIDDEN_CLASSES.has("A"));
  assert.ok(!STRICT_FORBIDDEN_CLASSES.has("B"));
});

test("registry: QUALIFICATIONS set contains expected values", () => {
  assert.ok(QUALIFICATIONS.has("VERIFIED"));
  assert.ok(QUALIFICATIONS.has("CONDITIONALLY QUALIFIED"));
  assert.ok(QUALIFICATIONS.has("UNVERIFIED"));
  assert.ok(QUALIFICATIONS.has("UNSUITABLE"));
  assert.ok(QUALIFICATIONS.has("BLOCKED"));
});

// ---------- areIndependent ----------

test("registry: areIndependent returns true for fully independent providers", () => {
  const a = baseRecord({ id: "a", account: "acc-a", region: "reg-a", hostId: "host-a", networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: [] });
  const b = baseRecord({ id: "b", account: "acc-b", region: "reg-b", hostId: "host-b", networkPath: "net-b", storageSystem: "store-b", controlPlane: "cp-b", upstreamDependencies: [] });
  assert.equal(areIndependent(a, b), true);
});

test("registry: areIndependent returns false when any domain matches", () => {
  const common = { account: "acc-a", region: "reg-a", hostId: "host-a", networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: [] };
  const a = baseRecord({ id: "a", ...common });
  for (const field of ["account", "region", "hostId", "networkPath", "storageSystem", "controlPlane"]) {
    const b = baseRecord({ id: "b", ...common, [field]: "different-" + field });
    // Make only this field match, all others differ
    const bMatch = baseRecord({ id: "b", ...common });
    bMatch[field] = common[field]; // force match on this field
    assert.equal(areIndependent(a, bMatch), false, `should not be independent when ${field} matches`);
  }
});

test("registry: areIndependent returns false when upstreamDependencies overlap", () => {
  const a = baseRecord({ id: "a", upstreamDependencies: ["dep-1", "dep-2"] });
  const b = baseRecord({ id: "b", upstreamDependencies: ["dep-2", "dep-3"] });
  assert.equal(areIndependent(a, b), false);
});

test("registry: areIndependent returns true with empty upstreamDependencies on both", () => {
  const a = baseRecord({ id: "a", account: "acc-a", region: "reg-a", hostId: "host-a", networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: [] });
  const b = baseRecord({ id: "b", account: "acc-b", region: "reg-b", hostId: "host-b", networkPath: "net-b", storageSystem: "store-b", controlPlane: "cp-b", upstreamDependencies: [] });
  assert.equal(areIndependent(a, b), true);
});

test("registry: areIndependent returns false for missing/malformed evidence", () => {
  const a = baseRecord({ id: "a", account: "", region: "reg-a", hostId: "host-a", networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: [] });
  const b = baseRecord({ id: "b", account: "acc-b", region: "reg-b", hostId: "host-b", networkPath: "net-b", storageSystem: "store-b", controlPlane: "cp-b", upstreamDependencies: [] });
  assert.equal(areIndependent(a, b), false); // empty account on a

  assert.equal(areIndependent(null, b), false);
  assert.equal(areIndependent(a, null), false);
  assert.equal(areIndependent(a, a), false); // same id
});

test("registry: areIndependent returns false when upstreamDependencies is not an array", () => {
  const a = baseRecord({ id: "a", upstreamDependencies: "not-array" });
  const b = baseRecord({ id: "b", upstreamDependencies: [] });
  assert.equal(areIndependent(a, b), false);
});

// ---------- eligibleProviders ----------

test("registry: eligibleProviders filters by workload class and qualification", () => {
  const providers = [
    baseRecord({ id: "p1", workloadClasses: ["server"], qualification: "VERIFIED", freeClass: "B" }),
    baseRecord({ id: "p2", workloadClasses: ["worker"], qualification: "CONDITIONALLY QUALIFIED", freeClass: "B" }),
    baseRecord({ id: "p3", workloadClasses: ["server"], qualification: "BLOCKED", freeClass: "B" }),
    baseRecord({ id: "p4", workloadClasses: ["server"], qualification: "VERIFIED", freeClass: "E" }), // forbidden class
  ];
  const eligible = eligibleProviders(providers, "server");
  assert.deepEqual(eligible.map((p) => p.id), ["p1"]); // only p1: server + verified/not-blocked + not forbidden class
});

test("registry: eligibleProviders returns [] for non-array providers or empty class", () => {
  assert.deepEqual(eligibleProviders(null, "server"), []);
  assert.deepEqual(eligibleProviders([], "server"), []);
  assert.deepEqual(eligibleProviders([baseRecord()], ""), []);
  assert.deepEqual(eligibleProviders([baseRecord()], "   "), []);
  assert.deepEqual(eligibleProviders("not-array", "server"), []);
});

test("registry: eligibleProviders skips malformed records without throwing", () => {
  const providers = [
    baseRecord({ id: "p1", workloadClasses: ["server"], qualification: "VERIFIED", freeClass: "B" }),
    { id: "bad" }, // missing required fields
    baseRecord({ id: "p2", workloadClasses: ["server"], qualification: "VERIFIED", freeClass: "B" }),
  ];
  const eligible = eligibleProviders(providers, "server");
  assert.deepEqual(eligible.map((p) => p.id), ["p1", "p2"]);
});

test("registry: eligibleProviders excludes forbidden free classes E/G/H/I", () => {
  for (const forbidden of ["E", "G", "H", "I"]) {
    const providers = [baseRecord({ id: "pf", workloadClasses: ["server"], qualification: "VERIFIED", freeClass: forbidden })];
    assert.deepEqual(eligibleProviders(providers, "server").length, 0, `class ${forbidden} should be excluded`);
  }
});
