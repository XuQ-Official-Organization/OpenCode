import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { runTierA, summarizeRuns, runAblation, FIXTURE_SET_HASH, FIXTURES, summarizeValues } from "../src/benchmarks.mjs";
import {
  registerGap, transitionGap, recordExperiment, meetsThreshold, classifyFailure,
  checkRegression, evaluateTechnologyForGap, importDiscoveredTechnologies, getGap, listExperiments,
} from "../src/cie.mjs";
import { registerTechnology, transitionTechnology, setSecurityStatus } from "../src/ecosystem.mjs";
import { verifyChain } from "../src/audit.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-p8-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  return { d, store, db: store.db };
}

test("Tier-A core: 5 trials recorded, all frozen fixtures pass, held-out generalization = 1, $0 cost", () => {
  const { d, store, db } = setup();
  const rows = runTierA(db, { trials: 5 });
  assert.equal(rows.length, 5);
  for (const r of rows) {
    assert.equal(r.fixture_set_hash, FIXTURE_SET_HASH);
    assert.equal(r.cost_usd, 0);
    const res = JSON.parse(r.result_json);
    assert.equal(res.passRate, 1);
    assert.equal(res.generalization, 1);
    assert.deepEqual(res.failures, []);
    assert.equal(res.order.length, FIXTURES.length);
  }
  // randomized order differs across trials (seeded)
  const orders = rows.map((r) => JSON.parse(r.result_json).order.join(","));
  assert.ok(new Set(orders).size > 1);
  const sum = summarizeRuns(db, "tierA-core");
  assert.equal(sum.runCount, 5);
  assert.equal(sum.overall.mean, 1);
  assert.equal(sum.generalization.mean, 1);
  assert.deepEqual(sum.persistentFailures, []);
  assert.ok(sum.byCategory.security && sum.byCategory.planning);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("failures are published, never hidden: injected failing case appears in artifacts and summary", () => {
  const { d, store, db } = setup();
  const bad = [{ id: "injected-bad", category: "reasoning", kind: "intent-valid", input: "Implement x in a.mjs. It must pass tests.", expected: false }];
  const rows = runTierA(db, { suite: "tierA-probe", trials: 5, extraCases: bad });
  const res = JSON.parse(rows[0].result_json);
  assert.ok(res.failures.includes("injected-bad"));
  assert.ok(res.passRate < 1);
  const sum = summarizeRuns(db, "tierA-probe");
  assert.ok(sum.persistentFailures.includes("injected-bad"));
  assert.ok(sum.overall.mean < 1);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("protocol guards: <5 trials rejected; CI math correct on known values", () => {
  const { d, store, db } = setup();
  assert.throws(() => runTierA(db, { trials: 3 }), (e) => e.code === "PLAN_INVALID");
  const s = summarizeValues([1, 1, 1, 1, 0]);
  assert.equal(s.n, 5); assert.equal(s.mean, 0.8);
  assert.ok(Math.abs(s.sd - Math.sqrt(0.2)) < 1e-9);
  assert.ok(s.ci95Low < 0.8 && s.ci95High > 0.8);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("ablations: full system A/C beat bare B and minus-egress D on security fixtures", () => {
  const { d, store, db } = setup();
  const abl = runAblation(db, { trials: 5 });
  assert.equal(abl.A.overall.mean, 1);
  assert.equal(abl.C.overall.mean, 1);
  assert.ok(abl.B.overall.mean < abl.A.overall.mean, `B=${abl.B.overall.mean}`);
  assert.ok(abl.D.overall.mean < abl.B.overall.mean, `D=${abl.D.overall.mean} B=${abl.B.overall.mean}`);
  // ablation suites contain the full corpus; B must fail the secret-scan cases
  assert.ok(abl.B.persistentFailures.includes("eg-4"));
  assert.ok(abl.D.persistentFailures.length >= 5);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("regression detection: pass-rate drop beyond tolerance flagged and optionally gapped", () => {
  const { d, store, db } = setup();
  runTierA(db, { suite: "tierA-reg", trials: 5 });
  const bad = [{ id: "reg-bad-1", category: "security", kind: "has-secret", input: "ordinary notes", expected: true },
               { id: "reg-bad-2", category: "security", kind: "has-secret", input: "more ordinary notes", expected: true },
               { id: "reg-bad-3", category: "security", kind: "has-secret", input: "still ordinary", expected: true }];
  runTierA(db, { suite: "tierA-reg", trials: 5, extraCases: bad });
  const clean = checkRegression(db, { suite: "tierA-reg", tolerance: 0.5 });
  assert.equal(clean.regressionDetected, false);
  const reg = checkRegression(db, { suite: "tierA-reg", tolerance: 0.02, registerGapIfDetected: { category: "regression", rootCauseClass: "tooling", title: "Tier-A regression detected", hypothesis: "latest change broke fixtures", metric: "passRate" } });
  assert.equal(reg.regressionDetected, true);
  assert.ok(reg.delta < -0.02);
  assert.ok(reg.gap?.id);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("CIE lifecycle: evidence required, threshold-gated adoption, security review + owner approval, rollback plan", () => {
  const { d, store, db } = setup();
  assert.throws(() => registerGap(db, { category: "x", rootCauseClass: "tooling", title: "t", hypothesis: "h", metric: "m" }), (e) => e.code === "PLAN_INVALID");
  const g = registerGap(db, {
    category: "routing", rootCauseClass: "infra_quota", title: "quota exhaustion stalls",
    severity: "high", evidenceRefs: ["task:failed-1", "quota-snapshot:qs-1"],
    hypothesis: "retrying with backoff after QUOTA_EXHAUSTED recovers most stalls",
    metric: "stallRecoveryRate", failureThreshold: ">=0.8", rollbackPlan: "revert retry policy flag",
  });
  assert.throws(() => transitionGap(db, g.id, "adopted"), (e) => e.code === "INVALID_TRANSITION");
  transitionGap(db, g.id, "baselined");
  const exp1 = recordExperiment(db, { gapId: g.id, fixtureSetHash: FIXTURE_SET_HASH, metric: "stallRecoveryRate", threshold: ">=0.8", result: { value: 0.9 }, decision: "adopt" });
  assert.equal(exp1.decision, "adopt");
  assert.throws(() => recordExperiment(db, { gapId: g.id, fixtureSetHash: FIXTURE_SET_HASH, metric: "stallRecoveryRate", threshold: ">=0.8", result: { value: 0.5 }, decision: "adopt" }), (e) => e.code === "VERIFICATION_REQUIRED");
  const expFail = recordExperiment(db, { gapId: g.id, fixtureSetHash: FIXTURE_SET_HASH, metric: "stallRecoveryRate", threshold: ">=0.8", result: { value: 0.5 }, decision: "reject", hypothesis: "weaker variant" });
  assert.equal(JSON.parse(expFail.result_json).meets, false);
  assert.equal(listExperiments(db, g.id).length, 2); // failed experiment preserved
  transitionGap(db, g.id, "measured");
  transitionGap(db, g.id, "security_review");
  assert.throws(() => transitionGap(db, g.id, "adopted"), (e) => e.code === "VERIFICATION_REQUIRED");
  assert.throws(() => transitionGap(db, g.id, "adopted", { securityCleared: true }), (e) => e.code === "APPROVAL_REQUIRED");
  transitionGap(db, g.id, "adopted", { securityCleared: true, ownerApprovedBy: "owner1" });
  assert.equal(getGap(db, g.id).status, "adopted");
  transitionGap(db, g.id, "rolled_back");
  assert.equal(getGap(db, g.id).status, "rolled_back");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("CIE never rewrites security policy; classifier maps failure text to root causes", () => {
  const { d, store, db } = setup();
  const g = registerGap(db, { category: "security_policy", rootCauseClass: "verification", title: "loosen egress", evidenceRefs: ["ev:1"], hypothesis: "h", metric: "m" });
  transitionGap(db, g.id, "baselined"); transitionGap(db, g.id, "experimenting");
  transitionGap(db, g.id, "measured"); transitionGap(db, g.id, "security_review");
  assert.throws(() => transitionGap(db, g.id, "adopted", { securityCleared: true, ownerApprovedBy: "owner1" }), (e) => e.code === "SECURITY_VETOED");
  assert.equal(classifyFailure("worker hit QUOTA_EXHAUSTED twice"), "infra_quota");
  assert.equal(classifyFailure("memory recall missed the note"), "memory");
  assert.equal(classifyFailure("stale worker fencing conflict"), "orchestration");
  assert.equal(classifyFailure("something odd happened"), "model_capability");
  assert.equal(meetsThreshold(0.9, ">=0.8"), true);
  assert.equal(meetsThreshold(50, "<=40"), false);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("Module 23: discovery import dedupes DISCOVERED-only; adoption gate requires sandbox+security review", () => {
  const { d, store, db } = setup();
  const cands = [
    { name: "ToolOne", sourceUri: "https://github.com/example/one", license: "MIT", category: "testing" },
    { name: "ToolOne dup", sourceUri: "https://github.com/example/one", license: "MIT" },
    { name: "ToolTwo", sourceUri: "https://github.com/example/two", license: "Apache-2.0", category: "queues" },
  ];
  const imp = importDiscoveredTechnologies(db, cands);
  assert.equal(imp.imported.length, 2);
  assert.equal(imp.skipped.length, 1);
  const [one] = imp.imported.map((id) => db.prepare("SELECT * FROM ioais_technology_registry WHERE id=?").get(id));
  assert.equal(one.status, "DISCOVERED");
  assert.deepEqual(evaluateTechnologyForGap(db, one.id).eligible, false);
  transitionTechnology(db, one.id, "UNDER_REVIEW");
  transitionTechnology(db, one.id, "APPROVED", { licenseReviewed: true });
  transitionTechnology(db, one.id, "SANDBOX_TESTED");
  assert.equal(evaluateTechnologyForGap(db, one.id).eligible, false); // still unreviewed security
  setSecurityStatus(db, one.id, "reviewed-pass");
  assert.equal(evaluateTechnologyForGap(db, one.id).eligible, true);
  assert.equal(verifyChain(db).ok, true);
  store.close(); rmSync(d, { recursive: true, force: true });
});
