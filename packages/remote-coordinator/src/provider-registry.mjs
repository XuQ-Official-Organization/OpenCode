// Multi-provider server tier registry (WS-02, WS-04).
//
// Defines the four server tiers and creates provider records with
// failure-domain independence evidence. Records start at UNVERIFIED
// qualification — the operator must upgrade to VERIFIED from official
// sources. No external calls, no credentials, no account creation.
//
// Server Tiers:
//   MAIN      - Single active writer per epoch. Handles all client traffic.
//               One writer at a time; fail-closed promotion via fencing.
//   PRIMARY   - Qualified to serve as Main writer. Eligible for promotion.
//               Maps to federation standby role until promoted.
//   BACKUP    - Standby receiving encrypted checkpoint copies.
//               Eligible for promotion to Main when current writer fails.
//   TEMPORARY - Short-lived burst/wake-on-demand host. Disposable.
//               No persistent state; sessions may be lost on termination.
//
// Provider Categories (fixed selection, scalable to 50+):
//   Render    - MAIN (active writer, spins down, ephemeral FS)
//   Railway   - BACKUP (standby, 500 MB persistent volume, receives checkpoints)
//             Promotable to MAIN via fenced failover when Render is down.
//   Instabox  - TEMPORARY (local sandbox, disposable, no public HTTPS endpoint)
//             NOT in Worker failover path — cannot receive HTTP traffic.

import { validateProviderRecord, areIndependent } from "./registry.mjs";

export const SERVER_TIERS = {
  MAIN: "main",
  PRIMARY: "primary",
  BACKUP: "backup",
  TEMPORARY: "temporary",
};

// Tier -> federation role mapping.
export const TIER_TO_FEDERATION_ROLE = {
  [SERVER_TIERS.MAIN]: "primary",
  [SERVER_TIERS.PRIMARY]: "standby",
  [SERVER_TIERS.BACKUP]: "standby",
  [SERVER_TIERS.TEMPORARY]: "worker",
};

// Failure-domain evidence for Render vs Railway.
// All six domains must be pairwise different for independence.
const RENDER_EVIDENCE = {
  account: "render-account",
  region: "singapore",
  hostId: "render-host-001",
  networkPath: "render-net-001",
  storageSystem: "render-ephemeral-001",
  controlPlane: "render-control-001",
  upstreamDependencies: [],
};

const RAILWAY_EVIDENCE = {
  account: "railway-account",
  region: "us-east-1",
  hostId: "railway-host-001",
  networkPath: "railway-net-001",
  storageSystem: "railway-volume-001",
  controlPlane: "railway-control-001",
  upstreamDependencies: [],
};

// Instabox is the local sandbox — NOT publicly reachable, NOT in Worker failover.
// Independence evidence is tracked but Instabox is never counted as an
// independent failover peer (no HTTP endpoint to route to).
const INSTABOX_EVIDENCE = {
  account: "instabox-local",
  region: "local",
  hostId: "instabox-sandbox-001",
  networkPath: "instabox-net-001",
  storageSystem: "instabox-ephemeral-001",
  controlPlane: "instabox-control-001",
  upstreamDependencies: [],
};

// Verify independence at module load (fail-fast if evidence is incomplete).
// Only Render vs Railway are checked — Instabox is not a failover peer.
const _INDEPENDENCE_OK = areIndependent(
  { id: "render.com", ...RENDER_EVIDENCE },
  { id: "railway.app", ...RAILWAY_EVIDENCE },
);
if (!_INDEPENDENCE_OK) {
  throw new Error(
    "provider-registry: Render and Railway independence evidence incomplete — " +
      "cannot count as independent peers for failover",
  );
}

/**
 * Build provider records for the fixed multi-provider selection.
 * Returns records ready for federation.registerProvider().
 *
 * @param {object} overrides — optional field overrides keyed by provider id
 * @returns {Map<string, object>} provider id -> provider record
 */
export function createFixedProviderRecords(overrides = {}) {
  const records = new Map();

  const renderRecord = validateProviderRecord({
    id: "render.com",
    type: "compute",
    service: "Render Free",
    workloadClasses: ["server", "worker", "backup", "monitoring"],
    qualification: "UNVERIFIED",
    freeClass: "B",
    account: RENDER_EVIDENCE.account,
    region: RENDER_EVIDENCE.region,
    hostId: RENDER_EVIDENCE.hostId,
    networkPath: RENDER_EVIDENCE.networkPath,
    storageSystem: RENDER_EVIDENCE.storageSystem,
    controlPlane: RENDER_EVIDENCE.controlPlane,
    upstreamDependencies: RENDER_EVIDENCE.upstreamDependencies,
    catalogId: "render.com",
    capabilities: new Set(["longLivedDaemon", "webhookIngress"]),
    documentedLimits:
      "512 MB RAM, spins down after inactivity, ephemeral filesystem on redeploy, 100 GB bandwidth/mo",
    sleepBehavior: "idle-spin-down",
    evidenceLevel: "L1",
    signupUrl: "https://render.com/docs/free",
    cardRequired: false,
    trialCredits: false,
    // Tier assignment
    tier: SERVER_TIERS.MAIN,
    federationRole: TIER_TO_FEDERATION_ROLE[SERVER_TIERS.MAIN],
    ...(overrides["render.com"] || {}),
  });

  const railwayRecord = validateProviderRecord({
    id: "railway.app",
    type: "compute",
    service: "Railway Free",
    workloadClasses: ["server", "worker", "backup", "monitoring"],
    qualification: "UNVERIFIED",
    freeClass: "B",
    account: RAILWAY_EVIDENCE.account,
    region: RAILWAY_EVIDENCE.region,
    hostId: RAILWAY_EVIDENCE.hostId,
    networkPath: RAILWAY_EVIDENCE.networkPath,
    storageSystem: RAILWAY_EVIDENCE.storageSystem,
    controlPlane: RAILWAY_EVIDENCE.controlPlane,
    upstreamDependencies: RAILWAY_EVIDENCE.upstreamDependencies,
    catalogId: "railway.app",
    capabilities: new Set(["longLivedDaemon", "persistentDisk", "webhookIngress"]),
    documentedLimits:
      "500 MB persistent volume, ~$5 free credits/mo, sleeps after inactivity",
    sleepBehavior: "idle-sleep",
    evidenceLevel: "L1",
    signupUrl: "https://railway.app/docs/deploy",
    cardRequired: false,
    trialCredits: false,
    // Tier assignment
    tier: SERVER_TIERS.BACKUP,
    federationRole: TIER_TO_FEDERATION_ROLE[SERVER_TIERS.BACKUP],
    ...(overrides["railway.app"] || {}),
  });

  const instaboxRecord = validateProviderRecord({
    id: "instabox",
    type: "compute",
    service: "Instabox Sandbox",
    workloadClasses: ["worker"],
    qualification: "UNVERIFIED",
    freeClass: "B",
    account: INSTABOX_EVIDENCE.account,
    region: INSTABOX_EVIDENCE.region,
    hostId: INSTABOX_EVIDENCE.hostId,
    networkPath: INSTABOX_EVIDENCE.networkPath,
    storageSystem: INSTABOX_EVIDENCE.storageSystem,
    controlPlane: INSTABOX_EVIDENCE.controlPlane,
    upstreamDependencies: INSTABOX_EVIDENCE.upstreamDependencies,
    catalogId: "instabox",
    capabilities: new Set(["longLivedDaemon"]),
    documentedLimits:
      "Ephemeral cloud sandbox; no public HTTPS endpoint; not publicly reachable",
    sleepBehavior: "unknown",
    evidenceLevel: "L0",
    signupUrl: "https://instabox.local/signup",
    cardRequired: false,
    trialCredits: false,
    // Tier assignment — TEMPORARY only, never a writer
    tier: SERVER_TIERS.TEMPORARY,
    federationRole: TIER_TO_FEDERATION_ROLE[SERVER_TIERS.TEMPORARY],
    ...(overrides["instabox"] || {}),
  });

  records.set("render.com", renderRecord);
  records.set("railway.app", railwayRecord);
  records.set("instabox", instaboxRecord);
  // redu.cloud: agent-native cloud with always-on free tier + block storage
  const reduCloudRecord = validateProviderRecord({
    id: "redu.cloud",
    type: "compute",
    service: "Redu Cloud Free",
    workloadClasses: ["server", "worker", "backup", "monitoring"],
    qualification: "UNVERIFIED",
    freeClass: "A",
    account: "redu-cloud-account",
    region: "eu-central",
    hostId: "redu-cloud-host-001",
    networkPath: "redu-cloud-net-001",
    storageSystem: "redu-cloud-block-store",
    controlPlane: "redu-cloud-control-plane",
    upstreamDependencies: [],
    catalogId: "redu.cloud",
    capabilities: new Set(["longLivedDaemon", "persistentDisk", "webhookIngress"]),
    documentedLimits:
      "1 always-on server, 50 sandbox hours/mo, block storage from £0.0001/GB/hr",
    sleepBehavior: "idle-sleep",
    evidenceLevel: "L1",
    signupUrl: "https://console.redu.cloud",
    cardRequired: false,
    trialCredits: false,
    // Tier assignment
    tier: SERVER_TIERS.BACKUP,
    federationRole: TIER_TO_FEDERATION_ROLE[SERVER_TIERS.BACKUP],
    ...(overrides["redu.cloud"] || {}),
  });
  records.set("redu.cloud", reduCloudRecord);
  // Wispbyte: free 24/7 hosting platform
  const wispbyteRecord = validateProviderRecord({
    id: "wispbyte.com",
    type: "compute",
    service: "Wispbyte Free",
    workloadClasses: ["server", "worker"],
    qualification: "UNVERIFIED",
    freeClass: "B",
    account: "wispbyte-account",
    region: "us-east",
    hostId: "wispbyte-host-001",
    networkPath: "wispbyte-net-001",
    storageSystem: "wispbyte-ephemeral",
    controlPlane: "wispbyte-control-plane",
    upstreamDependencies: [],
    catalogId: "wispbyte.com",
    capabilities: new Set(["longLivedDaemon"]),
    documentedLimits:
      "Free 24/7 hosting, no renewals, no credits needed",
    sleepBehavior: "idle-spin-down",
    evidenceLevel: "L1",
    signupUrl: "https://wispbyte.com",
    cardRequired: false,
    trialCredits: false,
    // Tier assignment — TEMPORARY only (no persistent volume verified yet)
    tier: SERVER_TIERS.TEMPORARY,
    federationRole: TIER_TO_FEDERATION_ROLE[SERVER_TIERS.TEMPORARY],
    ...(overrides["wispbyte.com"] || {}),
  });
  records.set("wispbyte.com", wispbyteRecord);

  return records;
}

/**
 * Return the tier assignment for a provider record.
 * Falls back to TEMPORARY if no tier is set.
 */
export function providerTier(record) {
  if (!record || typeof record !== "object") return SERVER_TIERS.TEMPORARY;
  return record.tier || SERVER_TIERS.TEMPORARY;
}

/**
 * Return the federation role for a provider record based on its tier.
 */
export function providerFederationRole(record) {
  const tier = providerTier(record);
  return TIER_TO_FEDERATION_ROLE[tier] || "worker";
}

/**
 * Check if two provider records are independent peers (fail-closed).
 * Missing evidence means UNKNOWN — never counted as independent.
 */
export function providersAreIndependent(a, b) {
  return areIndependent(a, b);
}

/**
 * Return all provider ids in the fixed selection.
 * Instabox is included but is NOT a failover peer (no HTTP endpoint).
 */
export function fixedProviderIds() {
  return ["render.com", "railway.app", "instabox", "redu.cloud", "wispbyte.com"];
}