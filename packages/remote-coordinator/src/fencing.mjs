// Layered-fencing promotion evaluator (WS-07). Pure decision logic encoding
// SPLIT_BRAIN_AND_FENCING_SPECIFICATION.md §3: a ledger epoch alone never
// authorizes promotion. No I/O, no claims about any real node.

/**
 * inputs:
 *  guardProof      - node fencing guard attests daemon stopped (L2)
 *  hostProof       - host termination demonstrated via adapter (L3)
 *  ingressRevoked  - old route/endpoint revoked or cut over (L4)
 *  epochIncremented- ledger epoch CAS-increment succeeded (L1)
 *  snapshotVerified- restore_verified=1 snapshot of correct lineage (L5)
 */
export function evaluatePromotion(p) {
  const missing = [];
  if (!(p.guardProof || p.hostProof)) missing.push("demonstrable-inability: need guardProof or hostProof");
  if (!p.ingressRevoked) missing.push("ingress not revoked/cut over");
  if (!p.epochIncremented) missing.push("epoch not incremented");
  if (!p.snapshotVerified) missing.push("no verified snapshot of correct lineage");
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
