#!/usr/bin/env node
// benchmark-strengthen.mjs — run multi-seed Tier-A + ablation benchmarks on the
// local deterministic harness ($0, no provider calls), record verified_internal
// benchmark claims, register the honest blocked claim (production-target latency
// needs owner-approved topology), and run the improvement cycle on real data.
// Run: node scripts/benchmark-strengthen.mjs [--json out.json]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openV1Store, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { runTierA, summarizeRuns, runAblation, FIXTURE_SET_HASH, FIXTURES } from "../src/benchmarks.mjs";
import { recordBenchmarkClaim, validateBenchmarkClaim } from "../src/v1-ops.mjs";
import { runImprovementCycle } from "../src/v1-improvement-cycle.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(here, "..", "data", "benchmark-evidence.sqlite");
const NOW = Date.now();
const OWNER = "principal-owner";

const jsonOut = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;

mkdirSync(dirname(DB_PATH), { recursive: true });
const { db, close } = openV1Store({ path: DB_PATH });
seedOwnerPrincipal(db, { principalId: OWNER, displayName: "Synthetic Owner", now: NOW });

// 1. Multi-seed Tier-A: three independent seeds x 5 trials = 15 deterministic trials.
const SEEDS = [42, 43, 44];
let totalTrials = 0;
for (const seed of SEEDS) {
  const rows = runTierA(db, { suite: "tierA-core", trials: 5, seed, now: NOW + totalTrials });
  totalTrials += rows.length;
}
const tierA = summarizeRuns(db, "tierA-core");

// 2. Ablation arms (A/C full vs B bare vs D minus-egress) on security fixtures.
const ablation = runAblation(db, { trials: 5, seed: 7, now: NOW + totalTrials + 100 });

// 3. Record verified_internal benchmark claims (validator-gated, $0 evidence).
const command = "node scripts/benchmark-strengthen.mjs";
const tierACheck = validateBenchmarkClaim({
  suite: "tierA-core",
  claim: `internal deterministic Tier-A pass rate ${tierA.overall?.mean ?? "?"} over ${tierA.runCount} trials (seeds ${SEEDS.join(",")}), generalization ${tierA.generalization?.mean ?? "?"}`,
  evidence: { measured_value: tierA.overall?.mean ?? 0, command, fixture_digest: FIXTURE_SET_HASH, fixture_count: FIXTURES.length, cold_warm_separated: true },
  kind: "internal_deterministic",
});
const tierAClaim = tierACheck.status === "verified_internal"
  ? recordBenchmarkClaim(db, { suite: "tierA-core", claim: tierACheck.claim ?? `Tier-A ${tierA.runCount} trials`, evidence: { measured_value: tierA.overall?.mean ?? 0, command, fixture_digest: FIXTURE_SET_HASH }, status: "verified_internal", now: NOW + 200 })
  : null;

const ablationArms = Object.keys(ablation);
const ablationCheck = validateBenchmarkClaim({
  suite: "tierA-ablation",
  claim: `ablation arms ${ablationArms.join("/")} measured on security fixtures, deterministic local harness`,
  evidence: { measured_value: ablation.A?.firstPassRate ?? 0, command, fixture_digest: FIXTURE_SET_HASH },
  kind: "internal_deterministic",
});
const ablationClaim = ablationCheck.status === "verified_internal"
  ? recordBenchmarkClaim(db, { suite: "tierA-ablation", claim: `ablation ${ablationArms.join("/")}`, evidence: { measured_value: ablation.A?.firstPassRate ?? 0, command, fixture_digest: FIXTURE_SET_HASH }, status: "verified_internal", now: NOW + 201 })
  : null;

// 4. Honest blocked claim: production-target latency cannot be measured locally.
recordBenchmarkClaim(db, {
  suite: "production-latency",
  claim: "P50/P95/P99 latency on the production deployment target",
  evidence: { reason: "production topology requires owner-approved deployment ($0 policy blocks external measurement)" },
  status: "blocked",
  now: NOW + 202,
});

// 5. Improvement cycle on real data: blocked claim becomes a tracked gap.
const cycle = runImprovementCycle(db, { now: NOW + 300 });

// 6. Evidence snapshot.
const evidence = {
  generated_at: new Date(NOW).toISOString(),
  harness: "deterministic local Tier-A (no provider calls, $0)",
  fixture_set_hash: FIXTURE_SET_HASH,
  fixture_count: FIXTURES.length,
  tierA: {
    seeds: SEEDS,
    run_count: tierA.runCount,
    overall_pass_rate: tierA.overall,
    generalization: tierA.generalization,
    persistent_failures: tierA.persistentFailures,
    by_category: tierA.byCategory,
  },
  ablation: Object.fromEntries(ablationArms.map((arm) => [arm, {
    first_pass_rate: ablation[arm].firstPassRate,
    run_count: ablation[arm].runCount,
    overall: ablation[arm].overall,
  }])),
  claims: {
    tierA_core: tierAClaim ? { status: tierAClaim.status, suite: tierAClaim.suite } : { status: "not_recorded", validator: tierACheck },
    ablation: ablationClaim ? { status: ablationClaim.status, suite: ablationClaim.suite } : { status: "not_recorded", validator: ablationCheck },
    production_latency: { status: "blocked", reason: "owner-approved topology required" },
  },
  improvement_cycle: { gaps_registered: cycle.gaps_registered, claims_scanned: cycle.claims_scanned, chain_ok: cycle.chain.ok },
};

if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify(evidence, null, 2));
  console.log(`Evidence snapshot written to ${jsonOut}`);
}

console.log(`Tier-A: ${tierA.runCount} runs | pass rate mean=${tierA.overall?.mean ?? "?"} | generalization mean=${tierA.generalization?.mean ?? "?"} | persistent failures=${tierA.persistentFailures.length}`);
for (const arm of ablationArms) {
  console.log(`Ablation ${arm}: firstPassRate=${ablation[arm].firstPassRate} runs=${ablation[arm].runCount}`);
}
console.log(`Claims: tierA=${tierAClaim?.status ?? tierACheck.status} ablation=${ablationClaim?.status ?? ablationCheck.status} production-latency=blocked`);
console.log(`Improvement cycle: scanned=${cycle.claims_scanned} gaps_registered=${cycle.gaps_registered} chain_ok=${cycle.chain.ok}`);
close();