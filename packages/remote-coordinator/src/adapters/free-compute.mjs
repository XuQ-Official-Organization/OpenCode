// Free compute provider adapter (WS-03, multi-provider federation).
//
// Builds on the generic adapter contract (src/adapters.mjs) with compute-
// specific operations: health, discover, provision, deploy, shutdown,
// restart, logs, metrics, quota, classifyFailure. Concrete implementations
// for Render, Koyeb, etc. are injected as `impl` functions by the operator
// at G3/G6 (live credentials never committed, never from chat). Until then
// the adapter is exercised with labeled doubles (L2/L3-local).
//
// Fail-closed: undeclared capabilities throw UnsupportedCapability; a health
// probe failure maps to UNAVAILABLE, never silently healthy.

import { createAdapter, UnsupportedCapability, ADAPTER_OPERATIONS } from "../adapters.mjs";
import { classifyFailure } from "../monitor.mjs";
import { quotaState } from "../quota.mjs";

// Compute operations beyond the generic adapter contract.
export const COMPUTE_OPERATIONS = [
  "health", "discover", "provision", "deploy", "shutdown", "restart",
  "logs", "metrics", "quota", "classifyFailure",
];

/**
 * Build a free compute adapter.
 * @param {object} opts
 *   id: adapter id (required)
 *   providerId: provider record id (required)
 *   capabilities: object mapping COMPUTE_OPERATIONS -> boolean (required; at least health)
 *   impl: object mapping COMPUTE_OPERATIONS -> async function (declared ops only)
 */
export function createComputeAdapter({ id, providerId, capabilities = {}, impl = {} } = {}) {
  if (!id || typeof id !== "string") throw new TypeError("compute adapter id required");
  if (!providerId || typeof providerId !== "string") throw new TypeError("providerId required");
  const invalid = Object.keys(capabilities).filter((op) => !COMPUTE_OPERATIONS.includes(op));
  if (invalid.length > 0) throw new TypeError(`unknown compute operations: ${invalid.join(", ")}`);
  if (capabilities.health !== true) throw new TypeError("compute adapter must declare health capability");
  return createAdapter({ id, providerId, capabilities, impl });
}

/**
 * Default health probe implementation: calls impl.health() and normalizes to
 * { healthy: boolean, latencyMs: number|null, quota?: {used, limit}, error?: string }.
 * Never throws; failures map to healthy=false.
 */
export async function defaultHealthProbe(impl) {
  const start = Date.now();
  try {
    const r = await impl.health();
    const latencyMs = Date.now() - start;
    if (!r || typeof r !== "object") return { healthy: false, latencyMs, error: "malformed-health" };
    const healthy = r.healthy === true && (r.circuitState !== "OPEN");
    const quota = r.quota && Number.isFinite(r.quota.used) && Number.isFinite(r.quota.limit) && r.quota.limit > 0
      ? { used: r.quota.used, limit: r.quota.limit }
      : null;
    return { healthy, latencyMs, quota, error: r.error || null };
  } catch (e) {
    return { healthy: false, latencyMs: Date.now() - start, error: classifyFailure(e) };
  }
}

/**
 * Default quota sampler: calls impl.quota() and returns quotaState or
 * "UNAVAILABLE" if unmeasurable. Never throws.
 */
export async function defaultQuotaSample(impl) {
  try {
    const r = await impl.quota();
    if (!r || typeof r !== "object") return "UNAVAILABLE";
    if (Number.isFinite(r.used) && r.used >= 0 && Number.isFinite(r.limit) && r.limit > 0) {
      return quotaState(r.used, r.limit);
    }
    return "UNAVAILABLE";
  } catch {
    return "UNAVAILABLE";
  }
}

// COMPUTE_OPERATIONS is already exported as const above.