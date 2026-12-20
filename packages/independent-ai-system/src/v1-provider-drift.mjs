// v1 provider drift detection (§32): silent-degradation alarms over recorded
// quality samples. When a free upstream provider quietly downgrades quality
// (format adherence drop, error-rate rise, latency blowup, tool-call fidelity
// loss), drift is detected and enforcement suspends routing + escalates to the
// owner. Samples are recorded from probe/quality signals — no live network
// calls in this module ($0, deterministic over recorded data).
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";
import { suspendProvider } from "./v1-gateway.mjs";
import { enqueueOwnerAction } from "./v1-owner-queue.mjs";

export const DRIFT_THRESHOLDS = { adherence_drop: 0.15, error_rate_rise: 0.1, latency_rise_ratio: 0.5, fidelity_drop: 0.15 };

function finiteIn01(v) { return Number.isFinite(v) && v >= 0 && v <= 1; }

export function recordQualitySample(db, { id = newId("qs"), providerId, formatAdherence, errorRate, latencyMs, toolCallFidelity, now = Date.now(), actor = "drift-monitor" } = {}) {
  if (!providerId) throw v1Error("VALIDATION_ERROR", "providerId required");
  if (formatAdherence !== undefined && !finiteIn01(formatAdherence)) throw v1Error("VALIDATION_ERROR", "formatAdherence must be 0..1");
  if (errorRate !== undefined && !finiteIn01(errorRate)) throw v1Error("VALIDATION_ERROR", "errorRate must be 0..1");
  if (toolCallFidelity !== undefined && !finiteIn01(toolCallFidelity)) throw v1Error("VALIDATION_ERROR", "toolCallFidelity must be 0..1");
  if (latencyMs !== undefined && (!Number.isFinite(latencyMs) || latencyMs < 0)) throw v1Error("VALIDATION_ERROR", "latencyMs must be >= 0");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_provider_quality_samples(id,provider_id,format_adherence,error_rate,latency_ms,tool_call_fidelity,recorded_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, providerId, formatAdherence ?? null, errorRate ?? null, latencyMs ?? null, toolCallFidelity ?? null, now);
    appendAuditV1(db, { actor, role: "monitor", action: "drift.sample", targetRef: providerId, decision: "recorded", detail: { sample: id }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_provider_quality_samples WHERE id=?").get(id);
  });
}

// Compare the recent window against the earlier baseline. Fewer than 4 samples
// → insufficient data (honest: no drift verdict without evidence).
export function detectDrift(db, { providerId, windowSize = 10, thresholds = DRIFT_THRESHOLDS, now = Date.now() } = {}) {
  if (!providerId) throw v1Error("VALIDATION_ERROR", "providerId required");
  const rows = db.prepare("SELECT * FROM ioais_v1_provider_quality_samples WHERE provider_id=? ORDER BY recorded_at DESC, id DESC LIMIT ?").all(providerId, windowSize);
  if (rows.length < 4) return { providerId, drift: false, insufficient_data: true, samples: rows.length };
  const chronological = [...rows].reverse();
  const half = Math.floor(chronological.length / 2);
  const baseline = chronological.slice(0, half);
  const recent = chronological.slice(half);
  const avg = (list, key) => { const vals = list.map((r) => r[key]).filter((v) => v !== null && v !== undefined); return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null; };
  const signals = [];
  const bAdh = avg(baseline, "format_adherence"), rAdh = avg(recent, "format_adherence");
  if (bAdh !== null && rAdh !== null && bAdh - rAdh > thresholds.adherence_drop) signals.push({ signal: "adherence_drop", baseline: bAdh, recent: rAdh });
  const bErr = avg(baseline, "error_rate"), rErr = avg(recent, "error_rate");
  if (bErr !== null && rErr !== null && rErr - bErr > thresholds.error_rate_rise) signals.push({ signal: "error_rate_rise", baseline: bErr, recent: rErr });
  const bLat = avg(baseline, "latency_ms"), rLat = avg(recent, "latency_ms");
  if (bLat !== null && rLat !== null && bLat > 0 && (rLat - bLat) / bLat > thresholds.latency_rise_ratio) signals.push({ signal: "latency_rise", baseline: bLat, recent: rLat });
  const bFid = avg(baseline, "tool_call_fidelity"), rFid = avg(recent, "tool_call_fidelity");
  if (bFid !== null && rFid !== null && bFid - rFid > thresholds.fidelity_drop) signals.push({ signal: "fidelity_drop", baseline: bFid, recent: rFid });
  return { providerId, drift: signals.length > 0, signals, baseline_samples: baseline.length, recent_samples: recent.length, samples: rows.length };
}

// Enforcement: detected drift → suspend provider routing + high-urgency owner
// escalation. Idempotent-ish: suspending an already-suspended provider is fine.
export function enforceDriftPolicy(db, { providerId, windowSize = 10, now = Date.now(), actor = "drift-monitor", autoSuspend = true } = {}) {
  const detection = detectDrift(db, { providerId, windowSize, now });
  if (!detection.drift) return { ...detection, action: detection.insufficient_data ? "no_verdict_insufficient_data" : "none" };
  let suspended = false;
  if (autoSuspend) {
    try { suspendProvider(db, { providerId, reason: "drift_detected", now }); suspended = true; } catch (e) { if (e.code !== "NOT_FOUND") throw e; }
  }
  const item = enqueueOwnerAction(db, {
    kind: "policy_decision",
    title: `[drift] provider ${redactSafe(String(providerId), { maxLen: 60 })} silent degradation: ${detection.signals.map((s) => s.signal).join(",")}`,
    detail: { provider_id: providerId, signals: detection.signals, suspended },
    evidenceRefs: [`DRIFT:${providerId}:${detection.signals.length}`],
    urgency: "high", now, actor, role: "monitor",
  });
  appendAuditV1(db, { actor, role: "monitor", action: "drift.enforce", targetRef: providerId, decision: suspended ? "suspended" : "escalated", detail: { signals: detection.signals.length, owner_item: item.id }, ts: now });
  return { ...detection, action: suspended ? "suspended+escalated" : "escalated", owner_item_id: item.id };
}