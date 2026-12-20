// v1.2 patch pipeline: six-gate verification for code-change tasks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { enqueueTask, claimNextTask } from "../src/v1-runtime.mjs";
import { getTask } from "../src/v1-sessions.mjs";
import { runPatchPipeline, buildContextPack, enforcePatchScope, guardSecurityCheck, PIPELINE_GATES } from "../src/v1-patch-pipeline.mjs";
import { listGaps } from "../src/v1-self-improvement.mjs";
import { listOwnerQueue } from "../src/v1-owner-queue.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

function setupTask() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  enqueueTask(db, { id: "task-pipe", title: "patch task", capability: "coding", dataClass: "D1_INTERNAL", now: NOW });
  const claim = claimNextTask(db, { workerId: "wrk-pipe", principalId: "principal-worker", capabilities: ["*"], now: NOW + 1 });
  assert.equal(claim.claimed, true);
  return { db, claim };
}

const passRunner = () => ({ passed: true, output: "ok" });
const cleanPatch = { files: [{ path: "src/feature.mjs", diff: "--- a\n+++ b\n+export const x = 1;", content: "export const x = 1;" }] };
const allowed = ["src/"];

test("pipeline: gate taxonomy matches the six-gate contract", () => {
  assert.deepEqual(PIPELINE_GATES, ["ast_pack", "patch_scope", "typecheck", "tests", "guard_security", "verifier"]);
});

test("pipeline: happy path reaches COMPLETED with evidence + verification", () => {
  const { db, claim } = setupTask();
  const result = runPatchPipeline(db, {
    taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: cleanPatch, allowedPaths: allowed, runners: { typecheck: passRunner, tests: passRunner, verifier: passRunner },
    verifierPrincipal: "principal-verifier", now: NOW + 2,
  });
  assert.equal(result.status, "completed");
  assert.equal(result.evidence_id?.startsWith("evd-"), true, "evidence ledger entry created");
  assert.ok(result.verification_id, "independent verification recorded");
  assert.equal(getTask(db, { taskId: "task-pipe" }).status, "completed");
  const gates = result.gates.map((g) => g.gate);
  for (const g of PIPELINE_GATES) assert.ok(gates.includes(g), `gate ${g} executed`);
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("pipeline: gate 2 scope violations fail closed without retry", () => {
  const { db, claim } = setupTask();
  const badPatch = { files: [{ path: "src/ok.mjs", diff: "d" }, { path: "etc/passwd", diff: "evil" }] };
  const result = runPatchPipeline(db, {
    taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: badPatch, allowedPaths: allowed, runners: { typecheck: passRunner, tests: passRunner, verifier: passRunner },
    verifierPrincipal: "principal-verifier", now: NOW + 2,
  });
  assert.equal(result.status, "failed_scope");
  assert.equal(result.failed_gate, "patch_scope");
  assert.equal(result.violations.length, 1);
  assert.equal(result.violations[0].path, "etc/passwd");
  assert.equal(getTask(db, { taskId: "task-pipe" }).status, "running", "task untouched on scope violation");
});

test("pipeline: scope matcher honors exact paths and directory prefixes", () => {
  const ok = enforcePatchScope({ patch: { files: [{ path: "src/a.mjs" }, { path: "src/deep/b.mjs" }, { path: "README.md" }] }, allowedPaths: ["src/", "README.md"] });
  assert.equal(ok.scoped, true);
  const bad = enforcePatchScope({ patch: { files: [{ path: "srcx/c.mjs" }] }, allowedPaths: ["src/"] });
  assert.equal(bad.scoped, false, "srcx must not match src/ prefix");
  assert.throws(() => enforcePatchScope({ patch: { files: [] }, allowedPaths: [] }), { code: "VALIDATION_ERROR" });
});

test("pipeline: retryable gates re-run with structured error packets (bounded)", () => {
  const { db, claim } = setupTask();
  let attempts = 0;
  const flakyRunner = () => { attempts += 1; return attempts < 3 ? { passed: false, code: "TYPE_ERROR", message: "tsc: missing type" } : { passed: true }; };
  const result = runPatchPipeline(db, {
    taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: cleanPatch, allowedPaths: allowed, runners: { typecheck: flakyRunner, tests: passRunner, verifier: passRunner },
    verifierPrincipal: "principal-verifier", maxRetries: 2, now: NOW + 2,
  });
  assert.equal(result.status, "completed");
  assert.equal(attempts, 3, "failed twice, passed on third attempt (within cap)");
  const typeGate = result.gates.find((g) => g.gate === "typecheck");
  assert.equal(typeGate.passed, true);
  assert.equal(typeGate.attempts, 3);
});

test("pipeline: cap hit → dead letter + high-urgency owner queue item", () => {
  const { db, claim } = setupTask();
  const failRunner = () => ({ passed: false, code: "TEST_FAILURE", message: "invariant violated" });
  const result = runPatchPipeline(db, {
    taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: cleanPatch, allowedPaths: allowed, runners: { typecheck: passRunner, tests: failRunner, verifier: passRunner },
    verifierPrincipal: "principal-verifier", maxRetries: 1, now: NOW + 2,
  });
  assert.equal(result.status, "dead_lettered");
  assert.equal(result.failed_gate, "tests");
  assert.ok(result.dead_letter, "dead letter recorded");
  const dl = db.prepare("SELECT * FROM ioais_v1_dead_letters WHERE task_id='task-pipe'").all();
  assert.equal(dl.length, 1);
  assert.ok(dl[0].error_class.startsWith("PIPELINE_TESTS_CAP"));
  const queue = listOwnerQueue(db, { status: "pending" });
  assert.ok(queue.some((q) => q.title.includes("dead-lettered") && q.urgency === "high"));
  // Anti-pattern memory recorded the dead end (§27)
  const anti = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_anti_patterns WHERE kind='dead_end_plan'").get();
  assert.equal(Number(anti.c), 1);
  assert.equal(getTask(db, { taskId: "task-pipe" }).status, "running", "task not force-completed");
});

test("pipeline: missing runner blocks fail-closed (never silently passed)", () => {
  const { db, claim } = setupTask();
  const result = runPatchPipeline(db, {
    taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: cleanPatch, allowedPaths: allowed, runners: { tests: passRunner }, // no typecheck, no verifier
    verifierPrincipal: "principal-verifier", now: NOW + 2,
  });
  assert.equal(result.status, "blocked_no_runner");
  assert.equal(result.failed_gate, "typecheck");
  const gate = result.gates.find((g) => g.gate === "typecheck");
  assert.equal(gate.blocked, true);
  assert.equal(gate.packet.code, "BLOCKED_GATE_NO_RUNNER");
});

test("pipeline: gate 5 rejects secrets in patch (critical escalation, no retry)", () => {
  const { db, claim } = setupTask();
  const secretPatch = { files: [{ path: "src/leak.mjs", diff: "+const k = 'sk-live-000000abcdef12345678';" }] };
  const result = runPatchPipeline(db, {
    taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: secretPatch, allowedPaths: allowed, runners: { typecheck: passRunner, tests: passRunner, verifier: passRunner },
    verifierPrincipal: "principal-verifier", now: NOW + 2,
  });
  assert.equal(result.status, "failed_guard");
  assert.equal(result.failed_gate, "guard_security");
  assert.ok(result.problems.some((p) => p.kind === "secret_in_patch"));
  const queue = listOwnerQueue(db, { status: "pending" });
  assert.ok(queue.some((q) => q.urgency === "critical" && q.title.includes("guard/security")));
  // Verifier never ran for a security failure
  assert.equal(result.gates.some((g) => g.gate === "verifier"), false);
});

test("pipeline: gate 5 blocks D4 patches and invalid data classes", () => {
  const { db, claim } = setupTask();
  const base = { taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, patch: cleanPatch, allowedPaths: allowed, runners: { typecheck: passRunner, tests: passRunner, verifier: passRunner }, verifierPrincipal: "principal-verifier", now: NOW + 2 };
  const d4 = runPatchPipeline(db, { ...base, dataClass: "D4_SECRET" });
  assert.equal(d4.status, "failed_guard");
  assert.ok(d4.problems.some((p) => p.kind === "d4_patch_blocked"));
  const invalid = runPatchPipeline(db, { ...base, dataClass: "D9_GALAXY" });
  assert.equal(invalid.status, "failed_guard");
  assert.ok(invalid.problems.some((p) => p.kind === "invalid_data_class"));
});

test("pipeline: gate 5 rejects nonzero cost fields in patch", () => {
  const { db } = setupTask();
  const guard = guardSecurityCheck(db, { taskId: "task-pipe", patch: { ...cleanPatch, cost_usd: 5 }, dataClass: "D1_INTERNAL", now: NOW });
  assert.equal(guard.passed, false);
  assert.ok(guard.problems.some((p) => p.kind === "nonzero_cost_in_patch"));
  const zero = guardSecurityCheck(db, { taskId: "task-pipe", patch: { ...cleanPatch, cost_usd: 0 }, dataClass: "D1_INTERNAL", now: NOW });
  assert.equal(zero.passed, true);
});

test("pipeline: stale lease / missing verifier / bad maxRetries all rejected", () => {
  const { db, claim } = setupTask();
  const base = { taskId: "task-pipe", patch: cleanPatch, allowedPaths: allowed, runners: { typecheck: passRunner, tests: passRunner, verifier: passRunner }, verifierPrincipal: "principal-verifier", now: NOW + 2 };
  assert.throws(() => runPatchPipeline(db, { ...base, leaseId: "stale-lease", fencingEpoch: claim.lease.fencingEpoch }), { code: "LEASE_LOST" });
  assert.throws(() => runPatchPipeline(db, { ...base, leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, verifierPrincipal: null }), { code: "VALIDATION_ERROR" }, "verifier principal required");
  assert.throws(() => runPatchPipeline(db, { ...base, leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch, maxRetries: 9 }), { code: "VALIDATION_ERROR" });
});

test("pipeline: self-verification refused (verifier == lease owner)", () => {
  const { db, claim } = setupTask();
  assert.throws(() => runPatchPipeline(db, {
    taskId: "task-pipe", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: cleanPatch, allowedPaths: allowed, runners: { typecheck: passRunner, tests: passRunner, verifier: passRunner },
    verifierPrincipal: "wrk-pipe", now: NOW + 2,
  }), { code: "SELF_VERIFICATION_BLOCKED" });
});

test("context pack: deterministic, budget-bounded, honest truncation", () => {
  const { db } = openV1MemoryStore();
  const files = { "a.mjs": "x".repeat(40), "b.mjs": "y".repeat(40), "c.mjs": "z".repeat(40) };
  const pack = buildContextPack(db, { taskId: "t", files, symbols: { "a.mjs": [{ name: "foo", kind: "function", callers: ["bar"] }] }, maxBytes: 100, maxFiles: 2, now: NOW });
  assert.equal(pack.files_packed.length, 2, "budget_files enforced");
  assert.equal(pack.files_truncated.length, 1, "overflow honestly truncated");
  assert.equal(pack.complete, false);
  assert.ok(pack.bytes_used <= 100);
  assert.equal(pack.symbol_ref_count, 1);
  assert.equal(pack.symbol_refs[0].callers, 1);
  const full = buildContextPack(db, { taskId: "t", files, maxBytes: 1000, maxFiles: 10, now: NOW });
  assert.equal(full.complete, true);
});