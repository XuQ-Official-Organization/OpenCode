// v1-credential-bridge.mjs — MASKED borrow of OpenCode-app credentials for the
// AétherX gateway upstream (owner-chosen path, 2026-12-20: "Borrow sa app
// credentials (masked)").
//
// Security model (fail-closed, secrets never leave the process memory where
// they are needed):
//   - READ-ONLY access to the app credential store (node:sqlite readOnly).
//   - inspectCredentials(): metadata ONLY (id/label/integration/connector/
//     method/active). The `value` column is NEVER selected — the function
//     structurally cannot leak a secret, so its output is safe to display.
//   - borrowCredential(): reads the value into the returned closure ONLY.
//     The fingerprint (truncated SHA-256) is the sole secret-derived artifact
//     safe to log/audit/store; the raw value is meant to be handed directly
//     to createLiveGatewayAdapter and never logged, persisted, or returned
//     by any other surface.
//   - credentialAuthSource(): operator-declared {credentialId → providerId}
//     mapping ONLY — the bridge never guesses a provider from a label.
//     Inactive/missing credentials are excluded (fail-closed).
//   - Borrowing a credential does NOT make a provider free: the free-tier
//     allowlist + owner attestation gates (v1-provider-sync) still apply,
//     and zeroCostVerified stays false (dispatch fails closed on $0) until
//     the owner explicitly attests.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { v1Error, redactSafe } from "./contracts.mjs";
import { createLiveGatewayAdapter } from "./v1-live-adapter.mjs";

function openReadOnly(dbPath) {
  if (!dbPath || typeof dbPath !== "string") throw v1Error("VALIDATION_ERROR", "dbPath required");
  let db;
  try { db = new DatabaseSync(dbPath, { readOnly: true }); }
  catch (e) { throw v1Error("NOT_CONFIGURED", `credential store not readable: ${redactSafe(String(e.message ?? ""), { maxLen: 120 })}`); }
  return db;
}

/** Metadata-only inspection (the `value` column is never selected). */
export function inspectCredentials({ dbPath } = {}) {
  const db = openReadOnly(dbPath);
  try {
    const rows = db.prepare("SELECT id,label,integration_id,connector_id,method_id,active,time_created,time_updated FROM credential ORDER BY active DESC, label").all();
    return rows.map((r) => ({ id: r.id, label: r.label ?? null, integration_id: r.integration_id ?? null, connector_id: r.connector_id ?? null, method_id: r.method_id ?? null, active: Boolean(r.active), time_created: r.time_created, time_updated: r.time_updated }));
  } finally { db.close(); }
}

/** Truncated SHA-256 fingerprint — the only secret-derived artifact safe to store/log. */
export function fingerprintValue(value) {
  return createHash("sha256").update(String(value)).digest("hex").slice(0, 32);
}

/**
 * extractKey — the app credential store wraps secrets in a JSON envelope
 * {"type": ..., "key": ...} (structure verified 2026-12-20; values never
 * inspected/logged). Unwrap to the raw key when present; otherwise pass the
 * raw value through (plain-key stores keep working).
 */
export function extractKey(rawValue) {
  const s = String(rawValue ?? "");
  if (!s) return s;
  const trimmed = s.trimStart();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(s);
      if (parsed && typeof parsed === "object" && typeof parsed.key === "string" && parsed.key) return parsed.key;
    } catch { /* not JSON — fall through to raw */ }
  }
  return s;
}

/**
 * borrowCredential — read one active credential's value INTO MEMORY for direct
 * adapter construction. Returns { credentialId, label, fingerprint, apiKey }.
 * Callers must pass apiKey straight to an adapter and never log/store it.
 */
export function borrowCredential({ dbPath, credentialId } = {}) {
  if (!credentialId) throw v1Error("VALIDATION_ERROR", "credentialId required");
  const db = openReadOnly(dbPath);
  try {
    const row = db.prepare("SELECT id,label,value,active FROM credential WHERE id=?").get(credentialId);
    if (!row) throw v1Error("NOT_FOUND", "credential not found");
    if (!row.active) throw v1Error("POLICY_DENIED", "credential is not active");
    const key = extractKey(row.value);
    if (!key) throw v1Error("POLICY_DENIED", "credential carries no usable key");
    return { credentialId: row.id, label: row.label ?? null, fingerprint: fingerprintValue(key), apiKey: key };
  } finally { db.close(); }
}

/**
 * credentialAuthSource — masked authSource for provider-sync.
 * mapping: { credentialId: providerId } (operator-declared; never guessed).
 * list() yields { providerId, keyFingerprint } — values never leave.
 */
export function credentialAuthSource({ dbPath, mapping = {} } = {}) {
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw v1Error("VALIDATION_ERROR", "mapping required: {credentialId: providerId}");
  return {
    list() {
      const out = [];
      for (const [credentialId, providerId] of Object.entries(mapping)) {
        if (!credentialId || !providerId) continue;
        const db = openReadOnly(dbPath);
        let row;
        try { row = db.prepare("SELECT value FROM credential WHERE id=? AND active=1").get(credentialId); }
        finally { db.close(); }
        if (!row) continue; // inactive/missing → excluded (fail-closed)
        const key = extractKey(row.value);
        if (!key) continue;
        out.push({ providerId, keyFingerprint: fingerprintValue(key) });
      }
      return out;
    },
  };
}

/**
 * borrowLiveAdapter — one-stop: borrow + build the fail-closed live adapter.
 * Returns { adapter, meta } where meta carries NO secret (fingerprint only).
 * zeroCostVerified defaults false → $0 policy fails the dispatch closed until
 * the owner attests the provider is free/no-card.
 */
export function borrowLiveAdapter({ dbPath, credentialId, providerId, baseUrl, model, zeroCostVerified = false, fetchImpl = null } = {}) {
  if (!providerId) throw v1Error("VALIDATION_ERROR", "providerId required (operator-declared mapping)");
  const borrowed = borrowCredential({ dbPath, credentialId });
  const adapter = createLiveGatewayAdapter({ baseUrl, model, apiKey: borrowed.apiKey, providerId, modelId: model ?? null, zeroCostVerified: Boolean(zeroCostVerified), fetchImpl });
  return {
    adapter,
    meta: { credentialId: borrowed.credentialId, label: borrowed.label, fingerprint: borrowed.fingerprint, providerId, zeroCostVerified: Boolean(zeroCostVerified) },
  };
}
