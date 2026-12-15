// Provider adapter contract (WS-03). An adapter is a record of declared
// capabilities plus bound operations. Operations an adapter does not declare
// are refused explicitly — never silently faked, never hardcoded as available.
// Concrete provider adapters (D1, R2, tunnels, compute hosts) are implemented
// only after G2 qualifies a node; this module is the contract they must meet.

export const ADAPTER_OPERATIONS = [
  "health", "discover", "provision", "deploy", "shutdown", "restart",
  "storage", "snapshot", "restore", "network", "logs", "metrics",
  "quota", "classifyFailure",
];

export class UnsupportedCapability extends Error {
  constructor(adapterId, op) {
    super(`adapter ${adapterId} does not declare capability: ${op}`);
    this.name = "UnsupportedCapability";
  }
}

/**
 * Build an adapter handle from a manifest:
 * { id, providerId, capabilities: { <op>: true|false }, impl: { <op>: fn } }
 * impl entries for undeclared capabilities are ignored (cannot be called).
 */
export function createAdapter({ id, providerId, capabilities = {}, impl = {} }) {
  for (const op of Object.keys(capabilities)) {
    if (!ADAPTER_OPERATIONS.includes(op)) throw new TypeError(`unknown adapter operation: ${op}`);
  }
  const declared = ADAPTER_OPERATIONS.filter((op) => capabilities[op] === true);
  const handle = { id, providerId, capabilities: declared };
  for (const op of ADAPTER_OPERATIONS) {
    handle[op] = async (...args) => {
      if (!declared.includes(op)) throw new UnsupportedCapability(id, op);
      if (typeof impl[op] !== "function") throw new UnsupportedCapability(id, op);
      return impl[op](...args);
    };
  }
  return handle;
}

/** Health/quota probes are mandatory for eligibility; missing => ineligible. */
export function adapterEligibleForScheduling(adapter) {
  // Fail closed on malformed adapters: a missing capability list means
  // ineligible (§7 B5) — never a TypeError escaping into dispatch.
  return Array.isArray(adapter?.capabilities) && adapter.capabilities.includes("health") && adapter.capabilities.includes("quota");
}
