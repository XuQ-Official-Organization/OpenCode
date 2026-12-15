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
  // Malformed inputs fail closed, never throw into dispatch: a non-array
  // probe list yields no states (every provider then reads UNAVAILABLE via
  // stateForProvider), unattributable entries are skipped, and an invalid
  // TTL marks every probe stale (NaN comparisons must never read as fresh).
  const ttlValid = Number.isFinite(ttlMs) && ttlMs >= 0;
  for (const p of Array.isArray(probes) ? probes : []) {
    if (!p || typeof p !== "object" || typeof p.providerId !== "string" || p.providerId.length === 0) continue;
    const age = now - p.at;
    if (!ttlValid || !Number.isFinite(age) || age < 0 || age > ttlMs) {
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
  const fallback = { healthy: false, quotaState: "UNAVAILABLE", probeAgeMs: null, source: "no-probe" };
  if (!states || typeof states.get !== "function") return fallback;
  const s = states.get(providerId);
  return s && typeof s === "object" ? s : fallback;
}

/**
 * Quota trend projection (WS-12): linear fit over recent {at, used} samples
 * for one resource; returns burn rate and projected exhaustion time, or
 * nulls when there is insufficient/flat data. Pure — feeding it real samples
 * is the live prober's job (G3); projections never become NORMAL by default.
 */
export function quotaTrend(samples, { limit } = {}) {
  const pts = (Array.isArray(samples) ? samples : [])
    .filter((s) => s && typeof s === "object" && Number.isFinite(s.at) && Number.isFinite(s.used) && s.used >= 0)
    .sort((a, b) => a.at - b.at);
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

export const CIRCUIT_STATES = new Set(["CLOSED", "OPEN", "HALF_OPEN"]);

/**
 * Provider circuit breaker (§6, WS-12): pure evaluation over a provider's
 * recent outcome events [{ at, ok }] (ok === true is a success; anything
 * else counts as a failure). Consecutive failures reset only on success.
 * At `failureThreshold` consecutive failures the breaker is OPEN until
 * lastFailureAt + cooldownMs, then HALF_OPEN (cooldown elapsed — a trial
 * may be admitted by explicit coordinator/operator policy, never silently
 * by placement). Fail-closed discipline matches the rest of monitoring:
 * malformed events/config or a missing/invalid `now` yield OPEN, never a
 * spurious CLOSED. A failed trial (new failure while HALF_OPEN-eligible)
 * re-opens with a fresh cooldown via the same rule. Returns
 * { state, consecutiveFailures, lastFailureAt, retryAfterAt, reason }.
 */
export function evaluateCircuitBreaker(events, { now, failureThreshold = 3, cooldownMs = 15 * 60 * 1000 } = {}) {
  const open = (reason, consecutiveFailures = 0, lastFailureAt = null) => ({
    state: "OPEN", consecutiveFailures, lastFailureAt, retryAfterAt: lastFailureAt == null ? null : lastFailureAt + cooldownMs, reason,
  });
  if (!Number.isFinite(now)) return open("invalid-now");
  if (!Number.isInteger(failureThreshold) || failureThreshold < 1 || !Number.isFinite(cooldownMs) || cooldownMs < 0) return open("invalid-config");
  if (!Array.isArray(events)) return open("malformed-events");
  const sorted = [];
  for (const e of events) {
    if (!e || typeof e !== "object" || !Number.isFinite(e.at)) return open("malformed-events");
    sorted.push(e);
  }
  sorted.sort((x, y) => x.at - y.at);
  let consecutive = 0;
  let lastFailureAt = null;
  for (const e of sorted) {
    if (e.ok === true) { consecutive = 0; lastFailureAt = null; }
    else { consecutive += 1; lastFailureAt = e.at; }
  }
  if (consecutive < failureThreshold) {
    return { state: "CLOSED", consecutiveFailures: consecutive, lastFailureAt, retryAfterAt: null, reason: "below-threshold" };
  }
  const retryAfterAt = lastFailureAt + cooldownMs;
  if (now < retryAfterAt) {
    return { state: "OPEN", consecutiveFailures: consecutive, lastFailureAt, retryAfterAt, reason: "failure-threshold-reached" };
  }
  return { state: "HALF_OPEN", consecutiveFailures: consecutive, lastFailureAt, retryAfterAt: null, reason: "cooldown-elapsed-trial-eligible" };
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
