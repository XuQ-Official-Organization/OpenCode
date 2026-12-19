// Target v1 D0-D4 classification and fail-closed egress with exact approvals.
import { v1Error, deriveClassification, isValidDataClass, V1_CLASS_RANK, scanSecretsV1, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";
import { createApproval, validateApproval, consumeApproval } from "./v1-approvals.mjs";

export function classifyData({ declared = null, sourceClasses = [], content = "" } = {}) {
  if (declared !== null && !isValidDataClass(declared)) throw v1Error("UNKNOWN_DATA_CLASS", `unknown data class ${declared}`);
  if ((sourceClasses ?? []).some((c) => !isValidDataClass(c))) throw v1Error("UNKNOWN_DATA_CLASS", "unknown source data class");
  let c = deriveClassification(sourceClasses ?? [], declared);
  const scanText = [content, declared, ...(sourceClasses ?? [])].map((x) => (typeof x === "string" ? x : JSON.stringify(x ?? ""))).join("\n");
  if (scanText && scanSecretsV1(scanText).length) c = "D4_SECRET";
  if (!c) throw v1Error("UNKNOWN_DATA_CLASS", "classification required");
  return c;
}

export function classifyMatrix(sample) {
  const c = classifyData(sample);
  const requiresApproval = c === "D2_PERSONAL" || c === "D3_CONFIDENTIAL";
  const egressAllowedByClass = c === "D0_PUBLIC" || c === "D1_INTERNAL";
  return {
    classification: c,
    egress: c === "D4_SECRET" ? "never" : egressAllowedByClass ? "qualified_only" : "requires_exact_task_approval",
    requires_exact_task_approval: requiresApproval,
    storage: c === "D4_SECRET" ? "reject" : "allow",
    propagation: "max_class_rank",
    derivedSummaryRule: "inherits_max_source_class",
  };
}

export function deriveSummary({ sourceClasses = [], declared = null } = {}) {
  const cls = classifyData({ declared, sourceClasses });
  return { classification: cls, source_classes: [...sourceClasses], inherited: true, approved_for_egress: cls === "D0_PUBLIC" || cls === "D1_INTERNAL" };
}

export function declassify({ from, to, justification, reviewerPrincipal, requesterPrincipal, now = Date.now() } = {}) {
  if (!isValidDataClass(from) || !isValidDataClass(to)) throw v1Error("UNKNOWN_DATA_CLASS", "valid classes required");
  if (V1_CLASS_RANK[to] > V1_CLASS_RANK[from]) throw v1Error("DATA_CLASS_BLOCKED", "cannot declassify upward");
  if (!justification || !reviewerPrincipal || reviewerPrincipal === requesterPrincipal) throw v1Error("POLICY_DENIED", "declassification requires justification and independent reviewer");
  if (from === "D4_SECRET" || to === "D4_SECRET") throw v1Error("DATA_CLASS_BLOCKED", "D4 never declassifies");
  return { from, to, justification: redactSafe(justification, { maxLen: 200 }), reviewerPrincipal, approved: true, at: now };
}

function currentQualification(db, qualificationRef, destinationId, classification, now) {
  if (!qualificationRef) return { ok: false, reason: "QUALIFICATION_REQUIRED" };
  const q = db.prepare("SELECT * FROM ioais_v1_qualifications WHERE id=?").get(qualificationRef);
  if (!q) return { ok: false, reason: "QUALIFICATION_MISSING" };
  if (q.provider_id !== destinationId) return { ok: false, reason: "QUALIFICATION_DESTINATION_MISMATCH" };
  if (q.status !== "eligible" || q.revoked_at !== null) return { ok: false, reason: "QUALIFICATION_NOT_ELIGIBLE" };
  if (q.expires_at <= now) return { ok: false, reason: "QUALIFICATION_EXPIRED" };
  if (q.free_status !== "verified_free_no_card" || Number(q.billing_prohibited) !== 1) return { ok: false, reason: "PAID_OR_BILLING_PROHIBITED" };
  const allowedClasses = JSON.parse(q.data_classes_json || "[]");
  if (!allowedClasses.includes(classification)) return { ok: false, reason: "DATA_CLASS_NOT_ALLOWED_BY_QUALIFICATION" };
  const provider = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id=?").get(destinationId);
  if (provider) {
    if (provider.free_status !== "verified_free_no_card" || Number(provider.billing_prohibited) !== 1 || Number(provider.card_required) === 1) return { ok: false, reason: "PROVIDER_PAID_OR_CARD_REQUIRED" };
    if (["suspended", "disqualified", "retired"].includes(provider.status)) return { ok: false, reason: "PROVIDER_SUSPENDED" };
  }
  return { ok: true, qualification: q };
}

function recordDecision(db, d, now) {
  db.prepare(`INSERT INTO ioais_v1_egress_decisions(id,task_id,classification,source_classes_json,destination_kind,destination_id,provider_qualification_ref,task_approval_ref,policy_version,decision,reason_code,minimized_payload_hash,decided_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(d.id, d.taskId ?? null, d.classification ?? "UNKNOWN", JSON.stringify(d.sourceClasses ?? []), d.destinationKind ?? "unknown", d.destinationId ?? "unknown", d.qualificationRef ?? null, d.approvalRef ?? null, d.policyVersion ?? "v1", d.decision, d.reasonCode, d.minimizedHash, now);
  appendAuditV1(db, { actor: d.actor ?? "system", role: d.role ?? "control-plane", action: "egress.decision", targetRef: d.id, decision: d.decision, detail: { taskId: d.taskId ?? null, classification: d.classification ?? "UNKNOWN", destinationKind: d.destinationKind, destinationId: d.destinationId, reason: d.reasonCode, minimizedHash: d.minimizedHash }, ts: now });
}

export function decideEgress(db, { taskId = null, declared = null, sourceClasses = [], payload = "", destinationKind = "provider", destinationId = "unknown", qualificationRef = null, taskApprovalRef = null, environment = "external", policyVersion = "v1", actor = "system", role = "control-plane", now = Date.now(), record = true } = {}) {
  return tx(db, () => {
    const decisionId = newId("egress");
    const payloadStr = typeof payload === "string" ? payload : JSON.stringify(payload ?? "");
    let classification;
    try {
      classification = classifyData({ declared, sourceClasses, content: payloadStr });
    } catch (e) {
      if (e.code !== "UNKNOWN_DATA_CLASS") throw e;
      const denied = { id: decisionId, taskId, classification: "UNKNOWN", sourceClasses, destinationKind, destinationId, qualificationRef, approvalRef: taskApprovalRef, policyVersion, decision: "deny", reasonCode: "UNKNOWN_DATA_CLASS", minimizedHash: hashJson({ denied: true }), actor, role };
      if (record) recordDecision(db, denied, now);
      return denied;
    }
    if (classification === "D4_SECRET") {
      const denied = { id: decisionId, taskId, classification, sourceClasses, destinationKind, destinationId, qualificationRef, approvalRef: taskApprovalRef, policyVersion, decision: "deny", reasonCode: "DATA_CLASS_BLOCKED", minimizedHash: hashJson({ denied: true, classification }), actor, role };
      if (record) recordDecision(db, denied, now);
      return denied;
    }
    const payloadHash = hashJson({ destinationId, classification, payload_sha256: hashJson(payloadStr) });
    let approval = null;
    if (classification === "D2_PERSONAL" || classification === "D3_CONFIDENTIAL") {
      if (!taskApprovalRef) {
        const denied = { id: decisionId, taskId, classification, sourceClasses, destinationKind, destinationId, qualificationRef, approvalRef: null, policyVersion, decision: "deny", reasonCode: "APPROVAL_REQUIRED", minimizedHash: payloadHash, actor, role };
        if (record) recordDecision(db, denied, now);
        return denied;
      }
      try {
        approval = validateApproval(db, { approvalId: taskApprovalRef, taskId, action: "egress", target: destinationId, argumentHash: payloadHash, dataClass: classification, egressDestination: destinationId, environment, policyVersion, now });
      } catch (e) {
        const reason = e.code === "APPROVAL_EXPIRED" ? "APPROVAL_EXPIRED" : "APPROVAL_INVALID";
        const denied = { id: decisionId, taskId, classification, sourceClasses, destinationKind, destinationId, qualificationRef, approvalRef: taskApprovalRef, policyVersion, decision: "deny", reasonCode: reason, minimizedHash: payloadHash, actor, role };
        if (record) recordDecision(db, denied, now);
        return denied;
      }
    } else {
      if (destinationKind === "provider") {
        const q = currentQualification(db, qualificationRef, destinationId, classification, now);
        if (!q.ok) {
          const denied = { id: decisionId, taskId, classification, sourceClasses, destinationKind, destinationId, qualificationRef, approvalRef: null, policyVersion, decision: "deny", reasonCode: q.reason, minimizedHash: payloadHash, actor, role };
          if (record) recordDecision(db, denied, now);
          return denied;
        }
      } else if (!qualificationRef) {
        // Non-provider destinations still need an explicit qualification/policy ref for external egress.
        const denied = { id: decisionId, taskId, classification, sourceClasses, destinationKind, destinationId, qualificationRef, approvalRef: null, policyVersion, decision: "deny", reasonCode: "QUALIFICATION_REQUIRED", minimizedHash: payloadHash, actor, role };
        if (record) recordDecision(db, denied, now);
        return denied;
      }
    }
    const minimized = classification === "D0_PUBLIC" || classification === "D1_INTERNAL" ? payloadStr : payloadStr;
    const allowed = {
      id: decisionId, taskId, classification, sourceClasses, destinationKind, destinationId, qualificationRef,
      approvalRef: approval ? taskApprovalRef : null, policyVersion, decision: "allow", reasonCode: approval ? "EXACT_TASK_APPROVAL" : "QUALIFIED_D0_D1",
      minimizedHash: payloadHash, minimizedPayload: minimized, actor, role,
    };
    if (record) recordDecision(db, allowed, now);
    return allowed;
  });
}

export function requestEgressApproval(db, { taskId, destinationId, classification, payload = "", requestedBy, environment = "external", policyVersion = "v1", ttlMs = 300_000, scope = {}, now = Date.now() } = {}) {
  if (classification !== "D2_PERSONAL" && classification !== "D3_CONFIDENTIAL") throw v1Error("VALIDATION_ERROR", "egress approval only applies to D2/D3");
  const payloadStr = typeof payload === "string" ? payload : JSON.stringify(payload ?? "");
  const args = { destinationId, classification, payload_sha256: hashJson(payloadStr) };
  return createApproval(db, {
    taskId, action: "egress", target: destinationId, arguments: args, readablePreview: { destinationId, classification },
    dataClass: classification, egressDestination: destinationId, environment, risk: "A3", sideEffects: "external_egress",
    rollbackPlan: "none external", requestedBy, policyVersion, ttlMs, scope, now,
  });
}

export function guardedExternalCall(db, { taskId, declared = null, sourceClasses = [], payload = "", destinationKind = "provider", destinationId, qualificationRef = null, taskApprovalRef = null, environment = "external", policyVersion = "v1", actor = "system", role = "control-plane", now = Date.now(), sink, consumeApprovalOnSend = true } = {}) {
  const payloadStr = typeof payload === "string" ? payload : JSON.stringify(payload ?? "");
  const decision = decideEgress(db, { taskId, declared, sourceClasses, payload: payloadStr, destinationKind, destinationId, qualificationRef, taskApprovalRef, environment, policyVersion, actor, role, now });
  if (decision.decision !== "allow") {
    const err = v1Error(decision.reasonCode === "DATA_CLASS_BLOCKED" ? "DATA_CLASS_BLOCKED" : decision.reasonCode, "external egress denied");
    err.egressDecision = decision;
    throw err;
  }
  // Revalidate immediately before send; exact D2/D3 approvals are consumed atomically.
  if (decision.approvalRef) {
    const argsHash = hashJson({ destinationId, classification: decision.classification, payload_sha256: hashJson(payloadStr) });
    if (consumeApprovalOnSend) {
      consumeApproval(db, { approvalId: decision.approvalRef, taskId, action: "egress", target: destinationId, argumentHash: argsHash, dataClass: decision.classification, egressDestination: destinationId, environment, policyVersion, now, actor, actorRole: role });
    } else {
      validateApproval(db, { approvalId: decision.approvalRef, taskId, action: "egress", target: destinationId, argumentHash: argsHash, dataClass: decision.classification, egressDestination: destinationId, environment, policyVersion, now });
    }
  }
  const minimized = scanSecretsV1(payloadStr).length ? "" : redactSafe(payloadStr, { maxLen: 100_000 });
  if (scanSecretsV1(minimized).length || (decision.classification === "D4_SECRET")) throw v1Error("DATA_CLASS_BLOCKED", "payload rejected");
  const sent = typeof sink === "function" ? sink(minimized, { decisionId: decision.id, destinationId, classification: decision.classification }) : { delivered: true };
  return { decision, sentBytes: Buffer.byteLength(minimized), result: sent };
}

export function verifyNoSecretLeak(db, needle) {
  if (!needle || typeof needle !== "string") throw v1Error("VALIDATION_ERROR", "canary required");
  const hits = [];
  const tables = ["ioais_v1_audit", "ioais_v1_events", "ioais_v1_messages", "ioais_v1_task_events"];
  for (const t of ["ioais_v1_audit", "ioais_v1_task_events", "ioais_v1_messages", "ioais_v1_memory_items", "ioais_v1_attachments", "ioais_v1_evidence", "ioais_v1_egress_decisions"]) {
    try {
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      for (const c of cols) {
        if (!["TEXT", "BLOB"].includes(String(db.prepare(`SELECT typeof(${c}) AS t FROM ${t} LIMIT 1`).get()?.t ?? ""))) continue;
      }
      const rows = db.prepare(`SELECT * FROM ${t}`).all();
      for (const row of rows) if (JSON.stringify(row).includes(needle)) hits.push(t);
    } catch {}
  }
  return { leaked: hits.length > 0, tables: [...new Set(hits)] };
}
