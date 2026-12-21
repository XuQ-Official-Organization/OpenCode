#!/usr/bin/env node
// serve-facade.mjs — start the AétherX gateway facade on LOOPBACK ONLY.
// Public exposure (tunnel) is a separate, explicit owner decision — never
// silently enabled here.
//
// Env:
//   IOAIS_FACADE_PORT        (default 8790)
//   IOAIS_DB                 (default data/facade.sqlite — persistent keys/identity/providers)
//   IOAIS_FACADE_IDENTITY    (default aetherx)
//   IOAIS_FACADE_LIVE_CONFIG JSON map: {"<providerId>":{"baseUrl":"https://…","model":"…",
//                         "apiKeyEnv":"IOAIS_UPSTREAM_X_KEY","zeroCostVerified":true}}
//   IOAIS_UPSTREAM_*_KEY     upstream provider keys (read at startup; never stored in
//                         repo/DB/logs; missing env → that provider fails closed)
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openV1Store } from "../src/v1-store.mjs";
import { createFacadeServer, listenFacade } from "../src/v1-facade-server.mjs";
import { createQuotaBucket } from "../src/v1-gateway.mjs";
import { borrowLiveAdapter } from "../src/v1-credential-bridge.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const port = Number(process.env.IOAIS_FACADE_PORT ?? 8790);
const dbPath = process.env.IOAIS_DB ?? join(root, "data", "facade.sqlite");
mkdirSync(dirname(dbPath), { recursive: true });

let liveConfig = {};
if (process.env.IOAIS_FACADE_LIVE_CONFIG) {
  try { liveConfig = JSON.parse(process.env.IOAIS_FACADE_LIVE_CONFIG); }
  catch { console.error("IOAIS_FACADE_LIVE_CONFIG is not valid JSON"); process.exit(2); }
}

const { db } = openV1Store({ path: dbPath });

// Credential bridge (owner-chosen "borrow" path): IOAIS_FACADE_CREDENTIALS is a
// JSON map { "<credentialId>": { providerId, baseUrl, model, zeroCostVerified?, quotaLimit? } }.
// Values are read read-only into adapter memory ONLY (masked; fingerprint logged,
// never the key). zeroCostVerified defaults false → $0 fail-closed until attested.
const credConfig = process.env.IOAIS_FACADE_CREDENTIALS ? JSON.parse(process.env.IOAIS_FACADE_CREDENTIALS) : {};
const credDb = process.env.IOAIS_CREDENTIAL_DB ?? "/data/home/.local/share/opencode/opencode.db";
const borrowedAdapters = {};
const skippedCredentials = [];
for (const [credentialId, cfg] of Object.entries(credConfig)) {
  try {
    const { adapter, meta } = borrowLiveAdapter({ dbPath: credDb, credentialId, providerId: cfg.providerId, baseUrl: cfg.baseUrl, model: cfg.model, zeroCostVerified: Boolean(cfg.zeroCostVerified), fetchImpl: cfg.fetchImpl ?? null });
    borrowedAdapters[meta.providerId] = adapter;
    // Model-specific quota bucket: eligibility looks up buckets by the adapter's
    // modelId (the "*" bucket only matches modelId-less adapters).
    if (cfg.model) {
      const existing = db.prepare("SELECT 1 FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=?").get(meta.providerId, cfg.model);
      if (!existing) {
        const nowMs = Date.now();
        createQuotaBucket(db, { providerId: meta.providerId, modelId: cfg.model, resetAt: nowMs + 86_400_000, limit: Number(cfg.quotaLimit ?? 100), now: nowMs });
        console.log(`quota bucket: ${meta.providerId}/${cfg.model} limit=${cfg.quotaLimit ?? 100} (daily window; restart resets — known limitation)`);
      }
    }
    console.log(`borrowed credential ${meta.credentialId} (${meta.label ?? "unlabeled"}) → ${meta.providerId} fingerprint=${meta.fingerprint.slice(0, 8)}… zeroCost=${meta.zeroCostVerified}`);
  } catch (e) {
    // Graceful degradation (P19 pattern): one inactive/missing credential
    // skips its leg with a loud warning instead of killing the gateway.
    // Observed live 2026-12-21: Kilo credential deactivated in the app →
    // whole gateway refused to start. Exit only if NO leg could be borrowed
    // from a non-empty credential config (misconfiguration, fail loud).
    console.error(`WARNING credential bridge skipped ${credentialId} (${cfg.providerId ?? "?"}): ${e.message} — leg disabled, gateway continues degraded`);
    skippedCredentials.push({ credentialId, providerId: cfg.providerId ?? null, error: e.message });
  }
}
if (Object.keys(credConfig).length > 0 && Object.keys(borrowedAdapters).length === 0) {
  console.error(`FATAL: ${Object.keys(credConfig).length} credential(s) configured but none could be borrowed — refusing to start an empty gateway`);
  process.exit(2);
}
if (skippedCredentials.length) {
  console.error(`degraded start: ${skippedCredentials.length} leg(s) skipped [${skippedCredentials.map((s) => s.providerId).join(", ")}]; borrowed legs: [${Object.keys(borrowedAdapters).join(", ")}]`);
}

const server = createFacadeServer({ db, adapters: borrowedAdapters, liveConfig, identityKey: process.env.IOAIS_FACADE_IDENTITY ?? "aetherx" });
listenFacade(server, port).then(({ port: p }) => {
  const info = server.facadeInfo();
  console.log(`AétherX gateway listening on http://127.0.0.1:${p}/v1/chat/completions (loopback only)`);
  console.log(`identity=${info.identityKey} adapters=[${info.adapters.join(",") || "none"}] providers=[${info.providers.join(",") || "none"}]`);
  console.log("Public exposure requires an explicit tunnel decision — none is enabled here.");
}).catch((e) => { console.error("facade failed to start:", e.message); process.exit(1); });
