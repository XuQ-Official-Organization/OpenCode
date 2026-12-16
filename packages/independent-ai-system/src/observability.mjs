// Module 19 — Audit & Observability: structured logging, tracing, metrics aggregation.
import { randomUUID } from "node:crypto";

export function createLogger(service = "ioais") {
  const logs = [];
  const maxLogs = 1000; // ring buffer
  function log(level, msg, fields = {}) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service,
      msg,
      ...fields,
    };
    logs.push(entry);
    if (logs.length > maxLogs) logs.shift();
    return entry;
  }
  return {
    info: (msg, fields) => log("INFO", msg, fields),
    warn: (msg, fields) => log("WARN", msg, fields),
    error: (msg, fields) => log("ERROR", msg, fields),
    debug: (msg, fields) => log("DEBUG", msg, fields),
    getLogs: (limit = 100) => logs.slice(-limit),
    clear: () => logs.splice(0, logs.length),
  };
}

export function createTracer(service = "ioais") {
  const traces = new Map(); // traceId -> spans
  const activeSpans = new Map(); // spanId -> span
  function startTrace(traceId = randomUUID()) {
    if (!traces.has(traceId)) traces.set(traceId, []);
    return traceId;
  }
  function startSpan(traceId, name, parentSpanId = null) {
    if (!traces.has(traceId)) traces.set(traceId, []);
    const spanId = randomUUID();
    const span = {
      spanId,
      traceId,
      parentSpanId,
      name,
      startTime: Date.now(),
      endTime: null,
      status: "OK",
      attributes: {},
    };
    traces.get(traceId).push(span);
    activeSpans.set(spanId, span);
    return spanId;
  }
  function endSpan(spanId, status = "OK", attributes = {}) {
    const span = activeSpans.get(spanId);
    if (!span) return;
    span.endTime = Date.now();
    span.status = status;
    Object.assign(span.attributes, attributes);
    activeSpans.delete(spanId);
  }
  function getTrace(traceId) {
    return traces.get(traceId) ?? [];
  }
  function getActiveSpans() {
    return Array.from(activeSpans.values());
  }
  return { startTrace, startSpan, endSpan, getTrace, getActiveSpans };
}

export function createMetricsCollector() {
  const counters = new Map();
  const gauges = new Map();
  const histograms = new Map();
  function incCounter(name, labels = {}, value = 1) {
    const key = `${name}:${JSON.stringify(labels)}`;
    counters.set(key, (counters.get(key) ?? 0) + value);
  }
  function setGauge(name, value, labels = {}) {
    const key = `${name}:${JSON.stringify(labels)}`;
    gauges.set(key, value);
  }
  function observe(name, value, labels = {}) {
    const key = `${name}:${JSON.stringify(labels)}`;
    if (!histograms.has(key)) histograms.set(key, []);
    histograms.get(key).push(value);
  }
  function getMetrics() {
    return {
      counters: Object.fromEntries(counters),
      gauges: Object.fromEntries(gauges),
      histograms: Object.fromEntries(histograms),
    };
  }
  function reset() {
    counters.clear();
    gauges.clear();
    histograms.clear();
  }
  return { incCounter, setGauge, observe, getMetrics, reset };
}
