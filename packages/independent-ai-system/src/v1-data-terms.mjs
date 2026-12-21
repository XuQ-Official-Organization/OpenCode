// v1-data-terms.mjs — provider data-terms compliance registry
// (supplement #3, Batch 1 hardening, 2026-12-21).
//
// Records, per provider, what is KNOWN about training use, retention, and
// data handling — with provenance (source + verified_by + verified_at).
// Unknown means UNKNOWN_UNVERIFIED: the registry never invents terms. A
// provider only leaves UNKNOWN when an owner-side verification is recorded
// with its source. Dispatch does not consult this registry yet (recording
// phase); wiring it into attestation checks is a later, gated step.
import { v1Error } from "./contracts.mjs";
import { tx, appendAuditV1 } from "./v1-store.mjs";

export const UNKNOWN_TERMS = "UNKNOWN_UNVERIFIED";
export const DATA_TERM_FIELDS = ["training_use", "retention", "data_handling"];
export const SEED_PROVIDERS = ["groq", "kilo", "openrouter"];

export function ensureSeedDataTerms(db, { now = Date.now() } = {}) {
  for (const providerId of SEED_PROVIDERS) {
    db.prepare(`INSERT OR IGNORE INTO ioais_v1_data_terms(provider_id,training_use,retention,data_handling,source,verified_at,verified_by,created_at,updated_at)
      VALUES (?,?,?,?,NULL,NULL,NULL,?,?)`)
      .run(providerId, UNKNOWN_TERMS, UNKNOWN_TERMS, UNKNOWN_TERMS, now, now);
  }
}

export function recordDataTerms(db, { providerId, terms = {}, source, actor = "principal-owner", now = Date.now() } = {}) {
  if (!providerId || typeof providerId !== "string") throw v1Error("VALIDATION_ERROR", "providerId required");
  if (!source || typeof source !== "string") throw v1Error("VALIDATION_ERROR", "verification source required (provenance); terms are never recorded without one");
  for (const f of DATA_TERM_FIELDS) {
    if (!terms[f] || typeof terms[f] !== "string") throw v1Error("VALIDATION_ERROR", `terms.${f} required (use "${UNKNOWN_TERMS}" only when genuinely unknown)`);
  }
  return tx(db, () => {
    ensureSeedDataTerms(db, { now });
    db.prepare(`UPDATE ioais_v1_data_terms SET training_use=?, retention=?, data_handling=?, source=?, verified_at=?, verified_by=?, updated_at=? WHERE provider_id=?`)
      .run(terms.training_use.slice(0, 200), terms.retention.slice(0, 200), terms.data_handling.slice(0, 200), String(source).slice(0, 300), now, String(actor).slice(0, 120), now, providerId);
    appendAuditV1(db, { actor, role: "owner", action: "data_terms.verified", targetRef: providerId, decision: "recorded", detail: { source: String(source).slice(0, 120) }, ts: now });
    return getDataTerms(db, providerId);
  });
}

export function getDataTerms(db, providerId) {
  ensureSeedDataTerms(db);
  return db.prepare("SELECT * FROM ioais_v1_data_terms WHERE provider_id=?").get(providerId) ?? null;
}

export function listDataTerms(db) {
  ensureSeedDataTerms(db);
  return db.prepare("SELECT * FROM ioais_v1_data_terms ORDER BY provider_id").all();
}

export function isDataTermsVerified(row) {
  return Boolean(row && row.verified_at && DATA_TERM_FIELDS.every((f) => row[f] !== UNKNOWN_TERMS));
}
