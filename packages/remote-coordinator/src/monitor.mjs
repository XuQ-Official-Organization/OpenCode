// Monitoring state derivation (WS-12). Fail-closed discipline: a missing,
// stale, or failed probe yields UNAVAILABLE — never silently NORMAL.
// Monitoring failure must not disable safety enforcement (quota/fencing).

import { quotaState } from "./quota.mjs";

export const DEFAULT_PROBE_TTL_MS = 10 * 60 * 1000; // 10 min; older probe = unknown

/**
 * Derive scheduler-ready provider state from probe records.
 * probes: [{ providerId, at, healthy, latencyMs, quota?: {used, limit} }]
 * Returns Map providerId -> { healthy, quotaState, probeAgeMs, source }
 */
export function deriveProviderStates(probes, now, ttlMs = DEFAULT_PROBE_TTL_MS) {
  const out = new Map();
  for (const p of probes) {
    const age = now - p.at;
    if (!Number.isFinite(age) || age < 0 || age > ttlMs) {
      out.set(p.providerId, { healthy: false, quotaState: "UNAVAILABLE", probeAgeMs: age, source: "stale-probe" });
      continue;
    }
    if (p.healthy !== true) {
      out.set(p.providerId, { healthy: false, quotaState: "UNAVAILABLE", probeAgeMs: age, source: "probe-failed" });
      continue;
    }
    let qs = "UNAVAILABLE"; // healthy probe without quota data is NOT assignable
    if (p.quota && Number.isFinite(p.quota.used) && p.quota.used >= 0 && Number.isFinite(p.quota.limit) && p.quota.limit > 0) {
      qs = quotaState(p.quota.used, p.quota.limit);
    }
    out.set(p.providerId, { healthy: true, quotaState: qs, probeAgeMs: age, source: "probe-ok" });
  }
  return out;
}

/** Providers absent from probes are unknown => UNAVAILABLE (fail closed). */
export function stateForProvider(states, providerId) {
  return states.get(providerId) ?? { healthy: false, quotaState: "UNAVAILABLE", probeAgeMs: null, source: "no-probe" };
}

/**
 * Quota trend projection (WS-12): linear fit over recent {at, used} samples
 * for one resource; returns burn rate and projected exhaustion time, or
 * nulls when there is insufficient/flat data. Pure — feeding it real samples
 * is the live prober's job (G3); projections never become NORMAL by default.
 */
export function quotaTrend(samples, { limit } = {}) {
  const pts = (samples ?? []).filter((s) => Number.isFinite(s.at) && Number.isFinite(s.used)).sort((a, b) => a.at - b.at);
  if (pts.length < 2 || !Number.isFinite(limit) || limit <= 0) {
    return { burnPerMs: null, projectedExhaustionAt: null, samples: pts.length };
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dt = last.at - first.at;
  if (dt <= 0) return { burnPerMs: null, projectedExhaustionAt: null, samples: pts.length };
  const burnPerMs = (last.used - first.used) / dt;
  if (burnPerMs <= 0) return { burnPerMs, projectedExhaustionAt: null, samples: pts.length };
  const remaining = limit - last.used;
  const projectedExhaustionAt = remaining <= 0 ? last.at : Math.round(last.at + remaining / burnPerMs);
  return { burnPerMs, projectedExhaustionAt, samples: pts.length };
}

/** Classify a failure for audit/recovery routing (WS-03 classifyFailure). */
export function classifyFailure(err) {
  const msg = String(err?.message ?? err ?? "");
  if (/quota|rate.?limit|429/i.test(msg)) return "QUOTA_EXHAUSTED";
  if (/unauthor|forbidden|401|403|token|credential/i.test(msg)) return "AUTH";
  if (/network|connect|timeout|unreachable|dns/i.test(msg)) return "NETWORK";
  if (/integrity|sha256|decrypt|corrupt/i.test(msg)) return "DATA_CORRUPTION";
  if (/not found|404|no such/i.test(msg)) return "NOT_FOUND";
  return "UNKNOWN";
}
