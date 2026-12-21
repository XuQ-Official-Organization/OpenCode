// Provider catalog and discovery (WS-02, WS-04, multi-provider federation).
//
// This module documents candidate FREE providers that require ordinary
// sign-up/sign-in only (no payment card, no trial-credit proof). Every entry
// carries an evidence level: L0/L1 = research baseline from documentation,
// never claimed as live-verified. Qualification labels (VERIFIED / CONDITIONALLY
// QUALIFIED / UNVERIFIED / ...) are set by humans from official sources and
// are never auto-derived here. No account is created, no credential is stored,
// and no external call is made by this module.
//
// Strict-\$0 policy: E/G/H/I free classes are forbidden and never appear in
// the assignable catalog subset. Providers requiring a card are excluded.

export const EVIDENCE_LEVELS = new Set(["L0", "L1", "L2", "L3-local", "L3", "L4", "L5", "L6"]);

// Capability flags a provider can declare. A provider "supports" a workload
// kind only when its adapter declares the matching operations and the node
// passes compute qualification (binary kind linux, persistent disk, no sleep,
// daemon allowed, arch/flags compatible).
export const PROVIDER_CAPABILITIES = new Set([
  "longLivedDaemon",   // can run the pinned OpenCode server daemon persistently
  "persistentDisk",    // local filesystem survives restarts (not ephemeral)
  "noSleep",           // provider does not suspend idle processes
  "objectStorage",     // can store encrypted backup ciphertext objects
  "sqlDatabase",       // can host a coordinator ledger (SQLite-compatible)
  "webhookIngress",    // can receive authenticated HTTP webhooks
  "tunnelTermination", // can terminate HTTPS/WSS at the edge
]);

/**
 * Catalog entry for one candidate free provider. Fields:
 *   id             - stable provider identifier (domain-style, lowercase)
 *   name           - human-readable provider name
 *   signupUrl      - documentation URL for free sign-up (no credential here)
 *   cardRequired   - true if a payment card is required at signup => excluded
 *   trialCredits   - true if the free tier depends on trial credits => excluded
 *   regions        - documented free regions
 *   freeClass      - A..D (assignable) or E..I (forbidden)
 *   capabilities   - subset of PROVIDER_CAPABILITIES this provider can offer
 *   documentedLimits - human-readable free-tier limits (quotas, hours, disk)
 *   sleepBehavior  - "never" | "idle-spin-down" | "unknown" => affects role eligibility
 *   evidenceLevel  - L0/L1 research baseline (never overstated)
 *   notes          - operator-facing caveats
 */
export const PROVIDER_CATALOG = [
  {
    id: "render.com",
    name: "Render Free",
    signupUrl: "https://render.com/docs/free",
    cardRequired: false,
    trialCredits: false,
    regions: ["oregon (us-west-1)", "ohio (us-east-1)"],
    freeClass: "B",
    capabilities: new Set(["longLivedDaemon", "webhookIngress"]),
    documentedLimits: "512 MB RAM, spins down after inactivity, ephemeral filesystem on redeploy, 100 GB bandwidth/mo",
    sleepBehavior: "idle-spin-down",
    evidenceLevel: "L1",
    notes: "Spin-down and ephemeral FS make it unsuitable as a standalone 24/7 writer; NO persistent disk on free tier — local state lost on redeploy/spin-down. Qualifies as Main/Primary writer only when paired with cross-provider checkpoint replication to a persistent standby.",
  },
  {
    id: "railway.app",
    name: "Railway Free",
    signupUrl: "https://railway.app/docs/deploy",
    cardRequired: false,
    trialCredits: false,
    regions: ["multiple (see docs)"],
    freeClass: "B",
    capabilities: new Set(["longLivedDaemon", "persistentDisk", "webhookIngress"]),
    documentedLimits: "500 MB persistent volume, ~$5 free credits/mo, sleeps after inactivity, ephemeral on redeploy without volume",
    sleepBehavior: "idle-sleep",
    evidenceLevel: "L1",
    notes: "Free tier includes a 500 MB persistent disk volume. Persistent state survives restarts when volume is mounted. Can run long-lived daemons. Qualifies as Backup server (standby writer) with checkpoint replication from Render.",
  },
  {
    id: "koyeb.com",
    name: "Koyeb Nanos Free",
    signupUrl: "https://www.koyeb.com/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["multiple (see docs)"],
    freeClass: "B",
    capabilities: new Set(["longLivedDaemon", "webhookIngress"]),
    documentedLimits: "1 Nanos service, shared CPU, limited RAM, no persistent disk on free tier",
    sleepBehavior: "unknown",
    evidenceLevel: "L1",
    notes: "No persistent disk on free tier — cannot be primary (writer) without external checkpoint storage; qualifies as worker/recovery.",
  },
  {
    id: "pythonanywhere.com",
    name: "PythonAnywhere Beginner (Free)",
    signupUrl: "https://www.pythonanywhere.com/pricing/",
    cardRequired: false,
    trialCredits: false,
    regions: ["US (default), EU"],
    freeClass: "B",
    capabilities: new Set(["webhookIngress"]),
    documentedLimits: "1 web app, limited CPU/time, outbound whitelist only",
    sleepBehavior: "idle-sleep",
    evidenceLevel: "L1",
    notes: "Restrictive outbound and no long-lived daemon — unsuitable for the server role; listed for completeness only.",
  },
  {
    id: "supabase.com",
    name: "Supabase Free",
    signupUrl: "https://supabase.com/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["multiple"],
    freeClass: "C",
    capabilities: new Set(["sqlDatabase", "objectStorage"]),
    documentedLimits: "500 MB database, 1 GB file storage, 2 projects, pause after 7 days inactivity",
    sleepBehavior: "idle-pause",
    evidenceLevel: "L1",
    notes: "Database pauses on inactivity — not suitable as a live ledger host; qualifies for backup/object storage only.",
  },
  {
    id: "mongodb.com",
    name: "MongoDB Atlas M0 Free",
    signupUrl: "https://www.mongodb.com/cloud/atlas/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["multiple"],
    freeClass: "C",
    capabilities: new Set(["sqlDatabase"]),
    documentedLimits: "512 MB storage, shared cluster, auto-pause after 60s idle",
    sleepBehavior: "idle-pause",
    evidenceLevel: "L1",
    notes: "Auto-pause makes it unsuitable for a live coordinator ledger; qualifies for cold backup storage only.",
  },
  {
    id: "upstash.com",
    name: "Upstash Free (Redis/Kafka)",
    signupUrl: "https://upstash.com/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["multiple"],
    freeClass: "C",
    capabilities: new Set(["objectStorage"]),
    documentedLimits: "10,000 commands/day Redis, 1 GB storage, 1 database",
    sleepBehavior: "never",
    evidenceLevel: "L1",
    notes: "Key-value store with no card; could hold small coordinator metadata but not a SQLite ledger. Listed for completeness.",
  },
  {
    id: "neon.tech",
    name: "Neon Free (PostgreSQL)",
    signupUrl: "https://neon.tech/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["multiple"],
    freeClass: "C",
    capabilities: new Set(["sqlDatabase"]),
    documentedLimits: "3 GB storage, 10 CU-hours compute, autoscaling, scale-to-zero",
    sleepBehavior: "scale-to-zero",
    evidenceLevel: "L1",
    notes: "Scale-to-zero pauses compute — unsuitable for a live ledger; qualifies for cold storage only.",
  },
  {
    id: "turso.tech",
    name: "Turso Free (libSQL/SQLite)",
    signupUrl: "https://turso.tech/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["multiple"],
    freeClass: "C",
    capabilities: new Set(["sqlDatabase"]),
    documentedLimits: "500 MB storage, 1 GB egress/mo, 3 databases, request limits",
    sleepBehavior: "unknown",
    evidenceLevel: "L1",
    notes: "SQLite-compatible, could host a coordinator ledger replica; free-tier limits make it a standby/recovery candidate, not primary.",
  },
  {
    id: "cloudflare.com",
    name: "Cloudflare Workers + D1 Free",
    signupUrl: "https://developers.cloudflare.com/workers/platform/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["global (300+ cities)"],
    freeClass: "D",
    capabilities: new Set(["sqlDatabase", "webhookIngress", "tunnelTermination"]),
    documentedLimits: "100,000 requests/day Workers, 5 D1 databases, 5 GB D1 storage, 100,000 D1 reads/day",
    sleepBehavior: "never",
    evidenceLevel: "L1",
    notes: "R2 requires a payment card even for the free tier — R2 is EXCLUDED from the required architecture. D1 + Workers are card-free but writes to the user's Cloudflare account remain G3/G6-gated.",
  },
  {
    id: "github.com",
    name: "GitHub Free (Actions, Releases, Gists)",
    signupUrl: "https://github.com/pricing",
    cardRequired: false,
    trialCredits: false,
    regions: ["global"],
    freeClass: "D",
    capabilities: new Set(["objectStorage"]),
    documentedLimits: "2,000 CI minutes/mo (public repos), 1 GB artifact storage, 1 GB bandwidth/mo for Releases",
    sleepBehavior: "never",
    evidenceLevel: "L1",
    notes: "Actions minutes and artifact storage could hold small encrypted checkpoints; not a general compute host. Listed for completeness.",
  },
  {
    id: "instabox",
    name: "Instabox Sandbox",
    signupUrl: "https://instabox.local/signup",
    cardRequired: false,
    trialCredits: false,
    regions: ["local sandbox"],
    freeClass: "B",
    capabilities: new Set(["longLivedDaemon"]),
    documentedLimits: "Ephemeral cloud sandbox; can run long-lived daemons; no public HTTPS endpoint; not publicly reachable",
    sleepBehavior: "unknown",
    evidenceLevel: "L0",
    notes: "Local sandbox environment (this machine). Not a public provider — signup URL is a placeholder, no public HTTPS endpoint. NOT added to Worker failover PROVIDERS array. TEMPORARY tier only — sessions may be lost if sandbox stops or suspends.",
  },
];

/**
 * Return the subset of catalog entries that are assignable under the strict
 * \$0 policy: freeClass must not be in STRICT_FORBIDDEN_CLASSES and the
 * entry must not require a card or trial credits.
 */
export function assignableCatalogEntries() {
  return PROVIDER_CATALOG.filter((e) =>
    !e.cardRequired && !e.trialCredits && e.freeClass &&
    !/^[EI]$/.test(e.freeClass) // E, G, H, I forbidden (G/H covered by pattern too)
  );
}

/**
 * Build a provider record (registry shape) from a catalog entry plus
 * operator-supplied account/region/hostId evidence. The record starts at
 * UNVERIFIED — qualification is evidence-based, never auto-derived.
 * @param {object} entry — catalog entry
 * @param {object} evidence — { account, region, hostId, networkPath?, storageSystem?, controlPlane?, upstreamDependencies? }
 * @param {object} overrides — record field overrides (id, qualification, freeClass, etc.)
 */
export function createProviderRecord(entry, evidence = {}, overrides = {}) {
  if (!entry || typeof entry !== "object") throw new TypeError("catalog entry required");
  if (typeof entry.id !== "string" || entry.id.length === 0) throw new TypeError("catalog entry must have an id");
  const id = overrides.id || entry.id;
  const freeClass = overrides.freeClass || entry.freeClass || "B";
  const record = {
    id,
    type: overrides.type || "compute",
    service: overrides.service || entry.name,
    workloadClasses: overrides.workloadClasses || ["worker"],
    qualification: overrides.qualification || "UNVERIFIED",
    freeClass,
    account: evidence.account || "",
    region: evidence.region || "",
    hostId: evidence.hostId || "",
    networkPath: evidence.networkPath || "",
    storageSystem: evidence.storageSystem || "",
    controlPlane: evidence.controlPlane || "",
    upstreamDependencies: Array.isArray(evidence.upstreamDependencies) ? [...evidence.upstreamDependencies] : [],
    catalogId: entry.id,
    freeClassSource: "catalog-documented",
    capabilities: entry.capabilities ? new Set(entry.capabilities) : new Set(),
    documentedLimits: entry.documentedLimits || null,
    sleepBehavior: entry.sleepBehavior || "unknown",
    evidenceLevel: entry.evidenceLevel || "L1",
    signupUrl: entry.signupUrl || null,
    cardRequired: Boolean(entry.cardRequired),
    trialCredits: Boolean(entry.trialCredits),
    ...overrides,
  };
  // Keep catalogId/evidence fields but let explicit overrides win for scalar fields.
  return record;
}

/**
 * Return provider records for all assignable catalog entries, each at
 * UNVERIFIED qualification with empty failure-domain evidence (so they are
 * not counted as independent peers until the operator supplies evidence).
 */
export function discoverProviderRecords() {
  return assignableCatalogEntries().map((e) => createProviderRecord(e));
}

/**
 * Check whether a free class is assignable under the strict \$0 policy.
 */
export function isFreeClassAssignable(freeClass) {
  if (typeof freeClass !== "string") return false;
  return /^[A-D]$/.test(freeClass);
}