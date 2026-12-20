// v1 consensus & self-consistency (Section 21): test-time compute scaling on
// LOCAL deterministic candidate strategies — best-of-N seeded sampling,
// majority self-consistency voting, claim/evidence cross-checking, a
// fail-closed consensus gate for high-stakes answers, and bounded
// critique-revise loops. $0: no provider calls; candidates are local strategy
// outputs (mock adapters, deterministic reasoners, retrieved knowledge).
// Multi-provider consensus requires onboarded free providers (owner-gated);
// this module is provider-agnostic and works with any candidate source.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

// Deterministic seeded PRNG (same family as benchmarks.mjs) so best-of-N is reproducible.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeAnswer(answer) {
  return String(answer ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 2000);
}

// Best-of-N: deterministic seeded selection of n candidates (with repetition
// allowed, like temperature sampling over a fixed candidate pool).
export function bestOfN(candidates, { n, seed = 42 } = {}) {
  if (!Array.isArray(candidates) || candidates.length === 0) throw v1Error("VALIDATION_ERROR", "candidates required");
  if (!Number.isInteger(n) || n < 1 || n > 64) throw v1Error("VALIDATION_ERROR", "n must be an integer 1..64");
  if (!Number.isFinite(seed)) throw v1Error("VALIDATION_ERROR", "seed must be finite");
  const rand = mulberry32(seed);
  const sampled = [];
  for (let i = 0; i < n; i++) {
    const idx = Math.floor(rand() * candidates.length);
    const c = candidates[idx];
    sampled.push({ candidate_id: c.id ?? `cand-${idx}`, answer: c.answer, confidence: Number(c.confidence ?? 0), evidence_refs: Array.isArray(c.evidence_refs) ? c.evidence_refs : [], sample_index: i });
  }
  return { sampled, n, seed };
}

// Self-consistency: majority vote over normalized answers. Ties break toward
// higher aggregate confidence; full agreement is reported honestly.
export function selfConsistency(samples, { normalize = normalizeAnswer } = {}) {
  if (!Array.isArray(samples) || !samples.length) throw v1Error("VALIDATION_ERROR", "samples required");
  const groups = new Map();
  for (const s of samples) {
    const key = normalize(s.answer);
    const g = groups.get(key) ?? { answer: s.answer, votes: 0, confidenceSum: 0, members: [] };
    g.votes += 1; g.confidenceSum += Number(s.confidence ?? 0); g.members.push(s.candidate_id ?? s.sample_index ?? null);
    groups.set(key, g);
  }
  const ranked = [...groups.values()].sort((a, b) => b.votes - a.votes || (b.confidenceSum / b.votes) - (a.confidenceSum / a.votes));
  const winner = ranked[0];
  const agreement = winner.votes / samples.length;
  return {
    winner: { answer: winner.answer, votes: winner.votes, mean_confidence: winner.confidenceSum / winner.votes, members: winner.members },
    agreement,
    total_votes: samples.length,
    distinct_answers: groups.size,
    dissent: ranked.slice(1).map((g) => ({ answer: g.answer, votes: g.votes })),
    unanimous: ranked.length === 1,
  };
}

// Claim cross-checking (hallucination guard): every claim is checked against
// an evidence pool; unsupported claims are flagged, contradictions surfaced.
export function crossCheckClaims({ claims = [], evidencePool = [] } = {}) {
  if (!Array.isArray(claims)) throw v1Error("VALIDATION_ERROR", "claims must be an array");
  const byId = new Map(evidencePool.map((e) => [e.id, e]));
  const results = [];
  for (const claim of claims) {
    if (!claim || typeof claim.text !== "string") throw v1Error("VALIDATION_ERROR", "each claim needs text");
    const cited = Array.isArray(claim.cited_evidence) ? claim.cited_evidence : [];
    const valid = cited.filter((id) => byId.has(id));
    const invalid = cited.filter((id) => !byId.has(id));
    const contradictions = valid.filter((id) => byId.get(id).contradicts === claim.text || (Array.isArray(byId.get(id).contradicts) && byId.get(id).contradicts.includes(claim.text)));
    const supported = valid.length > 0 && contradictions.length === 0;
    results.push({ claim: redactSafe(claim.text, { maxLen: 300 }), cited_count: cited.length, supported_by_count: valid.length, invalid_citations: invalid.length, contradictions: contradictions.length, supported });
  }
  const supportedCount = results.filter((r) => r.supported).length;
  return { results, total: results.length, supported: supportedCount, support_ratio: results.length ? supportedCount / results.length : 0, all_supported: results.length > 0 && supportedCount === results.length };
}

// Fail-closed consensus gate for high-stakes answers: requires BOTH vote
// agreement and evidence support ratios at or above thresholds.
export function consensusGate({ agreement, supportRatio, highStakes = true, minAgreement = 0.6, minSupport = 0.5 } = {}) {
  if (!Number.isFinite(agreement) || !Number.isFinite(supportRatio)) throw v1Error("VALIDATION_ERROR", "agreement and supportRatio must be finite");
  if (!highStakes) return { allowed: true, reason: "not_high_stakes" };
  if (agreement < minAgreement) return { allowed: false, reason: "insufficient_consensus", agreement, minAgreement };
  if (supportRatio < minSupport) return { allowed: false, reason: "insufficient_evidence_support", supportRatio, minSupport };
  return { allowed: true, reason: "consensus_and_evidence" };
}

// Bounded critique-revise loop: critic(draft, round) -> {issues, resolved};
// revise(draft, issues, round) -> new draft. Hard round cap; no infinite loops.
export function critiqueReviseLoop({ initial, critique, revise, maxRounds = 3 } = {}) {
  if (typeof initial === "undefined") throw v1Error("VALIDATION_ERROR", "initial draft required");
  if (typeof critique !== "function" || typeof revise !== "function") throw v1Error("VALIDATION_ERROR", "critique and revise must be functions");
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 10) throw v1Error("VALIDATION_ERROR", "maxRounds must be 1..10");
  let draft = initial;
  let rounds = 0;
  let resolved = false;
  const trace = [];
  while (rounds < maxRounds) {
    const verdict = critique(draft, rounds) ?? {};
    const issues = Array.isArray(verdict.issues) ? verdict.issues : [];
    trace.push({ round: rounds, issues: issues.length });
    if (verdict.resolved === true || issues.length === 0) { resolved = verdict.resolved === true || rounds > 0; break; }
    draft = revise(draft, issues, rounds);
    rounds += 1;
  }
  return { final: draft, rounds, resolved, trace, capped: rounds >= maxRounds && !resolved };
}

// Full audited consensus pipeline: sample → vote → cross-check → gate →
// optional bounded critique. Audit-chained; never surfaces a high-stakes
// answer that fails the gate.
export function runConsensus(db, { taskId = null, question, candidates, n = 5, seed = 42, claims = [], evidencePool = [], highStakes = true, gate = {}, critique = null, revise = null, maxRounds = 2, now = Date.now(), actor = "consensus", role = "intelligence" } = {}) {
  if (!question) throw v1Error("VALIDATION_ERROR", "question required");
  const { sampled } = bestOfN(candidates, { n, seed });
  const vote = selfConsistency(sampled);
  const cross = crossCheckClaims({ claims, evidencePool });
  const gateResult = consensusGate({ agreement: vote.agreement, supportRatio: claims.length ? cross.support_ratio : 1, highStakes, ...gate });
  let critiqueResult = null;
  if (critique && revise && gateResult.allowed) {
    critiqueResult = critiqueReviseLoop({ initial: vote.winner.answer, critique, revise, maxRounds });
  }
  const pipelineId = newId("cons");
  const record = {
    pipeline_id: pipelineId, task_id: taskId, question: redactSafe(String(question), { maxLen: 300 }),
    seed, n, agreement: vote.agreement, unanimous: vote.unanimous, distinct_answers: vote.distinct_answers,
    dissent: vote.dissent, support_ratio: cross.support_ratio, all_claims_supported: cross.all_supported,
    gate: gateResult, critique: critiqueResult ? { rounds: critiqueResult.rounds, resolved: critiqueResult.resolved, capped: critiqueResult.capped } : null,
    surfaced_answer: gateResult.allowed ? (critiqueResult ? critiqueResult.final : vote.winner.answer) : null,
    surfaced: gateResult.allowed,
  };
  appendAuditV1(db, { actor, role, action: "consensus.pipeline", targetRef: pipelineId, decision: gateResult.allowed ? "surfaced" : `gated:${gateResult.reason}`, detail: { agreement: vote.agreement, support_ratio: cross.support_ratio, highStakes }, ts: now });
  return { ...record, vote, cross, hash: hashJson(record) };
}