// Start the Phase 9 local console (loopback only).
// Usage: node scripts/ui.mjs [port] [dbPath]
// Env: IOAIS_UI_TOKEN (else random per-process token printed below — copy into
// header only if you call the API outside a browser; the browser gets it via cookie).
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../src/db.mjs";
import { MockAdapter, TermuxAdapter } from "../src/termux-adapter.mjs";
import { seedVerifiedProviders } from "../src/registry.mjs";
import { openLedger } from "../src/ledger.mjs";
import { ensureKeyPair } from "../src/checkpoints.mjs";
import { createIoaisServer, listenLoopback } from "../src/server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const port = Number(process.argv[2] ?? process.env.IOAIS_UI_PORT ?? 8787);
const dbPath = process.argv[3] ?? process.env.IOAIS_DB ?? join(root, "data", "ioais.db");
const store = openStore({ primaryPath: dbPath });
seedVerifiedProviders(store.db);
const ledger = openLedger(join(dirname(dbPath), "deletion-ledger.db"));
const keysDir = join(dirname(dbPath), "keys");
ensureKeyPair(keysDir);
const profile = process.env.IOAIS_PROFILE ?? "mock";
const adapter = profile === "termux" ? new TermuxAdapter(store) : new MockAdapter(store);
const server = createIoaisServer({ store, adapter, ledger, keysDir });
const { port: actual } = await listenLoopback(server, port);
console.log(`IOAIS console (profile=${profile}) at http://127.0.0.1:${actual}/`);
console.log(`DB: ${dbPath}`);
if (!process.env.IOAIS_UI_TOKEN) console.log("NOTE: IOAIS_UI_TOKEN unset — browser cookie auth only; API scripts must send X-IOAIS-Token (see process env restart to pin one).");
process.on("SIGINT", async () => { server.close(); ledger.close(); store.close(); process.exit(0); });
