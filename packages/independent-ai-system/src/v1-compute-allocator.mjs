// v1-compute-allocator.mjs — UTAK Option 2b: difficulty-aware test-time compute
// allocation (the ATCM-0 Layer-2 core thesis: harder tasks earn more drafts,
// retries, and context; easier tasks stay cheap).
//
// Honesty notes:
//   - $0 policy intact: "more compute" here means MORE LOCAL/ORCHESTRATED work
//     within free-tier quotas (extra consensus drafts, retries, context budget)
//     — never a paid tier, never an unbounded call. The allocation is policy,
//     and every allocation is audited.
//   - Pure function in / allocation out: the CALLER supplies difficulty signals
//     (criteria count, data class, capability, recent failure history, brief
//     length). History is read by the caller from task records — this module
//     stays deterministic and side-effect-free except for the audited wrapper.
import { v1Error } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";

const CLASS_RANK = { D0_PUBLIC: 0, D1_INTERNAL: 8, D2_PERSONAL: 16, D3_CONFIDENTIAL: 24, D4_SECRET: 30 };
const COMPLEX_CAPABILITIES = new Set(["reasoning", "math", "planning", "architecture", "orchestration"]);

// Tiers: score → compute budget. Caps keep allocation bounded ($0-safe).
export const DIFFICULTY_TIERS = {
  light: { maxScore: 33, drafts: 1, maxRetries: 0, contextBudget: { maxBytes: 40_000, maxFiles: 8 }, searchDepth: 1 },
  standard: { maxScore: 66, drafts: 3, maxRetries: 1, contextBudget: { maxBytes: 100_000, maxFiles: 20 }, searchDepth: 2 },
  heavy: { maxScore: 100, drafts: 5, maxRetries: 2, contextBudget: { maxBytes: 200_000, maxFiles: 40 }, searchDepth: 3 },
};

/** Signals → difficulty score 0..100 (deterministic, bounded). */
export function scoreTaskDifficulty({ criteriaCount = 0, dataClass = "D1_INTERNAL", capability = null, recentFailures = 0, recentSuccesses = 0, textLength = 0 } = {}) {
  if (!Number.isInteger(criteriaCount) || criteriaCount < 0) throw v1Error("VALIDATION_ERROR", "criteriaCount must be a non-negative integer");
  if (!Number.isInteger(recentFailures) || recentFailures < 0 || !Number.isInteger(recentSuccesses) || recentSuccesses < 0) throw v1Error("VALIDATION_ERROR", "failure/success counts must be non-negative integers");
  let score = 0;
  score += Math.min(30, criteriaCount * 6); // more criteria = more surface to get right
  score += CLASS_RANK[dataClass] ?? 8; // riskier classes earn care (unknown class → neutral)
  if (capability && COMPLEX_CAPABILITIES.has(capability)) score += 12;
  const total = recentFailures + recentSuccesses;
  if (total > 0) score += Math.round((recentFailures / total) * 20); // failure history weighs
  score += Math.min(15, Math.floor(Math.max(0, textLength) / 2000)); // long briefs
  return Math.max(0, Math.min(100, score));
}

/** Score → tier + budget (boundary-inclusive: score <= maxScore). */
export function tierForScore(score) {
  if (!Number.isInteger(score) || score < 0 || score > 100) throw v1Error("VALIDATION_ERROR", "score must be an integer 0..100");
  for (const [tier, cfg] of Object.entries(DIFFICULTY_TIERS)) {
    if (score <= cfg.maxScore) return { tier, ...cfg };
  }
  return { tier: "heavy", ...DIFFICULTY_TIERS.heavy };
}

/** Signals → full allocation (score, tier, drafts, retries, context budget, depth). */
export function allocateCompute(signals = {}) {
  const score = scoreTaskDifficulty(signals);
  const tier = tierForScore(score);
  return {
    score, tier: tier.tier,
    drafts: tier.drafts, maxRetries: tier.maxRetries,
    contextBudget: { ...tier.contextBudget }, searchDepth: tier.searchDepth,
  };
}

/**
 * pipelineBudgetFor — audited wrapper whose output drops straight into
 * runPatchPipeline({ contextBudget, maxRetries }) (and consensus drafts).
 */
export function pipelineBudgetFor(db, signals = {}, { taskId = null, now = Date.now(), actor = "compute-allocator" } = {}) {
  const allocation = allocateCompute(signals);
  appendAuditV1(db, { actor, role: "control-plane", action: "compute.allocate", targetRef: taskId, decision: allocation.tier, detail: { score: allocation.score, drafts: allocation.drafts, maxRetries: allocation.maxRetries, contextBytes: allocation.contextBudget.maxBytes }, ts: now });
  return { allocation, pipeline: { contextBudget: allocation.contextBudget, maxRetries: allocation.maxRetries } };
}
