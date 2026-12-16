// Phase 11: generate signed evidence pack. Runs the real test suite first
// (node --test) and embeds its summary — results are never typed by hand.
// Usage: node scripts/evidence-pack.mjs <outDir> [dbPath] [--skip-tests]
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../src/db.mjs";
import { openLedger } from "../src/ledger.mjs";
import { ensureKeyPair } from "../src/checkpoints.mjs";
import { runTierA } from "../src/benchmarks.mjs";
import { seedVerifiedProviders } from "../src/registry.mjs";
import { buildEvidencePack, writeEvidencePack } from "../src/evidence-pack.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const outDir = process.argv[2];
if (!outDir) { console.error("usage: node scripts/evidence-pack.mjs <outDir> [dbPath] [--skip-tests]"); process.exit(2); }
const skipTests = process.argv.includes("--skip-tests");
const dbPath = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : join(root, "data", "evidence.db");
mkdirSync(outDir, { recursive: true });

let testSummary = { provided: false, note: "skipped via --skip-tests" };
if (!skipTests) {
  const testFiles = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => join("test", f));
  const r = spawnSync(process.execPath, ["--test", ...testFiles], { cwd: root, encoding: "utf8", timeout: 600000 });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const get = (re) => Number(out.match(re)?.[1] ?? 0);
  testSummary = { provided: true, tests: get(/ℹ tests (\d+)/), pass: get(/ℹ pass (\d+)/), fail: get(/ℹ fail (\d+)/), exitCode: r.status, note: "from `node --test test/` executed by this script" };
  if (r.status !== 0) { console.error("test suite FAILED — evidence pack still written with failing summary (honesty over green)\n", out.slice(-3000)); }
}
const store = openStore({ primaryPath: dbPath });
seedVerifiedProviders(store.db);
runTierA(store.db, { trials: 5 });
// Real end-to-end journey on the evidence DB so audit/counts are evidence, not zeros.
{
  const { MockAdapter } = await import("../src/termux-adapter.mjs");
  const a = new MockAdapter(store);
  const k = (s) => `pack-${s}-${Math.random().toString(36).slice(2, 10)}`;
  const { task } = await a.enqueue({ idempotencyKey: k("t"), title: "evidence-pack smoke journey", role: "backend-engineer", capability: "coding", acceptanceCriteria: [{ id: "c1", text: "works", required: true }], dataClass: "INTERNAL", verificationClass: "standard" });
  const lease = await a.claim(task.id, "pack-worker", 60000, k("c"));
  await a.dispatch(lease, { independenceDomainId: "dom-openai" }, k("d"));
  const ev = await a.submitEvidence({ taskId: task.id, attemptId: lease.attemptId, workerId: "pack-worker", leaseId: lease.leaseId, fencingEpoch: lease.fencingEpoch, producerRole: "backend-engineer", kind: "test-log", uri: "evidence://pack", content: "pack smoke" }, k("e"));
  const sub = await a.submitResult(lease, {}, k("s"));
  const vl = await a.claimVerification(sub.verificationId, "pack-verifier", 60000, k("v"));
  await a.submitVerdict(vl, { verifierRole: "independent-verification-agent", verifierDomainId: "dom-anthropic", decision: "pass", criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: [ev.id] }] }, k("vd"));
  await a.authorizeCompletion(task.id, sub.verificationId, { actorId: "pack-scheduler", role: "scheduler" }, k("done"));
}
const ledger = openLedger(join(dirname(dbPath), "deletion-ledger.db"));
const keys = ensureKeyPair(join(dirname(dbPath), "keys"));
const pack = buildEvidencePack({ store, ledger, keys, testSummary });
const res = writeEvidencePack(pack, join(outDir, "RELEASE_EVIDENCE.md"), join(outDir, "RELEASE_EVIDENCE.json"));
console.log(`evidence pack written: ${JSON.stringify(res)} tests=${testSummary.pass}/${testSummary.tests} pass auditOk=${pack.auditChain.ok}`);
store.close(); ledger.close();
if (testSummary.provided && testSummary.fail > 0) process.exit(1);
