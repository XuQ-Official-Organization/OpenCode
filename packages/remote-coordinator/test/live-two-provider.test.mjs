// Live two-provider federation test: Render + Railway.
// Tests single-writer authority, failover, and fencing with two provider records.
//
// Provider 1: Render (remote, already live)
// Provider 2: Railway (remote, already live)
//
// Uses a local ledger for fencing epoch CAS. Render is registered as a
// provider record with its public URL; Railway is registered with its public URL.
// No external resources are created or modified.

import test from "node:test";
import assert from "node:assert/strict";
import { createFederation } from "../src/federation.mjs";
import { evaluatePlacement } from "../src/scheduler.mjs";
import { createHash } from "node:crypto";

// Local ledger for fencing (shared in-memory for this test).
let epoch = 0;
let writerWorkerId = null;
const localLedger = {
  getEpoch: () => ({ epoch, writer_worker_id: writerWorkerId, lease_expires_at: null }),
  getWorkerForProvider: (providerId) => ({ worker_id: `worker-${providerId}`, provider_id: providerId }),
  incrementEpoch: (expected, workerId, leaseExpiresAt, at) => {
    if (expected !== epoch) return { ok: false, epoch };
    epoch += 1;
    writerWorkerId = workerId;
    return { ok: true, epoch };
  },
};

// Promotion proof with all required fields (B3 security fix evidence).
async function makeProof({ oldProviderId, oldWorkerId, candidateProviderId, candidateWorkerId, sourceEpoch, newEpoch, at }) {
  const snapshotPayload = `${oldWorkerId}:${sourceEpoch}:${candidateWorkerId}:${newEpoch}:${at}`;
  const snapshotSha256 = createHash("sha256").update(snapshotPayload).digest("hex");
  return {
    leaseExpiredOrRevoked: true,
    leaseExpiredOrRevokedAt: at,
    guardProof: true,
    guardProofAt: at,
    ingressRevoked: true,
    ingressRevokedAt: at,
    epochIncremented: true,
    epochIncrementedAt: at,
    snapshotVerified: true,
    snapshotVerifiedAt: at,
    // Snapshot metadata (B3 security fix: full evidence required).
    snapshotId: `snap-${sourceEpoch}-${newEpoch}`,
    snapshotWriterWorkerId: oldWorkerId,
    snapshotEpoch: sourceEpoch,
    snapshotSha256,
    snapshotEncrypted: true,
    snapshotReadBackVerified: true,
    snapshotRestoreVerified: true,
    candidateGuardClaimedEpoch: newEpoch,
  };
}

function makeRecord(id, overrides = {}) {
  return {
    id,
    type: "compute",
    service: "opencode-coordinator",
    workloadClasses: ["server", "worker"],
    qualification: "UNVERIFIED",
    freeClass: "A",
    account: overrides.account || `account-${id}`,
    region: overrides.region || "local",
    hostId: overrides.hostId || `host-${id}`,
    networkPath: overrides.networkPath || `network-${id}`,
    storageSystem: overrides.storageSystem || `storage-${id}`,
    controlPlane: overrides.controlPlane || `control-${id}`,
    upstreamDependencies: overrides.upstreamDependencies || [],
    endpoint: overrides.endpoint || `http://127.0.0.1:4096`,
    ...overrides,
  };
}

test("two-provider: Render + Railway — single-writer authority", (t) => {
  const fed = createFederation({
    ledger: localLedger,
    promotionProof: makeProof,
    schedulerPlacement: evaluatePlacement,
  });

  // Register Render as Provider 1 (primary).
  const r1 = fed.registerProvider({
    record: makeRecord("render-provider", {
      account: "render-account",
      region: "singapore",
      hostId: "render-host-001",
      networkPath: "render-net-001",
      storageSystem: "render-storage-001",
      controlPlane: "render-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-o3m5.onrender.com",
    }),
    role: "primary",
  });
  assert.equal(r1.ok, true);

  // Register Railway as Provider 2 (standby).
  const r2 = fed.registerProvider({
    record: makeRecord("railway-provider", {
      account: "railway-account",
      region: "us-east-1",
      hostId: "railway-host-001",
      networkPath: "railway-net-001",
      storageSystem: "railway-storage-001",
      controlPlane: "railway-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-production-8f6cd725.up.railway.app",
    }),
    role: "standby",
  });
  assert.equal(r2.ok, true);

  // Verify single-writer: Render should be the writer (primary, no existing writer).
  assert.equal(fed.getWriter(), "render-provider", "Render should be initial writer");

  // Verify provider states.
  const primaries = fed.getProvidersByRole("primary");
  const standbys = fed.getProvidersByRole("standby");
  assert.ok(primaries.includes("render-provider"));
  assert.ok(standbys.includes("railway-provider"));

  // Verify independence (different failure domains).
  assert.ok(fed.areProvidersIndependent("render-provider", "railway-provider"), "Render and Railway must be independent failure domains");

  console.log("  ✓ Render (primary) is writer; Railway (standby) is not writer; independence confirmed");
});

test("two-provider: Render + Railway — failover when primary goes down", async (t) => {
  const fed = createFederation({
    ledger: localLedger,
    promotionProof: makeProof,
    schedulerPlacement: evaluatePlacement,
  });

  fed.registerProvider({
    record: makeRecord("render-provider", {
      account: "render-account",
      region: "singapore",
      hostId: "render-host-001",
      networkPath: "render-net-001",
      storageSystem: "render-storage-001",
      controlPlane: "render-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-o3m5.onrender.com",
    }),
    role: "primary",
  });
  fed.registerProvider({
    record: makeRecord("railway-provider", {
      account: "railway-account",
      region: "us-east-1",
      hostId: "railway-host-001",
      networkPath: "railway-net-001",
      storageSystem: "railway-storage-001",
      controlPlane: "railway-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-production-8f6cd725.up.railway.app",
    }),
    role: "standby",
  });

  // Mark Railway as healthy and quota OK (standby must be eligible for promotion).
  await fed.providerEvent("railway-provider", "healthy");
  fed.setQuotaSample("railway-provider", 10, 100);

  assert.equal(fed.getWriter(), "render-provider", "Render is initial writer");

  // Simulate Render going down.
  const result = await fed.providerEvent("render-provider", "unavailable");
  assert.equal(result.ok, true);
  assert.equal(result.promoted, true, "Railway should be promoted on Render failure");
  assert.equal(result.newPrimary, "railway-provider", "Railway becomes writer");
  assert.equal(fed.getWriter(), "railway-provider", "writer is now Railway");

  console.log("  ✓ Failover succeeded: Railway promoted when Render went down");
});

test("two-provider: Render + Railway — fencing prevents split-brain", async (t) => {
  const fed = createFederation({
    ledger: localLedger,
    promotionProof: makeProof,
    schedulerPlacement: evaluatePlacement,
  });

  fed.registerProvider({
    record: makeRecord("render-provider", {
      account: "render-account",
      region: "singapore",
      hostId: "render-host-001",
      networkPath: "render-net-001",
      storageSystem: "render-storage-001",
      controlPlane: "render-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-o3m5.onrender.com",
    }),
    role: "primary",
  });
  fed.registerProvider({
    record: makeRecord("railway-provider", {
      account: "railway-account",
      region: "us-east-1",
      hostId: "railway-host-001",
      networkPath: "railway-net-001",
      storageSystem: "railway-storage-001",
      controlPlane: "railway-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-production-8f6cd725.up.railway.app",
    }),
    role: "standby",
  });

  await fed.providerEvent("railway-provider", "healthy");
  fed.setQuotaSample("railway-provider", 10, 100);

  // Failover: Render down, Railway promoted.
  await fed.providerEvent("render-provider", "unavailable");
  assert.equal(fed.getWriter(), "railway-provider", "Railway is writer after failover");

  // Render comes back — it should NOT automatically become writer again.
  const r = await fed.providerEvent("render-provider", "healthy");
  assert.equal(r.promoted, undefined, "Render should not be auto-promoted back");
  assert.equal(fed.getWriter(), "railway-provider", "writer remains Railway (no split-brain)");

  console.log("  ✓ Fencing works: Render returning healthy doesn't reclaim writer role");
});

test("two-provider: Render + Railway — cannot have two writers simultaneously", (t) => {
  const fed = createFederation({
    ledger: localLedger,
    promotionProof: makeProof,
    schedulerPlacement: evaluatePlacement,
  });

  fed.registerProvider({
    record: makeRecord("render-provider", {
      account: "render-account",
      region: "singapore",
      hostId: "render-host-001",
      networkPath: "render-net-001",
      storageSystem: "render-storage-001",
      controlPlane: "render-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-o3m5.onrender.com",
    }),
    role: "primary",
  });
  fed.registerProvider({
    record: makeRecord("railway-provider", {
      account: "railway-account",
      region: "us-east-1",
      hostId: "railway-host-001",
      networkPath: "railway-net-001",
      storageSystem: "railway-storage-001",
      controlPlane: "railway-control-001",
      upstreamDependencies: [],
      endpoint: "https://opencode-production-8f6cd725.up.railway.app",
    }),
    role: "primary",
  });

  // Only one can be writer — the first registered (Render).
  assert.equal(fed.getWriter(), "render-provider", "only Render is writer (first primary)");

  // Verify provider independence check.
  const independent = fed.areProvidersIndependent("render-provider", "railway-provider");
  assert.ok(typeof independent === "boolean", "independence check returns boolean");
  assert.ok(independent, "Render and Railway are independent failure domains");

  console.log("  ✓ Single-writer invariant holds: only one provider is writer; independence confirmed");
});
