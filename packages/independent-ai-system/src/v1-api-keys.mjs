// v1-api-keys.mjs — AétherX gateway API keys (owner-issued, hashed storage).
//
// The user's "sariling key" (Daanan 2): a portable OpenAI-compatible bearer
// token for the IOAIS facade. Security model:
//   - Plaintext key is generated with crypto randomness and returned EXACTLY
//     ONCE at issuance; only its SHA-256 hash + a short display prefix are
//     stored. The plaintext never touches the DB, logs, or audit.
//   - Verification hashes the incoming bearer token and looks up the hash
//     (no plaintext comparison anywhere).
//   - Keys are revocable (owner/admin only); revoked keys fail closed.
//   - Per-key rate limit feeds the facade's token bucket (v1-pacing).
import { randomBytes, createHash } from "node:crypto";
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";

const KEY_PREFIX = "ax-";
const KEY_BYTES = 32; // 256 bits of entropy

function hashKey(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

/**
 * issueApiKey — owner/admin issues a new gateway key.
 * Returns { id, name, key (PLAINTEXT — shown once, never stored again), prefix }.
 */
export function issueApiKey(db, { name, ownerScope = "owner", rateLimitPerMin = 30, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  if (!["owner", "administrator"].includes(role)) throw v1Error("RBAC_DENIED", "only owner/administrator may issue gateway keys");
  if (!name || typeof name !== "string" || !name.trim()) throw v1Error("VALIDATION_ERROR", "name required");
  if (!Number.isInteger(rateLimitPerMin) || rateLimitPerMin < 1 || rateLimitPerMin > 100_000) throw v1Error("VALIDATION_ERROR", "rateLimitPerMin must be 1..100000");
  const plaintext = `${KEY_PREFIX}${randomBytes(KEY_BYTES).toString("hex")}`;
  const id = newId("key");
  const prefix = plaintext.slice(0, KEY_PREFIX.length + 6); // display prefix only (e.g. "ax-1a2b3c")
  const hash = hashKey(plaintext);
  return tx(db, () => {
    db.prepare(`INSERT INTO ioais_v1_api_keys(id,name,key_prefix,key_hash,owner_scope,rate_limit_per_min,status,created_by,created_at)
      VALUES (?,?,?,?,?,?,'active',?,?)`).run(id, name.trim(), prefix, hash, ownerScope, rateLimitPerMin, actor, now);
    appendAuditV1(db, { actor, role, action: "apikey.issued", targetRef: id, decision: "active", detail: { name: name.trim(), prefix, rateLimitPerMin }, ts: now });
    // plaintext returned ONCE — callers must display it to the owner and forget it
    return { id, name: name.trim(), key: plaintext, prefix, rateLimitPerMin };
  });
}

/** verifyApiKey — hash the bearer token, look up the hash. Returns key metadata or null. */
export function verifyApiKey(db, { token, now = Date.now() } = {}) {
  if (!token || typeof token !== "string") return null;
  const row = db.prepare("SELECT * FROM ioais_v1_api_keys WHERE key_hash=? AND status='active'").get(hashKey(token));
  if (!row) return null;
  return { keyId: row.id, name: row.name, ownerScope: row.owner_scope, rateLimitPerMin: row.rate_limit_per_min };
}

/** revokeApiKey — owner/admin kills a key (fail-closed from then on). */
export function revokeApiKey(db, { keyId, actor = "principal-owner", role = "owner", now = Date.now(), reason = "revoked" } = {}) {
  if (!["owner", "administrator"].includes(role)) throw v1Error("RBAC_DENIED", "only owner/administrator may revoke keys");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_api_keys WHERE id=?").get(keyId);
    if (!row) throw v1Error("NOT_FOUND", "api key not found");
    db.prepare("UPDATE ioais_v1_api_keys SET status='revoked', revoked_at=? WHERE id=?").run(now, keyId);
    appendAuditV1(db, { actor, role, action: "apikey.revoked", targetRef: keyId, decision: "revoked", detail: { reason }, ts: now });
    return db.prepare("SELECT id,name,key_prefix,status,revoked_at FROM ioais_v1_api_keys WHERE id=?").get(keyId);
  });
}

/** listApiKeys — metadata only (prefix + status); NEVER hashes or plaintext. */
export function listApiKeys(db) {
  return db.prepare("SELECT id,name,key_prefix,owner_scope,rate_limit_per_min,status,created_by,created_at,revoked_at FROM ioais_v1_api_keys ORDER BY created_at DESC").all();
}

/** Safe one-line description for logs/UI (no secrets). */
export function describeKey(row) {
  return redactSafe(`${row.name} (${row.key_prefix}…, ${row.status})`, { maxLen: 120 });
}

// --- Key rotation lifecycle tracking (supplement #5, Batch 1, 2026-12-21) --
// Keys carry created_at but no expiry column (by design — expiry is computed
// from age here, not stored per-key). This report flags ACTIVE keys older
// than maxAgeDays as rotation-due so cadence is visible instead of relying
// on memory. Rotation itself = issue new + revoke old (both audited above).
const DAY_MS = 86_400_000;

export function keyRotationReport(db, { now = Date.now(), maxAgeDays = 30 } = {}) {
  if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1) throw v1Error("VALIDATION_ERROR", "maxAgeDays must be a positive integer");
  const rows = listApiKeys(db).map((r) => {
    const ageDays = Math.max(0, Math.floor((now - r.created_at) / DAY_MS));
    return {
      id: r.id, name: r.name, keyPrefix: r.key_prefix, status: r.status,
      createdAt: r.created_at, ageDays,
      rotationDue: r.status === "active" && ageDays > maxAgeDays,
    };
  });
  return {
    generatedAt: now,
    maxAgeDays,
    total: rows.length,
    active: rows.filter((r) => r.status === "active").length,
    rotationDue: rows.filter((r) => r.rotationDue),
    keys: rows,
  };
}
