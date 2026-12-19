// Target v1 provider qualification, capability routing, quota ledger (reserve/
// commit/release), gateway conformance mocks, failover, requalification and $0 audit.
import { randomUUID } from "node:crypto";
import { v1Error, validateJsonSchema, scanSecretsV1, redactSafe, errorEnvelope } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";
import { decideEgress, guardedExternalCall } from "./v1-egress.mjs";
import { getTask, emitTaskEvent } from "./v1-sessions.mjs";

const REQUIRED_FREE = "verified_free_no_card";

function assertFreeConfiguration({ freeStatus, billingProhibited, cardRequired }) {
  if (freeStatus !== REQUIRED_FREE) throw v1Error("PAID_PROVIDER_REJECTED", "provider is not verified free/no-card");
  if (billingProhibited === false || Number(billingProhibited) === 0) throw v1Error("BILLING_PROHIBITED", "billing must be prohibited");
  if (cardRequired === true || Number(cardRequired) === 1) throw v1Error("PAID_PROVIDER_REJECTED", "card-required provider rejected");
}

export function registerProvider(db, { providerId = newId("prov"), displayName = "Synthetic Free Provider", freeStatus = REQUIRED_FREE, cardRequired = false, billingProhibited = true, regions = [], dataClasses = [], capabilities = [], modalities = ["text"], quotaWindow = {}, safetyReserve = 0, termsDigest = null, evidenceRef = null, checkedAt = null, expiresAt = null, ttlMs = 86_400_000, accountFingerprint = null, models = [], upstream = null, status = "eligible", now = Date.now(), actor = "principal-owner" } = {}) {
  assertFreeConfiguration({ freeStatus, billingProhibited, cardRequired });
  if (!providerId || !termsDigest || !evidenceRef) throw v1Error("VALIDATION_ERROR", "terms digest and qualification evidence reference required");
  if (!Array.isArray(regions) || !regions.length || !Array.isArray(dataClasses) || !dataClasses.length || !Array.isArray(capabilities) || !capabilities.length) throw v1Error("VALIDATION_ERROR", "regions, data classes and capabilities required");
  if (dataClasses.includes("D4_SECRET")) throw v1Error("DATA_CLASS_BLOCKED", "D4_SECRET cannot be qualified for external providers");
  const checked = checkedAt ?? now;
  const expires = expiresAt ?? checked + ttlMs;
  if (expires <= now) throw v1Error("VALIDATION_ERROR", "qualification evidence is expired");
  return tx(db, () => {
    const existing = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
    if (existing) {
      if (accountFingerprint && existing.account_fingerprint && existing.account_fingerprint !== accountFingerprint) {
        appendAuditV1(db, { actor, role: "owner", action: "provider.account_rotation", targetRef: providerId, decision: "denied", detail: { reason: "same_provider_account_change" }, ts: now });
        throw v1Error("POLICY_DENIED", "ACCOUNT_ROTATION_BLOCKED: account rotation to evade quota is prohibited");
      }
      if (existing.free_status !== REQUIRED_FREE) throw v1Error("PAID_PROVIDER_REJECTED", "existing provider not free");
    }
    if (accountFingerprint) {
      const dup = db.prepare("SELECT provider_id FROM ioais_v1_providers WHERE account_fingerprint=? AND provider_id<>?").get(accountFingerprint, providerId);
      if (dup) throw v1Error("POLICY_DENIED", "ACCOUNT_ROTATION_BLOCKED: duplicate account fingerprint");
    }
    const qualificationId = newId("qual");
    db.prepare(`INSERT OR REPLACE INTO ioais_v1_providers(provider_id,display_name,free_status,billing_prohibited,card_required,status,account_fingerprint,qualification_id,qualification_json,terms_digest,regions_json,data_classes_json,capabilities_json,modalities_json,quota_window_json,safety_reserve,verified_at,expires_at,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      providerId, displayName, freeStatus, billingProhibited ? 1 : 0, cardRequired ? 1 : 0, status, accountFingerprint, qualificationId,
      JSON.stringify({ evidence_ref: evidenceRef, checked_at: checked }), termsDigest, JSON.stringify(regions), JSON.stringify(dataClasses),
      JSON.stringify(capabilities), JSON.stringify(modalities), JSON.stringify(quotaWindow ?? {}), safetyReserve, checked, expires, existing?.created_at ?? now, now);
    db.prepare(`INSERT INTO ioais_v1_qualifications(id,provider_id,model_id,checked_at,expires_at,free_status,billing_prohibited,terms_digest,regions_json,data_classes_json,capabilities_json,modalities_json,quota_window_json,safety_reserve,evidence_ref,status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      qualificationId, providerId, null, checked, expires, freeStatus, billingProhibited ? 1 : 0, termsDigest, JSON.stringify(regions),
      JSON.stringify(dataClasses), JSON.stringify(capabilities), JSON.stringify(modalities), JSON.stringify(quotaWindow ?? {}), safetyReserve, evidenceRef, "eligible");
    for (const m of models ?? []) {
      db.prepare("INSERT OR REPLACE INTO ioais_v1_models(provider_id,model_id,capabilities_json,modalities_json,context_window,data_class_max,status,independence_domain,upstream,infra_region,account_fingerprint) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .run(providerId, m.modelId, JSON.stringify(m.capabilities ?? capabilities), JSON.stringify(m.modalities ?? modalities), m.contextWindow ?? 8192, m.dataClassMax ?? "D1_INTERNAL", m.status ?? "eligible", m.independenceDomain ?? `dom-${providerId}`, upstream ?? providerId, m.region ?? (regions[0] ?? "global"), accountFingerprint);
    }
    appendAuditV1(db, { actor, role: "owner", action: "provider.register", targetRef: providerId, decision: "eligible", detail: { qualificationId, freeStatus, expiresAt: expires, evidenceRef }, ts: now });
    return { provider: db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId), qualification: db.prepare("SELECT * FROM ioais_v1_qualifications WHERE id=?").get(qualificationId) };
  });
}

export function updateProviderTerms(db, { providerId, freeStatus = "paid", cardRequired = true, billingProhibited = false, termsDigest = null, now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const p = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
    if (!p) throw v1Error("NOT_FOUND", "provider not found");
    db.prepare("UPDATE ioais_v1_providers SET free_status=?, card_required=?, billing_prohibited=?, terms_digest=COALESCE(?, terms_digest), status='suspended', updated_at=? WHERE provider_id=?")
      .run(freeStatus, cardRequired ? 1 : 0, billingProhibited ? 1 : 0, termsDigest, now, providerId);
    db.prepare("UPDATE ioais_v1_qualifications SET status='suspended', revoked_at=? WHERE provider_id=? AND status='eligible'").run(now, providerId);
    appendAuditV1(db, { actor, role: "owner", action: "provider.terms_changed", targetRef: providerId, decision: "suspended", detail: { freeStatus, termsDigest }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
  });
}

export function suspendProvider(db, { providerId, reason = "requalification_required", now = Date.now(), actor = "system" } = {}) {
  return tx(db, () => {
    const p = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
    if (!p) throw v1Error("NOT_FOUND", "provider not found");
    db.prepare("UPDATE ioais_v1_providers SET status='suspended', updated_at=? WHERE provider_id=?").run(now, providerId);
    db.prepare("UPDATE ioais_v1_qualifications SET status='suspended', revoked_at=? WHERE provider_id=? AND status='eligible'").run(now, providerId);
    appendAuditV1(db, { actor, role: "system", action: "provider.suspend", targetRef: providerId, decision: "suspended", detail: { reason }, ts: now });
    return { providerId, status: "suspended", reason };
  });
}

export function createQualification(db, { providerId, modelId = null, checkedAt, expiresAt, freeStatus = REQUIRED_FREE, billingProhibited = true, termsDigest, regions = [], dataClasses = [], capabilities = [], modalities = ["text"], quotaWindow = {}, safetyReserve = 0, evidenceRef = null, status = "eligible", now = Date.now(), supersedesId = null } = {}) {
  const p = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
  if (!p) throw v1Error("NOT_FOUND", "provider not found");
  const id = newId("qual");
  db.prepare("INSERT INTO ioais_v1_qualifications(id,provider_id,model_id,checked_at,expires_at,free_status,billing_prohibited,terms_digest,regions_json,data_classes_json,capabilities_json,modalities_json,quota_window_json,safety_reserve,evidence_ref,status,supersedes_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, providerId, modelId, checkedAt ?? now, expiresAt, freeStatus, billingProhibited ? 1 : 0, termsDigest ?? p.terms_digest, JSON.stringify(regions), JSON.stringify(dataClasses), JSON.stringify(capabilities), JSON.stringify(modalities), JSON.stringify(quotaWindow), safetyReserve, evidenceRef, status, supersedesId);
  return db.prepare("SELECT * FROM ioais_v1_qualifications WHERE id=?").get(id);
}

export function createQuotaBucket(db, { providerId, modelId = "*", windowStart = null, resetAt, limit, safetyReserve = 0, used = 0, reserved = 0, now = Date.now() } = {}) {
  if (!providerId || !Number.isFinite(limit) || limit < 0 || !Number.isFinite(resetAt)) throw v1Error("VALIDATION_ERROR", "provider, limit, resetAt required");
  const ws = windowStart ?? now;
  const remaining = Math.max(0, limit - safetyReserve - used - reserved);
  return tx(db, () => {
    db.prepare("INSERT OR REPLACE INTO ioais_v1_quota_buckets(provider_id,model_id,window_start,reset_at,\"limit\",reserved,used,remaining,safety_reserve,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(providerId, modelId, ws, resetAt, limit, reserved, used, remaining, safetyReserve, now);
    appendAuditV1(db, { actor: "system", role: "system", action: "quota.bucket", targetRef: `${providerId}:${modelId}:${ws}`, detail: { limit, safetyReserve, remaining }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND window_start=?").get(providerId, modelId, ws);
  });
}

export function getQuotaBucket(db, { providerId, modelId = "*", now = Date.now() } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND reset_at>? ORDER BY window_start DESC LIMIT 1").get(providerId, modelId, now);
  return row ?? null;
}

export function reserveQuota(db, { providerId, modelId = "*", amount, taskId = null, reservationKey = null, now = Date.now(), actor = "scheduler" } = {}) {
  if (!Number.isInteger(amount) || amount <= 0) throw v1Error("VALIDATION_ERROR", "reservation amount must be positive integer");
  const key = reservationKey ?? newId("res");
  return tx(db, () => {
    const existing = db.prepare("SELECT * FROM ioais_v1_quota_reservations WHERE reservation_key=?").get(key);
    if (existing) {
      if (existing.provider_id !== providerId || existing.model_id !== modelId || Number(existing.amount) !== amount || (taskId && existing.task_id !== taskId)) throw v1Error("IDEMPOTENCY_CONFLICT", "reservation key reused with different request");
      if (existing.state === "released") throw v1Error("QUOTA_EXHAUSTED", "reservation already released");
      return { ...existing, replayed: true };
    }
    const bucket = db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND reset_at>? ORDER BY window_start ASC LIMIT 1").get(providerId, modelId, now);
    if (!bucket) throw v1Error("QUOTA_EXHAUSTED", "no active quota window");
    const available = Number(bucket.limit) - Number(bucket.safety_reserve) - Number(bucket.reserved) - Number(bucket.used);
    if (available < amount) throw v1Error("QUOTA_EXHAUSTED", `insufficient quota: available ${Math.max(0, available)}`);
    const upd = db.prepare("UPDATE ioais_v1_quota_buckets SET reserved=reserved+?, remaining=MAX(0, \"limit\"-safety_reserve-(reserved+?)-used), updated_at=? WHERE provider_id=? AND model_id=? AND window_start=? AND (\"limit\"-safety_reserve-reserved-used)>=?")
      .run(amount, amount, now, providerId, modelId, bucket.window_start, amount);
    if (Number(upd.changes) !== 1) throw v1Error("QUOTA_EXHAUSTED", "quota reservation race lost");
    const id = newId("resv");
    db.prepare("INSERT INTO ioais_v1_quota_reservations(id,provider_id,model_id,window_start,amount,state,task_id,reservation_key,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id, providerId, modelId, bucket.window_start, amount, "reserved", taskId, key, now);
    appendAuditV1(db, { actor, role: "scheduler", action: "quota.reserve", targetRef: id, detail: { providerId, modelId, amount, taskId, window_start: bucket.window_start }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_quota_reservations WHERE id=?").get(id);
  });
}

export function commitQuota(db, { reservationId, actualAmount = null, now = Date.now(), actor = "gateway" } = {}) {
  return tx(db, () => {
    const r = db.prepare("SELECT * FROM ioais_v1_quota_reservations WHERE id=?").get(reservationId);
    if (!r) throw v1Error("NOT_FOUND", "reservation not found");
    if (r.state !== "reserved") throw v1Error("CONFLICT", `reservation already ${r.state}`);
    const actual = actualAmount === null ? Number(r.amount) : actualAmount;
    if (!Number.isInteger(actual) || actual < 0) throw v1Error("VALIDATION_ERROR", "actual usage must be non-negative integer");
    if (actual > Number(r.amount)) throw v1Error("QUOTA_EXCEEDED", "actual usage exceeds reservation");
    const refund = Number(r.amount) - actual;
    const bucket = db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND window_start=?").get(r.provider_id, r.model_id, r.window_start);
    if (!bucket) throw v1Error("INTEGRITY_FAILED", "reservation bucket missing");
    const newReserved = Number(bucket.reserved) - Number(r.amount);
    const newUsed = Number(bucket.used) + actual;
    const remaining = Math.max(0, Number(bucket.limit) - Number(bucket.safety_reserve) - newReserved - newUsed);
    const upd = db.prepare("UPDATE ioais_v1_quota_reservations SET state='committed', committed_at=? WHERE id=? AND state='reserved'").run(now, reservationId);
    if (Number(upd.changes) !== 1) throw v1Error("CONFLICT", "reservation commit race");
    db.prepare("UPDATE ioais_v1_quota_buckets SET reserved=?, used=?, remaining=?, updated_at=? WHERE provider_id=? AND model_id=? AND window_start=?")
      .run(newReserved, newUsed, remaining, now, r.provider_id, r.model_id, r.window_start);
    appendAuditV1(db, { actor, role: "gateway", action: "quota.commit", targetRef: reservationId, detail: { actual, refund, remaining }, ts: now });
    return { reservation: db.prepare("SELECT * FROM ioais_v1_quota_reservations WHERE id=?").get(reservationId), bucket: db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND window_start=?").get(r.provider_id, r.model_id, r.window_start) };
  });
}

export function releaseQuota(db, { reservationId, now = Date.now(), actor = "scheduler" } = {}) {
  return tx(db, () => {
    const r = db.prepare("SELECT * FROM ioais_v1_quota_reservations WHERE id=?").get(reservationId);
    if (!r) throw v1Error("NOT_FOUND", "reservation not found");
    if (r.state !== "reserved") throw v1Error("CONFLICT", `reservation already ${r.state}`);
    const upd = db.prepare("UPDATE ioais_v1_quota_reservations SET state='released', released_at=? WHERE id=? AND state='reserved'").run(now, reservationId);
    if (Number(upd.changes) !== 1) throw v1Error("CONFLICT", "reservation release race");
    const bucket = db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND window_start=?").get(r.provider_id, r.model_id, r.window_start);
    const newReserved = Math.max(0, Number(bucket.reserved) - Number(r.amount));
    const remaining = Math.max(0, Number(bucket.limit) - Number(bucket.safety_reserve) - newReserved - Number(bucket.used));
    db.prepare("UPDATE ioais_v1_quota_buckets SET reserved=?, remaining=?, updated_at=? WHERE provider_id=? AND model_id=? AND window_start=?")
      .run(newReserved, remaining, now, r.provider_id, r.model_id, r.window_start);
    appendAuditV1(db, { actor, role: "scheduler", action: "quota.release", targetRef: reservationId, detail: { refunded: r.amount }, ts: now });
    return { reservation: db.prepare("SELECT * FROM ioais_v1_quota_reservations WHERE id=?").get(reservationId), bucket: db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND window_start=?").get(r.provider_id, r.model_id, r.window_start) };
  });
}

export function applyObservedLowerLimit(db, { providerId, modelId = "*", observedLimit, now = Date.now() } = {}) {
  return tx(db, () => {
    const bucket = db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND reset_at>? ORDER BY window_start ASC LIMIT 1").get(providerId, modelId, now);
    if (!bucket) throw v1Error("NOT_FOUND", "active bucket not found");
    const newLimit = Math.min(Number(bucket.limit), Number(observedLimit));
    const remaining = Math.max(0, newLimit - Number(bucket.safety_reserve) - Number(bucket.used) - Number(bucket.reserved));
    db.prepare("UPDATE ioais_v1_quota_buckets SET \"limit\"=?, remaining=?, updated_at=? WHERE provider_id=? AND model_id=? AND window_start=?")
      .run(newLimit, remaining, now, providerId, modelId, bucket.window_start);
    const suspended = remaining === 0;
    if (suspended) {
      db.prepare("UPDATE ioais_v1_providers SET status='quota_exhausted', updated_at=? WHERE provider_id=?").run(now, providerId);
      db.prepare("UPDATE ioais_v1_qualifications SET status='suspended', revoked_at=? WHERE provider_id=? AND status='eligible'").run(now, providerId);
    }
    appendAuditV1(db, { actor: "gateway", role: "gateway", action: "quota.observed_limit", targetRef: providerId, detail: { observedLimit, newLimit, suspended }, ts: now });
    return { providerId, limit: newLimit, remaining, suspended };
  });
}

export function evaluateProviderEligibility(db, { provider, modelId = null, capability = "text", dataClass = "D0_PUBLIC", region = "global", modalities = ["text"], now = Date.now() } = {}) {
  const reasons = [];
  if (!provider) return { eligible: false, reasons: ["UNKNOWN_PROVIDER"] };
  if (provider.free_status !== REQUIRED_FREE) reasons.push("PAID_OR_NOT_VERIFIED_FREE");
  if (Number(provider.card_required) === 1) reasons.push("CARD_REQUIRED");
  if (Number(provider.billing_prohibited) !== 1) reasons.push("BILLING_ALLOWED");
  if (["suspended", "disqualified", "retired", "quota_exhausted"].includes(provider.status)) reasons.push(`PROVIDER_${String(provider.status).toUpperCase()}`);
  const q = provider.qualification_id ? db.prepare("SELECT * FROM ioais_v1_qualifications WHERE id=?").get(provider.qualification_id) : null;
  if (!q) { reasons.push("QUALIFICATION_MISSING"); return { eligible: false, reasons, qualification: null }; }
  if (q.status !== "eligible" || q.revoked_at !== null) reasons.push("QUALIFICATION_NOT_ELIGIBLE");
  if (q.expires_at <= now) reasons.push("QUALIFICATION_EXPIRED");
  if (q.free_status !== REQUIRED_FREE || Number(q.billing_prohibited) !== 1) reasons.push("QUALIFICATION_NOT_FREE");
  if (q.terms_digest !== provider.terms_digest) reasons.push("TERMS_DIGEST_CHANGED");
  const regions = JSON.parse(q.regions_json || "[]");
  if (!regions.includes(region) && !regions.includes("*")) reasons.push("REGION_NOT_ALLOWED");
  const classes = JSON.parse(q.data_classes_json || "[]");
  if (dataClass === "D4_SECRET") reasons.push("D4_SECRET_BLOCKED");
  else if (!classes.includes(dataClass)) reasons.push("DATA_CLASS_NOT_ALLOWED");
  const caps = JSON.parse(q.capabilities_json || "[]");
  if (!caps.includes(capability) && !caps.includes("*")) reasons.push("CAPABILITY_MISMATCH");
  const mods = JSON.parse(q.modalities_json || "[]");
  for (const m of modalities) if (!mods.includes(m) && !mods.includes("*")) { reasons.push("MODALITY_MISMATCH"); break; }
  if (modelId) {
    const model = db.prepare("SELECT * FROM ioais_v1_models WHERE provider_id=? AND model_id=?").get(provider.provider_id, modelId);
    if (!model) reasons.push("MODEL_UNKNOWN");
    else if (model.status !== "eligible") reasons.push("MODEL_NOT_ELIGIBLE");
    else {
      const mc = JSON.parse(model.capabilities_json || "[]");
      if (!mc.includes(capability) && !mc.includes("*")) reasons.push("MODEL_CAPABILITY_MISMATCH");
      const mm = JSON.parse(model.modalities_json || "[]");
      for (const m of modalities) if (!mm.includes(m) && !mm.includes("*")) { reasons.push("MODEL_MODALITY_MISMATCH"); break; }
    }
  }
  const bucket = db.prepare("SELECT * FROM ioais_v1_quota_buckets WHERE provider_id=? AND model_id=? AND reset_at>? ORDER BY window_start ASC LIMIT 1").get(provider.provider_id, modelId ?? "*", now);
  if (!bucket) reasons.push("QUOTA_WINDOW_MISSING");
  else if (Number(bucket.limit) - Number(bucket.safety_reserve) - Number(bucket.reserved) - Number(bucket.used) <= 0) reasons.push("QUOTA_EXHAUSTED");
  return { eligible: reasons.length === 0, reasons, qualification: q, bucket: bucket ?? null };
}

export function routeProvider(db, { capability = "text", dataClass = "D0_PUBLIC", region = "global", modalities = ["text"], modelId = null, requiredProvider = null, now = Date.now() } = {}) {
  const providers = db.prepare("SELECT * FROM ioais_v1_providers ORDER BY provider_id ASC").all().filter((p) => !requiredProvider || p.provider_id === requiredProvider);
  const decisions = providers.map((p) => ({ provider_id: p.provider_id, ...evaluateProviderEligibility(db, { provider: p, modelId, capability, dataClass, region, modalities, now }) }));
  const eligible = decisions.filter((d) => d.eligible);
  if (!eligible.length) {
    const err = v1Error("NO_FREE_PROVIDER_AVAILABLE", "no eligible free/no-card provider satisfies request");
    err.decisions = decisions.map((d) => ({ provider_id: d.provider_id, eligible: false, reasons: d.reasons }));
    throw err;
  }
  return { provider: db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(eligible[0].provider_id), decisions };
}

export function runRequalification(db, { providerId, now = Date.now(), evidenceRef = null, termsDigest = null, networkOk = true, ttlMs = 86_400_000, actor = "scheduler" } = {}) {
  return tx(db, () => {
    const provider = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
    if (!provider) throw v1Error("NOT_FOUND", "provider not found");
    const q = provider.qualification_id ? db.prepare("SELECT * FROM ioais_v1_qualifications WHERE id=?").get(provider.qualification_id) : null;
    if (!networkOk) {
      if (!q || q.expires_at <= now) {
        db.prepare("UPDATE ioais_v1_providers SET status='suspended', updated_at=? WHERE provider_id=?").run(now, providerId);
        db.prepare("UPDATE ioais_v1_qualifications SET status='expired' WHERE provider_id=? AND status='eligible'").run(providerId);
        appendAuditV1(db, { actor, role: "scheduler", action: "provider.requalify", targetRef: providerId, decision: "suspended_expired", detail: { networkOk: false }, ts: now });
        return { eligible: false, status: "suspended", reason: "QUALIFICATION_EXPIRED" };
      }
      appendAuditV1(db, { actor, role: "scheduler", action: "provider.requalify", targetRef: providerId, decision: "deferred_network", detail: { expiresAt: q.expires_at }, ts: now });
      return { eligible: true, status: "eligible", valid_until: q.expires_at, deferred: true };
    }
    if (termsDigest && termsDigest !== provider.terms_digest) {
      db.prepare("UPDATE ioais_v1_providers SET terms_digest=?, status='suspended', updated_at=? WHERE provider_id=?").run(termsDigest, now, providerId);
      db.prepare("UPDATE ioais_v1_qualifications SET status='suspended', revoked_at=? WHERE provider_id=? AND status='eligible'").run(now, providerId);
      appendAuditV1(db, { actor, role: "scheduler", action: "provider.requalify", targetRef: providerId, decision: "suspended_terms_changed", detail: { termsDigest }, ts: now });
      return { eligible: false, status: "suspended", reason: "TERMS_DIGEST_CHANGED" };
    }
    if (!evidenceRef) throw v1Error("VALIDATION_ERROR", "current evidence required for requalification");
    const newQ = createQualification(db, {
      providerId, checkedAt: now, expiresAt: now + ttlMs, freeStatus: provider.free_status, billingProhibited: true,
      termsDigest: provider.terms_digest, regions: JSON.parse(q.regions_json), dataClasses: JSON.parse(q.data_classes_json),
      capabilities: JSON.parse(q.capabilities_json), modalities: JSON.parse(q.modalities_json), quotaWindow: JSON.parse(q.quota_window_json), safetyReserve: q.safety_reserve,
      evidenceRef, status: "eligible", now, supersedesId: q.id,
    });
    db.prepare("UPDATE ioais_v1_providers SET qualification_id=?, status='eligible', verified_at=?, expires_at=?, updated_at=? WHERE provider_id=?").run(newQ.id, now, now + ttlMs, now, providerId);
    db.prepare("UPDATE ioais_v1_qualifications SET status='superseded' WHERE id=?").run(q.id);
    appendAuditV1(db, { actor, role: "scheduler", action: "provider.requalify", targetRef: providerId, decision: "eligible", detail: { qualificationId: newQ.id, evidenceRef, expiresAt: now + ttlMs }, ts: now });
    return { eligible: true, status: "eligible", qualification_id: newQ.id, expires_at: now + ttlMs };
  });
}

// ---- Provider gateway conformance mocks and normalization ----
export function createMockGatewayAdapter({ mode = "ok", providerId = "mock-provider", modelId = "mock-model", chunks = ["Hello", " world"], costUsd = 0, tokens = { in: 10, out: 5 }, structuredOutput = { answer: "ok" }, toolCall = { name: "safe_tool", arguments: { value: 1 } } } = {}) {
  return {
    providerId, modelId, adapter_version: "mock-1.0.0", conformance: { streaming: true, tool_call: true, structured_output: true, cancellation: true, usage: true },
    async dispatch(request = {}) {
      const sink = request.onChunk;
      if (mode === "timeout") throw v1Error("TIMEOUT", "mock provider timeout", { retryable: true });
      if (mode === "error") throw v1Error("PROVIDER_UNAVAILABLE", "mock provider unavailable", { retryable: true });
      if (mode === "malformed_stream") {
        for (const c of chunks) if (sink) sink(c);
        throw v1Error("PROVIDER_PROTOCOL_ERROR", "malformed stream chunk");
      }
      if (mode === "cancelled") {
        if (sink) sink(chunks[0] ?? "partial");
        return { status: "cancelled", output: chunks[0] ?? "partial", tool_calls: [], usage: { tokens: { in: 1, out: 1 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "cancelled", provenance: { adapter: "mock", deterministic: true } };
      }
      if (mode === "paid") return { status: "completed", output: "paid output", tool_calls: [], usage: { tokens: { in: 1, out: 1 }, latency_ms: 1, cost_must_be_zero: false, cost_usd: 0.01 }, finish_reason: "stop", provenance: { adapter: "mock" } };
      if (mode === "negative_usage") return { status: "completed", output: "bad usage", tool_calls: [], usage: { tokens: { in: -1, out: 2 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "stop", provenance: { adapter: "mock" } };
      if (mode === "malformed_tool") return { status: "completed", output: "bad tool", tool_calls: [{ name: "safe_tool", arguments: "{not-json" }], usage: { tokens: { in: 1, out: 1 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "tool_calls", provenance: { adapter: "mock" } };
      if (mode === "structured_schema") return { status: "completed", output: request.structured_output_schema ? (structuredOutput ?? {}) : "ok", tool_calls: [], usage: { tokens, latency_ms: 5, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "stop", provenance: { adapter: "mock", deterministic: true } };
      if (mode === "tool") return { status: "completed", output: "", tool_calls: [{ name: toolCall.name, arguments: JSON.stringify(toolCall.arguments ?? {}) }], usage: { tokens, latency_ms: 5, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "tool_calls", provenance: { adapter: "mock", structured: toolCall.arguments ?? null } };
      if (mode === "structured") return { status: "completed", output: JSON.stringify(structuredOutput), tool_calls: [], usage: { tokens, latency_ms: 5, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "stop", provenance: { adapter: "mock", structured: structuredOutput } };
      if (mode === "stream" || mode === "ok") {
        const out = [];
        for (const c of chunks) {
          if (request.cancellation_token?.aborted) return { status: "cancelled", output: out.join(""), tool_calls: [], usage: { tokens: { in: 1, out: 1 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "cancelled", provenance: { adapter: "mock" } };
          out.push(c); if (sink) sink(c);
        }
        return { status: "completed", output: out.join(""), tool_calls: [], usage: { tokens, latency_ms: 5, cost_must_be_zero: true, cost_usd: costUsd }, finish_reason: "stop", provenance: { adapter: "mock", deterministic: true, provider_account_fingerprint: undefined } };
      }
      throw v1Error("INTERNAL", "unknown mock adapter mode");
    },
  };
}

export function validateGatewayResponse(response, request = {}) {
  if (!response || typeof response !== "object") throw v1Error("PROVIDER_PROTOCOL_ERROR", "empty provider response");
  if (!["completed", "partial", "error", "cancelled", "blocked"].includes(response.status)) throw v1Error("PROVIDER_PROTOCOL_ERROR", "unknown response status");
  if (!response.usage || typeof response.usage !== "object") throw v1Error("PROVIDER_PROTOCOL_ERROR", "missing normalized usage");
  if (response.usage.cost_must_be_zero !== true) throw v1Error("COST_VIOLATION", "provider response does not assert zero cost");
  if (response.usage.cost_usd !== undefined && Number(response.usage.cost_usd) !== 0) throw v1Error("COST_VIOLATION", "non-zero provider cost rejected");
  const t = response.usage.tokens;
  if (!t || !Number.isInteger(t.in) || !Number.isInteger(t.out) || t.in < 0 || t.out < 0) throw v1Error("PROVIDER_PROTOCOL_ERROR", "invalid token usage");
  if (!Array.isArray(response.tool_calls)) throw v1Error("PROVIDER_PROTOCOL_ERROR", "tool_calls must be array");
  for (const tc of response.tool_calls) {
    if (!tc || typeof tc.name !== "string") throw v1Error("PROVIDER_PROTOCOL_ERROR", "malformed tool call");
    if (typeof tc.arguments === "string") { try { JSON.parse(tc.arguments); } catch { throw v1Error("PROVIDER_PROTOCOL_ERROR", "malformed tool arguments"); } }
  }
  if (request.structured_output_schema && response.status === "completed") {
    if (typeof response.output !== "string") throw v1Error("PROVIDER_PROTOCOL_ERROR", "structured output must be JSON text");
    let parsed; try { parsed = JSON.parse(response.output); } catch { throw v1Error("PROVIDER_PROTOCOL_ERROR", "structured output invalid JSON"); }
    const v = validateJsonSchema(request.structured_output_schema, parsed);
    if (!v.valid) throw v1Error("PROVIDER_PROTOCOL_ERROR", `structured output schema mismatch: ${v.errors.slice(0, 2).join("; ")}`);
    response.structured = parsed;
  }
  if (scanSecretsV1(JSON.stringify(response)).length) throw v1Error("SECRET_REJECTED", "provider response contains secret-shaped content");
  return {
    status: response.status, output: response.output ?? "", tool_calls: response.tool_calls,
    usage: { tokens: response.usage.tokens, latency_ms: response.usage.latency_ms ?? 0, cost_must_be_zero: true, cost_usd: 0 },
    finish_reason: response.finish_reason ?? "stop", structured: response.structured ?? null,
    provenance: response.provenance ?? {},
  };
}

export async function dispatchGateway(db, { adapter, request = {}, taskId = null, dataClass = "D0_PUBLIC", region = "global", capability = "text", sourceClasses = [], payload = null, qualificationRef = null, approvalRef = null, providerId = null, now = Date.now(), delayMs = 0 } = {}) {
  const pid = providerId ?? adapter?.providerId;
  const provider = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(pid);
  if (provider) {
    const elig = evaluateProviderEligibility(db, { provider, modelId: adapter?.modelId ?? null, capability, dataClass, region, modalities: ["text"], now });
    if (!elig.eligible) throw v1Error("NO_FREE_PROVIDER_AVAILABLE", `provider not eligible: ${elig.reasons.join(",")}`);
  } else if (providerId) {
    throw v1Error("NO_FREE_PROVIDER_AVAILABLE", "provider not registered");
  }
  // Egress hard gate before any adapter call (D0/D1 requires qualification; D2/D3 exact approval).
  const egressPayload = payload ?? request.prompt ?? "";
  const decision = decideEgress(db, { taskId, declared: dataClass, sourceClasses, payload: egressPayload, destinationKind: "provider", destinationId: pid ?? "unknown", qualificationRef, taskApprovalRef: approvalRef, environment: "external", now });
  if (decision.decision !== "allow") {
    const e = v1Error(decision.reasonCode, "gateway egress denied");
    e.egress = decision;
    throw e;
  }
  const chunks = [];
  const req = { ...request, onChunk: (c) => { if (typeof c !== "string") throw v1Error("PROVIDER_PROTOCOL_ERROR", "non-string stream chunk"); chunks.push(c); } };
  try {
    const raw = await adapter.dispatch(req);
    const normalized = validateGatewayResponse(raw, request);
    normalized.chunks = chunks;
    normalized.egress_decision_id = decision.id;
    if (normalized.status === "completed" && !normalized.output && !normalized.tool_calls.length) throw v1Error("PROVIDER_PROTOCOL_ERROR", "completed response without model result");
    appendAuditV1(db, { actor: "gateway", role: "gateway", action: "gateway.dispatch", targetRef: pid ?? "mock", decision: normalized.status, detail: { taskId, dataClass, costUsd: 0, tokens: normalized.usage.tokens }, ts: now });
    return normalized;
  } catch (e) {
    if (e.code === "PROVIDER_PROTOCOL_ERROR" || e.code === "COST_VIOLATION" || e.code === "SECRET_REJECTED") throw e;
    const err = e.code ? e : v1Error("PROVIDER_UNAVAILABLE", "provider dispatch failed", { retryable: true });
    appendAuditV1(db, { actor: "gateway", role: "gateway", action: "gateway.dispatch", targetRef: pid ?? "mock", decision: "error", detail: { taskId, code: err.code, costUsd: 0 }, ts: now });
    throw err;
  }
}

export function markProviderFailure(db, { providerId, reason = "outage", now = Date.now(), suspend = false } = {}) {
  return tx(db, () => {
    const p = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
    if (!p) throw v1Error("NOT_FOUND", "provider not found");
    if (suspend) {
      db.prepare("UPDATE ioais_v1_providers SET status='suspended', updated_at=? WHERE provider_id=?").run(now, providerId);
      db.prepare("UPDATE ioais_v1_qualifications SET status='suspended', revoked_at=? WHERE provider_id=? AND status='eligible'").run(now, providerId);
    } else {
      db.prepare("UPDATE ioais_v1_providers SET status='degraded', updated_at=? WHERE provider_id=?").run(now, providerId);
    }
    appendAuditV1(db, { actor: "gateway", role: "gateway", action: "provider.failure", targetRef: providerId, decision: suspend ? "suspended" : "degraded", detail: { reason }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
  });
}

export async function dispatchWithFailover(db, { request = {}, taskId = null, dataClass = "D0_PUBLIC", region = "global", capability = "text", modalities = ["text"], payload = null, qualificationRef = null, approvalRef = null, adapters = {}, now = Date.now() } = {}) {
  const attempts = [];
  const providers = db.prepare("SELECT * FROM ioais_v1_providers ORDER BY provider_id ASC").all();
  for (const provider of providers) {
    const adapter = adapters[provider.provider_id];
    if (!adapter) continue;
    const elig = evaluateProviderEligibility(db, { provider: db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(provider.provider_id), modelId: adapter.modelId ?? null, capability, dataClass, region, modalities, now });
    attempts.push({ provider_id: provider.provider_id, eligible: elig.eligible, reasons: elig.reasons });
    if (!elig.eligible) continue;
    try {
      const res = await dispatchGateway(db, { adapter, request, taskId, dataClass, region, capability, payload, qualificationRef: qualificationRef ?? provider.qualification_id, approvalRef, now });
      appendAuditV1(db, { actor: "gateway", role: "gateway", action: "gateway.failover.result", targetRef: provider.provider_id, decision: "selected", detail: { taskId, status: res.status }, ts: now });
      return { status: res.status, provider_id: provider.provider_id, response: res, attempts };
    } catch (e) {
      attempts.push({ provider_id: provider.provider_id, attempt: "failed", code: e.code });
      if (e.code === "QUOTA_EXHAUSTED" || e.code === "PROVIDER_UNAVAILABLE" || e.code === "TIMEOUT") {
        if (e.code === "QUOTA_EXHAUSTED") db.prepare("UPDATE ioais_v1_providers SET status='quota_exhausted', updated_at=? WHERE provider_id=?").run(now, provider.provider_id);
        else markProviderFailure(db, { providerId: provider.provider_id, reason: e.code, now });
        continue;
      }
      throw e;
    }
  }
  appendAuditV1(db, { actor: "gateway", role: "gateway", action: "gateway.failover", targetRef: taskId ?? "queue", decision: "queued_degraded", detail: { reason: "NO_FREE_PROVIDER_AVAILABLE", attempts: attempts.length }, ts: now });
  return { status: "queued_degraded", provider_id: null, reason: "NO_FREE_PROVIDER_AVAILABLE", attempts, no_paid_fallback: true };
}

export function markTaskAwaitingProvider(db, { taskId, now = Date.now(), actor = "gateway" } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (task.status === "running" && task.lease_id) return { taskId, status: "running", awaiting_provider: false };
    if (["completed", "cancelled"].includes(task.status)) throw v1Error("INVALID_TRANSITION", "terminal task cannot await provider");
    db.prepare("UPDATE ioais_v1_tasks SET status='queued', error_class='NO_FREE_PROVIDER_AVAILABLE', updated_at=? WHERE id=?").run(now, taskId);
    if (task.session_id) emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.degraded", payload: { task_id: taskId, awaiting_provider: true, reason: "NO_FREE_PROVIDER_AVAILABLE", options: ["cancel", "local_deterministic"] }, now, actor, role: "gateway" });
    appendAuditV1(db, { actor, role: "gateway", action: "task.awaiting_provider", targetRef: taskId, decision: "queued_degraded", ts: now });
    return { taskId, status: "queued", awaiting_provider: true, ui: { degraded: true, options: ["cancel", "local_deterministic"], false_completion: false } };
  });
}

export function resumeProviderWork(db, { taskId, providerId, now = Date.now(), actor = "gateway" } = {}) {
  return tx(db, () => {
    const task = getTask(db, { taskId });
    if (!["queued", "blocked", "ready"].includes(task.status)) return { taskId, status: task.status, resumed: false, reason: "not_awaiting" };
    const provider = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
    const elig = evaluateProviderEligibility(db, { provider, capability: task.capability, dataClass: task.data_class, region: "global", now });
    if (!elig.eligible) return { taskId, status: task.status, resumed: false, reason: elig.reasons.join(","), degraded: true };
    db.prepare("UPDATE ioais_v1_tasks SET status='ready', error_class=NULL, status_version=status_version+1, updated_at=? WHERE id=?").run(now, taskId);
    if (task.session_id) emitTaskEvent(db, { taskId, sessionId: task.session_id, eventType: "task.provider_available", payload: { task_id: taskId, status: "ready", provider_id: providerId }, now, actor, role: "gateway" });
    appendAuditV1(db, { actor, role: "gateway", action: "task.provider_resume", targetRef: taskId, decision: "ready", detail: { providerId }, ts: now });
    return { taskId, status: "ready", resumed: true, provider_id: providerId };
  });
}

export function auditCostManifest(db, { providers = [], dependencies = [], now = Date.now() } = {}) {
  const violations = [];
  for (const p of providers) {
    const base = { kind: "provider", id: p.provider_id ?? p.id ?? "unknown", freeStatus: p.free_status ?? p.freeStatus };
    if ((p.free_status ?? p.freeStatus) !== REQUIRED_FREE) violations.push({ ...base, reason: "not_verified_free_no_card" });
    if (p.card_required || p.cardRequired) violations.push({ ...base, reason: "card_required" });
    if (p.billing_prohibited === false || p.billingProhibited === false) violations.push({ ...base, reason: "billing_enabled" });
    if (p.paid_trial || p.paid_credit) violations.push({ ...base, reason: "paid_trial_or_credit" });
  }
  for (const d of dependencies) {
    const base = { kind: "dependency", id: d.name ?? d.id ?? "unknown" };
    if (d.requires_payment || d.paid) violations.push({ ...base, reason: "paid_dependency" });
    if (d.requires_card || d.card_required) violations.push({ ...base, reason: "card_dependency" });
    if (d.hidden_billing) violations.push({ ...base, reason: "hidden_billing_dependency" });
    if (!d.free_path && !d.freePath) violations.push({ ...base, reason: "no_documented_free_path" });
  }
  let dbViolations = [];
  if (db) {
    for (const row of db.prepare("SELECT * FROM ioais_v1_providers").all()) {
      if (row.free_status !== REQUIRED_FREE || row.card_required || !row.billing_prohibited) dbViolations.push({ kind: "db_provider", id: row.provider_id, free_status: row.free_status });
      if (!row.terms_digest || !row.qualification_id) dbViolations.push({ kind: "db_provider", id: row.provider_id, reason: "missing qualification evidence" });
    }
  }
  const all = [...violations, ...dbViolations];
  appendAuditV1(db, { actor: "cost-auditor", role: "auditor", action: "cost.manifest.audit", targetRef: "manifest", decision: all.length ? "denied" : "passed", detail: { violations: all.length }, ts: now });
  return { ok: all.length === 0, violations: all, checked: providers.length + dependencies.length };
}

export function assertAccountRotationBlocked(db, { providerId, newAccountFingerprint, now = Date.now() } = {}) {
  const p = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(providerId);
  if (!p) throw v1Error("NOT_FOUND", "provider not found");
  if (p.account_fingerprint !== newAccountFingerprint) {
    appendAuditV1(db, { actor: "unknown", role: "provider", action: "provider.account_rotation", targetRef: providerId, decision: "denied", ts: now });
    throw v1Error("POLICY_DENIED", "ACCOUNT_ROTATION_BLOCKED");
  }
  return { ok: true };
}

export function rejectBillingPrompt() {
  throw v1Error("BILLING_PROHIBITED", "billing prompts/terms are never accepted");
}
