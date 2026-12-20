// v1-provider-sync.mjs — UTAK provider auto-sync (free-tier-only, fail-closed).
//
// Reconciles the IOAIS provider registry with an external auth source (e.g. the
// OpenCode app's credential store — wired at the owner's key decision through a
// MASKED authSource adapter). Keys are NEVER read into IOAIS: the authSource
// exposes only { providerId, keyFingerprint } where the fingerprint is a
// truncated SHA-256 of the key (matches registerProvider's account-rotation
// guard; the raw value never enters IOAIS storage, logs, or returns).
//
// Rules (owner policy: "free tier only"):
//   - Register/refresh ONLY allowlisted candidates WITH an active owner
//     free-tier attestation (ioais_v1_free_tier_attestations, migration 0018).
//     Unknown or unattested providers are SKIPPED (fail-closed), never registered.
//   - Removed credential → provider suspended (credential_removed), never
//     silently dropped.
//   - Optional probe verdict {valid:false} (e.g. HTTP 401/403) → suspended
//     (credential_invalid). Transient failures remain the circuit breaker's job
//     (v1-resilience), not sync's.
//   - Qualification TTL forces periodic re-checks (free-tier drift, key expiry);
//     re-running sync refreshes registrations idempotently.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, appendAuditV1 } from "./v1-store.mjs";
import { registerProvider, markProviderFailure } from "./v1-gateway.mjs";

// Documented free-tier candidates (research 2026-12-20, free web methods).
// sourceRefs = where the free-tier claim is documented. Model ids are CANDIDATES:
// free-tier catalogs drift, so they are re-verified against live docs at real
// qualification time (the owner's key decision). Nothing here is auto-trusted —
// registration additionally requires an owner attestation (below).
export const FREE_TIER_CANDIDATES = [
  { providerId: "groq", displayName: "Groq free tier", sourceRefs: ["https://console.groq.com/docs/rate-limits"], regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], models: [{ modelId: "openai/gpt-oss-120b", capabilities: ["text"], dataClassMax: "INTERNAL" }] },
  // OpenRouter free model IDs drift; the wired one was live-verified 2026-12-20
  // via the public catalog (https://openrouter.ai/api/v1/models, 14 :free models).
  { providerId: "openrouter", displayName: "OpenRouter :free models", sourceRefs: ["https://openrouter.ai/models?max_price=0", "https://openrouter.ai/api/v1/models (live-verified 2026-12-20)"], regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], models: [{ modelId: "z-ai/glm-5.3:free", capabilities: ["text"], dataClassMax: "INTERNAL" }] },
  { providerId: "cloudflare-workers-ai", displayName: "Cloudflare Workers AI free tier", sourceRefs: ["https://developers.cloudflare.com/workers-ai/platform/pricing/"], regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], models: [{ modelId: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", capabilities: ["text"], dataClassMax: "INTERNAL" }] },
  { providerId: "google-ai-studio", displayName: "Google AI Studio free tier", sourceRefs: ["https://ai.google.dev/gemini-api/docs/pricing"], regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], models: [{ modelId: "gemini-2.5-flash", capabilities: ["text"], dataClassMax: "INTERNAL" }] },
  // Kilo: live-verified 2026-12-20 via the public catalog
  // (https://ai-gateway.kilo.ai/api/v1/models — no auth; 20 free models incl. kilo-auto/free).
  // NOTE: NVIDIA free endpoints via Kilo are trial-only + logged (kilo.ai docs warning) —
  // avoid nvidia/* free model ids; kilo-auto/free routes across free candidates.
  { providerId: "kilo", displayName: "Kilo Gateway free models", sourceRefs: ["https://kilo.ai/gateway", "https://kilo.ai/docs/gateway/models-and-providers", "https://ai-gateway.kilo.ai/api/v1/models (live-verified 2026-12-20)"], regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], models: [{ modelId: "kilo-auto/free", capabilities: ["text"], dataClassMax: "INTERNAL" }] },
];

const FINGERPRINT_RE = /^[a-f0-9]{16,}$/;

/** Owner attestation: "this provider's tier is free/no-card" — the gate for auto-sync. */
export function attestFreeTier(db, { providerId, evidenceRef, termsDigest, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  if (!["owner", "administrator"].includes(role)) throw v1Error("RBAC_DENIED", "only owner/administrator may attest free-tier status");
  if (!providerId || !evidenceRef || !termsDigest) throw v1Error("VALIDATION_ERROR", "providerId, evidenceRef, termsDigest required");
  return tx(db, () => {
    db.prepare(`INSERT OR REPLACE INTO ioais_v1_free_tier_attestations(provider_id,attested_by,evidence_ref,terms_digest,attested_at,revoked_at)
      VALUES (?,?,?,?,?,NULL)`).run(providerId, actor, evidenceRef, termsDigest, now);
    appendAuditV1(db, { actor, role, action: "provider.free_tier_attested", targetRef: providerId, decision: "attested", detail: { evidenceRef }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_free_tier_attestations WHERE provider_id=?").get(providerId);
  });
}

/** Revoke an attestation → next sync skips that provider (fail-closed). */
export function revokeFreeTierAttestation(db, { providerId, actor = "principal-owner", role = "owner", now = Date.now(), reason = "revoked" } = {}) {
  if (!["owner", "administrator"].includes(role)) throw v1Error("RBAC_DENIED", "only owner/administrator may revoke an attestation");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_free_tier_attestations WHERE provider_id=?").get(providerId);
    if (!row) throw v1Error("NOT_FOUND", "no attestation for provider");
    db.prepare("UPDATE ioais_v1_free_tier_attestations SET revoked_at=?, attested_by=? WHERE provider_id=?").run(now, actor, providerId);
    appendAuditV1(db, { actor, role, action: "provider.free_tier_revoked", targetRef: providerId, decision: "revoked", detail: { reason }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_free_tier_attestations WHERE provider_id=?").get(providerId);
  });
}

export function listFreeTierAttestations(db) {
  return db.prepare("SELECT * FROM ioais_v1_free_tier_attestations ORDER BY attested_at DESC").all();
}

/**
 * syncProviders — one reconciliation pass.
 * authSource: { list(): Array<{ providerId, keyFingerprint }> } — MASKED: the
 *   raw key never appears (the adapter hashes it; IOAIS stores only the fingerprint).
 * probe (optional): async (providerId) => { valid: boolean, status?: number } —
 *   invalid credentials suspend the provider; transient issues stay with the circuit.
 */
export async function syncProviders(db, { authSource, allowlist = FREE_TIER_CANDIDATES, probe = null, qualificationTtlMs = 7 * 86_400_000, now = Date.now(), actor = "principal-owner" } = {}) {
  if (!authSource || typeof authSource.list !== "function") throw v1Error("VALIDATION_ERROR", "authSource with list() required (entries: {providerId, keyFingerprint})");
  const entries = authSource.list();
  if (!Array.isArray(entries)) throw v1Error("VALIDATION_ERROR", "authSource.list() must return an array");
  const report = { registered: [], refreshed: [], skipped: [], suspended: [], probesRun: 0 };
  const attested = new Map(db.prepare("SELECT * FROM ioais_v1_free_tier_attestations WHERE revoked_at IS NULL").all().map((a) => [a.provider_id, a]));

  // 1. Presence → register/refresh (allowlist + active attestation required)
  for (const entry of entries) {
    const pid = entry?.providerId;
    const fp = entry?.keyFingerprint;
    if (!pid || typeof fp !== "string" || !FINGERPRINT_RE.test(fp)) {
      report.skipped.push({ providerId: pid ?? "(missing)", reason: "INVALID_ENTRY" });
      continue;
    }
    const cand = allowlist.find((c) => c.providerId === pid);
    if (!cand) { report.skipped.push({ providerId: pid, reason: "NOT_IN_FREE_TIER_ALLOWLIST" }); continue; }
    const att = attested.get(pid);
    if (!att) { report.skipped.push({ providerId: pid, reason: "FREE_TIER_NOT_ATTESTED" }); continue; }
    const existing = db.prepare("SELECT provider_id FROM ioais_v1_providers WHERE provider_id=?").get(pid);
    try {
      const reg = registerProvider(db, {
        providerId: cand.providerId, displayName: cand.displayName, freeStatus: "verified_free_no_card",
        regions: cand.regions, dataClasses: cand.dataClasses, capabilities: cand.capabilities, models: cand.models,
        termsDigest: att.terms_digest, evidenceRef: att.evidence_ref, accountFingerprint: fp,
        checkedAt: now, expiresAt: now + qualificationTtlMs, now, actor,
      });
      (existing ? report.refreshed : report.registered).push({ providerId: pid, qualificationId: reg.qualification?.id ?? null });
    } catch (e) {
      // e.g. ACCOUNT_ROTATION_BLOCKED (fingerprint changed) — skip, never crash the pass
      report.skipped.push({ providerId: pid, reason: e.code ?? "REGISTER_FAILED", message: redactSafe(String(e.message ?? ""), { maxLen: 120 }) });
    }
  }

  // 2. Removed credential → suspend (fail-closed; never silently drop)
  const listed = new Set(entries.map((e) => e?.providerId));
  for (const [pid] of attested) {
    if (listed.has(pid)) continue;
    const row = db.prepare("SELECT status FROM ioais_v1_providers WHERE provider_id=?").get(pid);
    if (row && row.status !== "suspended") {
      markProviderFailure(db, { providerId: pid, reason: "credential_removed", suspend: true, now });
      report.suspended.push({ providerId: pid, reason: "credential_removed" });
    }
  }

  // 3. Optional probe → invalid credential suspends; transient stays with the circuit
  if (typeof probe === "function") {
    for (const { providerId } of [...report.registered, ...report.refreshed]) {
      let verdict = null;
      try { verdict = await probe(providerId); } catch { verdict = { valid: false, status: 0, probe_error: true }; }
      report.probesRun += 1;
      if (verdict && verdict.valid === false) {
        markProviderFailure(db, { providerId, reason: `credential_invalid${verdict.status ? `_${verdict.status}` : ""}`, suspend: true, now });
        report.suspended.push({ providerId, reason: "credential_invalid" });
      }
    }
  }

  appendAuditV1(db, { actor, role: "owner", action: "provider.sync", targetRef: "free-tier", decision: "synced", detail: { registered: report.registered.length, refreshed: report.refreshed.length, skipped: report.skipped.length, suspended: report.suspended.length, probesRun: report.probesRun }, ts: now });
  return report;
}
