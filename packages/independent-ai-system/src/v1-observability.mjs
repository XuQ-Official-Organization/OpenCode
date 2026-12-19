// v1 observability: scoped counters/gauges/histograms for the v1 runtime.
// Feeds the self-improvement loop with measurable evidence. All series are
// in-memory (no external sinks — $0 policy); summarizeRuntime produces an
// auditable operational report. Secret-safe: labels are length-bounded and
// never carry payload content.
import { v1Error, redactSafe } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";

const MAX_SERIES = 5000;
const HIST_BUCKETS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000];

export function createRuntimeMetrics({ now = Date.now() } = {}) {
  const counters = new Map(); // key -> {count, last}
  const gauges = new Map();   // key -> {value, last}
  const histograms = new Map(); // key -> {buckets: number[], count, sum, min, max, last}

  function keyOf(kind, name, labels = {}) {
    const clean = {};
    for (const [k, v] of Object.entries(labels ?? {})) clean[String(k).slice(0, 40)] = redactSafe(String(v), { maxLen: 60 });
    return `${kind}:${String(name).slice(0, 80)}:${JSON.stringify(clean)}`;
  }

  function increment(name, { labels = {}, delta = 1, at = now } = {}) {
    if (!Number.isInteger(delta) || delta < 0) throw v1Error("VALIDATION_ERROR", "delta must be a non-negative integer");
    const key = keyOf("counter", name, labels);
    if (counters.size >= MAX_SERIES && !counters.has(key)) throw v1Error("RESOURCE_EXHAUSTED", "counter series limit reached");
    const cur = counters.get(key) ?? { count: 0, last: at };
    cur.count += delta; cur.last = at;
    counters.set(key, cur);
    return { name, count: cur.count };
  }

  function setGauge(name, { labels = {}, value, at = now } = {}) {
    if (!Number.isFinite(value)) throw v1Error("VALIDATION_ERROR", "gauge value must be finite");
    const key = keyOf("gauge", name, labels);
    if (gauges.size >= MAX_SERIES && !gauges.has(key)) throw v1Error("RESOURCE_EXHAUSTED", "gauge series limit reached");
    gauges.set(key, { value, last: at });
    return { name, value };
  }

  function observe(name, { labels = {}, value, at = now } = {}) {
    if (!Number.isFinite(value) || value < 0) throw v1Error("VALIDATION_ERROR", "observed value must be finite and >= 0");
    const key = keyOf("histogram", name, labels);
    if (histograms.size >= MAX_SERIES && !histograms.has(key)) throw v1Error("RESOURCE_EXHAUSTED", "histogram series limit reached");
    const cur = histograms.get(key) ?? { buckets: new Array(HIST_BUCKETS.length).fill(0), count: 0, sum: 0, min: Infinity, max: -Infinity, last: at };
    cur.count += 1; cur.sum += value;
    cur.min = Math.min(cur.min, value); cur.max = Math.max(cur.max, value);
    let bi = HIST_BUCKETS.findIndex((b) => value <= b);
    if (bi === -1) bi = HIST_BUCKETS.length - 1;
    cur.buckets[bi] += 1;
    histograms.set(key, cur);
    return { name, count: cur.count };
  }

  function snapshot() {
    return {
      counters: [...counters.entries()].map(([key, v]) => ({ key, count: v.count, last: v.last })),
      gauges: [...gauges.entries()].map(([key, v]) => ({ key, value: v.value, last: v.last })),
      histograms: [...histograms.entries()].map(([key, v]) => ({ key, count: v.count, sum: v.sum, min: v.min === Infinity ? null : v.min, max: v.max === -Infinity ? null : v.max, buckets: [...v.buckets], bucketEdges: [...HIST_BUCKETS], last: v.last })),
      series: counters.size + gauges.size + histograms.size,
    };
  }

  function reset() { counters.clear(); gauges.clear(); histograms.clear(); }

  return { increment, setGauge, observe, snapshot, reset, buckets: [...HIST_BUCKETS] };
}

// Domain hooks: record metrics from v1 runtime events. Each hook is additive
// and never throws on recording failure of the *business* path (metrics are
// best-effort; the caller's transaction is unaffected).
export function recordEgressMetric(metrics, decision, { classification = "UNKNOWN", destinationKind = "unknown", at = Date.now() } = {}) {
  if (!metrics || typeof metrics.increment !== "function") throw v1Error("VALIDATION_ERROR", "metrics required");
  metrics.increment("egress.decisions", { labels: { decision: decision?.decision ?? "unknown", classification, destinationKind }, delta: 1, at });
  if (decision?.decision === "deny") metrics.increment("egress.denials", { labels: { reasonCode: decision.reasonCode ?? "unknown", classification }, delta: 1, at });
}

export function recordAbuseMetric(metrics, abuseEvent, { at = Date.now() } = {}) {
  if (!metrics || typeof metrics.increment !== "function") throw v1Error("VALIDATION_ERROR", "metrics required");
  metrics.increment("abuse.events", { labels: { kind: abuseEvent?.kind ?? "unknown", severity: abuseEvent?.severity ?? "low" }, delta: 1, at });
}

export function recordCostMetric(metrics, { kind, amount, taskId = null, at = Date.now() } = {}) {
  if (!metrics || typeof metrics.observe !== "function") throw v1Error("VALIDATION_ERROR", "metrics required");
  metrics.increment("cost.entries", { labels: { kind: kind ?? "unknown" }, delta: 1, at });
  metrics.observe("cost.amounts", { labels: { kind: kind ?? "unknown" }, value: Number(amount) || 0, at });
}

export function recordTaskMetric(metrics, { from = null, to, status = null, at = Date.now() } = {}) {
  if (!metrics || typeof metrics.increment !== "function") throw v1Error("VALIDATION_ERROR", "metrics required");
  metrics.increment("task.transitions", { labels: { from: from ?? "none", to: to ?? "unknown" }, delta: 1, at });
  if (status) metrics.setGauge("task.status", { labels: { status }, value: 1, at });
}

export function recordApprovalMetric(metrics, { state, action = "unknown", at = Date.now() } = {}) {
  if (!metrics || typeof metrics.increment !== "function") throw v1Error("VALIDATION_ERROR", "metrics required");
  metrics.increment("approvals", { labels: { state: state ?? "unknown", action }, delta: 1, at });
}

// Auditable operational summary: the evidence base for self-improvement cycles.
// When a db is provided the summary is appended to the audit chain (tamper-evident);
// without a db the summary remains valid (metrics are best-effort by design).
export function summarizeRuntime(metrics, { db = null, now = Date.now(), actor = "observability" } = {}) {
  if (!metrics || typeof metrics.snapshot !== "function") throw v1Error("VALIDATION_ERROR", "metrics required");
  const snap = metrics.snapshot();
  const totalDenials = snap.counters.filter((c) => c.key.startsWith("counter:egress.denials")).reduce((a, c) => a + c.count, 0);
  const totalAbuse = snap.counters.filter((c) => c.key.startsWith("counter:abuse.events")).reduce((a, c) => a + c.count, 0);
  const totalTransitions = snap.counters.filter((c) => c.key.startsWith("counter:task.transitions")).reduce((a, c) => a + c.count, 0);
  const summary = {
    generated_at: now,
    series: snap.series,
    egress_denials: totalDenials,
    abuse_events: totalAbuse,
    task_transitions: totalTransitions,
    counters: snap.counters.length,
    gauges: snap.gauges.length,
    histograms: snap.histograms.length,
    histogram_edges: snap.histograms.length ? snap.histograms[0].bucketEdges : [],
  };
  if (db) {
    appendAuditV1(db, { actor, role: "observability", action: "runtime.summary", targetRef: "runtime", decision: "recorded", detail: { series: snap.series, egress_denials: totalDenials, abuse_events: totalAbuse }, ts: now });
  }
  return summary;
}