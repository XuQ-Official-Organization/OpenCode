// DR / failover drill (supplement #8 cadence, Batch 1, 2026-12-21).
//
// Proves the resilience loop end-to-end on a throwaway in-memory store:
//   provider A trips its circuit after repeated failures → health-aware
//   routing excludes A and keeps B → after cooldown A half-opens → a
//   successful probe closes it → routing includes A again.
// Every step is audit-chained; the drill writes a JSON evidence record to
// data/dr-drill-<date>.json and exits non-zero on any failed expectation.
//
// Usage: node scripts/dr-drill.mjs [out.json]
// Cadence: run weekly alongside the gateway health check
// (scripts/check-gateway-health.mjs). $0, no network, no live dispatch.
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openV1MemoryStore, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { recordProviderOutcome, getCircuitState, isProviderAvailable, healthAwareRouting } from "../src/v1-resilience.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = process.argv[2] ?? join(resolve(here, ".."), "data", `dr-drill-${new Date().toISOString().slice(0, 10)}.json`);
mkdirSync(dirname(outPath), { recursive: true });

const steps = [];
const step = (name, ok, detail = {}) => { steps.push({ name, ok: Boolean(ok), ...detail }); if (!ok) throw new Error(`DRILL STEP FAILED: ${name}`); };

const t0 = 1_800_000_000_000;
const { db } = openV1MemoryStore();
const cfg = {}; // defaults: threshold 3, cooldown 30_000ms

// 1. Healthy baseline: both available, routing includes both.
step("baseline available", isProviderAvailable(db, { providerId: "drill-a", now: t0, config: cfg }) && isProviderAvailable(db, { providerId: "drill-b", now: t0, config: cfg }));
let routed = healthAwareRouting(db, { providerIds: ["drill-a", "drill-b"], now: t0, config: cfg }).available;
step("baseline routing includes both", routed.includes("drill-a") && routed.includes("drill-b"), { routed });

// 2. Trip A with threshold consecutive failures.
for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "drill-a", success: false, config: cfg, now: t0 + i });
step("A tripped open", getCircuitState(db, { providerId: "drill-a", now: t0 + 3, config: cfg }).state === "open");
step("A unavailable while open", isProviderAvailable(db, { providerId: "drill-a", now: t0 + 3, config: cfg }) === false);
routed = healthAwareRouting(db, { providerIds: ["drill-a", "drill-b"], now: t0 + 3, config: cfg }).available;
step("routing excludes tripped A, keeps B (failover)", !routed.includes("drill-a") && routed.includes("drill-b"), { routed });

// 3. After cooldown, lazy half-open; one successful probe closes it.
const t1 = t0 + 31_000;
step("A half-opens after cooldown", getCircuitState(db, { providerId: "drill-a", now: t1, config: cfg }).state === "half_open");
recordProviderOutcome(db, { providerId: "drill-a", success: true, config: cfg, now: t1 + 1 });
step("A closed after successful probe", getCircuitState(db, { providerId: "drill-a", now: t1 + 2, config: cfg }).state === "closed");
routed = healthAwareRouting(db, { providerIds: ["drill-a", "drill-b"], now: t1 + 2, config: cfg }).available;
step("routing includes recovered A again", routed.includes("drill-a") && routed.includes("drill-b"), { routed });

// 4. Half-open failure re-trips (probe honesty).
for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "drill-a", success: false, config: cfg, now: t1 + 10 + i });
const t2 = t1 + 31_000;
step("A half-opens again", getCircuitState(db, { providerId: "drill-a", now: t2, config: cfg }).state === "half_open");
recordProviderOutcome(db, { providerId: "drill-a", success: false, config: cfg, now: t2 + 1 });
step("failed probe re-trips A open", getCircuitState(db, { providerId: "drill-a", now: t2 + 2, config: cfg }).state === "open");

// 5. Audit integrity across the whole drill.
const audit = verifyAuditChainV1(db);
step("audit chain intact", audit.ok === true, { entries: audit.entries ?? audit.count ?? "n/a" });

const evidence = { drill: "circuit-breaker-failover", at: new Date().toISOString(), ok: true, steps };
try {
  writeFileSync(outPath, JSON.stringify(evidence, null, 2));
} catch (e) {
  console.error(`DRILL PASS but evidence write failed: ${e.message} (script still exits 0 — drill assertions passed)`);
}
console.log(`DRILL PASS (${steps.length} steps) → ${outPath}`);
for (const s of steps) console.log(`  ✓ ${s.name}`);
