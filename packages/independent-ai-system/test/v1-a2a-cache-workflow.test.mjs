// v1.2 batch 2: A2A contracts + dry-run previews (§30/§28), response cache (§31), workflow builder (§33), RAG tuning (§27).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { createPrincipal } from "../src/v1-auth.mjs";
import { enqueueTask } from "../src/v1-runtime.mjs";
import { createDelegation, createCritique, createBid, selectBid, resolveConflict, acceptContract, listContracts, previewAction, confirmPreview } from "../src/v1-a2a-contracts.mjs";
import { cacheStore, cacheLookup, prefixReuseMatch, cacheStats, cacheInvalidate, normalizeQuestion } from "../src/v1-response-cache.mjs";
import { compileWorkflow, materializeWorkflow } from "../src/v1-workflow-builder.mjs";
import { recordRetrieval, citationHitRate, tuningSuggestions } from "../src/v1-rag-tuning.mjs";
import { getTask } from "../src/v1-sessions.mjs";
import { listOwnerQueue } from "../src/v1-owner-queue.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

function setup() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  createPrincipal(db, { id: "agent-a", kind: "worker", ownerScope: "owner", displayName: "Agent A", now: NOW });
  createPrincipal(db, { id: "agent-b", kind: "worker", ownerScope: "owner", displayName: "Agent B", now: NOW });
  return { db };
}

// ---------------- §30 A2A + §28 previews ----------------
test("a2a: delegation requires existing active principals, refuses self-delegation", () => {
  const { db } = setup();
  enqueueTask(db, { id: "task-a2a", now: NOW });
  const d = createDelegation(db, { fromPrincipal: OWNER, toPrincipal: "agent-a", taskId: "task-a2a", capability: "coding", now: NOW });
  assert.equal(d.kind, "delegation");
  assert.equal(d.state, "active");
  assert.throws(() => createDelegation(db, { fromPrincipal: OWNER, toPrincipal: OWNER, taskId: "task-a2a", now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => createDelegation(db, { fromPrincipal: OWNER, toPrincipal: "ghost", taskId: "task-a2a", now: NOW }), { code: "NOT_FOUND" });
  assert.throws(() => createDelegation(db, { fromPrincipal: OWNER, toPrincipal: "agent-a", taskId: "ghost-task", now: NOW }), { code: "NOT_FOUND" });
  const accepted = acceptContract(db, { contractId: d.id, principal: "agent-a", now: NOW + 1 });
  assert.equal(accepted.accepted, true);
  assert.throws(() => acceptContract(db, { contractId: d.id, principal: "agent-a", now: NOW + 2 }), { code: "CONFLICT" });
  assert.throws(() => acceptContract(db, { contractId: d.id, principal: "agent-b", now: NOW + 3 }), { code: "CONFLICT" });
  assert.throws(() => acceptContract(db, { contractId: "ghost-contract", principal: "agent-a", now: NOW + 4 }), { code: "NOT_FOUND" });
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("a2a: bids enforce $0 and selection rejects losers", () => {
  const { db } = setup();
  enqueueTask(db, { id: "task-bid", now: NOW });
  assert.throws(() => createBid(db, { principalId: "agent-a", taskId: "task-bid", bid: { costUsd: 0.01 }, now: NOW }), { code: "BILLING_PROHIBITED" });
  const b1 = createBid(db, { principalId: "agent-a", taskId: "task-bid", bid: { qualityEstimate: 0.9, latencyEstimateMs: 100 }, now: NOW });
  const b2 = createBid(db, { principalId: "agent-b", taskId: "task-bid", bid: { qualityEstimate: 0.8 }, now: NOW + 1 });
  assert.equal(b1.state, "active");
  selectBid(db, { contractId: b1.id, now: NOW + 2 });
  assert.equal(db.prepare("SELECT state FROM ioais_v1_a2a_contracts WHERE id=?").get(b1.id).state, "accepted");
  assert.equal(db.prepare("SELECT state FROM ioais_v1_a2a_contracts WHERE id=?").get(b2.id).state, "rejected");
  assert.throws(() => selectBid(db, { contractId: b1.id, now: NOW + 3 }), { code: "CONFLICT" });
  assert.throws(() => createBid(db, { principalId: "agent-a", taskId: "task-bid", bid: { qualityEstimate: 1.5 }, now: NOW }), { code: "VALIDATION_ERROR" });
});

test("a2a: conflict escalates to owner; critique validates verdicts", () => {
  const { db } = setup();
  enqueueTask(db, { id: "task-c1", now: NOW });
  enqueueTask(db, { id: "task-c2", now: NOW });
  const conf = resolveConflict(db, { taskIds: ["task-c1", "task-c2"], reason: "overlapping workspace edits", now: NOW });
  assert.equal(conf.escalated, true);
  assert.equal(listContracts(db, { kind: "conflict" }).length, 1);
  const queue = listOwnerQueue(db, { status: "pending", kind: "approval_decision" });
  assert.ok(queue.some((q) => q.title.includes("conflict")));
  assert.throws(() => resolveConflict(db, { taskIds: ["task-c1"], reason: "need two", now: NOW }), { code: "VALIDATION_ERROR" });
  const crit = createCritique(db, { fromPrincipal: "agent-a", toPrincipal: "agent-b", targetRef: "task-c1", verdict: "revise", issues: ["missing tests"], now: NOW });
  assert.equal(crit.kind, "critique");
  assert.throws(() => createCritique(db, { fromPrincipal: "agent-a", targetRef: "x", verdict: "maybe", now: NOW }), { code: "VALIDATION_ERROR" });
});

test("previews: never execute; A2+ require explicit confirmation actor", () => {
  const { db } = setup();
  const p1 = previewAction({ action: "read_file", params: { path: "README.md" }, riskTier: "A1", now: NOW });
  assert.equal(p1.executed, false);
  assert.equal(p1.requires_confirmation, false);
  assert.ok(p1.confirmation_token);
  const p3 = previewAction({ action: "external_call", params: { dest: "x" }, riskTier: "A3", now: NOW });
  assert.equal(p3.requires_confirmation, true);
  assert.equal(p3.confirmation_token, null);
  assert.equal(p3.effects.side_effects, "external_gated");
  assert.throws(() => confirmPreview(db, { preview: p3, now: NOW + 1 }), { code: "APPROVAL_REQUIRED" });
  const confirmed = confirmPreview(db, { preview: p3, confirmationActor: OWNER, now: NOW + 1 });
  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.executed, false, "confirmation never executes");
  assert.throws(() => confirmPreview(db, { preview: { ...p3, executed: true }, confirmationActor: OWNER, now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => previewAction({ action: "x", riskTier: "A9" }), { code: "VALIDATION_ERROR" });
});

// ---------------- §31 response cache ----------------
test("cache: store/lookup/hit-count/TTL/invalidate lifecycle", () => {
  const { db } = setup();
  cacheStore(db, { question: "What is the capital of France?", answer: "Paris", evidenceRefs: ["ev-1"], ttlMs: 1000, now: NOW });
  // Normalization: punctuation/case/whitespace variants hit the same entry
  const hit = cacheLookup(db, { question: "  what IS the capital of FRANCE?  ", now: NOW + 1 });
  assert.equal(hit.hit, true);
  assert.equal(hit.answer, "Paris");
  assert.deepEqual(hit.evidence_refs, ["ev-1"]);
  const stats = cacheStats(db, { now: NOW + 1 });
  assert.equal(stats.entries, 1);
  assert.equal(stats.total_hits, 1);
  // Expiry
  const expired = cacheLookup(db, { question: "What is the capital of France?", now: NOW + 2000 });
  assert.equal(expired.hit, false);
  assert.equal(expired.expired, true);
  // Re-store and invalidate
  cacheStore(db, { question: "q2", answer: "a2", evidenceRefs: ["ev-2"], now: NOW + 3000 });
  const key = cacheLookup(db, { question: "q2", now: NOW + 3001 }).cache_key;
  assert.equal(cacheInvalidate(db, { cacheKey: key, now: NOW + 3002 }).invalidated, true);
  assert.equal(cacheLookup(db, { question: "q2", now: NOW + 3003 }).hit, false);
  // Unverified answers never cached
  assert.throws(() => cacheStore(db, { question: "q3", answer: "a3", evidenceRefs: [], now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => normalizeQuestion("   "), { code: "VALIDATION_ERROR" });
});

test("cache: prefix reuse matches longest context prefix", () => {
  const { db } = setup();
  cacheStore(db, { question: "qA", answer: "aA", evidenceRefs: ["ev"], contextRefs: ["ctx1", "ctx2"], now: NOW });
  const m = prefixReuseMatch(db, { contextRefs: ["ctx1", "ctx2", "ctx3"], now: NOW });
  assert.ok(m.matched.length >= 1);
  assert.equal(m.longest_prefix, 2, "prefix of length 2 matches");
  const m2 = prefixReuseMatch(db, { contextRefs: ["other"], now: NOW });
  assert.equal(m2.longest_prefix, 0);
});

// ---------------- §33 workflow builder ----------------
test("workflow: compiles declarative DAG with cycle/dangling/duplicate detection", () => {
  const spec = {
    name: "research pipeline",
    steps: [
      { id: "plan", capability: "planning" },
      { id: "research", capability: "research", dependsOn: ["plan"] },
      { id: "draft", capability: "writing", dependsOn: ["research"] },
      { id: "verify", capability: "verification", dependsOn: ["draft"], requiresApproval: true },
    ],
  };
  const compiled = compileWorkflow(spec);
  assert.equal(compiled.compiled, true);
  assert.equal(compiled.step_count, 4);
  assert.equal(compiled.batches.length, 4, "linear chain = 4 sequential batches");
  assert.deepEqual(compiled.parallelism, [1, 1, 1, 1]);
  // Parallel branch
  const par = compileWorkflow({ name: "p", steps: [{ id: "a" }, { id: "b" }, { id: "c", dependsOn: ["a", "b"] }] });
  assert.deepEqual(par.batches, [["a", "b"], ["c"]]);
  assert.deepEqual(par.parallelism, [2, 1]);
  // Errors
  assert.throws(() => compileWorkflow({ name: "x", steps: [{ id: "a", dependsOn: ["a"] }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => compileWorkflow({ name: "x", steps: [{ id: "a", dependsOn: ["ghost"] }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => compileWorkflow({ name: "x", steps: [{ id: "a" }, { id: "a" }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => compileWorkflow({ name: "x", steps: [{ id: "a" }, { id: "b", dependsOn: ["a"] }, { id: "c", dependsOn: ["c"] }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => compileWorkflow({ name: "", steps: [{ id: "a" }] }), { code: "VALIDATION_ERROR" });
});

test("workflow: materializes real tasks through the existing graph API", () => {
  const { db } = setup();
  const result = materializeWorkflow(db, {
    spec: { name: "wf", steps: [{ id: "a", capability: "research" }, { id: "b", capability: "writing", dependsOn: ["a"] }] },
    now: NOW,
  });
  assert.equal(result.compiled.compiled, true);
  const ids = Object.values(result.task_ids);
  assert.equal(ids.length, 2);
  const taskA = getTask(db, { taskId: ids[0] });
  assert.equal(taskA.status, "queued");
  assert.ok(taskA.title.startsWith("[wf]"));
  assert.equal(result.batches.length, 2);
  assert.equal(verifyAuditChainV1(db).ok, true);
  const audits = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='workflow.materialize'").get();
  assert.equal(Number(audits.c), 1);
});

// ---------------- §27 RAG tuning ----------------
test("rag: hit-rate tracking with subset enforcement and honest suggestions", () => {
  const { db } = setup();
  // Cited must be subset of retrieved
  assert.throws(() => recordRetrieval(db, { query: "q", retrievedIds: ["c1"], citedIds: ["ghost"], now: NOW }), { code: "VALIDATION_ERROR" });
  recordRetrieval(db, { query: "q1", sourceId: "src-good", retrievedIds: ["c1", "c2", "c3"], citedIds: ["c1"], verificationPassed: true, chunkSize: 400, now: NOW });
  recordRetrieval(db, { query: "q2", sourceId: "src-bad", retrievedIds: ["d1", "d2", "d3", "d4"], citedIds: [], verificationPassed: false, chunkSize: 400, now: NOW + 1 });
  recordRetrieval(db, { query: "q3", sourceId: "src-bad", retrievedIds: ["d5", "d6"], citedIds: [], verificationPassed: false, chunkSize: 400, now: NOW + 2 });
  recordRetrieval(db, { query: "q4", sourceId: "src-bad", retrievedIds: ["d7", "d8"], citedIds: [], now: NOW + 3 });
  const rate = citationHitRate(db, {});
  assert.equal(rate.samples, 4);
  assert.ok(rate.hit_rate > 0 && rate.hit_rate < 1);
  // 3 verification-marked samples (q1 pass+cited, q2/q3 fail): 1/3
  assert.ok(Math.abs(rate.verified_hit_rate - 1 / 3) < 0.001);
  assert.ok(rate.per_source["src-good"].hit_rate > rate.per_source["src-bad"].hit_rate);
  const sugg = tuningSuggestions(db, { now: NOW + 2 });
  assert.ok(Array.isArray(sugg.suggestions));
  assert.ok(sugg.suggestions.some((s) => s.kind === "downgrade_source" && s.source === "src-bad"));
  assert.equal(verifyAuditChainV1(db).ok, true);
});