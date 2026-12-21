// Weekly operations check (supplements #5/#8 cadence, formalized
// 2026-12-21): one command that sweeps the live operational surface —
// gateway mesh health + circuit states (facade DB, read-only), gateway key
// rotation due report, and the circuit-breaker DR drill — then writes a
// JSON evidence record to data/weekly-ops-<date>.json.
//
// Usage: node scripts/weekly-ops-check.mjs [out.json]
// Env: IOAIS_GATEWAY_HEALTH_URL, IOAIS_DB (facade DB path).
// Exit: 0 = healthy (full_mesh, drill pass, no rotation due),
//       2 = degraded or rotation due (attention, not down),
//       1 = health unreachable / drill failed.
// Read-only against live state except the drill's throwaway in-memory DB
// and the evidence JSON it writes. Never prints key material (prefixes only).
import { writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keyRotationReport } from "../src/v1-api-keys.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const outPath = process.argv[2] ?? join(root, "data", `weekly-ops-${new Date().toISOString().slice(0, 10)}.json`);
const healthUrl = process.env.IOAIS_GATEWAY_HEALTH_URL ?? "http://127.0.0.1:8790/health";
const facadeDbPath = process.env.IOAIS_DB ?? join(root, "data", "facade.sqlite");

const problems = [];
let health = null;
try {
  const res = await fetch(healthUrl, { signal: AbortSignal.timeout(5000) });
  health = await res.json();
  if (health.status !== "ok") problems.push(`health status=${health.status}`);
  if (health.mesh?.degradation !== "full_mesh") problems.push(`degradation=${health.mesh?.degradation}`);
} catch (e) {
  problems.push(`health unreachable: ${e.cause?.code ?? e.name}`);
}

let circuits = [];
let rotation = null;
try {
  const db = new DatabaseSync(facadeDbPath, { readOnly: true });
  try {
    circuits = db.prepare("SELECT provider_id, state, consecutive_failures, total_trips FROM ioais_v1_circuit_state ORDER BY provider_id").all();
    rotation = keyRotationReport(db, { now: Date.now(), maxAgeDays: 30 });
  } finally { db.close(); }
  if (rotation.rotationDue.length) problems.push(`rotation due: ${rotation.rotationDue.map((k) => k.name).join(", ")}`);
} catch (e) {
  problems.push(`facade DB read failed: ${e.message}`);
}

let drill = { ran: false, pass: false };
try {
  const out = execFileSync(process.execPath, [join(here, "dr-drill.mjs")], { encoding: "utf8", timeout: 60_000 });
  drill = { ran: true, pass: /DRILL PASS/.test(out), summary: out.split("\n")[0] ?? "" };
  if (!drill.pass) problems.push("DR drill did not report PASS");
} catch (e) {
  problems.push(`DR drill failed: ${String(e.stdout ?? e.message).slice(0, 200)}`);
}

const evidence = {
  at: new Date().toISOString(),
  health: health ? { status: health.status, streaming: health.streaming, mesh: health.mesh } : null,
  circuits,
  rotation: rotation ? { total: rotation.total, active: rotation.active, rotationDue: rotation.rotationDue.map((k) => ({ id: k.id, name: k.name, ageDays: k.ageDays })) } : null,
  drill,
  problems,
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(evidence, null, 2));

console.log(`health=${health?.status ?? "DOWN"} degradation=${health?.mesh?.degradation ?? "unknown"} circuits=[${circuits.map((c) => `${c.provider_id}=${c.state}`).join(" ")}]`);
console.log(`keys: total=${rotation?.total ?? "?"} active=${rotation?.active ?? "?"} rotationDue=${rotation?.rotationDue?.length ?? "?"}`);
console.log(`drill: ${drill.pass ? "PASS" : "FAIL"} (${drill.summary})`);
console.log(`evidence → ${outPath}`);
if (problems.length) console.log(`ATTENTION: ${problems.join(" | ")}`);
const down = !health || health.status !== "ok" || !drill.pass;
process.exit(down ? 1 : problems.length ? 2 : 0);
