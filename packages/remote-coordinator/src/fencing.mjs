// Layered-fencing promotion evaluator (WS-07). Pure decision logic encoding
// SPLIT_BRAIN_AND_FENCING_SPECIFICATION.md §3: a ledger epoch alone never
// authorizes promotion. No I/O, no claims about any real node.

/**
 * inputs (each must be exactly `true` — truthy strings/objects are NOT proofs):
 *  leaseExpiredOrRevoked - the previous writer lease is expired or revoked
 *  guardProof      - node fencing guard attests daemon stopped (L2)
 *  hostProof       - host termination demonstrated via adapter (L3)
 *  ingressRevoked  - old route/endpoint revoked or cut over (L4)
 *  epochIncremented- ledger epoch CAS-increment succeeded (L1)
 *  snapshotVerified- restore_verified=1 snapshot of correct lineage (L5)
 *
 * This evaluator verifies proof SHAPE. Provenance is the caller's obligation
 * at wiring time (G3). Freshness: when the caller supplies freshness options
 * ({ now, maxProofAgeMs }) or per-proof *At timestamps, every relied-upon
 * proof must carry a finite timestamp within [now - maxProofAgeMs, now];
 * stale, future, malformed, or missing timestamps fail closed. Without
 * freshness options the legacy shape-only behavior applies (callers at G3
 * must pass options — a shape-only pass is never readiness evidence).
 * Absent/malformed input fails closed, never throws.
 */
const PROOF_TS_FIELDS = [
  ["leaseExpiredOrRevoked", "leaseExpiredOrRevokedAt"],
  ["guardProof", "guardProofAt"],
  ["hostProof", "hostProofAt"],
  ["ingressRevoked", "ingressRevokedAt"],
  ["epochIncremented", "epochIncrementedAt"],
  ["snapshotVerified", "snapshotVerifiedAt"],
];

export function evaluatePromotion(p, opts) {
  if (!p || typeof p !== "object") {
    return { allowed: false, action: "FAIL_CLOSED_NO_PROMOTE", missing: ["no-promotion-input"] };
  }
  const missing = [];
  if (p.leaseExpiredOrRevoked !== true) missing.push("previous writer lease not expired/revoked");
  if (!(p.guardProof === true || p.hostProof === true)) missing.push("demonstrable-inability: need guardProof or hostProof");
  if (p.ingressRevoked !== true) missing.push("ingress not revoked/cut over");
  if (p.epochIncremented !== true) missing.push("epoch not incremented");
  if (p.snapshotVerified !== true) missing.push("no verified snapshot of correct lineage");

  // Freshness enforcement (§7 B3): active when options are supplied or any
  // per-proof timestamp is present. Inability may be proven by either
  // guardProof or hostProof, so at least one of those timestamps (for the
  // proof(s) actually true) must be fresh.
  const hasTs = PROOF_TS_FIELDS.some(([, tsf]) => p[tsf] !== undefined);
  const freshnessRequested = opts !== undefined || hasTs;
  if (freshnessRequested) {
    const now = opts?.now;
    const maxAge = opts?.maxProofAgeMs;
    if (!Number.isFinite(now) || !Number.isFinite(maxAge) || maxAge <= 0) {
      missing.push("proof freshness options invalid (need finite now and positive maxProofAgeMs)");
    } else {
      const fresh = (ts) => Number.isFinite(ts) && ts <= now && ts >= now - maxAge;
      const rely = [];
      if (p.leaseExpiredOrRevoked === true) rely.push("leaseExpiredOrRevokedAt");
      if (p.guardProof === true) rely.push("guardProofAt");
      if (p.hostProof === true) rely.push("hostProofAt");
      if (p.ingressRevoked === true) rely.push("ingressRevokedAt");
      if (p.epochIncremented === true) rely.push("epochIncrementedAt");
      if (p.snapshotVerified === true) rely.push("snapshotVerifiedAt");
      // The inability proof needs at least one fresh timestamp among the
      // true inability proofs; individually relied-upon others must be fresh.
      const inabilityFresh = (p.guardProof === true && fresh(p.guardProofAt))
        || (p.hostProof === true && fresh(p.hostProofAt));
      if ((p.guardProof === true || p.hostProof === true) && !inabilityFresh) {
        missing.push("demonstrable-inability proof stale/missing timestamp");
      }
      for (const tsf of rely) {
        if (tsf === "guardProofAt" || tsf === "hostProofAt") continue; // handled above
        if (!fresh(p[tsf])) missing.push(`${tsf} stale/missing`);
      }
    }
  }
  if (missing.length > 0) {
    return { allowed: false, action: "FAIL_CLOSED_NO_PROMOTE", missing };
  }
  return { allowed: true, action: "PROMOTE", missing: [] };
}

/** Ordered promotion sequence (audit each step; stop at first failure). */
export const PROMOTION_SEQUENCE = [
  "verify-lease-expired-or-revoked",
  "prove-old-writer-cannot-serve (guard attestation or host termination)",
  "increment-epoch-cas",
  "restore-verified-snapshot-on-standby",
  "standby-guard-claims-new-epoch",
  "cutover-stable-endpoint",
  "revoke-old-node-credentials",
  "announce-new-writer",
];
