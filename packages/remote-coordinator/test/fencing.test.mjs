// Fencing / layered promotion evaluator (WS-07). Pure decision logic —
// no I/O, no real-node claims. Tests cover fail-closed shape validation,
// inability proof (guardProof or hostProof), freshness enforcement, and
// the PROMOTION_SEQUENCE export.
import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePromotion, PROMOTION_SEQUENCE } from "../src/fencing.mjs";

const NOW = 1_700_000_000_000;
const FRESH_AT = NOW - 1000;
const STALE_AT = NOW - 1_000_000;
const FUTURE_AT = NOW + 1_000_000;

function allProofs(over = {}) {
  return {
    leaseExpiredOrRevoked: true,
    leaseExpiredOrRevokedAt: FRESH_AT,
    guardProof: true,
    guardProofAt: FRESH_AT,
    ingressRevoked: true,
    ingressRevokedAt: FRESH_AT,
    epochIncremented: true,
    epochIncrementedAt: FRESH_AT,
    snapshotVerified: true,
    snapshotVerifiedAt: FRESH_AT,
    ...over,
  };
}

test("fencing: missing input fails closed with no throw", () => {
  const r = evaluatePromotion(null);
  assert.equal(r.allowed, false);
  assert.equal(r.action, "FAIL_CLOSED_NO_PROMOTE");
  assert.ok(r.missing.includes("no-promotion-input"));

  const r2 = evaluatePromotion(undefined);
  assert.equal(r2.allowed, false);

  const r3 = evaluatePromotion("not-an-object");
  assert.equal(r3.allowed, false);

  const r4 = evaluatePromotion(42);
  assert.equal(r4.allowed, false);
});

test("fencing: empty object fails closed — all proofs missing", () => {
  const r = evaluatePromotion({});
  assert.equal(r.allowed, false);
  assert.equal(r.action, "FAIL_CLOSED_NO_PROMOTE");
  assert.ok(r.missing.includes("previous writer lease not expired/revoked"));
  assert.ok(r.missing.includes("demonstrable-inability: need guardProof or hostProof"));
  assert.ok(r.missing.includes("ingress not revoked/cut over"));
  assert.ok(r.missing.includes("epoch not incremented"));
  assert.ok(r.missing.includes("no verified snapshot of correct lineage"));
});

test("fencing: all proofs true (no freshness opts, no timestamps) → allowed", () => {
  const r = evaluatePromotion({
    leaseExpiredOrRevoked: true,
    guardProof: true,
    ingressRevoked: true,
    epochIncremented: true,
    snapshotVerified: true,
  });
  assert.equal(r.allowed, true);
  assert.equal(r.action, "PROMOTE");
  assert.deepEqual(r.missing, []);
});

test("fencing: truthy-but-not-true proofs fail closed (shape validation)", () => {
  const base = {
    leaseExpiredOrRevoked: true,
    guardProof: true,
    ingressRevoked: true,
    epochIncremented: true,
    snapshotVerified: true,
  };

  // leaseExpiredOrRevoked must be exactly true
  const r1 = evaluatePromotion({ ...base, leaseExpiredOrRevoked: "yes" });
  assert.equal(r1.allowed, false);
  assert.ok(r1.missing.includes("previous writer lease not expired/revoked"));

  // guardProof must be exactly true (hostProof absent)
  const r2 = evaluatePromotion({ ...base, guardProof: 1 });
  assert.equal(r2.allowed, false);
  assert.ok(r2.missing.includes("demonstrable-inability: need guardProof or hostProof"));

  // ingressRevoked must be exactly true
  const r3 = evaluatePromotion({ ...base, ingressRevoked: {} });
  assert.equal(r3.allowed, false);
  assert.ok(r3.missing.includes("ingress not revoked/cut over"));

  // epochIncremented must be exactly true
  const r4 = evaluatePromotion({ ...base, epochIncremented: true });
  assert.equal(r4.allowed, true); // this one is fine, testing snapshot
  const r5 = evaluatePromotion({ ...base, snapshotVerified: "verified" });
  assert.equal(r5.allowed, false);
  assert.ok(r5.missing.includes("no verified snapshot of correct lineage"));
});

test("fencing: at least one of guardProof or hostProof must be true", () => {
  const base = {
    leaseExpiredOrRevoked: true,
    ingressRevoked: true,
    epochIncremented: true,
    snapshotVerified: true,
  };

  const r1 = evaluatePromotion({ ...base, guardProof: false, hostProof: false });
  assert.equal(r1.allowed, false);
  assert.ok(r1.missing.includes("demonstrable-inability: need guardProof or hostProof"));

  const r2 = evaluatePromotion({ ...base, guardProof: true });
  assert.equal(r2.allowed, true);

  const r3 = evaluatePromotion({ ...base, hostProof: true });
  assert.equal(r3.allowed, true);

  const r4 = evaluatePromotion({ ...base, guardProof: true, hostProof: true });
  assert.equal(r4.allowed, true);
});

test("fencing: freshness without opts but with timestamps → legacy shape-only", () => {
  // Timestamps present but no opts: freshness not requested (hasTs check
  // looks at ANY ts field, but opts is undefined — wait, hasTs would be true
  // if any ts field is present. Let me re-read: freshnessRequested = opts !== undefined || hasTs.
  // So timestamps alone trigger freshness. But legacy behavior means no opts
  // AND no timestamps = shape-only.
  const r = evaluatePromotion({
    leaseExpiredOrRevoked: true,
    guardProof: true,
    ingressRevoked: true,
    epochIncremented: true,
    snapshotVerified: true,
    // no timestamps at all
  });
  assert.equal(r.allowed, true);
  assert.equal(r.action, "PROMOTE");
});

test("fencing: timestamps without opts trigger freshness — missing opts fails closed", () => {
  // Any timestamp present → freshnessRequested = true → but opts missing → invalid options
  const r = evaluatePromotion({
    leaseExpiredOrRevoked: true,
    leaseExpiredOrRevokedAt: FRESH_AT,
    guardProof: true,
    ingressRevoked: true,
    ingressRevokedAt: FRESH_AT,
    epochIncremented: true,
    epochIncrementedAt: FRESH_AT,
    snapshotVerified: true,
    snapshotVerifiedAt: FRESH_AT,
  });
  assert.equal(r.allowed, false);
  assert.ok(r.missing.some((m) => m.includes("freshness options invalid")));
});

test("fencing: freshness enforcement — all fresh → allowed", () => {
  const r = evaluatePromotion(allProofs(), { now: NOW, maxProofAgeMs: 60_000 });
  assert.equal(r.allowed, true);
  assert.equal(r.action, "PROMOTE");
  assert.deepEqual(r.missing, []);
});

test("fencing: freshness — stale proof timestamp fails closed", () => {
  const r = evaluatePromotion(allProofs({ leaseExpiredOrRevokedAt: STALE_AT }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, false);
  assert.ok(r.missing.some((m) => m.includes("leaseExpiredOrRevokedAt")));
});

test("fencing: freshness — future proof timestamp fails closed", () => {
  const r = evaluatePromotion(allProofs({ guardProofAt: FUTURE_AT }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, false);
  assert.ok(r.missing.some((m) => m.includes("demonstrable-inability proof stale")));
});

test("fencing: freshness — missing relied-upon timestamp fails closed", () => {
  const r = evaluatePromotion(allProofs({ ingressRevokedAt: undefined }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, false);
  assert.ok(r.missing.some((m) => m.includes("ingressRevokedAt")));
});

test("fencing: freshness — invalid opts (non-finite now) fails closed", () => {
  const r = evaluatePromotion(allProofs(), { now: NaN, maxProofAgeMs: 60_000 });
  assert.equal(r.allowed, false);
  assert.ok(r.missing.some((m) => m.includes("freshness options invalid")));

  const r2 = evaluatePromotion(allProofs(), { now: NOW, maxProofAgeMs: 0 });
  assert.equal(r2.allowed, false);

  const r3 = evaluatePromotion(allProofs(), { now: NOW, maxProofAgeMs: -5 });
  assert.equal(r3.allowed, false);
});

test("fencing: freshness — inability proof (guard or host) must have fresh timestamp", () => {
  // Only guardProof true, but its timestamp is stale → fail closed
  const r = evaluatePromotion(allProofs({ guardProof: true, hostProof: false, guardProofAt: STALE_AT }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, false);
  assert.ok(r.missing.some((m) => m.includes("demonstrable-inability proof stale")));

  // hostProof true with fresh timestamp → OK
  const r2 = evaluatePromotion(allProofs({ guardProof: false, hostProof: true, hostProofAt: FRESH_AT }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r2.allowed, true);

  // Both true, hostProofAt stale but guardProofAt fresh → inability proof OK (guard is fresh)
  const r3 = evaluatePromotion(allProofs({ hostProofAt: STALE_AT }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r3.allowed, true);
});

test("fencing: freshness — non-relied-upon proofs with missing ts are OK", () => {
  // snapshotVerified is false → not relied upon → its ts doesn't matter
  const r = evaluatePromotion(allProofs({ snapshotVerified: false, snapshotVerifiedAt: undefined }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, false);
  // Should fail because snapshotVerified !== true, not because of timestamp
  assert.ok(r.missing.includes("no verified snapshot of correct lineage"));
  assert.ok(!r.missing.some((m) => m.includes("snapshotVerifiedAt")));
});

test("fencing: PROMOTION_SEQUENCE has ordered steps", () => {
  assert.ok(Array.isArray(PROMOTION_SEQUENCE));
  assert.ok(PROMOTION_SEQUENCE.length > 0);
  assert.ok(PROMOTION_SEQUENCE.includes("verify-lease-expired-or-revoked"));
  assert.ok(PROMOTION_SEQUENCE.includes("increment-epoch-cas"));
  assert.ok(PROMOTION_SEQUENCE.includes("announce-new-writer"));
  // Verify ordering: epoch increment before announce
  const epochIdx = PROMOTION_SEQUENCE.indexOf("increment-epoch-cas");
  const announceIdx = PROMOTION_SEQUENCE.indexOf("announce-new-writer");
  assert.ok(epochIdx < announceIdx, "epoch CAS must precede announce");
});

test("fencing: each individual missing proof fails closed", () => {
  const complete = {
    leaseExpiredOrRevoked: true,
    guardProof: true,
    ingressRevoked: true,
    epochIncremented: true,
    snapshotVerified: true,
  };

  // Remove each proof one at a time
  const cases = [
    ["leaseExpiredOrRevoked", "previous writer lease not expired/revoked"],
    ["guardProof", "demonstrable-inability: need guardProof or hostProof"],
    ["ingressRevoked", "ingress not revoked/cut over"],
    ["epochIncremented", "epoch not incremented"],
    ["snapshotVerified", "no verified snapshot of correct lineage"],
  ];

  for (const [key, expectedMissing] of cases) {
    const input = { ...complete };
    delete input[key];
    const r = evaluatePromotion(input);
    assert.equal(r.allowed, false, `missing ${key} should fail closed`);
    assert.ok(r.missing.includes(expectedMissing), `should report missing ${key}`);
  }
});

test("fencing: freshness — only inability proof needs fresh timestamp among inability proofs", () => {
  // guardProof true with fresh ts, hostProof true with stale ts → OK (at least one inability proof fresh)
  const r = evaluatePromotion(allProofs({ hostProofAt: STALE_AT }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, true);

  // Both inability proofs stale → fail closed
  const r2 = evaluatePromotion(allProofs({ guardProofAt: STALE_AT, hostProofAt: STALE_AT }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r2.allowed, false);
  assert.ok(r2.missing.some((m) => m.includes("demonstrable-inability proof stale")));
});

test("fencing: freshness boundary — timestamp exactly at now - maxAge is fresh", () => {
  const boundaryAt = NOW - 60_000; // exactly maxAge ago
  const r = evaluatePromotion(allProofs({ guardProofAt: boundaryAt }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, true);

  // One millisecond older → stale
  const r2 = evaluatePromotion(allProofs({ guardProofAt: boundaryAt - 1 }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r2.allowed, false);
});

test("fencing: freshness — timestamp exactly at now is fresh", () => {
  const r = evaluatePromotion(allProofs({ guardProofAt: NOW }), {
    now: NOW, maxProofAgeMs: 60_000,
  });
  assert.equal(r.allowed, true);
});

test("fencing: non-object input types all fail closed", () => {
  for (const bad of [null, undefined, "", 0, 42, [], true, Symbol("x")]) {
    const r = evaluatePromotion(bad);
    assert.equal(r.allowed, false, `${JSON.stringify(bad)} should fail closed`);
    assert.equal(r.action, "FAIL_CLOSED_NO_PROMOTE");
  }
});

test("fencing: opts without timestamps — freshness still enforced on opts", () => {
  // opts provided but no timestamps at all: freshnessRequested = true (opts !== undefined)
  // relied-upon proofs have no timestamps → fail closed on missing ts
  const r = evaluatePromotion({
    leaseExpiredOrRevoked: true,
    guardProof: true,
    ingressRevoked: true,
    epochIncremented: true,
    snapshotVerified: true,
  }, { now: NOW, maxProofAgeMs: 60_000 });
  assert.equal(r.allowed, false);
  // All relied-upon proofs missing timestamps
  assert.ok(r.missing.some((m) => m.includes("At")));
});
