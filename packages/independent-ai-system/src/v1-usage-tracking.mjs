// v1 usage tracking: wraps gateway dispatch with auditable cost-ledger and
// observability recording. Best-effort guarantee: a tracking failure NEVER
// corrupts an already-successful dispatch (the provider responded); failures
// are themselves audited (usage.tracking_failed) so tracking gaps are never
// silent. The $0 guarantee is enforced downstream by the cost ledger's
// schema CHECK(cost_usd = 0) and module rejection.
import { v1Error, redactSafe } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";
import { dispatchGateway } from "./v1-gateway.mjs";
import { recordCostEntry } from "./v1-cost-ledger.mjs";
import { recordCostMetric } from "./v1-observability.mjs";

export async function dispatchWithUsageTracking(db, dispatchOpts = {}, { metrics = null, now = Date.now(), actor = "gateway" } = {}) {
  if (!db || typeof db.prepare !== "function") throw v1Error("VALIDATION_ERROR", "db required");
  const startedAt = Date.now();
  const result = await dispatchGateway(db, dispatchOpts);
  const wallMs = Date.now() - startedAt;
  const usage = result.usage ?? {};
  const tokens = usage.tokens ?? {};
  const taskId = dispatchOpts.taskId ?? null;
  const providerId = dispatchOpts.providerId ?? null;
  try {
    recordCostEntry(db, { taskId, providerId, kind: "tokens_in", amount: Number(tokens.in) || 0, now });
    recordCostEntry(db, { taskId, providerId, kind: "tokens_out", amount: Number(tokens.out) || 0, now });
    recordCostEntry(db, { taskId, providerId, kind: "model_calls", amount: 1, now });
    if (wallMs > 0) recordCostEntry(db, { taskId, providerId, kind: "wall_ms", amount: wallMs, now });
    if (metrics) {
      recordCostMetric(metrics, { kind: "tokens_in", amount: Number(tokens.in) || 0, taskId, at: now });
      recordCostMetric(metrics, { kind: "model_calls", amount: 1, taskId, at: now });
      metrics.increment("dispatch.tracked", { labels: { taskId: taskId ?? "none", providerId: providerId ?? "none" }, delta: 1, at: now });
    }
  } catch (e) {
    // Best-effort: the dispatch already succeeded; audit the tracking gap.
    try {
      appendAuditV1(db, { actor, role: "gateway", action: "usage.tracking_failed", targetRef: taskId ?? "dispatch", decision: "failed", detail: { code: e.code ?? "INTERNAL", reason: redactSafe(e.message ?? "", { maxLen: 200 }) }, ts: now });
    } catch { /* audit sink down; dispatch result still returned */ }
  }
  return result;
}