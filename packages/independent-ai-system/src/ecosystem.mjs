// Module 23 — Open-Source & Free Ecosystem Intelligence (registry + lifecycle governance).
import { randomUUID } from "node:crypto";
import { AdapterError } from "./adapter.mjs";

export const TECH_STATUSES = ["DISCOVERED","UNDER_REVIEW","REJECTED","DEFERRED","APPROVED","SANDBOX_TESTED","INTEGRATED","VERIFIED","DEPRECATED","REMOVED"];
const EDGES = new Set([
  "DISCOVERED->UNDER_REVIEW","DISCOVERED->REJECTED","DISCOVERED->DEFERRED",
  "UNDER_REVIEW->APPROVED","UNDER_REVIEW->REJECTED","UNDER_REVIEW->DEFERRED",
  "APPROVED->SANDBOX_TESTED","DEFERRED->UNDER_REVIEW",
  "SANDBOX_TESTED->INTEGRATED","INTEGRATED->VERIFIED","VERIFIED->DEPRECATED",
  "DEPRECATED->REMOVED","INTEGRATED->DEPRECATED",
]);

export function registerTechnology(db, t, now = Date.now()) {
  const id = t.id ?? `tech-${randomUUID()}`;
  db.prepare(`INSERT INTO ioais_technology_registry(id,name,source_uri,license,status,category,security_status,free_tier_verified,version,owner,evidence_ref,rollback_plan,created_at,updated_at)
    VALUES (?,?,?,?,?, ?,?,?,?,?,?,?,?,?)`)
    .run(id, t.name, t.sourceUri, t.license ?? "unknown", "DISCOVERED", t.category ?? null, t.securityStatus ?? "unreviewed",
      t.freeTierVerified ? 1 : 0, t.version ?? null, t.owner ?? null, t.evidenceRef ?? null, t.rollbackPlan ?? null, now, now);
  return getTechnology(db, id);
}
export function getTechnology(db, id) { return db.prepare("SELECT * FROM ioais_technology_registry WHERE id=?").get(id) ?? null; }

// License gate: copyleft (GPL/AGPL) may not be APPROVED without recorded license review.
export function transitionTechnology(db, id, to, { licenseReviewed = false, now = Date.now() } = {}) {
  const t = getTechnology(db, id); if (!t) throw new AdapterError("PLAN_INVALID", "technology not found");
  if (!EDGES.has(`${t.status}->${to}`)) throw new AdapterError("INVALID_TRANSITION", `technology ${t.status} -> ${to} not allowed`);
  if (to === "APPROVED" && /\b(GPL|AGPL|LGPL)\b/i.test(t.license) && !licenseReviewed)
    throw new AdapterError("APPROVAL_REQUIRED", "copyleft license requires license review before approval");
  if (to === "INTEGRATED" && t.security_status === "unreviewed")
    throw new AdapterError("VERIFICATION_REQUIRED", "security review required before integration");
  db.prepare("UPDATE ioais_technology_registry SET status=?, updated_at=? WHERE id=?").run(to, now, id);
  return getTechnology(db, id);
}
export function setSecurityStatus(db, id, status, now = Date.now()) {
  db.prepare("UPDATE ioais_technology_registry SET security_status=?, updated_at=? WHERE id=?").run(status, now, id);
  return getTechnology(db, id);
}
export function listTechnologies(db, status) {
  return status
    ? db.prepare("SELECT * FROM ioais_technology_registry WHERE status=? ORDER BY name").all(status)
    : db.prepare("SELECT * FROM ioais_technology_registry ORDER BY name").all();
}
