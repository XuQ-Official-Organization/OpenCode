// v1 tiered routing (§23): a cheap deterministic strategy handles triage,
// routing, and formatting (fast tier); only hard logic steps escalate to the
// strongest available strategy, under budget caps. Local, deterministic, $0.
import { v1Error, redactSafe } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";

export const TIERS = ["fast", "hard"];

const HARD_RX = /(design|architect|prove|optimize|refactor|debug|root cause|tradeoff|trade-off|security|vulnerab|invariant|formal|complex|why does|reason about|analyze|evaluate|compare|verify correctness)/i;
const FAST_RX = /(format|list|summarize|rename|typo|spell|greet|status|template|boilerplate|count|sort|convert|translate string)/i;

// Deterministic triage: hard signals win over fast signals; no signal → hard
// (fail-safe: unknown complexity escalates, never silently downgrades).
export function triage(question, { hardRx = HARD_RX, fastRx = FAST_RX } = {}) {
  const text = typeof question === "string" ? question : JSON.stringify(question ?? "");
  if (!text.trim()) throw v1Error("VALIDATION_ERROR", "question required");
  const hard = hardRx.test(text);
  const fast = !hard && fastRx.test(text);
  return { tier: hard || !fast ? "hard" : "fast", signals: { hard, fast }, reason: hard ? "hard_signal" : fast ? "fast_signal" : "no_signal_escalates" };
}

// Route a question to a tier strategy under budget caps. Budget exhaustion
// fails closed: escalation is refused rather than silently unbounded.
// When a db is supplied the routing decision is audit-chained (tamper-evident);
// without one the decision remains valid (routing is a pure policy function).
export function routeTier({ question, budget = {}, db = null, now = Date.now(), actor = "tier-router" } = {}) {
  const maxSteps = Number.isInteger(budget.maxSteps) && budget.maxSteps >= 0 ? budget.maxSteps : null;
  const t = triage(question);
  const result = { ...t, budget, escalation_allowed: true };
  if (maxSteps !== null && maxSteps === 0) { result.escalation_allowed = false; result.reason = "budget_exhausted"; }
  if (db) {
    appendAuditV1(db, { actor, role: "router", action: "tier.routed", targetRef: t.tier, decision: result.escalation_allowed ? "allowed" : "budget_refused", detail: { reason: t.reason }, ts: now });
  }
  return result;
}

// Plan tiered steps: classify each planned step, order fast steps first
// (triage/formatting/pre-fetch), hard logic steps after, preserving order
// within each tier. Deterministic.
export function planTieredSteps({ steps = [] } = {}) {
  if (!Array.isArray(steps)) throw v1Error("VALIDATION_ERROR", "steps must be an array");
  const classified = steps.map((s, i) => {
    const text = typeof s === "string" ? s : s?.description ?? s?.title ?? "";
    const t = triage(text || "step");
    return { index: i, step: typeof s === "string" ? redactSafe(s, { maxLen: 200 }) : s, tier: t.tier };
  });
  const fast = classified.filter((c) => c.tier === "fast");
  const hard = classified.filter((c) => c.tier === "hard");
  return { ordered: [...fast, ...hard], fast_count: fast.length, hard_count: hard.length };
}