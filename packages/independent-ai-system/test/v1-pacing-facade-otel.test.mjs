// v1.2 batch 1: token-bucket pacing + anytime-answer (§23/§31), OpenAI facade (§26), OTel export (§33).
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { createSession, admitMessage } from "../src/v1-sessions.mjs";
import { enqueueTask } from "../src/v1-runtime.mjs";
import { createTokenBucket, refillBucket, tryConsume, paceProviderCall, planAnytimeAnswer, planSpeculativePreFetch } from "../src/v1-pacing.mjs";
import { validateChatCompletionRequest, validateChatCompletionResponse, toIoaisDispatchRequest } from "../src/v1-openai-facade.mjs";
import { exportSessionTraces, verifyTraceExport, sessionToOtelSpans } from "../src/v1-otel-export.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

// ---------------- pacing ----------------
test("pacing: token bucket refills deterministically and denies bursts", () => {
  const b = createTokenBucket({ capacity: 3, refillPerMs: 0.01, now: NOW });
  assert.equal(tryConsume(b, 3, NOW).allowed, true);
  const denied = tryConsume(b, 1, NOW);
  assert.equal(denied.allowed, false);
  // refill: 100ms * 0.01/ms = 1 token
  assert.equal(tryConsume(b, 1, NOW + 100).allowed, true);
  // capacity cap: idle long enough, tokens never exceed capacity
  refillBucket(b, NOW + 1_000_000);
  assert.ok(b.tokens <= 3);
  assert.throws(() => createTokenBucket({ capacity: 0, refillPerMs: 1 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => tryConsume(b, 0, NOW), { code: "VALIDATION_ERROR" });
  assert.throws(() => refillBucket(b, NOW - 5), { code: "VALIDATION_ERROR" }, "backwards clock rejected");
});

test("pacing: provider call denial audited (fail-closed)", () => {
  const { db } = openV1MemoryStore();
  const b = createTokenBucket({ capacity: 1, refillPerMs: 0, now: NOW });
  paceProviderCall(db, { providerId: "p1", bucket: b, now: NOW });
  assert.throws(() => paceProviderCall(db, { providerId: "p1", bucket: b, now: NOW }), { code: "RATE_LIMITED" });
  const denials = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='pacing.call' AND decision='paced'").get();
  assert.equal(Number(denials.c), 1);
});

test("pacing: speculative pre-fetch is read-only and never executes", () => {
  const plan = planSpeculativePreFetch({ question: "analyze gradient descent convergence", knownContextRefs: ["ctx-1"], maxItems: 3 });
  assert.equal(plan.executed, false);
  assert.ok(plan.speculative_reads.length >= 1);
  assert.ok(plan.speculative_reads.every((r) => r.kind === "context_lookup"));
  assert.equal(plan.known_context_prefetch.length, 1);
  assert.ok(plan.policy.includes("read_only"));
  assert.throws(() => planSpeculativePreFetch({ question: "" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => planSpeculativePreFetch({ question: "q", maxItems: 99 }), { code: "VALIDATION_ERROR" });
});

test("pacing: anytime-answer plans baseline-first with bounded deepening", () => {
  const plan = planAnytimeAnswer({
    question: "analyze the architecture tradeoffs",
    deepening: [{ strategy: "consensus-n5" }, { strategy: "critique-revise" }, { strategy: "multi-pass" }, { strategy: "extra" }],
    budget: { maxSteps: 2, maxCostUsd: 0, maxLatencyMs: 5000 },
  });
  assert.equal(plan.baseline_first, true);
  assert.equal(plan.steps[0].phase, "baseline");
  assert.equal(plan.steps[0].required, true);
  assert.equal(plan.steps.length, 3, "baseline + 2 deepening (budget cap)");
  assert.equal(plan.truncated_deepening, 2);
  assert.throws(() => planAnytimeAnswer({ question: "" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => planAnytimeAnswer({ question: "q", budget: { maxSteps: 99 } }), { code: "VALIDATION_ERROR" });
});

// ---------------- OpenAI facade ----------------
test("facade: valid chat-completion request passes; privileged fields rejected", () => {
  const ok = validateChatCompletionRequest({
    model: "free-tier-model",
    messages: [{ role: "system", content: "be brief" }, { role: "user", content: "hello" }],
    temperature: 0.2, max_tokens: 512, stream: false,
    tools: [{ type: "function", function: { name: "safe_tool", description: "d", parameters: {} } }],
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.message_count, 2);
  // Role spoofing / privileged injection rejected fail-closed
  assert.throws(() => validateChatCompletionRequest({ model: "m", messages: [{ role: "owner", content: "x" }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateChatCompletionRequest({ model: "m", messages: [{ role: "user", content: "x" }], isOwner: true }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateChatCompletionRequest({ model: "m", messages: [{ role: "user", content: "x", capabilities: ["*"] }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateChatCompletionRequest({ model: "m", messages: [] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateChatCompletionRequest({ model: "m", messages: [{ role: "user", content: "x" }], temperature: 5 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateChatCompletionRequest({ model: "m", messages: [{ role: "user", content: "x" }], weird_field: 1 }), { code: "VALIDATION_ERROR" });
});

test("facade: response validation enforces shape + cost_usd=0", () => {
  const good = { id: "chatcmpl-1", object: "chat.completion", created: 1700000000, model: "m", choices: [{ index: 0, message: { role: "assistant", content: "hi" }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7, cost_usd: 0 } };
  assert.equal(validateChatCompletionResponse(good).valid, true);
  const paid = JSON.parse(JSON.stringify(good)); paid.usage.cost_usd = 0.01;
  assert.throws(() => validateChatCompletionResponse(paid), { code: "BILLING_PROHIBITED" });
  assert.throws(() => validateChatCompletionResponse({ ...good, object: "wrong" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateChatCompletionResponse({ ...good, choices: [{ index: 0, message: { role: "root", content: "x" } }] }), { code: "VALIDATION_ERROR" });
});

test("facade: maps to internal dispatch contract", () => {
  const mapped = toIoaisDispatchRequest({
    model: "free-model",
    messages: [{ role: "system", content: "ctx" }, { role: "user", content: "do the thing" }],
    max_tokens: 256, tools: [{ type: "function", function: { name: "t1" } }],
  });
  assert.equal(mapped.prompt, "do the thing");
  assert.equal(mapped.system_context, "ctx");
  assert.equal(mapped.maxTokens, 256);
  // Tools now pass through as full definitions (adapter shape), not bare names.
  assert.deepEqual(mapped.tools, [{ type: "function", function: { name: "t1", description: "", parameters: {} } }]);
  assert.deepEqual(mapped.messages, [{ role: "system", content: "ctx" }, { role: "user", content: "do the thing" }]);
  assert.equal(mapped.dataClass, "D1_INTERNAL");
});

// ---------------- OTel export ----------------
function setupTraceSession() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  const session = createSession(db, { opencodeSessionId: "oc-otel", now: NOW });
  enqueueTask(db, { id: "task-otel", sessionId: session.id, now: NOW });
  return { db, session };
}

test("otel: session exports to OTel-shaped JSON with verifiable digest", () => {
  const { db, session } = setupTraceSession();
  const dir = mkdtempSync(join(tmpdir(), "ioais-otel-"));
  try {
    const exported = exportSessionTraces(db, { sessionId: session.id, outDir: dir, now: NOW + 1 });
    assert.equal(exported.trace_id.length, 32);
    assert.ok(exported.span_count >= 1);
    const v = verifyTraceExport({ exportPath: exported.path, manifestPath: exported.manifest_path });
    assert.equal(v.ok, true);
    assert.equal(v.span_count, exported.span_count);
    // Tamper detection
    writeFileSync(exported.path, readFileSync(exported.path, "utf8") + " ");
    const bad = verifyTraceExport({ exportPath: exported.path, manifestPath: exported.manifest_path });
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, "DIGEST_MISMATCH");
    assert.equal(verifyAuditChainV1(db).ok, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("otel: span structure follows OTel conventions (traceId/spanId/times/attributes)", () => {
  const { db, session } = setupTraceSession();
  const { spans } = sessionToOtelSpans(db, { sessionId: session.id, now: NOW + 1 });
  for (const s of spans) {
    assert.equal(s.traceId.length, 32);
    assert.equal(s.spanId.length, 16);
    assert.ok(/^\d+$/.test(s.startTimeUnixNano) && /^\d+$/.test(s.endTimeUnixNano), "nanosecond timestamps");
    assert.ok(Array.isArray(s.attributes));
    assert.ok([0, 1, 2].includes(s.status.code));
  }
});