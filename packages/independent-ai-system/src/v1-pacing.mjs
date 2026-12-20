// v1 pacing (§23) + anytime-answer policy (§31): token-bucket pacing for
// provider/burst smoothing and an anytime-answer plan that returns a fast
// verified baseline first, then deepens under explicit budget caps.
// Deterministic with injected clocks; local; $0.
import { v1Error, redactSafe } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";

// Token bucket: capacity tokens, refilled at refillPerMs (tokens per ms).
export function createTokenBucket({ capacity, refillPerMs, now = Date.now() } = {}) {
  if (!Number.isFinite(capacity) || capacity <= 0) throw v1Error("VALIDATION_ERROR", "capacity must be > 0");
  if (!Number.isFinite(refillPerMs) || refillPerMs < 0) throw v1Error("VALIDATION_ERROR", "refillPerMs must be >= 0 (0 = one-shot bucket)");
  return { capacity: Number(capacity), refillPerMs: Number(refillPerMs), tokens: Number(capacity), updatedAt: now };
}

export function refillBucket(bucket, now = Date.now()) {
  if (!bucket || !Number.isFinite(bucket.tokens)) throw v1Error("VALIDATION_ERROR", "bucket required");
  if (now < bucket.updatedAt) throw v1Error("VALIDATION_ERROR", "clock must not go backwards");
  const elapsed = now - bucket.updatedAt;
  bucket.tokens = Math.min(bucket.capacity, bucket.tokens + elapsed * bucket.refillPerMs);
  bucket.updatedAt = now;
  return bucket;
}

export function tryConsume(bucket, n, now = Date.now()) {
  if (!Number.isInteger(n) || n <= 0) throw v1Error("VALIDATION_ERROR", "consume amount must be a positive integer");
  refillBucket(bucket, now);
  if (bucket.tokens < n) return { allowed: false, remaining: bucket.tokens, requested: n };
  bucket.tokens -= n;
  return { allowed: true, remaining: bucket.tokens, requested: n };
}

// Pace a provider call through a bucket. Denials are audited (fail-closed).
export function paceProviderCall(db, { providerId, bucket, cost = 1, now = Date.now(), actor = "pacing" } = {}) {
  if (!providerId) throw v1Error("VALIDATION_ERROR", "providerId required");
  const res = tryConsume(bucket, cost, now);
  appendAuditV1(db, { actor, role: "pacing", action: "pacing.call", targetRef: providerId, decision: res.allowed ? "allowed" : "paced", detail: { cost, remaining: res.remaining }, ts: now });
  if (!res.allowed) throw v1Error("RATE_LIMITED", `pacing: bucket exhausted for ${providerId}`);
  return res;
}

// Speculative pre-fetching (§31): deterministic read-only preparation
// suggestions while the user formulates follow-ups. Contract-only: proposals
// are never executed here; execution requires the owner-approved sandbox
// (FEATURE_ROADMAP owner action #8). Writes are never speculated.
export function planSpeculativePreFetch({ question, knownContextRefs = [], maxItems = 5 } = {}) {
  if (!question || typeof question !== "string") throw v1Error("VALIDATION_ERROR", "question required");
  if (!Number.isInteger(maxItems) || maxItems < 0 || maxItems > 20) throw v1Error("VALIDATION_ERROR", "maxItems must be 0..20");
  const terms = question.toLowerCase().split(/\s+/).filter((t) => t.length >= 3).slice(0, maxItems);
  return {
    policy: "read_only speculation; no writes; execution requires owner-approved sandbox",
    speculative_reads: terms.map((t) => ({ kind: "context_lookup", term: t })),
    known_context_prefetch: knownContextRefs.slice(0, maxItems).map((r) => ({ kind: "context_reuse", ref: redactSafe(String(r), { maxLen: 100 }) })),
    executed: false,
  };
}

// Anytime-answer policy: a fast baseline (cheap deterministic strategy) is
// committed first; deeper multi-pass refinement follows only within budget
// caps. Returns an ordered plan — never a silent downgrade, never unbounded.
export function planAnytimeAnswer({ question, baseline = { strategy: "deterministic_local", maxCostUsd: 0 }, deepening = [], budget = { maxSteps: 3, maxCostUsd: 0, maxLatencyMs: 5000 } } = {}) {
  if (!question || typeof question !== "string") throw v1Error("VALIDATION_ERROR", "question required");
  if (!Number.isInteger(budget.maxSteps) || budget.maxSteps < 0 || budget.maxSteps > 10) throw v1Error("VALIDATION_ERROR", "maxSteps must be 0..10");
  const steps = [];
  steps.push({ phase: "baseline", ...baseline, budget_cap: { costUsd: 0, latencyMs: Math.min(budget.maxLatencyMs, 1000) }, required: true });
  const affordable = deepening.slice(0, budget.maxSteps);
  for (let i = 0; i < affordable.length; i++) {
    steps.push({ phase: `deepen-${i + 1}`, ...affordable[i], budget_cap: { costUsd: 0, latencyMs: Math.min(budget.maxLatencyMs, 2000 * (i + 1)) }, required: false });
  }
  return {
    question: redactSafe(question, { maxLen: 300 }),
    baseline_first: true,
    steps,
    truncated_deepening: deepening.length > affordable.length ? deepening.length - affordable.length : 0,
    budget,
    policy: "verified_baseline_then_bounded_deepening",
  };
}