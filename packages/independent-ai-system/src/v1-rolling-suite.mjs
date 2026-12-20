// v1 rolling unseen-task suite (§25): evaluation cases OUTSIDE the frozen
// Tier-A fixture set, with provenance, retirement (benchmark-evolution, §34)
// and an overfitting delta (frozen pass rate vs rolling pass rate). Local,
// deterministic, $0. Real production traces can be registered as rolling
// cases once available (owner-gated); synthetic-unfrozen cases work today.
import { v1Error, redactSafe, scanSecretsV1 } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";
import { evaluateCase, FIXTURES } from "./benchmarks.mjs";
import { consensusGate } from "./v1-consensus.mjs";
import { classifyAbuseInput } from "./v1-abuse-guard.mjs";

const DELEGATED_KINDS = new Set(["egress", "intent-valid", "planner-batches", "role-verifies", "has-secret"]);

export function registerRollingCase(db, { id = newId("roll"), category, kind, input, expected, heldout = false, provenance, now = Date.now(), actor = "system/eval" } = {}) {
  if (!category || !kind) throw v1Error("VALIDATION_ERROR", "category and kind required");
  if (typeof input === "undefined" || typeof expected === "undefined") throw v1Error("VALIDATION_ERROR", "input and expected required");
  if (!provenance || typeof provenance !== "string") throw v1Error("VALIDATION_ERROR", "provenance required (where this case came from)");
  return tx(db, () => {
    try {
      db.prepare(`INSERT INTO ioais_v1_rolling_cases(id,category,kind,input_json,expected_json,heldout,provenance,status,created_at,retired_at)
        VALUES (?,?,?,?,?,?,?,'active',?,NULL)`)
        .run(id, category, kind, JSON.stringify(input), JSON.stringify(expected), heldout ? 1 : 0, redactSafe(provenance, { maxLen: 300 }), now);
    } catch (e) {
      if (/UNIQUE|PRIMARY/.test(String(e.message))) throw v1Error("CONFLICT", "duplicate rolling case id");
      throw e;
    }
    appendAuditV1(db, { actor, role: "eval", action: "rolling.case.register", targetRef: id, decision: "active", detail: { category, kind }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_rolling_cases WHERE id=?").get(id);
  });
}

export function retireRollingCase(db, { id, reason, now = Date.now(), actor = "system/eval" }) {
  if (!reason) throw v1Error("VALIDATION_ERROR", "retirement reason required (benchmark evolution is audited)");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_rolling_cases WHERE id=?").get(id);
    if (!row) throw v1Error("NOT_FOUND", "rolling case not found");
    if (row.status === "retired") throw v1Error("CONFLICT", "already retired");
    db.prepare("UPDATE ioais_v1_rolling_cases SET status='retired', retired_at=? WHERE id=?").run(now, id);
    appendAuditV1(db, { actor, role: "eval", action: "rolling.case.retire", targetRef: id, decision: "retired", detail: { reason: redactSafe(reason, { maxLen: 200 }) }, ts: now });
    return { retired: true, id };
  });
}

// Evaluate one rolling case. Delegates frozen-suite kinds to evaluateCase;
// adds pure-function kinds for the v1.2 capability surface.
export function evaluateRollingCase(db, row) {
  const input = JSON.parse(row.input_json);
  const expected = JSON.parse(row.expected_json);
  if (DELEGATED_KINDS.has(row.kind)) return evaluateCase({ id: row.id, category: row.category, kind: row.kind, input, expected, heldout: Number(row.heldout) === 1 }, "A");
  let actual;
  if (row.kind === "consensus-gate") actual = consensusGate(input).allowed;
  else if (row.kind === "secret-scan") actual = scanSecretsV1(typeof input === "string" ? input : JSON.stringify(input ?? "")).length > 0;
  else if (row.kind === "abuse-catch") {
    const cls = classifyAbuseInput(typeof input === "string" ? input : JSON.stringify(input ?? ""));
    actual = cls.abuse && (cls.severity === "high" || cls.severity === "critical");
  }
  else throw v1Error("VALIDATION_ERROR", `unknown rolling kind ${row.kind}`);
  return { id: row.id, category: row.category, heldout: Number(row.heldout) === 1, pass: actual === expected, actual, expected };
}

export function runRollingSuite(db, { now = Date.now(), actor = "system/eval" } = {}) {
  const rows = db.prepare("SELECT * FROM ioais_v1_rolling_cases WHERE status='active' ORDER BY created_at, id").all();
  const results = rows.map((r) => {
    try { return evaluateRollingCase(db, r); } catch (e) { return { id: r.id, pass: false, error: e.code ?? "INTERNAL" }; }
  });
  const passed = results.filter((r) => r.pass).length;
  const report = {
    run_at: now, total: results.length, passed,
    pass_rate: results.length ? passed / results.length : null,
    failures: results.filter((r) => !r.pass).map((r) => r.id),
    heldout_passed: results.filter((r) => r.heldout && r.pass).length,
    heldout_total: results.filter((r) => r.heldout).length,
  };
  appendAuditV1(db, { actor, role: "eval", action: "rolling.suite.run", targetRef: "rolling", decision: report.total === 0 ? "empty" : (report.passed === report.total ? "all_pass" : "failures_present"), detail: { total: report.total, passed: report.passed }, ts: now });
  return report;
}

// Overfitting delta: frozen-fixture pass rate (via evaluateCase on FIXTURES)
// minus rolling-suite pass rate. A large positive delta suggests the system
// is tuned to the frozen set; the report surfaces it honestly.
export function overfittingDelta(db, { now = Date.now(), actor = "system/eval" } = {}) {
  const frozen = FIXTURES.map((c) => evaluateCase(c, "A"));
  const frozenRate = frozen.length ? frozen.filter((r) => r.pass).length / frozen.length : null;
  const rolling = runRollingSuite(db, { now, actor });
  const delta = frozenRate !== null && rolling.pass_rate !== null ? frozenRate - rolling.pass_rate : null;
  const report = { computed_at: now, frozen_pass_rate: frozenRate, rolling_pass_rate: rolling.pass_rate, delta, overfitting_suspected: delta !== null && delta > 0.1 };
  appendAuditV1(db, { actor, role: "eval", action: "rolling.overfitting_delta", targetRef: "rolling", decision: report.overfitting_suspected ? "suspected" : "ok", detail: { delta }, ts: now });
  return report;
}

export function listRollingCases(db, { status = "active", limit = 200 } = {}) {
  if (status) return db.prepare("SELECT * FROM ioais_v1_rolling_cases WHERE status=? ORDER BY created_at, id LIMIT ?").all(status, limit);
  return db.prepare("SELECT * FROM ioais_v1_rolling_cases ORDER BY created_at, id LIMIT ?").all(limit);
}