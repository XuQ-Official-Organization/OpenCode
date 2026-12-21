// Task C/K — Compute node qualification and drain regression tests.
// Evidence-based qualification, Android exclusion, strict-$0 policy,
// role eligibility, and safe drain planning.
import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateNodeQualification,
  canServeRole,
  planNodeDrain,
  NODE_ROLES,
} from "../src/compute.mjs";

const goodNode = {
  id: "node-1",
  providerId: "prov-1",
  account: "acct-1",
  region: "us-east-1",
  hostId: "host-1",
  arch: "arm64",
  binaryKind: "linux",
  diskGb: 100,
  persistentDisk: true,
  daemonAllowed: true,
  sleepPolicy: "none",
  freeClass: "A",
  cpuFlags: ["sse4_2", "popcnt", "avx", "avx2"],
};

// ---------- evaluateNodeQualification ----------

test("compute: fully qualified node passes", () => {
  const r = evaluateNodeQualification(goodNode);
  assert.equal(r.qualified, true);
  assert.deepEqual(r.failures, []);
});

test("compute: missing node record", () => {
  const r = evaluateNodeQualification(null);
  assert.equal(r.qualified, false);
  assert.ok(r.failures.includes("node record missing"));
});

test("compute: unsupported arch rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, arch: "riscv64" });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("arch not supported")));
});

test("compute: android binary rejected (only linux qualifies)", () => {
  const r = evaluateNodeQualification({ ...goodNode, binaryKind: "android" });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("binary kind must be linux")));
});

test("compute: x64 missing CPU flags rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, arch: "x64", cpuFlags: ["sse4_2"] });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("missing required x64 CPU flag")));
});

test("compute: x64 CPU flags unreported rejected", () => {
  const { cpuFlags, ...nodeNoFlags } = { ...goodNode, arch: "x64" };
  const r = evaluateNodeQualification(nodeNoFlags);
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("CPU flags unreported")));
});

test("compute: arm64 without CPU flags is OK", () => {
  const r = evaluateNodeQualification({ ...goodNode, arch: "arm64" });
  assert.equal(r.qualified, true);
});

test("compute: no persistent disk rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, persistentDisk: false });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("no persistent disk")));
});

test("compute: insufficient disk rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, diskGb: 10 });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("< required")));
});

test("compute: NaN disk rejected (fail-closed comparison trap)", () => {
  const r = evaluateNodeQualification({ ...goodNode, diskGb: NaN });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("disk")));
});

test("compute: daemon not allowed rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, daemonAllowed: false });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("daemons")));
});

test("compute: sleep policy not none rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, sleepPolicy: "idle-suspend" });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("sleeps/suspends")));
});

test("compute: missing account/region/hostId rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, account: "", region: "us-east-1", hostId: "host-1" });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("account/region/hostId")));
});

test("compute: unknown freeClass rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, freeClass: "unknown-class" });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("unknown freeClass")));
});

test("compute: strict forbidden freeClass rejected", () => {
  const r = evaluateNodeQualification({ ...goodNode, freeClass: "E" });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("strict-\$0 policy forbids")));
});

test("compute: CRITICAL quota not assignable", () => {
  const r = evaluateNodeQualification({ ...goodNode, quotaState: "CRITICAL" });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("not assignable")));
});

test("compute: EXHAUSTED quota not assignable", () => {
  const r = evaluateNodeQualification({ ...goodNode, quotaState: "EXHAUSTED" });
  assert.equal(r.qualified, false);
});

test("compute: WARNING quota is assignable", () => {
  const r = evaluateNodeQualification({ ...goodNode, quotaState: "WARNING" });
  assert.equal(r.qualified, true);
});

test("compute: custom requirements override defaults", () => {
  const r = evaluateNodeQualification(goodNode, { minDiskGb: 5 });
  assert.equal(r.qualified, true);
});

test("compute: invalid minDiskGb requirement fails", () => {
  const r = evaluateNodeQualification(goodNode, { minDiskGb: -1 });
  assert.equal(r.qualified, false);
  assert.ok(r.failures.some((f) => f.includes("invalid disk requirement")));
});

// ---------- canServeRole ----------

test("compute: canServeRole validates role", () => {
  assert.throws(() => canServeRole(goodNode, "invalid-role"), TypeError);
});

test("compute: qualified node can serve worker/recovery", () => {
  const r = canServeRole(goodNode, "worker");
  assert.equal(r.ok, true);
  const r2 = canServeRole(goodNode, "recovery");
  assert.equal(r2.ok, true);
});

test("compute: writer roles require persistenceVerified=true", () => {
  const r = canServeRole(goodNode, "primary");
  assert.equal(r.ok, false);
  assert.ok(r.reason.includes("persistenceVerified=true"));

  const r2 = canServeRole({ ...goodNode, persistenceVerified: true }, "primary");
  assert.equal(r2.ok, true);

  const r3 = canServeRole({ ...goodNode, persistenceVerified: true }, "standby");
  assert.equal(r3.ok, true);
});

test("compute: unqualified node cannot serve any role", () => {
  const r = canServeRole({ ...goodNode, binaryKind: "android" }, "worker");
  assert.equal(r.ok, false);
  assert.ok(r.qualification.failures.length > 0);
});

// ---------- NODE_ROLES ----------

test("compute: NODE_ROLES contains all roles", () => {
  assert.ok(NODE_ROLES.has("primary"));
  assert.ok(NODE_ROLES.has("standby"));
  assert.ok(NODE_ROLES.has("worker"));
  assert.ok(NODE_ROLES.has("recovery"));
  assert.equal(NODE_ROLES.size, 4);
});

// ---------- planNodeDrain ----------

test("compute: planNodeDrain pauses server tasks", () => {
  const r = planNodeDrain([{ taskId: "t1", kind: "server", state: "RUNNING" }]);
  assert.equal(r.actions.length, 1);
  assert.equal(r.actions[0].taskId, "t1");
  assert.equal(r.actions[0].action, "PAUSE_AND_ALERT");
  assert.ok(r.actions[0].reason.includes("fencing protocol"));
});

test("compute: planNodeDrain reassigns checkpointed tasks", () => {
  const r = planNodeDrain([{ taskId: "t2", kind: "worker", state: "RUNNING", checkpointRef: "cp-1" }]);
  assert.equal(r.actions[0].action, "REASSIGN_AFTER_CHECKPOINT");
});

test("compute: planNodeDrain pauses uncheckpointed tasks", () => {
  const r = planNodeDrain([{ taskId: "t3", kind: "worker", state: "RUNNING" }]);
  assert.equal(r.actions[0].action, "PAUSE");
  assert.ok(r.actions[0].reason.includes("no checkpoint available"));
});

test("compute: planNodeDrain handles mixed tasks", () => {
  const r = planNodeDrain([
    { taskId: "t1", kind: "server", state: "RUNNING" },
    { taskId: "t2", kind: "worker", state: "RUNNING", checkpointRef: "cp-1" },
    { taskId: "t3", kind: "worker", state: "RUNNING" },
  ]);
  assert.equal(r.actions.length, 3);
  assert.equal(r.actions[0].action, "PAUSE_AND_ALERT");
  assert.equal(r.actions[1].action, "REASSIGN_AFTER_CHECKPOINT");
  assert.equal(r.actions[2].action, "PAUSE");
});

test("compute: planNodeDrain empty task list", () => {
  const r = planNodeDrain([]);
  assert.deepEqual(r.actions, []);
});
