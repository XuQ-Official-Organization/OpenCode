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
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openV1Store } from "../src/v1-store.mjs";
import { createFacadeServer, listenFacade } from "../src/v1-facade-server.mjs";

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
const server = createFacadeServer({ db, liveConfig, identityKey: process.env.IOAIS_FACADE_IDENTITY ?? "aetherx" });
listenFacade(server, port).then(({ port: p }) => {
  const info = server.facadeInfo();
  console.log(`AétherX gateway listening on http://127.0.0.1:${p}/v1/chat/completions (loopback only)`);
  console.log(`identity=${info.identityKey} adapters=[${info.adapters.join(",") || "none"}] providers=[${info.providers.join(",") || "none"}]`);
  console.log("Public exposure requires an explicit tunnel decision — none is enabled here.");
}).catch((e) => { console.error("facade failed to start:", e.message); process.exit(1); });
