// v1 self-improvement loop: gaps → experiments → threshold-gated adoption.
// Continuous strengthening machinery. Fail-closed at every stage:
// - a gap requires evidence references to leave "open"
// - an experiment must pass its threshold AND be security-cleared
// - adoption requires explicit owner approval (never self-approved)
// - every transition is audited; the chain is verifiable.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export const GAP_STATUSES = ["open", "investigating", "experimenting", "resolved", "rejected", "superseded"];
export const GAP_TRANSITIONS = {
  open: ["investigating", "rejected"],
  investigating: ["experimenting", "open", "rejected"],
  experimenting: ["resolved", "investigating", "rejected"],
  resolved: ["superseded"],
  rejected: ["open", "superseded"],
  superseded: [],
};

export function registerGap(db, { id = newId("gap"), title, source = "manual", evidenceRefs = [], now = Date.now(), actor = "system" } = {}) {
  if (!title || typeof title !== "string") throw v1Error("VALIDATION_ERROR", "gap title required");
  if (!Array.isArray(evidenceRefs) || !evidenceRefs.length) throw v1Error("VALIDATION_ERROR", "gap requires at least one evidence reference");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_improvement_gaps(id,title,source,evidence_refs_json,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, redactSafe(title, { maxLen: 300 }), source, JSON.stringify(evidenceRefs.map((r) => String(r).slice(0, 200))), "open", now, now);
    appendAuditV1(db, { actor, role: "improvement", action: "improvement.gap.register", targetRef: id, decision: "open", detail: { source, evidence: evidenceRefs.length }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_improvement_gaps WHERE id=?").get(id);
  });
}

export function getGap(db, id) { return db.prepare("SELECT * FROM ioais_v1_improvement_gaps WHERE id=?").get(id) ?? null; }

export function listGaps(db, { status = null, limit = 100 } = {}) {
  if (status) return db.prepare("SELECT * FROM ioais_v1_improvement_gaps WHERE status=? ORDER BY created_at DESC, id DESC LIMIT ?").all(status, limit);
  return db.prepare("SELECT * FROM ioais_v1_improvement_gaps ORDER BY created_at DESC, id DESC LIMIT ?").all(limit);
}

export function transitionGap(db, { id, to, actor = "system", role = "improvement", now = Date.now(), evidenceRefs = null }) {
  if (!GAP_STATUSES.includes(to)) throw v1Error("VALIDATION_ERROR", `unknown gap status ${to}`);
  return tx(db, () => {
    const gap = getGap(db, id);
    if (!gap) throw v1Error("NOT_FOUND", "gap not found");
    const allowed = GAP_TRANSITIONS[gap.status] ?? [];
    if (!allowed.includes(to)) throw v1Error("INVALID_TRANSITION", `cannot move gap ${gap.status} -> ${to}`);
    // Fail-closed: leaving "open" for investigation requires evidence
    // (new refs on this call, or evidence already attached to the gap).
    if (gap.status === "open" && to !== "rejected") {
      const existing = JSON.parse(gap.evidence_refs_json || "[]");
      if (!(evidenceRefs && evidenceRefs.length) && !existing.length) {
        throw v1Error("EVIDENCE_REQUIRED", "gap investigation requires evidence references");
      }
    }
    if (to === "resolved") {
      // A gap may only be resolved by a passing + security-cleared experiment.
      const exps = db.prepare("SELECT * FROM ioais_v1_improvement_experiments WHERE gap_id=? ORDER BY created_at DESC").all(id);
      const qualifying = exps.find((e) => Number(e.passed) === 1 && Number(e.security_cleared) === 1);
      if (!qualifying) throw v1Error("EVIDENCE_REQUIRED", "resolution requires a passing, security-cleared experiment");
    }
    if (evidenceRefs && evidenceRefs.length) {
      const refs = JSON.parse(gap.evidence_refs_json);
      const merged = [...new Set([...refs, ...evidenceRefs.map((r) => String(r).slice(0, 200))])];
      db.prepare("UPDATE ioais_v1_improvement_gaps SET evidence_refs_json=?, updated_at=? WHERE id=?").run(JSON.stringify(merged), now, id);
    }
    db.prepare("UPDATE ioais_v1_improvement_gaps SET status=?, updated_at=? WHERE id=?").run(to, now, id);
    appendAuditV1(db, { actor, role, action: "improvement.gap.transition", targetRef: id, decision: to, detail: { from: gap.status }, ts: now });
    return getGap(db, id);
  });
}

export function recordExperiment(db, { id = newId("exp"), gapId, hypothesis, result = {}, passed, securityCleared = false, now = Date.now(), actor = "system" } = {}) {
  if (!gapId || !getGap(db, gapId)) throw v1Error("NOT_FOUND", "gap not found");
  if (!hypothesis || typeof hypothesis !== "string") throw v1Error("VALIDATION_ERROR", "hypothesis required");
  if (typeof passed !== "boolean") throw v1Error("VALIDATION_ERROR", "passed must be an explicit boolean (no silent defaults)");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_improvement_experiments(id,gap_id,hypothesis,result_json,passed,security_cleared,created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, gapId, redactSafe(hypothesis, { maxLen: 500 }), JSON.stringify(result ?? {}), passed ? 1 : 0, securityCleared ? 1 : 0, now);
    const gap = getGap(db, gapId);
    if (gap.status === "investigating" || gap.status === "open") {
      db.prepare("UPDATE ioais_v1_improvement_gaps SET status='experimenting', updated_at=? WHERE id=?").run(now, gapId);
    }
    appendAuditV1(db, { actor, role: "improvement", action: "improvement.experiment", targetRef: id, decision: passed ? "passed" : "failed", detail: { gapId, securityCleared }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_improvement_experiments WHERE id=?").get(id);
  });
}

export function listExperiments(db, { gapId = null, limit = 100 } = {}) {
  if (gapId) return db.prepare("SELECT * FROM ioais_v1_improvement_experiments WHERE gap_id=? ORDER BY created_at DESC, id DESC LIMIT ?").all(gapId, limit);
  return db.prepare("SELECT * FROM ioais_v1_improvement_experiments ORDER BY created_at DESC, id DESC LIMIT ?").all(limit);
}

// Threshold gate: an improvement claim is only admissible when the measured
// value meets/exceeds the threshold. Pure function, no defaults, fail-closed.
export function meetsThreshold(value, threshold, { direction = "gte" } = {}) {
  if (!Number.isFinite(value) || !Number.isFinite(threshold)) throw v1Error("VALIDATION_ERROR", "value and threshold must be finite numbers");
  if (direction === "gte") return value >= threshold;
  if (direction === "lte") return value <= threshold;
  throw v1Error("VALIDATION_ERROR", `unknown threshold direction ${direction}`);
}

// Adoption: requires a passing + security-cleared experiment AND an explicit
// owner approval by a distinct principal. Self-approval and missing approval
// are rejected fail-closed.
export function proposeAdoption(db, { id = newId("adopt"), gapId, experimentId, ownerApprovedBy, isOwnerPrincipal, now = Date.now(), actor = "system", detail = {} } = {}) {
  if (!gapId || !experimentId) throw v1Error("VALIDATION_ERROR", "gapId and experimentId required");
  if (!ownerApprovedBy) throw v1Error("APPROVAL_REQUIRED", "adoption requires explicit owner approval");
  if (typeof isOwnerPrincipal !== "function") throw v1Error("VALIDATION_ERROR", "owner check required");
  return tx(db, () => {
    const gap = getGap(db, gapId);
    if (!gap) throw v1Error("NOT_FOUND", "gap not found");
    const exp = db.prepare("SELECT * FROM ioais_v1_improvement_experiments WHERE id=?").get(experimentId);
    if (!exp || exp.gap_id !== gapId) throw v1Error("NOT_FOUND", "experiment not found for gap");
    if (Number(exp.passed) !== 1) throw v1Error("EVIDENCE_REQUIRED", "experiment did not pass");
    if (Number(exp.security_cleared) !== 1) throw v1Error("SECURITY_REJECTED", "experiment not security-cleared");
    if (!isOwnerPrincipal(ownerApprovedBy)) throw v1Error("AUTHZ_DENIED", "approver is not an owner principal");
    if (ownerApprovedBy === actor) throw v1Error("SELF_APPROVAL_BLOCKED", "adopter cannot self-approve");
    db.prepare("INSERT INTO ioais_v1_improvement_adoptions(id,gap_id,experiment_id,owner_approved_by,adopted_at,detail_json) VALUES (?,?,?,?,?,?)")
      .run(id, gapId, experimentId, ownerApprovedBy, now, JSON.stringify({ hash: hashJson(detail ?? {}) }));
    appendAuditV1(db, { actor, role: "improvement", action: "improvement.adoption", targetRef: id, decision: "adopted", detail: { gapId, experimentId, ownerApprovedBy }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_improvement_adoptions WHERE id=?").get(id);
  });
}

export function applyAdoption(db, { adoptionId, actor = "principal-owner", now = Date.now() }) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_improvement_adoptions WHERE id=? AND adopted_at IS NOT NULL AND reverted_at IS NULL").get(adoptionId);
    if (!row) throw v1Error("NOT_FOUND", "adoption not found or already reverted");
    transitionGap(db, { id: row.gap_id, to: "resolved", actor, role: "owner", now });
    appendAuditV1(db, { actor, role: "owner", action: "improvement.apply", targetRef: adoptionId, decision: "applied", detail: { gapId: row.gap_id }, ts: now });
    return { applied: true, adoptionId, gapId: row.gap_id };
  });
}

export function revertAdoption(db, { adoptionId, reason = "", actor = "principal-owner", now = Date.now() }) {
  if (!reason) throw v1Error("VALIDATION_ERROR", "revert reason required");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_improvement_adoptions WHERE id=? AND reverted_at IS NULL").get(adoptionId);
    if (!row) throw v1Error("NOT_FOUND", "adoption not found or already reverted");
    db.prepare("UPDATE ioais_v1_improvement_adoptions SET reverted_at=? WHERE id=?").run(now, adoptionId);
    appendAuditV1(db, { actor, role: "owner", action: "improvement.revert", targetRef: adoptionId, decision: "reverted", detail: { gapId: row.gap_id, reason: redactSafe(reason, { maxLen: 200 }) }, ts: now });
    return { reverted: true, adoptionId };
  });
}

export function listAdoptions(db, { gapId = null, limit = 100 } = {}) {
  if (gapId) return db.prepare("SELECT * FROM ioais_v1_improvement_adoptions WHERE gap_id=? ORDER BY adopted_at DESC, id DESC LIMIT ?").all(gapId, limit);
  return db.prepare("SELECT * FROM ioais_v1_improvement_adoptions ORDER BY adopted_at DESC, id DESC LIMIT ?").all(limit);
}

// Verify the improvement chain: every adoption references a passing,
// security-cleared experiment with owner approval; every gap status is valid.
export function verifyImprovementChain(db) {
  const problems = [];
  const gaps = db.prepare("SELECT * FROM ioais_v1_improvement_gaps").all();
  for (const g of gaps) if (!GAP_STATUSES.includes(g.status)) problems.push({ kind: "invalid_gap_status", id: g.id, status: g.status });
  const exps = db.prepare("SELECT * FROM ioais_v1_improvement_experiments").all();
  for (const e of exps) if (!gaps.some((g) => g.id === e.gap_id)) problems.push({ kind: "orphan_experiment", id: e.id });
  const adopts = db.prepare("SELECT * FROM ioais_v1_improvement_adoptions").all();
  for (const a of adopts) {
    const exp = exps.find((e) => e.id === a.experiment_id);
    if (!exp) { problems.push({ kind: "orphan_adoption", id: a.id }); continue; }
    if (Number(exp.passed) !== 1) problems.push({ kind: "adoption_without_pass", id: a.id });
    if (Number(exp.security_cleared) !== 1) problems.push({ kind: "adoption_without_security_clearance", id: a.id });
    if (!a.owner_approved_by) problems.push({ kind: "adoption_without_owner", id: a.id });
  }
  return { ok: problems.length === 0, problems, gaps: gaps.length, experiments: exps.length, adoptions: adopts.length };
}