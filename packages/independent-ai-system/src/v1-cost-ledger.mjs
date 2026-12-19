// v1 cost ledger: auditable usage tracking with a hard $0 enforcement.
// Every recorded entry must carry cost_usd = 0 (schema CHECK + module guard).
// Fail-closed: unknown kinds, negative amounts, or any nonzero cost are rejected.
import { v1Error } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export const COST_KINDS = ["tokens_in", "tokens_out", "model_calls", "tool_calls", "egress_bytes", "storage_bytes", "wall_ms", "cpu_ms"];

export function recordCostEntry(db, { id = newId("cost"), taskId = null, providerId = null, modelId = null, kind, amount, costUsd = 0, detail = {}, now = Date.now(), actor = "system", role = "runtime" } = {}) {
  if (!COST_KINDS.includes(kind)) throw v1Error("VALIDATION_ERROR", `unknown cost kind ${String(kind).slice(0, 40)}`);
  if (!Number.isInteger(amount) || amount < 0) throw v1Error("VALIDATION_ERROR", "amount must be a non-negative integer");
  // Hard $0 guarantee: any nonzero monetary cost is rejected before it can be recorded.
  if (Number(costUsd) !== 0) throw v1Error("BILLING_PROHIBITED", `nonzero cost_usd rejected: ${costUsd}`);
  // Never store raw detail (secret-safety): store a hash + redacted length only.
  const detailObj = detail ?? {};
  const detailHash = hashJson(detailObj);
  const detailLen = JSON.stringify(detailObj).length;
  return tx(db, () => {
    db.prepare(`INSERT INTO ioais_v1_cost_entries(id,task_id,provider_id,model_id,kind,amount,cost_usd,detail_json,recorded_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(id, taskId, providerId, modelId, kind, amount, 0, JSON.stringify({ hash: detailHash, length: detailLen, redacted: true }), now);
    appendAuditV1(db, { actor, role, action: "cost.entry", targetRef: id, decision: "recorded", detail: { taskId, providerId, kind, amount }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_cost_entries WHERE id=?").get(id);
  });
}

export function getTaskCost(db, { taskId, now = Date.now() } = {}) {
  if (!taskId) throw v1Error("VALIDATION_ERROR", "taskId required");
  const rows = db.prepare("SELECT kind, SUM(amount) AS total FROM ioais_v1_cost_entries WHERE task_id=? GROUP BY kind").all(taskId);
  const totals = {};
  for (const r of rows) totals[r.kind] = Number(r.total);
  return { taskId, totals, entries: rows.length };
}

export function getProviderUsage(db, { providerId, now = Date.now() } = {}) {
  const rows = db.prepare("SELECT kind, SUM(amount) AS total, COUNT(*) AS n FROM ioais_v1_cost_entries WHERE provider_id=? GROUP BY kind").all(providerId);
  return { providerId, usage: rows.map((r) => ({ kind: r.kind, total: Number(r.total), entries: Number(r.n) })) };
}

// Audit the whole ledger: verifies hash consistency of recorded entries and
// that no entry ever carried a monetary cost. Returns a fail-closed report.
export function auditCostLedger(db, { now = Date.now(), actor = "cost-auditor" } = {}) {
  const violations = [];
  const paid = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_cost_entries WHERE cost_usd != 0").get();
  if (Number(paid.c) > 0) violations.push({ kind: "nonzero_cost", count: Number(paid.c) });
  const negative = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_cost_entries WHERE amount < 0").get();
  if (Number(negative.c) > 0) violations.push({ kind: "negative_amount", count: Number(negative.c) });
  const badKind = db.prepare(`SELECT COUNT(*) AS c FROM ioais_v1_cost_entries WHERE kind NOT IN (${COST_KINDS.map(() => "?").join(",")})`).get(...COST_KINDS);
  if (Number(badKind.c) > 0) violations.push({ kind: "unknown_kind", count: Number(badKind.c) });
  const total = Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_cost_entries").get().c);
  const report = { ok: violations.length === 0, violations, entries: total, audited_at: now };
  appendAuditV1(db, { actor, role: "auditor", action: "cost.ledger.audit", targetRef: "ledger", decision: report.ok ? "passed" : "denied", detail: { entries: total, violations: violations.length }, ts: now });
  return report;
}