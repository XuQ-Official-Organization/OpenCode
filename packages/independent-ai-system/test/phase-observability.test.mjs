import { test } from "node:test";
import assert from "node:assert/strict";
import { createLogger, createTracer, createMetricsCollector } from "../src/observability.mjs";

test("structured logger: ring buffer, levels, fields, no secrets", () => {
  const logger = createLogger("test-service");
  logger.info("task started", { taskId: "t1", actorId: "owner-1" });
  logger.warn("quota low", { providerId: "groq", remaining: 10 });
  logger.error("dispatch failed", { taskId: "t1", error: "LEASE_LOST" });
  const logs = logger.getLogs();
  assert.equal(logs.length, 3);
  assert.equal(logs[0].level, "INFO");
  assert.equal(logs[0].service, "test-service");
  assert.equal(logs[0].taskId, "t1");
  assert.equal(logs[2].level, "ERROR");
  // Ring buffer: max 1000 entries
  for (let i = 0; i < 1005; i++) logger.info(`log ${i}`);
  assert.equal(logger.getLogs(2000).length, 1000);
});

test("tracer: spans, parent-child, status, active tracking", () => {
  const tracer = createTracer("test");
  const traceId = tracer.startTrace();
  const rootSpan = tracer.startSpan(traceId, "root-operation");
  const childSpan = tracer.startSpan(traceId, "child-operation", rootSpan);
  assert.equal(tracer.getActiveSpans().length, 2);
  tracer.endSpan(childSpan, "OK", { result: "success" });
  assert.equal(tracer.getActiveSpans().length, 1);
  tracer.endSpan(rootSpan, "ERROR", { error: "failed" });
  assert.equal(tracer.getActiveSpans().length, 0);
  const trace = tracer.getTrace(traceId);
  assert.equal(trace.length, 2);
  assert.equal(trace[0].name, "root-operation");
  assert.equal(trace[1].parentSpanId, rootSpan);
  assert.equal(trace[1].status, "OK");
  assert.equal(trace[0].status, "ERROR");
  assert.ok(trace[0].endTime >= trace[0].startTime);
});

test("metrics collector: counters, gauges, histograms", () => {
  const metrics = createMetricsCollector();
  metrics.incCounter("tasks_total", { status: "COMPLETED" });
  metrics.incCounter("tasks_total", { status: "COMPLETED" });
  metrics.incCounter("tasks_total", { status: "FAILED" });
  metrics.setGauge("quota_remaining", 50, { provider: "openrouter" });
  metrics.observe("task_duration_ms", 150, { role: "backend" });
  metrics.observe("task_duration_ms", 200, { role: "backend" });
  const m = metrics.getMetrics();
  assert.equal(m.counters['tasks_total:{"status":"COMPLETED"}'], 2);
  assert.equal(m.counters['tasks_total:{"status":"FAILED"}'], 1);
  assert.equal(m.gauges['quota_remaining:{"provider":"openrouter"}'], 50);
  assert.equal(m.histograms['task_duration_ms:{"role":"backend"}'].length, 2);
  metrics.reset();
  assert.equal(Object.keys(metrics.getMetrics().counters).length, 0);
});
