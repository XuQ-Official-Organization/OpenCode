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
 * Independence rule (Selection doc §4 + Master Prompt §5.4): two providers
 * count as independent backups/peers only if validated failure-domain
 * evidence shows they share NO account, region, host, network path, storage
 * system, or control plane, and no upstream dependency.
 */
export const INDEPENDENCE_DOMAINS = ["account", "region", "hostId", "networkPath", "storageSystem", "controlPlane"];

/**
 * Independence (fail-closed): two providers count as independent peers only
 * when BOTH records carry complete, valid failure-domain evidence — account,
 * region, host, network path, storage system, and control plane all present
 * (non-empty strings) and pairwise different, plus upstreamDependencies
 * present on both as arrays of non-empty strings with NO shared entry (an
 * explicitly empty array asserts "no upstream dependencies" and is disjoint
 * with any other set). Missing/malformed evidence means the relationship is
 * UNKNOWN, and unknown is never counted as independent.
 */
export function areIndependent(a, b) {
  if (!a || typeof a !== "object" || !b || typeof b !== "object") return false;
  if (a.id === undefined || b.id === undefined || a.id === b.id) return false;
  for (const field of INDEPENDENCE_DOMAINS) {
    const av = a[field];
    const bv = b[field];
    if (typeof av !== "string" || av === "" || typeof bv !== "string" || bv === "") return false;
    if (av === bv) return false;
  }
  const ua = a.upstreamDependencies;
  const ub = b.upstreamDependencies;
  if (!Array.isArray(ua) || !Array.isArray(ub)) return false;
  const seen = new Set();
  for (const d of ua) {
    if (typeof d !== "string" || d.trim() === "") return false;
    seen.add(d);
  }
  for (const d of ub) {
    if (typeof d !== "string" || d.trim() === "" || seen.has(d)) return false;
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
