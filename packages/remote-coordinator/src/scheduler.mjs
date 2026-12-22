// Capability-aware workload scheduler (WS-05). Pure placement logic:
// given a workload and measured provider capabilities, return eligible
// placements or explicit rejection reasons. Never invents availability,
// never selects paid-class providers, never migrates unsafe workloads.

import { isAssignable } from "./quota.mjs";
import { FREE_CLASSES, STRICT_FORBIDDEN_CLASSES } from "./registry.mjs";

export const WORKLOAD_KINDS = new Set(["server", "worker", "ci", "backup", "monitoring", "recovery"]);

/**
 * Provider capability shape (measured/reported, never marketed):
 * { id, freeClass, healthy, persistentDisk, supportsDaemon, sleepPolicy,
 *   quotaState, archOk, daemonCapable, circuitState? }
 * circuitState is the monitor circuit-breaker evaluation
 * (evaluateCircuitBreaker): OPEN/HALF_OPEN/malformed values are rejected
 * here — placement never admits a half-open trial on its own; the
 * coordinator admits trials explicitly and feeds the outcome back as
 * events. Absent circuitState means no breaker evidence was supplied
 * (live wiring must supply it; absence is not evidence of health).
 * workloadClasses, when declared (e.g. a registry record wired straight
 * into placement), must be a non-empty array containing the workload
 * kind — malformed or mismatched declarations are rejected fail-closed.
 * When absent, the measured capability flags above govern (back-compat
 * for capability-shaped records).
 */
export function evaluatePlacement(workload, providers) {
  if (!WORKLOAD_KINDS.has(workload?.kind)) throw new TypeError(`unknown workload kind: ${workload?.kind}`);
  const needsDaemon = workload.kind === "server" || workload.kind === "worker";
  const selected = [];
  const rejections = [];
  // Malformed provider lists fail closed as "no providers" (degraded), never
  // an iterable-string walk or a TypeError escaping into dispatch.
  const providerList = Array.isArray(providers) ? providers : [];

  for (const p of providerList) {
    if (!p || typeof p !== "object") {
      rejections.push({ id: p?.id ?? null, reasons: ["provider record missing"] });
      continue;
    }
    const reasons = [];
    if (typeof p.id !== "string" || p.id.length === 0) reasons.push("provider id missing");
    if (!FREE_CLASSES.has(p.freeClass)) reasons.push("cost-policy: unknown free class");
    else if (STRICT_FORBIDDEN_CLASSES.has(p.freeClass)) reasons.push("cost-policy: forbidden free class");
    if (p.workloadClasses !== undefined) {
      if (!Array.isArray(p.workloadClasses) || p.workloadClasses.length === 0) reasons.push("capability: malformed workloadClasses");
      else if (!p.workloadClasses.includes(workload.kind)) reasons.push(`capability: workload class ${workload.kind} not supported`);
    }
    if (!p.healthy) reasons.push("unhealthy");
    if (p.circuitState === "OPEN") reasons.push("circuit-open");
    else if (p.circuitState === "HALF_OPEN") reasons.push("circuit-half-open");
    else if (p.circuitState !== undefined && p.circuitState !== "CLOSED") reasons.push("circuit-unknown");
    if (!isAssignable(p.quotaState)) reasons.push(`quota:${p.quotaState}`);
    if (needsDaemon) {
      if (!p.supportsDaemon) reasons.push("runtime: cannot run long-lived daemon");
      if (!p.persistentDisk) reasons.push("storage: no persistent disk");
      if (p.sleepPolicy !== "none") reasons.push("sleep: provider suspends idle processes");
      if (!p.archOk) reasons.push("cpu: arch/flags incompatible with pinned build");
    }
    if (workload.kind === "server" && !p.daemonCapable) reasons.push("server-role requires daemon-capable node");
    if (workload.kind === "backup" && !p.persistentDisk && p.storageKind !== "object") {
      reasons.push("backup requires durable object storage");
    }
    if (reasons.length === 0) selected.push(p.id);
    else rejections.push({ id: p.id, reasons });
  }
  // Fair scheduling (§7 B5): least-loaded eligible provider first, so
  // callers taking selected[0] (placement, migration) spread work instead
  // of hot-spotting the first-listed provider. A finite reported
  // activeTasks load sorts ascending; unknown load sorts last (never ahead
  // of a measured-idle provider). Stable when loads are equal/absent.
  const loadOf = (id) => {
    const p = providerList.find((x) => x?.id === id);
    return Number.isFinite(p?.activeTasks) && p.activeTasks >= 0 ? p.activeTasks : Number.POSITIVE_INFINITY;
  };
  selected.sort((a, b) => loadOf(a) - loadOf(b));
  return { selected, rejections, degraded: selected.length === 0 };
}

/**
 * Migration safety (WS-05/WS-07): the session-writer ("server" kind) is never
 * relocated by the scheduler on quota/health signals alone — promotion goes
 * through the fencing specification. Task work may move only with a checkpoint.
 */
export function migrationPlan(workload, placement) {
  if (workload?.kind === "server") {
    return { action: "PAUSE_AND_ALERT", reason: "writer relocation requires fencing protocol, not scheduler migration" };
  }
  // Malformed workload/placement can never REASSIGN (or throw into dispatch):
  // unknown kinds pause, and only an array-shaped placement with a real
  // destination plus a checkpoint may reassign.
  if (!WORKLOAD_KINDS.has(workload?.kind)) {
    return { action: "PAUSE", reason: "unknown workload kind; unsafe to migrate" };
  }
  if (!workload.checkpointRef) {
    return { action: "PAUSE", reason: "no checkpoint available; unsafe to migrate" };
  }
  if (!Array.isArray(placement?.selected) || placement.selected.length === 0) {
    return { action: "PAUSE", reason: "no eligible destination" };
  }
  return { action: "REASSIGN", destination: placement.selected[0] };
}

/**
 * Convert a WS-12 monitor snapshot into scheduler-compatible provider records.
 * Each record gains `healthy` (from providerStates), `quotaState`, and
 * `circuitState` (from circuitStates). Providers absent from the monitor
 * snapshot get circuitState "OPEN" (fail closed — no breaker evidence is
 * treated as unhealthy, never as CLOSED).
 * @param {object} snapshot — Monitor.snapshot() output
 * @param {Array} providers — provider records (must carry `id`)
 * @returns {Array} provider records with monitor-derived fields merged
 */
export function monitorToSchedulerProviders(snapshot, providers = []) {
  const providerStates = snapshot && snapshot.providerStates ? snapshot.providerStates : new Map();
  const circuitStates = snapshot && snapshot.circuitStates ? snapshot.circuitStates : new Map();
  return providers.map((p) => {
    if (!p || typeof p !== "object" || typeof p.id !== "string") return p;
    const ps = providerStates.get(p.id);
    const cs = circuitStates.get(p.id);
    return {
      ...p,
      healthy: ps && typeof ps === "object" ? ps.healthy === true : false,
      quotaState: ps && typeof ps === "object" ? ps.quotaState : "UNAVAILABLE",
      circuitState: cs && typeof cs === "object" ? cs.state : "OPEN",
    };
  });
}