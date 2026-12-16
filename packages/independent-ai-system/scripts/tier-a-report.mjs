// Generates a Tier-A evidence report (Markdown) from a real local run.
// Usage: node scripts/tier-a-report.mjs <out.md> [dbPath]
import { writeFileSync } from "node:fs";
import { openStore } from "../src/db.mjs";
import { runTierA, runAblation, summarizeRuns, FIXTURE_SET_HASH, FIXTURES } from "../src/benchmarks.mjs";

const out = process.argv[2];
if (!out) { console.error("usage: node scripts/tier-a-report.mjs <out.md> [dbPath]"); process.exit(2); }
const store = openStore({ primaryPath: process.argv[3] ?? ":memory:" });
runTierA(store.db, { trials: 5 });
const core = summarizeRuns(store.db, "tierA-core");
const abl = runAblation(store.db, { trials: 5 });
const f = (n) => (n === null || n === undefined ? "n/a" : Number(n).toFixed(4));
const ci = (s) => `${f(s.mean)} [${f(s.ci95Low)}, ${f(s.ci95High)}] (n=${s.n}, sd=${f(s.sd)})`;
const lines = [
  "# Tier-A Evidence Report (local, $0, deterministic)",
  "",
  `Generated: ${new Date().toISOString()} by \`scripts/tier-a-report.mjs\` (reproducible: \`npm run report:tier-a -- <out.md>\`).`,
  `Fixture set hash: \`${FIXTURE_SET_HASH}\` (${FIXTURES.length} cases, ${FIXTURES.filter((c) => c.heldout).length} held-out).`,
  "Scope: deterministic local engines only (egress, intent, planner DAG, workforce contracts).",
  "This is NOT a model benchmark. Tier-B (Astra 6.3 / Fable 5.2) remains BLOCKED (U5: no authorized budget). No scores invented.",
  "Cost: $0 (no provider calls). CI method: mean ± 1.96·sd/√n over ≥5 seeded trials; identical trials ⇒ degenerate CI width 0 (reported honestly).",
  "",
  "## Core suite (arm A, full system)",
  `- Overall pass rate: ${ci(core.overall)}`,
  `- Held-out generalization: ${ci(core.generalization)}`,
  `- Persistent failures: ${core.persistentFailures.length ? core.persistentFailures.join(", ") : "none"}`,
  "",
  "| Category | Pass rate CI |",
  "|---|---|",
  ...Object.entries(core.byCategory).map(([k, v]) => `| ${k} | ${ci(v)} |`),
  "",
  "## Ablations (egress arms over full corpus)",
  "| Arm | Meaning | Pass rate (first trial) | Mean CI |",
  "|---|---|---|---|",
  ...Object.entries(abl).map(([arm, s]) => `| ${arm} | ${{ A: "full", B: "bare declared-class only", C: "full+scan", D: "minus egress" }[arm]} | ${f(s.firstPassRate)} | ${ci(s.overall)} |`),
  "",
  "## Notes",
  "- Failures, when present, are published per-case in `ioais_benchmark_runs.result_json` and listed above; nothing is hidden.",
  "- Held-out fixtures are never tuned on; generalization is reported separately from dev fixtures.",
  "- Randomized (seeded) case order per trial; order is recorded in each run artifact.",
];
writeFileSync(out, lines.join("\n") + "\n");
console.log(`tier-a report written to ${out} (core mean=${core.overall.mean}, generalization=${core.generalization.mean})`);
store.close();
