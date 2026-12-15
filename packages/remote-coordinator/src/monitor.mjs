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
    if (p.quota && Number.isFinite(p.quota.used) && Number.isFinite(p.quota.limit) && p.quota.limit > 0) {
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
