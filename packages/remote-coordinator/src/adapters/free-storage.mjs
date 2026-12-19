// Free storage provider adapter (WS-03, multi-provider federation).
//
// Builds on the generic adapter contract (src/adapters.mjs) with storage-
// specific operations: snapshot, restore, list, delete, health, quota.
// Concrete implementations for Supabase, MongoDB Atlas, Turso, GitHub,
// etc. are injected as `impl` functions by the operator at G3/G6. Until
// then the adapter is exercised with labeled doubles (L2/L3-local).
//
// Fail-closed: undeclared capabilities throw UnsupportedCapability. Only
// ciphertext is ever stored — plaintext ledger bytes never leave the
// coordinator (encryption handled by backup.mjs).

import { createAdapter, UnsupportedCapability, ADAPTER_OPERATIONS } from "../adapters.mjs";

// Storage operations beyond the generic adapter contract.
export const STORAGE_OPERATIONS = [
  "health", "snapshot", "restore", "list", "delete", "quota", "classifyFailure",
];

/**
 * Build a free storage adapter.
 * @param {object} opts
 *   id: adapter id (required)
 *   providerId: provider record id (required)
 *   capabilities: object mapping STORAGE_OPERATIONS -> boolean (required; at least health)
 *   impl: object mapping STORAGE_OPERATIONS -> async function (declared ops only)
 */
export function createStorageAdapter({ id, providerId, capabilities = {}, impl = {} } = {}) {
  if (!id || typeof id !== "string") throw new TypeError("storage adapter id required");
  if (!providerId || typeof providerId !== "string") throw new TypeError("providerId required");
  const invalid = Object.keys(capabilities).filter((op) => !STORAGE_OPERATIONS.includes(op));
  if (invalid.length > 0) throw new TypeError(`unknown storage operations: ${invalid.join(", ")}`);
  if (capabilities.health !== true) throw new TypeError("storage adapter must declare health capability");
  return createAdapter({ id, providerId, capabilities, impl });
}

/**
 * Default health probe for storage adapters. Never throws.
 */
export async function defaultStorageHealthProbe(impl) {
  const start = Date.now();
  try {
    const r = await impl.health();
    const latencyMs = Date.now() - start;
    if (!r || typeof r !== "object") return { healthy: false, latencyMs, error: "malformed-health" };
    return { healthy: r.healthy === true, latencyMs, error: r.error || null };
  } catch (e) {
    return { healthy: false, latencyMs: Date.now() - start, error: "network" };
  }
}

// STORAGE_OPERATIONS is already exported as const above.