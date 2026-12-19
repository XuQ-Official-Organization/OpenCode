// v1 observability: runtime metrics, domain hooks, auditable summaries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, verifyAuditChainV1 } from "../src/v1-store.mjs";
import {
  createRuntimeMetrics, recordEgressMetric, recordAbuseMetric, recordCostMetric,
  recordTaskMetric, recordApprovalMetric, summarizeRuntime,
} from "../src/v1-observability.mjs";

const NOW = 1_800_000_000_000;

test("metrics: counters increment, gauges set, histograms bucket", () => {
  const m = createRuntimeMetrics({ now: NOW });
  m.increment("egress.decisions", { labels: { decision: "allow" }, at: NOW });
  m.increment("egress.decisions", { labels: { decision: "allow" }, at: NOW });
  m.increment("egress.decisions", { labels: { decision: "deny" }, at: NOW });
  m.setGauge("workers.active", { value: 3, at: NOW });
  m.observe("latency.ms", { value: 7, at: NOW });
  m.observe("latency.ms", { value: 42, at: NOW });
  m.observe("latency.ms", { value: 5000, at: NOW });
  const snap = m.snapshot();
  assert.equal(snap.counters.length, 2);
  const allow = snap.counters.find((c) => c.key.includes('"decision":"allow"'));
  assert.equal(allow.count, 2);
  const gauge = snap.gauges.find((g) => g.key.includes("workers.active"));
  assert.equal(gauge.value, 3);
  const hist = snap.histograms.find((h) => h.key.includes("latency.ms"));
  assert.equal(hist.count, 3);
  assert.equal(hist.sum, 5049);
  assert.equal(hist.min, 7);
  assert.equal(hist.max, 5000);
  assert.ok(hist.buckets.length === hist.bucketEdges.length);
  assert.equal(hist.buckets.reduce((a, b) => a + b, 0), 3);
});

test("metrics: invalid inputs rejected; series limit enforced", () => {
  const m = createRuntimeMetrics({ now: NOW });
  assert.throws(() => m.increment("x", { delta: -1 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => m.setGauge("x", { value: NaN }), { code: "VALIDATION_ERROR" });
  assert.throws(() => m.observe("x", { value: -5 }), { code: "VALIDATION_ERROR" });
  // series cap: 5000 distinct counter series max
  const big = createRuntimeMetrics({ now: NOW });
  for (let i = 0; i < 5000; i++) big.increment(`s${i}`, { at: NOW });
  assert.throws(() => big.increment("overflow", { at: NOW }), { code: "RESOURCE_EXHAUSTED" });
});

test("metrics: domain hooks record egress/abuse/cost/task/approval events", () => {
  const m = createRuntimeMetrics({ now: NOW });
  recordEgressMetric(m, { decision: "deny", reasonCode: "APPROVAL_REQUIRED" }, { classification: "D2_PERSONAL", at: NOW });
  recordEgressMetric(m, { decision: "allow", reasonCode: "QUALIFIED_D0_D1" }, { classification: "D0_PUBLIC", at: NOW });
  recordAbuseMetric(m, { kind: "replay", severity: "high" }, { at: NOW });
  recordCostMetric(m, { kind: "tokens_in", amount: 120, at: NOW });
  recordTaskMetric(m, { from: "queued", to: "running", status: "running", at: NOW });
  recordApprovalMetric(m, { state: "approved", action: "egress", at: NOW });
  const snap = m.snapshot();
  assert.ok(snap.counters.some((c) => c.key.includes("egress.decisions")));
  assert.ok(snap.counters.some((c) => c.key.includes("egress.denials")));
  assert.ok(snap.counters.some((c) => c.key.includes("abuse.events")));
  assert.ok(snap.counters.some((c) => c.key.includes("cost.entries")));
  assert.ok(snap.counters.some((c) => c.key.includes("task.transitions")));
  assert.ok(snap.counters.some((c) => c.key.includes("approvals")));
  assert.ok(snap.histograms.some((h) => h.key.includes("cost.amounts")));
  assert.ok(snap.gauges.some((g) => g.key.includes("task.status")));
});

test("metrics: hooks require a metrics object", () => {
  assert.throws(() => recordEgressMetric(null, { decision: "allow" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => recordAbuseMetric({}, { kind: "replay" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => recordCostMetric(null, { kind: "tokens_in", amount: 1 }), { code: "VALIDATION_ERROR" });
  assert.throws(() => recordTaskMetric(null, { to: "running" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => recordApprovalMetric(null, { state: "approved" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => summarizeRuntime(null), { code: "VALIDATION_ERROR" });
});

test("metrics: labels are secret-safe (redacted, length-bounded)", () => {
  const m = createRuntimeMetrics({ now: NOW });
  const longLabel = "x".repeat(500);
  m.increment("probe", { labels: { detail: longLabel }, at: NOW });
  const snap = m.snapshot();
  const key = snap.counters[0].key;
  assert.ok(key.length < 400, "label bounded in series key");
  // A secret-shaped label value is redacted, never stored raw
  m.increment("probe2", { labels: { tok: "sk-live-000000abcdef12345678" }, at: NOW });
  const snap2 = m.snapshot();
  const key2 = snap2.counters.find((c) => c.key.includes("probe2")).key;
  assert.ok(!key2.includes("sk-live-000000abcdef12345678"), "secret-shaped label redacted");
});

test("metrics: summarizeRuntime produces auditable summary with db chain", () => {
  const { db } = openV1MemoryStore();
  const m = createRuntimeMetrics({ now: NOW });
  recordEgressMetric(m, { decision: "deny", reasonCode: "DATA_CLASS_BLOCKED" }, { classification: "D4_SECRET", at: NOW });
  recordAbuseMetric(m, { kind: "rate_limit", severity: "medium" }, { at: NOW });
  recordTaskMetric(m, { from: "queued", to: "running", at: NOW });
  const summary = summarizeRuntime(m, { db, now: NOW });
  assert.equal(summary.egress_denials, 1);
  assert.equal(summary.abuse_events, 1);
  assert.equal(summary.task_transitions, 1);
  assert.ok(summary.series >= 4);
  // Summary is audit-chained (tamper-evident)
  const chain = verifyAuditChainV1(db);
  assert.equal(chain.ok, true);
  const auditRows = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='runtime.summary'").get();
  assert.equal(Number(auditRows.c), 1);
});

test("metrics: summary works without db (best-effort metrics)", () => {
  const m = createRuntimeMetrics({ now: NOW });
  m.increment("standalone", { at: NOW });
  const summary = summarizeRuntime(m, { now: NOW });
  assert.equal(summary.counters, 1);
  assert.ok(summary.generated_at === NOW);
});

test("metrics: reset clears all series", () => {
  const m = createRuntimeMetrics({ now: NOW });
  m.increment("a", { at: NOW });
  m.setGauge("b", { value: 1, at: NOW });
  m.observe("c", { value: 1, at: NOW });
  assert.equal(m.snapshot().series, 3);
  m.reset();
  assert.equal(m.snapshot().series, 0);
});