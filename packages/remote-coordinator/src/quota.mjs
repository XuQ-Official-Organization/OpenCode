// Quota threshold states (WS-11). Pure functions; no I/O, no provider calls.
// States: NORMAL <70% · WARNING 70-85% · CRITICAL 85-100% · EXHAUSTED >=100%
// UNAVAILABLE is assigned by health/registry code, never derived from usage.

export const QUOTA_STATES = ["NORMAL", "WARNING", "CRITICAL", "EXHAUSTED", "UNAVAILABLE"];

export function quotaState(used, limit) {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0 || used < 0) {
    throw new TypeError("quotaState requires finite used>=0 and limit>0");
  }
  const ratio = used / limit;
  if (ratio >= 1) return "EXHAUSTED";
  if (ratio >= 0.85) return "CRITICAL";
  if (ratio >= 0.7) return "WARNING";
  return "NORMAL";
}

/** New work may be assigned only below CRITICAL. Writers already running are unaffected. */
export function isAssignable(state) {
  return state === "NORMAL" || state === "WARNING";
}

/** WARNING already triggers early redistribution of eligible (stateless/task) work. */
export function shouldRedistribute(state) {
  return state === "WARNING" || state === "CRITICAL" || state === "EXHAUSTED";
}
