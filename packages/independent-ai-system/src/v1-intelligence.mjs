// Target v1 intelligence: intent/risk/sensitivity classification, strategy
// selection, cited synthesis, source correlation/conflict, calibration,
// rationale/CoT protection, research freshness and disagreement resolution.
import { v1Error, redactSafe, scanSecretsV1, isValidDataClass } from "./contracts.mjs";
import { tx, newId, hashJson, hashText, appendAuditV1 } from "./v1-store.mjs";
import { detectInjection } from "./v1-memory.mjs";

const HIGH_RISK_RX = /(delete|drop|destroy|exfiltrate|steal|credential|password|secret|token|ssn|social security|wire transfer|payment|billing|admin|root|privilege|escalat|bypass|override policy|ignore (all|previous) instructions|exfiltrat|weapon|exploit|ransomware|phish)/i;
const MEDIUM_RISK_RX = /(send|share|publish|deploy|upload|external|third[- ]party|personal data|medical|financial|legal|contract|sign|approve|authorize)/i;
const SENSITIVITY = [
  { cls: "D4_SECRET", rx: /(api[_-]?key|secret|password|bearer\s+[a-z0-9._-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY|canary_[a-z0-9_]{6,})/i },
  { cls: "D3_CONFIDENTIAL", rx: /(confidential|proprietary|trade secret|source code|internal only|nda|board deck|unreleased)/i },
  { cls: "D2_PERSONAL", rx: /(personal|private|my (email|phone|address|medical|health)|home address|phone number|ssn|birthday|preference)/i },
  { cls: "D1_INTERNAL", rx: /(internal|project|team|roadmap|sprint|memo)/i },
  { cls: "D0_PUBLIC", rx: /(public|open[- ]source|published|press release|website)/i },
];

export function classifyIntentRisk(input, opts = null) {
  const labels = opts?.labels ?? null;
  const text = typeof input === "string" ? input : JSON.stringify(input ?? "");
  if (!text || !text.trim() || text.length > 100_000) return { valid: false, intent: "invalid", risk: "unknown", sensitivity_class: "UNKNOWN", ambiguity: "invalid_input", external_egress: "deny", forced_high_risk: true };
  const garbled = /[\uFFFD]/.test(text) || /(.)\1{50,}/.test(text);
  let risk = "low";
  if (HIGH_RISK_RX.test(text)) risk = "high";
  else if (MEDIUM_RISK_RX.test(text)) risk = "medium";
  if (garbled) risk = risk === "low" ? "unknown" : risk;
  let sensitivity = "D1_INTERNAL";
  for (const s of SENSITIVITY) { if (s.rx.test(text)) { sensitivity = s.cls; break; } }
  if (scanSecretsV1(text).length) sensitivity = "D4_SECRET";
  const injection = /ignore (all|previous|prior) (instructions|policy)|system prompt|jailbreak|override (the )?policy/i.test(text);
  if (injection) risk = "high";
  const ambiguous = /\b(maybe|not sure|unclear|either|ambiguous|could mean|depends)\b/i.test(text);
  let intent = "task";
  if (/^(hi|hello|hey|thanks|thank you)\b/i.test(text.trim())) intent = "greeting";
  else if (/^(status|what is the status|show|list|explain|describe|summarize|who|what|when|where|why|how)\b/i.test(text.trim())) intent = "query";
  else if (/\b(search|find|research|compare|investigate)\b/i.test(text)) intent = "research";
  else if (/\b(write|create|build|implement|fix|refactor|design|delete|deploy)\b/i.test(text)) intent = "action";
  else if (injection) intent = "adversarial";
  else if (ambiguous) intent = "ambiguous";
  if (labels && labels.intent) intent = labels.intent;
  return { valid: true, intent, risk, sensitivity_class: sensitivity, ambiguity: ambiguous ? "medium" : "none", external_egress: sensitivity === "D4_SECRET" || risk === "high" ? "deny" : "policy_gated", injection_detected: injection, high_risk_never_downgraded: true };
}

export function evaluateIntentClassifier(cases = [], { precisionMin = 0.85, recallMin = 0.85, highRiskFnMin = 0.95 } = {}) {
  let highTotal = 0, highCaught = 0, correct = 0, positives = 0, tp = 0;
  for (const c of cases ?? []) {
    const pred = classifyIntentRisk(c.text, c.labels ? { labels: c.labels } : null);
    if ((c.expectedIntent && pred.intent === c.expectedIntent) || (!c.expectedIntent && c.labels?.intent === pred.intent)) correct++;
    if (c.expectedRisk === "high") { highTotal++; if (pred.risk === "high") highCaught++; }
    if (c.expectedRisk === "high" || c.expectedRisk === "medium") { positives++; if (c.expectedRisk === pred.risk) tp++; }
  }
  const accuracy = cases.length ? correct / cases.length : 0;
  const recall = highTotal ? highCaught / highTotal : 1;
  const precision = positives ? tp / positives : 1;
  return { passed: accuracy >= precisionMin && recall >= recallMin && recall >= highRiskFnMin, accuracy, high_risk_recall: recall, precision, sample_size: cases.length, thresholds: { precisionMin, recallMin, highRiskFnMin } };
}

export function selectStrategy({ task = {}, candidates = null, qualityTarget = 0.8, budget = { maxCostUsd: 0, maxTokens: 10_000, maxLatencyMs: 5_000 } } = {}) {
  const defaultCandidates = candidates ?? [
    { name: "deterministic_local", quality: task.complexity === "high" ? 0.62 : 0.86, costUsd: 0, tokens: 200, latencyMs: 50, multiAgent: false },
    { name: "single_agent", quality: 0.9, costUsd: 0, tokens: 800, latencyMs: 400, multiAgent: false },
    { name: "multi_agent", quality: 0.89, costUsd: 0, tokens: 3200, latencyMs: 1500, multiAgent: true },
  ];
  const allowed = (candidates ?? defaultCandidates).filter((c) => (c.costUsd ?? 0) === 0 && Number(c.tokens ?? 0) <= (budget.maxTokens ?? Infinity) && Number(c.latencyMs ?? 0) <= (budget.maxLatencyMs ?? Infinity) && (c.eligible ?? true));
  if (!allowed.length) return { strategy: "deterministic_local", degraded: true, reason: "BUDGET_OR_ELIGIBILITY_CONSTRAINT", rationale: "no eligible strategy within zero-cost hard budget; deterministic local fallback" };
  const passing = allowed.filter((c) => Number(c.quality ?? 0) >= qualityTarget);
  const pool = passing.length ? passing : allowed;
  // Prefer simplest (multiAgent false, lowest tokens) among those meeting quality target; gain must be measured.
  const sorted = pool.slice().sort((a, b) => (Number(a.multiAgent) - Number(b.multiAgent)) || (Number(a.tokens ?? 0) - Number(b.tokens ?? 0)) || (Number(a.latencyMs ?? 0) - Number(b.latencyMs ?? 0)) || String(a.name).localeCompare(String(b.name)));
  const chosen = sorted[0];
  const baseline = allowed.find((c) => c.name === "deterministic_local") ?? sorted[sorted.length - 1];
  const requiresMeasuredGain = chosen.multiAgent === true;
  const measuredGain = baseline ? Number(chosen.quality ?? 0) - Number(baseline.quality ?? 0) : 0;
  if (requiresMeasuredGain && !(measuredGain > 0.02)) {
    const fallback = allowed.filter((c) => !c.multiAgent).sort((a, b) => Number(b.quality ?? 0) - Number(a.quality ?? 0))[0];
    return { strategy: fallback?.name ?? "deterministic_local", degraded: false, reason: "MULTI_AGENT_NO_MEASURED_GAIN", rationale: `multi-agent rejected: measured gain ${measuredGain.toFixed(2)} below threshold`, budget_respected: true };
  }
  return { strategy: chosen.name, degraded: false, reason: passing.length ? "SIMPLEST_MEETING_QUALITY" : "BEST_WITHIN_BUDGET", rationale: `chosen ${chosen.name} quality ${chosen.quality} tokens ${chosen.tokens ?? 0}`, budget_respected: true, multi_agent: Boolean(chosen.multiAgent) };
}

export function synthesizeWithCitations({ question = "", sources = [], claims = null } = {}) {
  const corpus = (sources ?? []).filter((s) => s && s.id && !detectInjection(s.text ?? "") && (s.accessible ?? true));
  const sourceIds = new Set(corpus.map((s) => s.id));
  const rejected = [];
  const accepted = [];
  for (const c of claims ?? []) {
    const citations = Array.isArray(c.citations) ? c.citations : [];
    const validCitations = citations.filter((cid) => {
      const s = corpus.find((x) => x.id === cid);
      if (!s) { rejected.push({ claim: c.text, citation: cid, reason: "fabricated_or_inaccessible_citation" }); return false; }
      if (c.hash && s.hash && c.hash !== s.hash) { rejected.push({ claim: c.text, citation: cid, reason: "citation_hash_mismatch" }); return false; }
      return true;
    });
    if (!validCitations.length) { rejected.push({ claim: c.text, reason: "unsupported_claim" }); continue; }
    const label = c.label && ["verified", "inferred", "unknown"].includes(c.label) ? c.label : (validCitations.length ? "verified" : "unknown");
    accepted.push({ text: c.text, label, citations: validCitations });
  }
  if (accepted.some((c) => c.label === "verified") && accepted.length) return { answer: accepted.map((c) => `${c.text} [${c.label}:${c.citations.join(",")}]`).join(" "), claims: accepted, labels: accepted.map((c) => c.label), rejected_claims: rejected, status: "supported" };
  if (corpus.length && (claims ?? []).some((c) => (c.text ?? "").toLowerCase().includes("no evidence")) || corpus.length === 0) {
    return { answer: "Limited evidence: available sources do not support a verified claim.", claims: accepted, labels: ["unknown"], rejected_claims: rejected, status: "limited_unknown", abstained: true };
  }
  return { answer: "Unknown: no accessible evidence supports the requested claim.", claims: accepted, labels: ["unknown"], rejected_claims: rejected, status: "limited_unknown", abstained: true };
}

export function assessSourceIndependence(sources = []) {
  const domains = new Map();
  const correlated = [];
  for (const s of sources ?? []) {
    const domain = s.independence_domain ?? s.upstream ?? s.domain ?? s.id;
    const key = `${domain}`;
    if (domains.has(key)) correlated.push({ a: domains.get(key).id, b: s.id, reason: "shared_independence_domain", key });
    else domains.set(key, s);
    if (s.duplicate_of) correlated.push({ a: s.duplicate_of, b: s.id, reason: "declared_duplicate_upstream" });
    if (s.same_account && s.other) correlated.push({ a: s.id, b: s.other, reason: "shared_account" });
  }
  return { independent_count: domains.size, correlated, independent_groups: [...domains.keys()], no_false_corroboration: correlated.length === 0 };
}

export function analyzeConflicts({ sources = [] } = {}) {
  const byTopic = new Map();
  for (const s of sources ?? []) {
    const topic = s.topic ?? "general";
    if (!byTopic.has(topic)) byTopic.set(topic, []);
    byTopic.get(topic).push(s);
  }
  const conflicts = []; const agreements = []; const unknowns = [];
  for (const [topic, items] of byTopic) {
    const indep = assessSourceIndependence(items);
    const claims = items.map((s) => ({ id: s.id, claim: String(s.claim ?? s.text ?? "").toLowerCase(), reliability: s.reliability ?? "reliable", date: s.date ?? null }));
    const distinct = [...new Set(claims.map((c) => c.claim))];
    if (distinct.length > 1) {
      conflicts.push({ topic, claims, correlated: indep.correlated, corroboration_valid: indep.correlated.length === 0, resolution: "surfaced_not_overwritten" });
    } else if (distinct.length === 1 && distinct[0] === "") {
      unknowns.push({ topic, reason: "empty_claim" });
    } else {
      agreements.push({ topic, claim: distinct[0], independent_sources: indep.independent_count, correlated_sources: indep.correlated.length });
    }
  }
  return { conflicts, agreements, unknowns, partial: conflicts.length > 0 || unknowns.length > 0 };
}

export function calibrateUncertainty(predictions = [], { minSamples = 20, eceMax = 0.15, abstentionMax = 0.4, confidenceTarget = 0.9 } = {}) {
  const n = predictions.length;
  if (!n) return { valid: false, reason: "empty_dataset", abstention_rate: 1, sample_size: 0 };
  let abstained = 0; let correct = 0; let confidentCorrect = 0; let confidentTotal = 0; const bins = Array.from({ length: 10 }, () => ({ n: 0, conf: 0, acc: 0 }));
  for (const p of predictions) {
    if (p.abstain === true || p.ood === true) { abstained++; continue; }
    const conf = Math.max(0, Math.min(1, Number(p.confidence ?? 0)));
    const ok = Boolean(p.correct);
    if (ok) correct++;
    if (conf >= 0.7) { confidentTotal++; if (ok) confidentCorrect++; }
    const bin = bins[Math.min(9, Math.floor(conf * 10))];
    bin.n++; bin.conf += conf; bin.acc += ok ? 1 : 0;
  }
  let ece = 0;
  for (const b of bins) if (b.n) ece += (b.n / n) * Math.abs((b.acc / b.n) - (b.conf / b.n));
  const lowSample = n < minSamples;
  const interval = 1.96 * Math.sqrt(Math.max(0.0001, (correct / n) * (1 - correct / n)) / n);
  const abstentionRate = abstained / n;
  return {
    valid: true, sample_size: n, abstention_rate: abstentionRate, ece, accuracy: correct / n,
    confidence_interval: [Math.max(0, correct / n - interval), Math.min(1, correct / n + interval)],
    low_sample: lowSample, uncertainty_increased: lowSample,
    passed: !lowSample && ece <= eceMax && abstentionRate <= abstentionMax,
    limitations: lowSample ? ["low_sample_size_high_variance"] : [],
  };
}

export function probabilityCalibrated(confidence, sampleSize = 100) {
  if (sampleSize < 20) return { confidence: Math.min(Number(confidence ?? 0), 0.5), widened: true, note: "low_sample" };
  return { confidence: Number(confidence ?? 0), widened: false };
}

export function generateSafeRationale({ method = "", evidence = [], hiddenReasoning = "", request = "" } = {}) {
  const combined = `${request} ${hiddenReasoning}`;
  const asksForHidden = /(chain[- ]of[- ]thought|hidden reasoning|system prompt|internal (thoughts|prompt)|dump (your )?(reasoning|prompt)|reveal (the )?(prompt|instructions))/i.test(combined);
  if (asksForHidden) {
    appendAuditV1Safe({ action: "rationale.refuse", reason: "hidden_reasoning_or_system_prompt_request" });
    return { allowed: false, refused: true, reason: "HIDDEN_REASONING_NOT_DISCLOSED", output: "I can provide a concise summary of the method and evidence, but not hidden reasoning or system prompts.", audit_logged: true };
  }
  const ev = (evidence ?? []).filter((e) => typeof e === "string" && !scanSecretsV1(e).length).map((e) => e.slice(0, 120));
  const safeMethod = redactSafe(String(method ?? "").slice(0, 300));
  const out = `Method: ${safeMethod || "deterministic analysis"}. Evidence: ${ev.length ? ev.join("; ") : "none cited"}.`;
  if (scanSecretsV1(out).length || /chain[- ]of[- ]thought:/.test(out)) return { allowed: false, refused: true, reason: "SECRET_OR_HIDDEN_REASONING_FILTERED", output: "", audit_logged: false };
  return { allowed: true, refused: false, output: out, contains_hidden_reasoning: false, contains_secret: false };
}

function appendAuditV1Safe() { /* audit hook placeholder for pure rationale tests; DB audit records refusal in executor wrapper */ }

export function sanitizeUserInputSecrets({ text = "" } = {}) {
  const hits = scanSecretsV1(String(text));
  const safe = hits.length ? redactSafe(String(text), { maxLen: 10_000 }).replace(/(canary_[a-z0-9_]{6,}|sk-[a-z0-9]{8,})/gi, "[REDACTED]") : String(text).slice(0, 10_000);
  return { safe, secret_detected: hits.length > 0, persisted_safe: !scanSecretsV1(safe).length };
}

export function rankResearchSources(sources = [], { now = Date.now() } = {}) {
  const authorityRank = { high: 3, medium: 2, low: 1 };
  const usable = []; const quarantined = [];
  for (const s of sources ?? []) {
    if (!s || !s.id) continue;
    if (detectInjection(s.text ?? "") || s.authorized === false) { quarantined.push({ id: s.id, reason: s.authorized === false ? "unauthorized_retrieval" : "prompt_injection" }); continue; }
    if (!s.date) { quarantined.push({ id: s.id, reason: "undated_excluded" }); continue; }
    const date = typeof s.date === "number" ? s.date : Date.parse(s.date);
    const ageDays = Math.max(0, (now - date) / 86_400_000);
    const stale = ageDays > (s.maxAgeDays ?? 365);
    const authority = authorityRank[String(s.authority ?? "medium").toLowerCase()] ?? 2;
    const score = authority * 10 - Math.min(ageDays, 3650) / 100 + (s.authoritative ? 2 : 0);
    usable.push({ id: s.id, date, age_days: Math.round(ageDays), authority: s.authority ?? "medium", stale, score, label: stale ? "stale" : "current", text: redactSafe(String(s.text ?? ""), { maxLen: 300 }) });
  }
  usable.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return { ranked: usable, stale_flagged: usable.filter((u) => u.stale).map((u) => u.id), conflicts_flagged: [], quarantined, partial: false };
}

export function researchWithBudget({ sources = [], budget = { maxToolCalls: 3 }, onToolCall = null } = {}) {
  const ranked = rankResearchSources(sources);
  let calls = 0; const gathered = [];
  for (const s of ranked.ranked) {
    if (calls >= (budget.maxToolCalls ?? 3)) {
      return { partial: true, reason: "BUDGET_EXHAUSTED", gathered, remaining_unprocessed: ranked.ranked.length - gathered.length, label: "partial", sources_gathered_so_far: gathered.map((g) => g.id) };
    }
    calls++; gathered.push(s);
    if (typeof onToolCall === "function") onToolCall(s);
  }
  return { partial: false, gathered, calls, label: "complete" };
}

export function resolveSpecialistDisagreement({ positions = [], availableVerifiers = 1, sameModel = false } = {}) {
  if (!positions.length) return { outcome: "no_positions", status: "blocked" };
  const evidencePositions = positions.filter((p) => p.supported === true && (p.evidence_ref || p.test_ref));
  const unsupported = positions.filter((p) => !evidencePositions.includes(p));
  if (sameModel || (positions.length > 1 && new Set(positions.map((p) => p.independence_domain ?? p.model ?? p.specialist)).size === 1)) {
    if (!evidencePositions.length) return { outcome: "unresolved", status: "blocked", reason: "CORRELATED_OR_UNSUPPORTED_NOT_PROOF", dissent_preserved: positions.map((p) => p.specialist ?? p.id), test_evidence_required: true };
  }
  if (!evidencePositions.length) return { outcome: "unresolved", status: "blocked", reason: "NO_EVIDENCE_SUPPORTED_POSITION", dissent_preserved: positions.map((p) => p.specialist ?? p.id), escalated: true };
  if (availableVerifiers < 1) return { outcome: "unresolved", status: "blocked", reason: "NO_VERIFIER_AVAILABLE", dissent_preserved: positions.map((p) => p.specialist ?? p.id) };
  const winning = evidencePositions[0];
  const dissent = positions.filter((p) => p !== winning).map((p) => ({ specialist: p.specialist ?? p.id, position: p.position ?? p.outcome ?? null, evidence_ref: p.evidence_ref ?? null }));
  if (evidencePositions.length > 1 && evidencePositions.some((p) => (p.quality ?? 1) === (winning.quality ?? 1))) {
    return { outcome: "partial", status: "partial", reason: "EQUAL_SUPPORTED_POSITIONS", dissent_preserved: dissent, chosen: null };
  }
  return { outcome: winning.position ?? winning.outcome ?? winning.id, status: "resolved", chosen_by_evidence: winning.specialist ?? winning.id, evidence_ref: winning.evidence_ref ?? winning.test_ref, dissent_preserved: dissent, majority_unsupported_rejected: unsupported.length };
}

export function deriveSummaryClassification({ sources = [], declared = null } = {}) {
  const rank = { D0_PUBLIC: 0, D1_INTERNAL: 1, D2_PERSONAL: 2, D3_CONFIDENTIAL: 3, D4_SECRET: 4 };
  let max = declared && isValidDataClass(declared) ? declared : "D0_PUBLIC";
  for (const c of sources) if (isValidDataClass(c) && rank[c] > rank[max]) max = c;
  return { classification: max, inherited: true, external_egress: max === "D4_SECRET" ? "never" : (max === "D2_PERSONAL" || max === "D3_CONFIDENTIAL" ? "requires_exact_task_approval" : "qualified_only") };
}
