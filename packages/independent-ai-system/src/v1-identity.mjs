// v1-identity.mjs — UTAK Option 1: a governed, VERSIONED identity/persona
// registry. This is where "AétherX" lives as a first-class, auditable object:
// an AI identity (name + persona + system-prompt template + boundaries) that
// can be attached to ANY connected brain (provider-agnostic), versioned with
// immutable history, and rendered deterministically ($0 — no model call).
//
// Honesty rules baked in:
//   - Persona + prompt template are secret-scanned at write AND render time
//     (an identity must never smuggle credentials into a system prompt).
//   - Versions are append-only; editing = a new version (instant rollback =
//     activate a prior version, never mutate history).
//   - renderSystemPrompt fails closed on unresolved placeholders (never sends a
//     half-templated prompt to a model).
import { v1Error, redactSafe, scanSecretsV1 } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";

const DATA_CLASSES = new Set(["D0_PUBLIC", "D1_INTERNAL", "D2_PERSONAL", "D3_CONFIDENTIAL", "D4_SECRET"]);
const IDENTITY_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PLACEHOLDER_RE = /\{\{(\w+)\}\}/g;

function assertNoSecretsInIdentity({ name, persona, systemPromptTemplate }) {
  const blob = JSON.stringify({ name, persona, systemPromptTemplate });
  const hits = scanSecretsV1(blob);
  if (hits.length) throw v1Error("SECRET_REJECTED", `identity content carries secret-shaped material (${hits.length} hit(s)); refused`);
}

/**
 * defineIdentity — create a new version of an identity (append-only).
 * persona: free-form JSON object (tone/traits/boundaries/...), secret-scanned.
 */
export function defineIdentity(db, {
  identityKey, name, persona = {}, systemPromptTemplate,
  dataClass = "D1_INTERNAL", allowedCapabilities = ["text"],
  actor = "principal-owner", role = "owner", now = Date.now(),
} = {}) {
  if (!identityKey || !IDENTITY_KEY_RE.test(identityKey)) throw v1Error("VALIDATION_ERROR", "identityKey must match [a-z0-9_-] (<=64)");
  if (!name || typeof name !== "string" || !name.trim()) throw v1Error("VALIDATION_ERROR", "name required");
  if (!persona || typeof persona !== "object" || Array.isArray(persona)) throw v1Error("VALIDATION_ERROR", "persona must be an object");
  if (!systemPromptTemplate || typeof systemPromptTemplate !== "string" || !systemPromptTemplate.trim()) throw v1Error("VALIDATION_ERROR", "systemPromptTemplate required");
  if (!DATA_CLASSES.has(dataClass)) throw v1Error("VALIDATION_ERROR", `unknown dataClass ${dataClass}`);
  if (dataClass === "D4_SECRET") throw v1Error("DATA_CLASS_BLOCKED", "D4_SECRET identities are not allowed");
  if (!Array.isArray(allowedCapabilities) || !allowedCapabilities.length) throw v1Error("VALIDATION_ERROR", "allowedCapabilities must be a non-empty array");
  assertNoSecretsInIdentity({ name, persona, systemPromptTemplate });

  return tx(db, () => {
    const prev = db.prepare("SELECT MAX(version) v FROM ioais_v1_identities WHERE identity_key=?").get(identityKey);
    const version = (prev?.v ?? 0) + 1;
    const id = newId("ident");
    db.prepare(`INSERT INTO ioais_v1_identities(id,identity_key,version,name,persona_json,system_prompt_template,data_class,allowed_capabilities_json,status,created_by,created_at)
      VALUES (?,?,?,?,?,?,?,?, 'active', ?,?)`)
      .run(id, identityKey, version, name.trim(), JSON.stringify(persona), systemPromptTemplate, dataClass, JSON.stringify(allowedCapabilities.map(String)), actor, now);
    appendAuditV1(db, { actor, role, action: "identity.define", targetRef: id, decision: "active", detail: { identityKey, version, dataClass }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_identities WHERE id=?").get(id);
  });
}

/** getActiveIdentity — highest-version row still marked active. */
export function getActiveIdentity(db, { identityKey } = {}) {
  if (!identityKey) throw v1Error("VALIDATION_ERROR", "identityKey required");
  const row = db.prepare("SELECT * FROM ioais_v1_identities WHERE identity_key=? AND status='active' ORDER BY version DESC LIMIT 1").get(identityKey);
  if (!row) throw v1Error("NOT_FOUND", `no active identity for ${identityKey}`);
  return row;
}

/** listIdentityVersions — full immutable history (newest first). */
export function listIdentityVersions(db, { identityKey } = {}) {
  if (!identityKey) throw v1Error("VALIDATION_ERROR", "identityKey required");
  return db.prepare("SELECT id,identity_key,version,name,status,data_class,created_by,created_at FROM ioais_v1_identities WHERE identity_key=? ORDER BY version DESC").all(identityKey);
}

/** retireIdentity — governance: deactivate a version (history stays intact). */
export function retireIdentity(db, { identityKey, version, actor = "principal-owner", role = "owner", now = Date.now(), reason = "retired" } = {}) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_identities WHERE identity_key=? AND version=?").get(identityKey, version);
    if (!row) throw v1Error("NOT_FOUND", `identity ${identityKey} v${version} not found`);
    db.prepare("UPDATE ioais_v1_identities SET status='retired' WHERE id=?").run(row.id);
    appendAuditV1(db, { actor, role, action: "identity.retire", targetRef: row.id, decision: "retired", detail: { identityKey, version, reason }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_identities WHERE id=?").get(row.id);
  });
}

/**
 * renderSystemPrompt — deterministically render the active identity's prompt.
 * Placeholders {{key}} resolve from { ...persona, ...context, name }. Fails
 * closed on any unresolved placeholder (never emit a half-templated prompt).
 * Re-scans the rendered output for secrets (defense in depth).
 */
export function renderSystemPrompt(db, { identityKey, context = {}, now = Date.now() } = {}) {
  const row = getActiveIdentity(db, { identityKey });
  let persona;
  try { persona = JSON.parse(row.persona_json); } catch { persona = {}; }
  const vars = { ...persona, ...(context && typeof context === "object" ? context : {}), name: row.name };
  const unresolved = [];
  const prompt = row.system_prompt_template.replace(PLACEHOLDER_RE, (m, k) => {
    if (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null) return String(vars[k]);
    unresolved.push(k);
    return m;
  });
  if (unresolved.length) throw v1Error("VALIDATION_ERROR", `unresolved prompt placeholder(s): ${[...new Set(unresolved)].slice(0, 5).join(", ")}`);
  const hits = scanSecretsV1(prompt);
  if (hits.length) throw v1Error("SECRET_REJECTED", "rendered identity prompt carries secret-shaped content; refused");
  return { prompt, identityKey, version: row.version, dataClass: row.data_class, renderedAt: now };
}
