// v1 A2A negotiation contracts (§30) + dry-run preview contracts (§28):
// structured delegation, critique, bidding, and conflict-escalation messages
// between principals/agents, all audit-chained. Bids must carry cost_usd = 0
// ($0 policy enforced at contract level). Action previews are contract-only:
// a preview NEVER executes; A2/A3-risk actions require explicit confirmation.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";
import { enqueueOwnerAction } from "./v1-owner-queue.mjs";

export const CONTRACT_KINDS = ["delegation", "critique", "bid", "conflict"];
export const CRITIQUE_VERDICTS = ["approve", "reject", "revise"];
export const RISK_TIERS = ["A1", "A2", "A3", "A4"];

function assertPrincipal(db, principalId, what) {
  if (!principalId) throw v1Error("VALIDATION_ERROR", `${what} principal required`);
  const p = db.prepare("SELECT id, status FROM ioais_v1_principals WHERE id=?").get(principalId);
  if (!p) throw v1Error("NOT_FOUND", `${what} principal not found`);
  if (p.status !== "active") throw v1Error("AUTHZ_DENIED", `${what} principal inactive`);
}

export function createDelegation(db, { id = newId("a2a"), fromPrincipal, toPrincipal, taskId, capability, budgetLimits = {}, expiresAt = null, now = Date.now(), actor = "system" } = {}) {
  assertPrincipal(db, fromPrincipal, "delegator");
  assertPrincipal(db, toPrincipal, "delegate");
  if (fromPrincipal === toPrincipal) throw v1Error("VALIDATION_ERROR", "self-delegation refused");
  if (!taskId) throw v1Error("VALIDATION_ERROR", "taskId required");
  const task = db.prepare("SELECT id FROM ioais_v1_tasks WHERE id=?").get(taskId);
  if (!task) throw v1Error("NOT_FOUND", "task not found");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_a2a_contracts(id,kind,from_principal,to_principal,task_id,payload_json,state,created_at,expires_at) VALUES (?,?,?,?,?,?,'active',?,?)")
      .run(id, "delegation", fromPrincipal, toPrincipal, taskId, JSON.stringify({ capability: capability ?? null, budget_limits: budgetLimits }), now, expiresAt);
    appendAuditV1(db, { actor, role: "a2a", action: "a2a.delegation", targetRef: id, decision: "active", detail: { from: fromPrincipal, to: toPrincipal, taskId }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_a2a_contracts WHERE id=?").get(id);
  });
}

export function createCritique(db, { id = newId("a2a"), fromPrincipal, toPrincipal, targetRef, verdict, issues = [], now = Date.now(), actor = "system" } = {}) {
  assertPrincipal(db, fromPrincipal, "critic");
  if (!CRITIQUE_VERDICTS.includes(verdict)) throw v1Error("VALIDATION_ERROR", "verdict must be approve|reject|revise");
  if (!targetRef) throw v1Error("VALIDATION_ERROR", "targetRef required");
  if (!Array.isArray(issues)) throw v1Error("VALIDATION_ERROR", "issues must be an array");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_a2a_contracts(id,kind,from_principal,to_principal,task_id,payload_json,state,created_at,expires_at) VALUES (?,?,?,?,?,?,'active',?,NULL)")
      .run(id, "critique", fromPrincipal, toPrincipal ?? null, null, JSON.stringify({ target_ref: redactSafe(String(targetRef), { maxLen: 200 }), verdict, issues: issues.map((i) => redactSafe(String(i), { maxLen: 300 })) }), now);
    appendAuditV1(db, { actor, role: "a2a", action: "a2a.critique", targetRef: id, decision: verdict, detail: { from: fromPrincipal, issues: issues.length }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_a2a_contracts WHERE id=?").get(id);
  });
}

// Bids on a task. $0 policy: bid cost_usd must be 0 (no paid work).
export function createBid(db, { id = newId("a2a"), principalId, taskId, bid = {}, now = Date.now(), actor = "system" } = {}) {
  assertPrincipal(db, principalId, "bidder");
  if (!taskId) throw v1Error("VALIDATION_ERROR", "taskId required");
  const costUsd = bid.costUsd ?? bid.cost_usd ?? 0;
  if (Number(costUsd) !== 0) throw v1Error("BILLING_PROHIBITED", `bid cost_usd must be 0 under $0 policy (got ${costUsd})`);
  if (bid.qualityEstimate !== undefined && (!Number.isFinite(bid.qualityEstimate) || bid.qualityEstimate < 0 || bid.qualityEstimate > 1)) throw v1Error("VALIDATION_ERROR", "qualityEstimate must be 0..1");
  if (bid.latencyEstimateMs !== undefined && (!Number.isFinite(bid.latencyEstimateMs) || bid.latencyEstimateMs < 0)) throw v1Error("VALIDATION_ERROR", "latencyEstimateMs must be >= 0");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_a2a_contracts(id,kind,from_principal,to_principal,task_id,payload_json,state,created_at,expires_at) VALUES (?,?,?,?,?,?,'active',?,NULL)")
      .run(id, "bid", principalId, null, taskId, JSON.stringify({ quality_estimate: bid.qualityEstimate ?? null, latency_estimate_ms: bid.latencyEstimateMs ?? null, cost_usd: 0 }), now);
    appendAuditV1(db, { actor, role: "a2a", action: "a2a.bid", targetRef: id, decision: "active", detail: { principal: principalId, taskId }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_a2a_contracts WHERE id=?").get(id);
  });
}

export function selectBid(db, { contractId, winnerPrincipal, now = Date.now(), actor = "principal-owner" }) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_a2a_contracts WHERE id=? AND kind='bid'").get(contractId);
    if (!row) throw v1Error("NOT_FOUND", "bid contract not found");
    if (row.state !== "active") throw v1Error("CONFLICT", `bid already ${row.state}`);
    // Mark all bids on the task: winner accepted, others rejected.
    const bids = JSON.parse(row.payload_json);
    if (bids.winner === undefined) {
      db.prepare("UPDATE ioais_v1_a2a_contracts SET state='accepted', payload_json=? WHERE id=?")
        .run(JSON.stringify({ ...bids, winner: winnerPrincipal ?? row.from_principal, selected_at: now }), contractId);
      db.prepare("UPDATE ioais_v1_a2a_contracts SET state='rejected' WHERE kind='bid' AND task_id=? AND id<>? AND state='active'")
        .run(row.task_id, contractId);
    }
    appendAuditV1(db, { actor, role: "owner", action: "a2a.bid.select", targetRef: contractId, decision: "accepted", detail: { taskId: row.task_id, winner: winnerPrincipal ?? row.from_principal }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_a2a_contracts WHERE id=?").get(contractId);
  });
}

// Conflict between concurrent delegated work → honest escalation to the owner.
export function resolveConflict(db, { id = newId("a2a"), taskIds = [], reason, now = Date.now(), actor = "system" } = {}) {
  if (!Array.isArray(taskIds) || taskIds.length < 2) throw v1Error("VALIDATION_ERROR", "at least two conflicting task ids required");
  if (!reason) throw v1Error("VALIDATION_ERROR", "conflict reason required");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_a2a_contracts(id,kind,from_principal,to_principal,task_id,payload_json,state,created_at,expires_at) VALUES (?,?,?,?,?,?,'conflicted',?,NULL)")
      .run(id, "conflict", null, null, taskIds[0], JSON.stringify({ task_ids: taskIds.map((t) => String(t).slice(0, 80)), reason: redactSafe(String(reason), { maxLen: 300 }) }), now);
    const item = enqueueOwnerAction(db, {
      kind: "approval_decision",
      title: `[a2a] conflict escalation: ${taskIds.length} tasks — ${redactSafe(String(reason), { maxLen: 120 })}`,
      detail: { contract_id: id, task_ids: taskIds },
      evidenceRefs: [`A2A:${id}`], urgency: "high", now, actor, role: "a2a",
    });
    appendAuditV1(db, { actor, role: "a2a", action: "a2a.conflict", targetRef: id, decision: "escalated", detail: { taskIds: taskIds.length, owner_item: item.id }, ts: now });
    return { contract_id: id, escalated: true, owner_item_id: item.id };
  });
}

export function acceptContract(db, { contractId, principal, now = Date.now(), actor = "system" }) {
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_a2a_contracts WHERE id=?").get(contractId);
    if (!row) throw v1Error("NOT_FOUND", "contract not found");
    if (row.state !== "active") throw v1Error("CONFLICT", `contract already ${row.state}`);
    if (principal && row.to_principal && principal !== row.to_principal) throw v1Error("AUTHZ_DENIED", "only the intended recipient may accept");
    db.prepare("UPDATE ioais_v1_a2a_contracts SET state='accepted' WHERE id=?").run(contractId);
    appendAuditV1(db, { actor, role: "a2a", action: "a2a.accept", targetRef: contractId, decision: "accepted", detail: { kind: row.kind }, ts: now });
    return { accepted: true, id: contractId };
  });
}

export function listContracts(db, { kind = null, state = null, taskId = null, limit = 200 } = {}) {
  const where = []; const params = [];
  if (kind) { where.push("kind=?"); params.push(kind); }
  if (state) { where.push("state=?"); params.push(state); }
  if (taskId) { where.push("task_id=?"); params.push(taskId); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return db.prepare(`SELECT * FROM ioais_v1_a2a_contracts ${w} ORDER BY created_at DESC, id DESC LIMIT ?`).all(...params, limit);
}

// ---- §28 dry-run preview contracts ----
// A preview describes exactly what an action WOULD do and never executes.
// A2/A3/A4-risk actions require a confirmation token produced by an explicit
// confirm action before any executor may run (contract-level gate).
export function previewAction({ action, params = {}, riskTier = "A1", now = Date.now() } = {}) {
  if (!action || typeof action !== "string") throw v1Error("VALIDATION_ERROR", "action required");
  if (!RISK_TIERS.includes(riskTier)) throw v1Error("VALIDATION_ERROR", "unknown risk tier");
  const requiresConfirmation = ["A2", "A3", "A4"].includes(riskTier);
  const effects = {
    action: redactSafe(action, { maxLen: 120 }),
    target_params: hashJson(params ?? {}),
    side_effects: riskTier === "A1" ? "none_internal" : riskTier === "A2" ? "reversible_internal" : riskTier === "A3" ? "external_gated" : "never_external",
    reversible: riskTier !== "A4",
  };
  return {
    preview_id: newId("prev"), risk_tier: riskTier, effects, executed: false,
    requires_confirmation: requiresConfirmation,
    confirmation_token: requiresConfirmation ? null : `preconf_${hashJson({ action, params, now }).slice(0, 16)}`,
    created_at: now,
  };
}

export function confirmPreview(db, { preview, confirmationActor, now = Date.now(), actor = "system" }) {
  if (!preview || preview.executed !== false) throw v1Error("VALIDATION_ERROR", "a fresh preview is required");
  if (preview.requires_confirmation && !confirmationActor) throw v1Error("APPROVAL_REQUIRED", "A2+ risk actions require an explicit confirmation actor");
  const token = `conf_${hashJson({ preview_id: preview.preview_id, actor: confirmationActor ?? "a1-auto", now }).slice(0, 24)}`;
  appendAuditV1(db, { actor, role: "preview", action: "preview.confirm", targetRef: preview.preview_id, decision: "confirmed", detail: { risk_tier: preview.risk_tier, actor: confirmationActor ?? "a1-auto" }, ts: now });
  return { confirmed: true, confirmation_token: token, preview_id: preview.preview_id, executed: false };
}