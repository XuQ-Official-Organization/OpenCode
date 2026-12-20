// Provider/model registries, quota ledger ($0 fail-closed), independence domains, router.
import { randomUUID } from "node:crypto";
import { AdapterError } from "./adapter.mjs";
import { assertEgress, CLASS_RANK } from "./egress.mjs";

const err = (code, m) => new AdapterError(code, m);

export function registerProvider(db, p, now = Date.now()) {
  db.prepare(`INSERT OR IGNORE INTO ioais_providers(id,display_name,free_verified,data_terms_ref,daily_request_limit,monthly_request_limit,storage_limit,concurrency_limit,rate_limit_ref,retention_terms_ref,privacy_terms_ref,commercial_use_terms_ref,account_required,card_required,upgrade_triggers_ref,overage_risk,exit_options_ref,verified_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(p.id, p.displayName, p.freeVerified ? 1 : 0, p.dataTermsRef ?? null, p.dailyRequestLimit ?? null, p.monthlyRequestLimit ?? null,
      p.storageLimit ?? null, p.concurrencyLimit ?? null, p.rateLimitRef ?? null, p.retentionTermsRef ?? null, p.privacyTermsRef ?? null,
      p.commercialUseTermsRef ?? null, p.accountRequired ? 1 : 0, p.cardRequired ? 1 : 0, p.upgradeTriggersRef ?? null, p.overageRisk ?? null,
      p.exitOptionsRef ?? null, p.verifiedAt ?? now, now);
  return getProvider(db, p.id);
}
export function getProvider(db, id) { return db.prepare("SELECT * FROM ioais_providers WHERE id=?").get(id) ?? null; }

export function registerModel(db, m) {
  db.prepare(`INSERT OR IGNORE INTO ioais_models(id,provider_id,model_id,capabilities_json,context_window_verified,independence_domain_id,free_eligible,data_class_max)
    VALUES (?,?,?,?,?,?,?,?)`)
    .run(m.id, m.providerId, m.modelId, JSON.stringify(m.capabilities ?? {}), m.contextWindowVerified ?? null,
      m.independenceDomainId ?? null, m.freeEligible ? 1 : 0, m.dataClassMax ?? "INTERNAL");
  return db.prepare("SELECT * FROM ioais_models WHERE provider_id=? AND model_id=?").get(m.providerId, m.modelId);
}
export function getModel(db, providerId, modelId) {
  return db.prepare("SELECT * FROM ioais_models WHERE provider_id=? AND model_id=?").get(providerId, modelId) ?? null;
}

// ---- Independence domains: lifecycle proposed → researched → verified | disputed → deprecated
const DOMAIN_EDGES = new Set(["proposed->researched", "researched->verified", "researched->disputed", "verified->disputed", "disputed->researched", "verified->deprecated", "disputed->deprecated"]);
export function createDomain(db, { id, label, basis = "model" }, now = Date.now()) {
  db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,status,confidence,detail_ref,updated_at,provider_id,upstream_vendor,infra_region,parent_org) VALUES (?,?,?,?,?,NULL,?,NULL,NULL,NULL,NULL)").run(id, label, basis, "proposed", "low", now);
  return getDomain(db, id);
}
export function getDomain(db, id) { return db.prepare("SELECT * FROM ioais_independence_domains WHERE id=?").get(id) ?? null; }
export function attachDomainEvidence(db, ev, now = Date.now()) {
  const id = `dom-ev-${randomUUID()}`;
  db.prepare("INSERT INTO ioais_independence_domain_evidence VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, ev.domainId, ev.aspect, ev.sourceUri, ev.sourceKind, ev.confidence, ev.evidenceHash, now, ev.createdBy ?? "system");
  return db.prepare("SELECT * FROM ioais_independence_domain_evidence WHERE id=?").get(id);
}
export function transitionDomain(db, domainId, to, now = Date.now()) {
  const d = getDomain(db, domainId); if (!d) throw err("PLAN_INVALID", "domain not found");
  if (!DOMAIN_EDGES.has(`${d.status}->${to}`)) throw err("INVALID_TRANSITION", `domain ${d.status} -> ${to} not allowed`);
  if (to === "verified") {
    const n = db.prepare("SELECT COUNT(*) n FROM ioais_independence_domain_evidence WHERE domain_id=?").get(domainId).n;
    if (Number(n) < 1) throw err("INDEPENDENCE_UNKNOWN", "evidence required before verified");
  }
  db.prepare("UPDATE ioais_independence_domains SET status=?, updated_at=? WHERE id=?").run(to, now, domainId);
  return getDomain(db, domainId);
}
export function assignModelDomain(db, providerId, modelId, domainId) {
  db.prepare("UPDATE ioais_models SET independence_domain_id=? WHERE provider_id=? AND model_id=?").run(domainId, providerId, modelId);
}
// UNKNOWN is sticky: null/disputed/unverified domains never yield INDEPENDENT.
export function effectiveIndependence(db, producerDomainId, verifierDomainId) {
  if (!producerDomainId || !verifierDomainId) return "UNKNOWN";
  const a = getDomain(db, producerDomainId), b = getDomain(db, verifierDomainId);
  if (!a || !b) return "UNKNOWN";
  if (a.status === "disputed" || b.status === "disputed") return "UNKNOWN";
  if (producerDomainId === verifierDomainId) return "NON_INDEPENDENT";
  if (a.basis === "model" && b.basis === "model" && a.id !== b.id && a.status === "verified" && b.status === "verified") return "INDEPENDENT";
  return "PARTIALLY_INDEPENDENT";
}

// ---- Quota ledger ($0, fail-closed)
// AI-003 (OA-3): quota consumption runs inside a write transaction with the
// remaining-check re-read INSIDE the transaction, so two concurrent consumers
// cannot both pass on a stale read (race → exactly one succeeds; the loser
// gets QUOTA_EXHAUSTED). Snapshot rows stay append-only.
function txQuota(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
}
export function recordQuotaSnapshot(db, q, now = Date.now()) {
  const id = `qs-${randomUUID()}`;
  db.prepare(`INSERT INTO ioais_quota_snapshots VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, q.providerId, q.modelId ?? null, q.windowStart, q.resetAt, q.used, q.limit, q.remaining, q.source ?? "probe", now);
  return db.prepare("SELECT * FROM ioais_quota_snapshots WHERE id=?").get(id);
}
export function latestQuota(db, providerId, modelId) {
  return modelId
    ? db.prepare("SELECT * FROM ioais_quota_snapshots WHERE provider_id=? AND model_id=? ORDER BY captured_at DESC LIMIT 1").get(providerId, modelId)
    : db.prepare("SELECT * FROM ioais_quota_snapshots WHERE provider_id=? ORDER BY captured_at DESC LIMIT 1").get(providerId);
}
export function consumeQuota(db, providerId, modelId, calls, now = Date.now()) {
  return txQuota(db, () => {
    const cur = latestQuota(db, providerId, modelId);
    if (!cur) throw err("NO_FREE_PROVIDER_AVAILABLE", `no quota snapshot for ${providerId}`);
    const remaining = cur.remaining - calls;
    if (remaining < 0) throw err("QUOTA_EXHAUSTED", `${providerId} quota exhausted`);
    return recordQuotaSnapshot(db, { providerId, modelId, windowStart: cur.window_start, resetAt: cur.reset_at, used: cur.used + calls, limit: cur["limit"], remaining, source: "dispatch" }, now);
  });
}

// Eligibility: registered + free-verified provider + free-eligible model + egress + quota.
export function assertRoutable(db, task, { providerId, modelId, estimatedCalls = 1, now = Date.now() }) {
  const provider = getProvider(db, providerId);
  const model = getModel(db, providerId, modelId);
  if (!provider || !model) throw err("NO_FREE_PROVIDER_AVAILABLE", "provider/model not registered");
  if (!provider.free_verified || !model.free_eligible) throw err("NO_FREE_PROVIDER_AVAILABLE", "paid/unverified path disabled ($0 policy)");
  assertEgress(task, model); // throws DATA_CLASS_BLOCKED / SECRET_REJECTED
  const q = latestQuota(db, providerId, modelId) ?? latestQuota(db, providerId, null);
  if (!q) throw err("NO_FREE_PROVIDER_AVAILABLE", "no quota evidence for provider");
  if (now >= q.reset_at) return { provider, model, quota: q, windowExpired: true };
  if (q.remaining < estimatedCalls) throw err("QUOTA_EXHAUSTED", `remaining ${q.remaining} < estimated ${estimatedCalls}`);
  return { provider, model, quota: q };
}

// Router: pick first eligible candidate (capability subset, quota, egress). Never paid.
export function routeTask(db, task, candidates, { estimatedCalls = 1, now = Date.now() } = {}) {
  const failures = [];
  for (const c of candidates) {
    try {
      const model = getModel(db, c.providerId, c.modelId);
      if (model) {
        const caps = JSON.parse(model.capabilities_json || "{}");
        if (Array.isArray(caps.capabilities) && task.capability && !caps.capabilities.includes(task.capability)) {
          failures.push(`${c.providerId}/${c.modelId}: capability`); continue;
        }
      }
      const routed = assertRoutable(db, task, { ...c, estimatedCalls, now });
      return { ...routed, failures };
    } catch (e) { failures.push(`${c.providerId}/${c.modelId}: ${e.code ?? e.message}`); }
  }
  const exhausted = failures.some((f) => f.includes("QUOTA_EXHAUSTED"));
  throw err(exhausted ? "QUOTA_EXHAUSTED" : "NO_FREE_PROVIDER_AVAILABLE", `no eligible free route (${failures.join("; ")})`);
}

export function recordProbe(db, p, now = Date.now()) {
  const id = `probe-${randomUUID()}`;
  db.prepare("INSERT INTO ioais_provider_probes VALUES (?,?,?,?,?,?,?,?)")
    .run(id, p.providerId, p.modelId ?? null, p.status, p.latencyMs ?? null, p.modelCount ?? null, now, JSON.stringify(p.detail ?? {}));
  if (p.quota) recordQuotaSnapshot(db, { providerId: p.providerId, modelId: p.modelId, ...p.quota }, now);
  return id;
}

// Seed from VERIFIED research (Phase 1): limits are evidence, not guesses; Zen/Kilo stay unverified.
export function seedVerifiedProviders(db, now = Date.now()) {
  createDomain(db, { id: "dom-openai", label: "OpenAI", basis: "model" }, now);
  createDomain(db, { id: "dom-anthropic", label: "Anthropic", basis: "model" }, now);
  for (const d of ["dom-openai", "dom-anthropic"]) {
    attachDomainEvidence(db, { domainId: d, aspect: "model_identity", sourceUri: "https://openrouter.ai/models (catalog check 2026-12-16)", sourceKind: "catalog", confidence: "medium", evidenceHash: "catalog-2026-12-16", createdBy: "seed" }, now);
    transitionDomain(db, d, "researched", now); transitionDomain(db, d, "verified", now);
  }
  registerProvider(db, { id: "openrouter", displayName: "OpenRouter", freeVerified: true, dailyRequestLimit: 50, verifiedAt: now }, now);
  registerProvider(db, { id: "groq", displayName: "Groq", freeVerified: true, dailyRequestLimit: 2400, verifiedAt: now }, now);
  registerProvider(db, { id: "cloudflare-workers-ai", displayName: "Cloudflare Workers AI", freeVerified: true, verifiedAt: now }, now);
  registerProvider(db, { id: "openai", displayName: "OpenAI (paid reference)", freeVerified: false, verifiedAt: now }, now);
  registerProvider(db, { id: "anthropic", displayName: "Anthropic (paid reference)", freeVerified: false, verifiedAt: now }, now);
  registerProvider(db, { id: "zen", displayName: "OpenCode Zen (UNVERIFIED quota)", freeVerified: false, verifiedAt: now }, now);
  registerProvider(db, { id: "kilo", displayName: "Kilo (UNVERIFIED quota)", freeVerified: false, verifiedAt: now }, now);
  registerModel(db, { id: "mdl-openrouter-free", providerId: "openrouter", modelId: ":free pool", capabilities: { capabilities: ["coding", "reasoning", "research"] }, freeEligible: true, dataClassMax: "INTERNAL" });
  registerModel(db, { id: "mdl-groq-oss", providerId: "groq", modelId: "openai/gpt-oss-120b", capabilities: { capabilities: ["reasoning", "coding"] }, freeEligible: true, dataClassMax: "INTERNAL" });
  registerModel(db, { id: "mdl-astra", providerId: "openai", modelId: "gpt-6.3-astra", independenceDomainId: "dom-openai", freeEligible: false });
  registerModel(db, { id: "mdl-fable", providerId: "anthropic", modelId: "claude-fable-5.2", independenceDomainId: "dom-anthropic", freeEligible: false });
  const day = 86400000, start = now - (now % day);
  recordQuotaSnapshot(db, { providerId: "openrouter", modelId: ":free pool", windowStart: start, resetAt: start + day, used: 0, limit: 50, remaining: 50, source: "seed-verified-docs" }, now);
  recordQuotaSnapshot(db, { providerId: "groq", modelId: "openai/gpt-oss-120b", windowStart: start, resetAt: start + day, used: 0, limit: 100, remaining: 100, source: "seed-verified-docs" }, now);
  return { ok: true };
}
