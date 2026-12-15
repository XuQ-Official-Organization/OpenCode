// Provider registry records + eligibility + independence (WS-02).
// A record is data, not evidence: qualification labels are set by humans from
// official sources (see PROVIDER_SELECTION_AND_TOPOLOGY.md), never auto-derived.

export const QUALIFICATIONS = new Set([
  "VERIFIED",
  "CONDITIONALLY QUALIFIED",
  "UNVERIFIED",
  "UNSUITABLE",
  "BLOCKED",
]);

// Free-service classes A-I (Master Prompt §4). E/G/H/I can never be assigned
// under the strict zero-paid-service policy.
export const FREE_CLASSES = new Set(["A", "B", "C", "D", "E", "F", "G", "H", "I"]);
export const STRICT_FORBIDDEN_CLASSES = new Set(["E", "G", "H", "I"]);

const REQUIRED = [
  "id", "type", "service", "workloadClasses", "qualification", "freeClass",
  "account", "region", "hostId",
];

export function validateProviderRecord(rec) {
  if (rec === null || typeof rec !== "object") throw new TypeError("provider record must be an object");
  for (const field of REQUIRED) {
    if (rec[field] === undefined || rec[field] === "") throw new TypeError(`provider record missing: ${field}`);
  }
  if (!QUALIFICATIONS.has(rec.qualification)) throw new TypeError(`unknown qualification: ${rec.qualification}`);
  if (!FREE_CLASSES.has(rec.freeClass)) throw new TypeError(`unknown freeClass: ${rec.freeClass}`);
  if (!Array.isArray(rec.workloadClasses) || rec.workloadClasses.length === 0) {
    throw new TypeError("workloadClasses must be a non-empty array");
  }
  return rec;
}

/**
 * Independence rule (Selection doc §4): two providers count as independent
 * backups/peers only if they share NO host, account, or region.
 * networkPath/storageSystem, when present on both, must also differ.
 */
export function areIndependent(a, b) {
  if (a.id === b.id) return false;
  for (const field of ["account", "region", "hostId", "networkPath", "storageSystem"]) {
    if (a[field] !== undefined && b[field] !== undefined && a[field] === b[field]) return false;
  }
  return true;
}

/** Providers eligible for a workload class under the strict policy. */
export function eligibleProviders(providers, workloadClass) {
  return providers
    .map(validateProviderRecord)
    .filter((p) => p.workloadClasses.includes(workloadClass))
    .filter((p) => p.qualification === "VERIFIED" || p.qualification === "CONDITIONALLY QUALIFIED")
    .filter((p) => !STRICT_FORBIDDEN_CLASSES.has(p.freeClass));
}
