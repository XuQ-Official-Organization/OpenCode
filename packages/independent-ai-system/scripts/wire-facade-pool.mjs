#!/usr/bin/env node
// wire-facade-pool.mjs — one-shot wiring of the AétherX gateway free-tier mesh:
//   1. defines the "aetherx" identity (if absent)
//   2. owner-attests each pool provider's free-tier status (evidence = documented
//      sources from FREE_TIER_CANDIDATES + the owner's chat attestation)
//   3. syncs providers via the MASKED credential bridge (fingerprints only)
//   4. creates model-specific quota buckets (eligibility looks up by modelId)
//   5. issues the first "aetherx-main" API key (plaintext printed ONCE)
//   6. writes data/facade-credentials.json for the serve step
// Idempotent: re-running refreshes attestations/registrations and skips existing
// pieces. Reads data/facade-pool.json (gitignored; credential IDs only, never values).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openV1Store } from "../src/v1-store.mjs";
import { defineIdentity, getActiveIdentity } from "../src/v1-identity.mjs";
import { attestFreeTier, syncProviders, FREE_TIER_CANDIDATES } from "../src/v1-provider-sync.mjs";
import { credentialAuthSource } from "../src/v1-credential-bridge.mjs";
import { createQuotaBucket } from "../src/v1-gateway.mjs";
import { issueApiKey, listApiKeys } from "../src/v1-api-keys.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const dataDir = join(root, "data");
mkdirSync(dataDir, { recursive: true });
const poolPath = process.env.IOAIS_FACADE_POOL ?? join(dataDir, "facade-pool.json");
const dbPath = process.env.IOAIS_DB ?? join(dataDir, "facade.sqlite");
const OWNER = "principal-owner";
const ATTESTED_AT = "2026-12-20";

const pool = JSON.parse(readFileSync(poolPath, "utf8"));
const { db } = openV1Store({ path: dbPath });
const now = Date.now();

// 1. Identity (fail-closed: the gateway refuses dispatch without it)
try {
  getActiveIdentity(db, { identityKey: "aetherx" });
  console.log("[wire] identity aetherx: already defined");
} catch {
  defineIdentity(db, {
    identityKey: "aetherx", name: "AétherX",
    persona: { tone: "warm, concise, honest", boundaries: ["never fabricate", "never claim 100% without receipts"] },
    systemPromptTemplate: "You are {{name}}. Tone: {{tone}}. Boundaries: {{boundaries}}. Answer in the user's language; show receipts before claiming success.",
    allowedCapabilities: ["text"], actor: OWNER, now,
  });
  console.log("[wire] identity aetherx: defined v1");
}

// 2. Attestations (evidence must exist in FREE_TIER_CANDIDATES — fail-closed)
const mapping = {};
const credentialsForServe = {};
for (const entry of pool.entries) {
  const cand = FREE_TIER_CANDIDATES.find((c) => c.providerId === entry.providerId);
  if (!cand) { console.error(`[wire] NO DOCUMENTED SOURCES for ${entry.providerId} — refusing to attest`); process.exit(2); }
  const evidenceRef = `owner-attested ${ATTESTED_AT} (${pool.attestedBy ? "free-offers-only policy" : ""}); sources: ${cand.sourceRefs.join(", ")}`;
  attestFreeTier(db, {
    providerId: entry.providerId, evidenceRef,
    termsDigest: createHash("sha256").update(`${entry.providerId}|${cand.sourceRefs.join("|")}|owner-attested-${ATTESTED_AT}`).digest("hex").slice(0, 32),
    actor: OWNER, role: "owner", now,
  });
  mapping[entry.credentialId] = entry.providerId;
  credentialsForServe[entry.credentialId] = { providerId: entry.providerId, baseUrl: entry.baseUrl, model: entry.model, zeroCostVerified: true, quotaLimit: entry.quotaLimit ?? 50 };
  console.log(`[wire] attested free tier: ${entry.providerId}`);
}

// 3. Sync (masked borrow → register/refresh with fingerprints only)
const report = await syncProviders(db, {
  authSource: credentialAuthSource({ dbPath: pool.credentialDbPath, mapping }),
  now, actor: OWNER,
});
console.log(`[wire] sync: registered=[${report.registered.map((r) => r.providerId).join(",")}] refreshed=[${report.refreshed.map((r) => r.providerId).join(",")}] skipped=[${report.skipped.map((s) => `${s.providerId}:${s.reason}`).join(",")}] suspended=[${report.suspended.map((s) => s.providerId).join(",")}]`);
if (report.skipped.length) { for (const s of report.skipped) console.error(`[wire] SKIP ${s.providerId}: ${s.reason} ${s.message ?? ""}`); }

// 4. Model-specific quota buckets (eligibility looks up buckets by adapter modelId)
for (const entry of pool.entries) {
  const existing = db.prepare("SELECT 1 FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=?").get(entry.providerId, entry.model);
  if (!existing) {
    createQuotaBucket(db, { providerId: entry.providerId, modelId: entry.model, resetAt: now + 86_400_000, limit: Number(entry.quotaLimit ?? 50), now });
    console.log(`[wire] quota bucket: ${entry.providerId}/${entry.model} limit=${entry.quotaLimit ?? 50}/day`);
  }
}

// 5. First API key (printed ONCE; plaintext never stored)
const existingKey = listApiKeys(db).find((k) => k.name === "aetherx-main" && k.status === "active");
if (existingKey) {
  console.log(`[wire] key aetherx-main already active (prefix ${existingKey.key_prefix}…) — plaintext is not recoverable; issue a new key if lost`);
} else {
  const issued = issueApiKey(db, { name: "aetherx-main", rateLimitPerMin: 60, actor: OWNER, now });
  console.log(`[wire] KEY ISSUED (shown once — copy it now; revocable anytime):`);
  console.log(issued.key);
}

// 6. Serve env fragment
const credEnvPath = join(dataDir, "facade-credentials.json");
writeFileSync(credEnvPath, JSON.stringify(credentialsForServe, null, 1));
console.log(`[wire] wrote ${credEnvPath} (IOAIS_FACADE_CREDENTIALS fragment)`);
console.log(`[wire] start with: IOAIS_FACADE_CREDENTIALS="$(cat ${credEnvPath})" IOAIS_CREDENTIAL_DB="${pool.credentialDbPath}" IOAIS_DB="${dbPath}" node scripts/serve-facade.mjs`);
