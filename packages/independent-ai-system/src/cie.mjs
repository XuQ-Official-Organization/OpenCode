// Continuous Intelligence Engine (Module 16) — evidence-gated improvement.
// observe → classify → gap → baseline → experiment → measure → regression
// check → security review → (owner approval for sensitive) → adopt/Evidence.
// Never rewrites security policy; security veto is absolute; failed
// experiments are preserved, never hidden.
import { randomUUID } from "node:crypto";
import { AdapterError } from "./adapter.mjs";
import { appendAudit } from "./audit.mjs";
import { getTechnology, transitionTechnology, registerTechnology } from "./ecosystem.mjs";

const err = (code, m) => new AdapterError(code, m);
export const ROOT_CAUSES = ["model_capability", "context_retrieval", "routing", "orchestration", "verification", "tooling", "memory", "infra_quota", "prompt_spec"];
export const GAP_EDGES = new Set([
  "proposed->baselined", "baselined->experimenting", "experimenting->measured",
  "measured->security_review", "security_review->adopted", "security_review->rejected",
  "adopted->rolled_back", "proposed->rejected", "measured->rejected", "baselined->rejected",
]);

const CLASSIFY_RULES = [
  ["infra_quota", /(?:^|[^A-Za-z0-9_])(quota|rate.?limit|429|exhausted|no_free_provider)/i],
  ["routing", /\b(route|provider|model selection|egress blocked)\b/i],
  ["memory", /\b(memory|recall|forgot|stale knowledge|retrieval miss)\b/i],
  ["context_retrieval", /\b(context|retriev|missing information|not found in source)\b/i],
  ["verification", /\b(verdict|verifier|false completion|self-verif)/i],
  ["tooling", /\b(tool error|command|build fail|test harness|adapter)\b/i],
  ["orchestration", /\b(assign|reassign|lease|fencing|schedule|stale worker)\b/i],
  ["prompt_spec", /\b(ambiguous|underspecified|vague|unclear requirement)\b/i],
];
export function classifyFailure(text = "") {
  for (const [cause, re] of CLASSIFY_RULES) if (re.test(text)) return cause;
  return "model_capability";
}

function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
}

export function registerGap(db, {
  id = `gap-${randomUUID()}`, category, rootCauseClass, title, severity = "medium",
  evidenceRefs = [], hypothesis, metric, failureThreshold, rollbackPlan,
  actor = "system/cie", now = Date.now(),
} = {}) {
  if (!ROOT_CAUSES.includes(rootCauseClass)) throw err("PLAN_INVALID", `unknown rootCauseClass ${rootCauseClass}`);
  if (!category || !title || !hypothesis || !metric) throw err("PLAN_INVALID", "category/title/hypothesis/metric required");
  if (!Array.isArray(evidenceRefs) || evidenceRefs.length < 1) throw err("PLAN_INVALID", "at least one evidence ref required (no evidence, no gap)");
  return tx(db, () => {
    db.prepare(`INSERT INTO ioais_gap_registry(id,category,root_cause_class,title,severity,status,evidence_refs_json,hypothesis,metric,failure_threshold,rollback_plan,created_at,updated_at)
      VALUES (?,?,?,?,?, 'proposed', ?,?,?,?,?,?,?)`)
      .run(id, category, rootCauseClass, title, severity, JSON.stringify(evidenceRefs), hypothesis, metric, failureThreshold ?? null, rollbackPlan ?? null, now, now);
    appendAudit(db, { actor, role: "operator", action: "cie.gap_registered", targetRef: id, detail: { rootCauseClass, category }, ts: now });
    return getGap(db, id);
  });
}
export function getGap(db, id) { return db.prepare("SELECT * FROM ioais_gap_registry WHERE id=?").get(id) ?? null; }
export function listGaps(db, status) {
  return status
    ? db.prepare("SELECT * FROM ioais_gap_registry WHERE status=? ORDER BY created_at").all(status)
    : db.prepare("SELECT * FROM ioais_gap_registry ORDER BY created_at").all();
}

export function transitionGap(db, id, to, { actor = "system/cie", securityCleared = false, ownerApprovedBy = null, now = Date.now() } = {}) {
  return tx(db, () => {
    const g = getGap(db, id); if (!g) throw err("PLAN_INVALID", "gap not found");
    if (!GAP_EDGES.has(`${g.status}->${to}`)) throw err("INVALID_TRANSITION", `gap ${g.status} -> ${to} not allowed`);
    if (to === "adopted") {
      if (g.category === "security_policy") throw err("SECURITY_VETOED", "CIE may never rewrite security policy");
      if (!securityCleared) throw err("VERIFICATION_REQUIRED", "security review clearance required before adoption");
      if (!ownerApprovedBy) throw err("APPROVAL_REQUIRED", "owner approval required for adoption");
    }
    if (to === "rolled_back" && !g.rollback_plan) throw err("PLAN_INVALID", "rollback requires a recorded rollback_plan");
    db.prepare("UPDATE ioais_gap_registry SET status=?, updated_at=? WHERE id=?").run(to, now, id);
    appendAudit(db, { actor, role: "operator", action: `cie.gap_${to}`, targetRef: id, detail: { from: g.status }, ts: now });
    return getGap(db, id);
  });
}

// Threshold syntax: ">=0.9", "<=50", "==100%", ">0.8"
export function meetsThreshold(value, threshold) {
  if (threshold === null || threshold === undefined) return null;
  const m = String(threshold).match(/^(>=|<=|==|>|<)\s*([0-9]*\.?[0-9]+)%?$/);
  if (!m) throw err("PLAN_INVALID", `unparseable threshold ${threshold}`);
  const t = Number(m[2]) / (String(threshold).includes("%") ? 100 : 1);
  switch (m[1]) {
    case ">=": return value >= t;
    case "<=": return value <= t;
    case "==": return value === t;
    case ">": return value > t;
    case "<": return value < t;
  }
}
export function recordExperiment(db, {
  gapId, hypothesis, baselineRef = null, fixtureSetHash, metric, threshold,
  result, decision, actor = "system/cie", now = Date.now(),
} = {}) {
  const g = getGap(db, gapId); if (!g) throw err("PLAN_INVALID", "gap not found");
  if (!["baselined", "experimenting"].includes(g.status)) throw err("INVALID_TRANSITION", `gap is ${g.status}; baseline it before experimenting`);
  if (!["adopt", "reject", "rollback"].includes(decision)) throw err("PLAN_INVALID", "decision must be adopt|reject|rollback");
  if (typeof result?.value !== "number") throw err("PLAN_INVALID", "result.value (number) required");
  const meets = meetsThreshold(result.value, threshold ?? g.failure_threshold);
  if (decision === "adopt" && meets !== true)
    throw err("VERIFICATION_REQUIRED", `experiment does not meet threshold (${metric} ${result.value} vs ${threshold ?? g.failure_threshold}) — record it as reject instead; failures are never hidden`);
  return tx(db, () => {
    const id = `exp-${randomUUID()}`;
    db.prepare("INSERT INTO ioais_experiments(id,gap_id,hypothesis,baseline_ref,fixture_set_hash,metric,threshold,result_json,decision,created_at,decided_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, gapId, hypothesis ?? g.hypothesis, baselineRef, fixtureSetHash, metric, threshold ?? g.failure_threshold, JSON.stringify({ ...result, meets }), decision, now, now);
    if (g.status === "baselined") db.prepare("UPDATE ioais_gap_registry SET status='experimenting', updated_at=? WHERE id=?").run(now, gapId);
    appendAudit(db, { actor, role: "operator", action: "cie.experiment_recorded", targetRef: gapId, detail: { experimentId: id, decision, meets }, ts: now });
    return db.prepare("SELECT * FROM ioais_experiments WHERE id=?").get(id);
  });
}
export function listExperiments(db, gapId) {
  return gapId
    ? db.prepare("SELECT * FROM ioais_experiments WHERE gap_id=? ORDER BY decided_at").all(gapId)
    : db.prepare("SELECT * FROM ioais_experiments ORDER BY decided_at").all();
}

// Regression: mean of latest trial-batch vs previous trial-batch of the
// suite (batch size from the run's recorded protocol config); drop > tolerance.
export function checkRegression(db, { suite, tolerance = 0.02, registerGapIfDetected = null, now = Date.now() } = {}) {
  const rows = db.prepare("SELECT * FROM ioais_benchmark_runs WHERE suite=? ORDER BY created_at DESC, rowid DESC").all(suite);
  if (rows.length < 2) return { suite, regressionDetected: false, reason: "insufficient runs" };
  let batchSize = 5;
  try { batchSize = JSON.parse(rows[0].config_json).trials ?? 5; } catch {}
  batchSize = Math.max(1, batchSize);
  const latestBatch = rows.slice(0, batchSize), baselineBatch = rows.slice(batchSize, batchSize * 2);
  if (!baselineBatch.length) return { suite, regressionDetected: false, reason: "no baseline batch" };
  const avg = (rs) => rs.reduce((s, r) => s + JSON.parse(r.result_json).passRate, 0) / rs.length;
  const latestPassRate = avg(latestBatch), baselinePassRate = avg(baselineBatch);
  const delta = latestPassRate - baselinePassRate;
  const regressionDetected = delta < -tolerance;
  let gap = null;
  if (regressionDetected && registerGapIfDetected) {
    gap = registerGap(db, {
      ...registerGapIfDetected,
      evidenceRefs: [baselineBatch[0].id, latestBatch[0].id],
      now,
    });
  }
  return { suite, regressionDetected, latestPassRate, baselinePassRate, delta, batchSize, gap };
}

// Module 23 adoption gate: technology may enter CIE only sandbox-tested +
// security-reviewed; integration still requires gap adoption path.
export function evaluateTechnologyForGap(db, techId) {
  const t = getTechnology(db, techId);
  if (!t) return { eligible: false, reasons: ["technology not found"] };
  const reasons = [];
  if (!["SANDBOX_TESTED", "INTEGRATED", "VERIFIED"].includes(t.status)) reasons.push(`status ${t.status} below SANDBOX_TESTED`);
  if (t.security_status === "unreviewed" || !t.security_status) reasons.push("security review required");
  if (!reasons.length) return { eligible: true, reasons: ["sandbox-tested and security-reviewed; proceed via gap lifecycle"] };
  return { eligible: false, reasons };
}

// Read-only discovery ingestion boundary (Module 23): candidates injected by
// an external read-only fetcher; records DISCOVERED only, dedupes by URI.
export function importDiscoveredTechnologies(db, candidates = [], { actor = "system/discovery", now = Date.now() } = {}) {
  const imported = [], skipped = [];
  for (const c of candidates) {
    try {
      const existing = db.prepare("SELECT id FROM ioais_technology_registry WHERE source_uri=?").get(c.sourceUri);
      if (existing) { skipped.push({ sourceUri: c.sourceUri, reason: "already registered" }); continue; }
      imported.push(registerTechnology(db, c, now).id);
    } catch (e) { skipped.push({ sourceUri: c.sourceUri, reason: e.message }); }
  }
  appendAudit(db, { actor, role: "operator", action: "ecosystem.discovery_import", targetRef: null, detail: { imported: imported.length, skipped: skipped.length }, ts: now });
  return { imported, skipped };
}
export { transitionTechnology };
