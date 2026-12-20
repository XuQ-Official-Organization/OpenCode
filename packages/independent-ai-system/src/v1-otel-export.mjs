// v1 OTel-style trace export (§33): OpenTelemetry-shaped JSON export of
// session traces to LOCAL files (resourceSpans/scopeSpans/spans with
// traceId/spanId/timestamps/attributes). No network collector — $0 policy.
// Deterministic IDs derived from stored event IDs; payloads redacted.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { v1Error, redactSafe } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";
import { getSessionTrace } from "./v1-trace-replay.mjs";

function hexId(source, len) { return createHash("sha256").update(String(source)).digest("hex").slice(0, len); }
const ns = (ms) => String(BigInt(Math.trunc(ms)) * 1_000_000n);

export function sessionToOtelSpans(db, { sessionId, now = Date.now(), ownerScope = "owner" } = {}) {
  const trace = getSessionTrace(db, { sessionId, now, ownerScope });
  const traceId = hexId(`trace:${sessionId}`, 32);
  const taskSpanId = hexId(`task-root:${sessionId}`, 16);
  const spans = [];
  for (const task of trace.tasks) {
    const spanId = hexId(`span:task:${task.id}`, 16);
    spans.push({
      traceId, spanId, parentSpanId: taskSpanId, kind: 2, // SPAN_KIND_INTERNAL
      name: `task ${redactSafe(String(task.id), { maxLen: 60 })}`,
      startTimeUnixNano: ns(trace.events[0]?.emitted_at ?? now), endTimeUnixNano: ns(now),
      attributes: [
        { key: "ioais.task.id", value: { stringValue: redactSafe(String(task.id), { maxLen: 80 }) } },
        { key: "ioais.task.status", value: { stringValue: String(task.status ?? "unknown") } },
      ],
      status: { code: task.status === "completed" ? 1 : task.status === "failed" ? 2 : 0 },
    });
  }
  for (const ev of trace.events) {
    spans.push({
      traceId, spanId: hexId(`span:event:${ev.event_id}`, 16), parentSpanId: hexId(`span:task:${ev.task_id ?? sessionId}`, 16),
      kind: 1, name: redactSafe(String(ev.event_type ?? "event"), { maxLen: 100 }),
      startTimeUnixNano: ns(ev.emitted_at), endTimeUnixNano: ns(ev.emitted_at),
      attributes: [
        { key: "ioais.event.sequence", value: { intValue: String(Number(ev.sequence)) } },
        { key: "ioais.redaction", value: { stringValue: String(ev.redaction_level ?? "metadata") } },
      ],
      status: { code: 0 },
    });
  }
  return { traceId, taskSpanId, spans, events: trace.events.length, tasks: trace.tasks.length };
}

export function exportSessionTraces(db, { sessionId, outDir, now = Date.now(), actor = "otel-export", ownerScope = "owner" } = {}) {
  if (!sessionId) throw v1Error("VALIDATION_ERROR", "sessionId required");
  if (!outDir) throw v1Error("VALIDATION_ERROR", "outDir required");
  const { traceId, taskSpanId, spans } = sessionToOtelSpans(db, { sessionId, now, ownerScope });
  const payload = {
    resourceSpans: [{
      resource: { attributes: [{ key: "service.name", value: { stringValue: "ioais-v1" } }, { key: "ioais.schema", value: { stringValue: "otel-json/1" } }] },
      scopeSpans: [{ scope: { name: "ioais.traces", attributes: [] }, spans }],
    }],
  };
  mkdirSync(outDir, { recursive: true });
  const body = JSON.stringify(payload, null, 2);
  const path = resolve(outDir, `otel-${hexId(`export:${sessionId}:${now}`, 16)}.json`);
  writeFileSync(path, body);
  const digest = createHash("sha256").update(body).digest("hex");
  const manifestPath = resolve(dirname(path), `${path.slice(path.lastIndexOf("/") + 1)}.manifest.json`);
  writeFileSync(manifestPath, JSON.stringify({ session_id: sessionId, trace_id: traceId, root_span_id: taskSpanId, exported_at: now, digest, span_count: spans.length, exporter: redactSafe(String(actor), { maxLen: 100 }) }, null, 2));
  appendAuditV1(db, { actor, role: "observability", action: "otel.export", targetRef: traceId, decision: "exported", detail: { sessionId, spans: spans.length }, ts: now });
  return { path, manifest_path: manifestPath, trace_id: traceId, span_count: spans.length, digest };
}

export function verifyTraceExport({ exportPath, manifestPath } = {}) {
  if (!existsSync(exportPath)) return { ok: false, reason: "EXPORT_MISSING" };
  if (!existsSync(manifestPath)) return { ok: false, reason: "MANIFEST_MISSING" };
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const body = readFileSync(exportPath, "utf8");
    const digest = createHash("sha256").update(body).digest("hex");
    if (manifest.digest !== digest) return { ok: false, reason: "DIGEST_MISMATCH", digest };
    const parsed = JSON.parse(body);
    const spans = parsed.resourceSpans?.[0]?.scopeSpans?.[0]?.spans ?? [];
    return { ok: true, span_count: spans.length, trace_id: manifest.trace_id };
  } catch { return { ok: false, reason: "CORRUPT_EXPORT" }; }
}