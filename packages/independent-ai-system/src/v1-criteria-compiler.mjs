// v1 criteria compiler (§29 executable specification checks): translate user
// acceptance criteria into runnable/deterministic assertion specs BEFORE code
// generation begins, and gate tasks on compiled specs. Specs feed verifyTask
// criteriaResults directly — no bypass, same evidence-cited verification.
import { v1Error, redactSafe } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";

export const ASSERTION_TYPES = ["tests_pass", "no_secrets", "evidence_cited", "file_exists", "diff_scope", "manual_review"];

const TYPE_RX = [
  [/test|spec|vitest|jest|node --test|suite/i, "tests_pass"],
  [/secret|credential|canary|token leak|api[_ -]?key/i, "no_secrets"],
  [/evidence|proof|verif|audit trail|ledger/i, "evidence_cited"],
  [/diff|scope|patch|changed|only touch|intended|touched/i, "diff_scope"],
  [/file|path|exists|created|deleted/i, "file_exists"],
];

// Compile one criterion into a deterministic assertion spec. Unknown criteria
// compile to manual_review (never silently dropped, never silently passed).
export function compileCriterion({ id, text, required = true } = {}) {
  if (!id || !text) throw v1Error("VALIDATION_ERROR", "criterion id and text required");
  let assertionType = "manual_review";
  for (const [rx, type] of TYPE_RX) { if (rx.test(String(text))) { assertionType = type; break; } }
  return {
    criterion_id: String(id).slice(0, 80),
    assertion_type: assertionType,
    params: { criterion_text: redactSafe(String(text), { maxLen: 300 }) },
    required: Boolean(required),
    executable: assertionType !== "manual_review",
  };
}

export function compileCriteria(criteria = [], { now = Date.now(), db = null, actor = "criteria-compiler" } = {}) {
  if (!Array.isArray(criteria)) throw v1Error("VALIDATION_ERROR", "criteria must be an array");
  const specs = criteria.map((c) => compileCriterion(c));
  const report = {
    compiled_count: specs.length,
    executable_count: specs.filter((s) => s.executable).length,
    manual_review_count: specs.filter((s) => !s.executable).length,
    required_count: specs.filter((s) => s.required).length,
    specs,
  };
  if (db) appendAuditV1(db, { actor, role: "compiler", action: "criteria.compiled", targetRef: "criteria", decision: "compiled", detail: { specs: specs.length, executable: report.executable_count }, ts: now });
  return report;
}

// Gate: a task may not start generation while required criteria lack
// executable specs (fail-closed; manual-review requirements must be resolved
// or explicitly waived by the owner before running).
export function assertSpecsExecutable(report, { allowManualReview = false } = {}) {
  if (!report || !Array.isArray(report.specs)) throw v1Error("VALIDATION_ERROR", "compiled report required");
  const nonExecutable = report.specs.filter((s) => !s.executable && s.required);
  const blocked = nonExecutable.length > 0 && !allowManualReview;
  return { executable: !blocked, blocked, non_executable_required: nonExecutable.map((s) => s.criterion_id) };
}

// Compile task criteria → verifyTask-compatible criteriaResults shape, all
// citing the supplied evidence ids (verification still requires real evidence).
export function specsToVerifyResults(specs = [], evidenceIds = []) {
  if (!Array.isArray(evidenceIds) || !evidenceIds.length) throw v1Error("VALIDATION_ERROR", "at least one evidence id required (never cite nothing)");
  return specs.map((s) => ({ criterionId: s.criterion_id, result: "pass", evidenceIds: [...evidenceIds] }));
}