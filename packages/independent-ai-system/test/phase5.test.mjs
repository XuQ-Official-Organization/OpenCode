import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { MockAdapter } from "../src/termux-adapter.mjs";
import { ROLES, getRole, roleVerifies, verifyingRoles, registerAgent, findAgentsForCapability, recordAgentOutcome } from "../src/workforce.mjs";
import { parseIntent, validateIntent } from "../src/intent.mjs";
import { reasoningPipeline } from "../src/reasoning.mjs";
import { buildPlan, topoBatches, compileCriteria } from "../src/planner.mjs";
import { Orchestrator } from "../src/orchestrator.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-p5-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  return { d, store, adapter: new MockAdapter(store) };
}

test("workforce: single source, chief verifies:false, only verification agent verifies", () => {
  assert.equal(Object.keys(ROLES).length, 21);
  assert.equal(roleVerifies("chief-intelligence-orchestrator"), false);
  assert.deepEqual(verifyingRoles(), ["independent-verification-agent"]);
  assert.equal(getRole("backend-engineer").capabilities.includes("coding"), true);
  assert.throws(() => getRole("wizard"), /unknown role/);
});

test("agent registration persists; capability lookup; reliability tracked", () => {
  const { d, store } = setup();
  registerAgent(store.db, { id: "ag-1", role: "backend-engineer" });
  registerAgent(store.db, { id: "ag-2", role: "data-analyst" });
  assert.deepEqual(findAgentsForCapability(store.db, "coding").map((a) => a.id), ["ag-1"]);
  recordAgentOutcome(store.db, "ag-1", true); recordAgentOutcome(store.db, "ag-1", false);
  const a = store.db.prepare("SELECT reliability_json FROM ioais_agents WHERE id='ag-1'").get();
  assert.equal(JSON.parse(a.reliability_json).score, 0.5);
  assert.throws(() => registerAgent(store.db, { id: "ag-x", role: "nope" }), /unknown role/);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("intent: clear request structured; vague request flagged, never silently invented", () => {
  const good = parseIntent("Implement login in src/auth.mjs. It must pass tests and must never log secrets.");
  assert.equal(good.structured, true);
  assert.deepEqual(good.files, ["src/auth.mjs"]);
  assert.ok(good.constraints.length >= 2);
  assert.equal(validateIntent(good).valid, true);
  const bad = parseIntent("thing soon better");
  const v = validateIntent(bad);
  assert.equal(v.valid, false);
  assert.ok(v.issues.length >= 2);
  assert.throws(() => validateIntent(bad, { strict: true }), (e) => e.code === "PLAN_INVALID");
});

test("reasoning: trivial stays single-agent; complex compares alternatives; ambiguity escalates", () => {
  const low = reasoningPipeline("Fix typo in README.md");
  assert.equal(low.alternatives.length, 1);
  assert.match(low.alternatives[0].approach, /direct/);
  const high = reasoningPipeline("Refactor the distributed cache and migrate data in a.mjs b.mjs c.mjs d.mjs, also update the API and then verify performance under concurrent load");
  assert.ok(high.alternatives.length >= 2);
  assert.ok(high.selectedId);
  assert.ok(high.subproblems.length >= 2);
  const vague = reasoningPipeline("thing stuff whenever");
  assert.equal(vague.uncertainty, "high");
  assert.equal(vague.escalate, true);
});

test("planner: criteria compiled from constraints; topo batches; cycle rejected", () => {
  const plan = buildPlan("Implement export in src/export.mjs. It must pass tests.");
  assert.ok(plan.criteria.some((c) => c.checkKind === "test"));
  assert.ok(plan.criteria.length >= 2);
  const batches = topoBatches([
    { id: "a", dependsOn: [] }, { id: "b", dependsOn: ["a"] }, { id: "c", dependsOn: ["a"] }, { id: "d", dependsOn: ["b", "c"] },
  ]);
  assert.deepEqual(batches, [["a"], ["b", "c"], ["d"]]);
  assert.throws(() => topoBatches([{ id: "a", dependsOn: ["b"] }, { id: "b", dependsOn: ["a"] }]), (e) => e.code === "PLAN_INVALID");
  const explicit = compileCriteria(parseIntent("x y z long enough objective here"), [{ text: "custom", checkKind: "metric" }]);
  assert.equal(explicit[0].text, "custom");
});

test("orchestrator: enqueues plan with wired deps; schedules only dep-free batch; picks capable agent; synthesis never verifies", async () => {
  const { d, store, adapter } = setup();
  registerAgent(store.db, { id: "ag-be", role: "backend-engineer" });
  registerAgent(store.db, { id: "ag-doc", role: "documentation-specialist" });
  const orch = new Orchestrator(adapter, store.db);
  const plan = buildPlan("Implement feature in src/f.mjs and then document it", {
    steps: [
      { id: "s1", title: "implement", dependsOn: [], capability: "coding", role: "backend-engineer" },
      { id: "s2", title: "document", dependsOn: ["s1"], capability: "documentation", role: "documentation-specialist" },
    ],
  });
  const { byStep, batches } = await orch.enqueuePlan(plan);
  assert.equal(batches.length, 2);
  const assigned = await orch.scheduleReady({});
  assert.equal(assigned.length, 1);
  assert.equal(assigned[0].taskId, byStep.s1);
  assert.equal(assigned[0].agentId, "ag-be");
  const synth = orch.synthesize(["tests pass"]);
  assert.equal(synth.verifies, false);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("orchestrator reassignment after failure picks an agent for RETRYING task", async () => {
  const { d, store, adapter } = setup();
  registerAgent(store.db, { id: "ag-be", role: "backend-engineer" });
  const orch = new Orchestrator(adapter, store.db);
  const { task } = await adapter.enqueue({
    idempotencyKey: "reassign-1", title: "T", role: "backend-engineer", capability: "coding",
    acceptanceCriteria: [{ id: "c1", text: "ok", required: true }], dataClass: "INTERNAL", verificationClass: "standard", maxAttempts: 3,
  });
  const lease = await adapter.claim(task.id, "ag-be", 60000, "claim-r1");
  await adapter.failTask(lease, "boom", true, "fail-r1");
  const t = await adapter.getTask(task.id);
  assert.equal(t.status, "RETRYING");
  const re = await orch.reassign(task.id);
  assert.equal(re.agentId, "ag-be");
  assert.ok(re.lease.fencingEpoch > lease.fencingEpoch);
  store.close(); rmSync(d, { recursive: true, force: true });
});
