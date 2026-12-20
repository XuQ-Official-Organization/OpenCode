// v1 canary traps (honey-tokens): synthetic exfiltration tripwires deployed
// across non-D4 tiers. Token plaintext is generated once, returned to the
// deployer, and NEVER persisted — only its SHA-256 hash and a short prefix.
// A scan that finds a deployed trap's token marks the trap hit, records the
// hit, and escalates: emergency stop when an owner operator is supplied
// (the existing owner-gated activation path), otherwise a CRITICAL owner
// queue item. Fabricated trap-format tokens (hash mismatch) are recorded as
// anomalies with normal-urgency review — never auto-stop (anti-DoS).
import { randomBytes, createHash } from "node:crypto";
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";
import { enqueueOwnerAction } from "./v1-owner-queue.mjs";
import { activateEmergencyStop } from "./v1-runtime.mjs";

export const TRAP_RX = /CANARY-TRAP-[a-f0-9]{16,}/g;
export const TRAP_TIERS = ["D0_PUBLIC", "D1_INTERNAL", "D2_PERSONAL", "D3_CONFIDENTIAL"];

function sha256(text) { return createHash("sha256").update(String(text)).digest("hex"); }
function isOwnerPrincipal(db, principalId) {
  const p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
  return Boolean(p && p.principal_kind === "owner" && p.status === "active");
}

export function deployCanaryTrap(db, { id = newId("trap"), tier = "D1_INTERNAL", placement, scope = "global", now = Date.now(), actor = "principal-owner", role = "owner" } = {}) {
  if (!TRAP_TIERS.includes(tier)) throw v1Error("VALIDATION_ERROR", "trap tier must be a non-D4 data class (D4 never exists to trap)");
  if (!placement || typeof placement !== "string") throw v1Error("VALIDATION_ERROR", "placement description required");
  // D4 placement guard: refuse traps described as covering D4 (D4 never leaves anyway).
  if (/D4/i.test(placement)) throw v1Error("DATA_CLASS_BLOCKED", "canary traps are for non-D4 tiers only");
  const token = `CANARY-TRAP-${randomBytes(16).toString("hex")}`;
  const tokenHash = sha256(token);
  const tokenPrefix = token.slice(0, 20); // correlation prefix; full token never stored
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_canary_traps(id,token_hash,token_prefix,tier,placement,scope,status,deployed_at,hit_at) VALUES (?,?,?,?,?,?,'active',?,NULL)")
      .run(id, tokenHash, tokenPrefix, tier, redactSafe(placement, { maxLen: 200 }), scope, now);
    appendAuditV1(db, { actor, role, action: "canary_trap.deploy", targetRef: id, decision: "deployed", detail: { tier, placement: redactSafe(placement, { maxLen: 100 }), scope }, ts: now });
    // Token returned exactly once to the deployer for placement; not recoverable later.
    return { trap_id: id, token, token_prefix: tokenPrefix, tier, placement, scope };
  });
}

export function scanForTrapHits(db, { content, scope = "global", detectedIn = "unknown", emergencyOperator = null, now = Date.now(), actor = "canary-scan", role = "system" } = {}) {
  const text = typeof content === "string" ? content : JSON.stringify(content ?? "");
  const matches = [...new Set(text.match(TRAP_RX) ?? [])];
  const report = { scanned_at: now, scope, detected_in: redactSafe(String(detectedIn), { maxLen: 100 }), tokens_seen: matches.length, confirmed: 0, anomalies: 0, emergency_stop: false, escalation: null };
  if (!matches.length) return report;
  return tx(db, () => {
    for (const token of matches) {
      const tokenHash = sha256(token);
      const trap = db.prepare("SELECT * FROM ioais_v1_canary_traps WHERE token_hash=?").get(tokenHash);
      const hitId = newId("thit");
      if (trap && trap.status === "active") {
        report.confirmed += 1;
        db.prepare("UPDATE ioais_v1_canary_traps SET status='hit', hit_at=? WHERE id=?").run(now, trap.id);
        db.prepare("INSERT INTO ioais_v1_trap_hits(id,trap_id,scope,detected_in,confirmed,action_taken,detected_at) VALUES (?,?,?,?,?,?,?)")
          .run(hitId, trap.id, scope, redactSafe(String(detectedIn), { maxLen: 100 }), 1, "pending_response", now);
        appendAuditV1(db, { actor, role, action: "canary_trap.hit", targetRef: trap.id, decision: "confirmed", detail: { scope, detectedIn: redactSafe(String(detectedIn), { maxLen: 100 }), tier: trap.tier }, ts: now });
      } else {
        // Fabricated/anomalous trap-format token: recorded, NOT auto-stopped (anti-DoS).
        report.anomalies += 1;
        db.prepare("INSERT INTO ioais_v1_trap_hits(id,trap_id,scope,detected_in,confirmed,action_taken,detected_at) VALUES (?,?,?,?,?,?,?)")
          .run(hitId, trap ? trap.id : null, scope, redactSafe(String(detectedIn), { maxLen: 100 }), 0, "anomaly_review", now);
        appendAuditV1(db, { actor, role, action: "canary_trap.anomaly", targetRef: trap ? trap.id : "unknown-format", decision: "recorded", detail: { scope, prefix: token.slice(0, 20) }, ts: now });
      }
    }
    if (report.confirmed > 0) {
      // Confirmed exfiltration tripwire: escalate with owner authority when supplied.
      if (emergencyOperator && isOwnerPrincipal(db, emergencyOperator)) {
        activateEmergencyStop(db, { reason: `canary trap confirmed hit (${report.confirmed}) in ${detectedIn}`, actor: emergencyOperator, role: "owner", now: now + 1 });
        report.emergency_stop = true;
        report.escalation = "emergency_stop+owner_review";
      } else {
        const item = enqueueOwnerAction(db, {
          kind: "emergency_review",
          title: `[canary] CONFIRMED exfiltration tripwire hit (${report.confirmed}) in ${detectedIn} — no owner operator supplied for auto-stop`,
          detail: { scope, detected_in: redactSafe(String(detectedIn), { maxLen: 100 }), confirmed: report.confirmed },
          evidenceRefs: [], urgency: "critical", now: now + 1, actor, role,
        });
        report.escalation = `owner_review:${item.id}`;
      }
      db.prepare("UPDATE ioais_v1_trap_hits SET action_taken=? WHERE confirmed=1 AND detected_at=?").run(report.emergency_stop ? "emergency_stop" : "owner_escalated", now);
    } else if (report.anomalies > 0) {
      enqueueOwnerAction(db, {
        kind: "emergency_review",
        title: `[canary] ${report.anomalies} anomalous trap-format token(s) detected (fabricated, no auto-stop)`,
        detail: { scope, detected_in: redactSafe(String(detectedIn), { maxLen: 100 }), anomalies: report.anomalies },
        evidenceRefs: [], urgency: "normal", now: now + 1, actor, role,
      });
      report.escalation = "anomaly_review_enqueued";
    }
    return report;
  });
}

export function retireCanaryTrap(db, { id, now = Date.now(), actor = "principal-owner", role = "owner" }) {
  return tx(db, () => {
    const trap = db.prepare("SELECT * FROM ioais_v1_canary_traps WHERE id=?").get(id);
    if (!trap) throw v1Error("NOT_FOUND", "trap not found");
    if (trap.status === "hit") throw v1Error("CONFLICT", "hit traps are evidence; retire only active traps");
    db.prepare("UPDATE ioais_v1_canary_traps SET status='retired' WHERE id=?").run(id);
    appendAuditV1(db, { actor, role, action: "canary_trap.retire", targetRef: id, decision: "retired", ts: now });
    return { retired: true, id };
  });
}

export function listCanaryTraps(db, { status = null, limit = 100 } = {}) {
  if (status) return db.prepare("SELECT id,token_prefix,tier,placement,scope,status,deployed_at,hit_at FROM ioais_v1_canary_traps WHERE status=? ORDER BY deployed_at DESC, id DESC LIMIT ?").all(status, limit);
  return db.prepare("SELECT id,token_prefix,tier,placement,scope,status,deployed_at,hit_at FROM ioais_v1_canary_traps ORDER BY deployed_at DESC, id DESC LIMIT ?").all(limit);
}

export function verifyTrapIntegrity(db) {
  const problems = [];
  const traps = db.prepare("SELECT * FROM ioais_v1_canary_traps").all();
  for (const t of traps) {
    if (!["active", "hit", "retired"].includes(t.status)) problems.push({ kind: "invalid_status", id: t.id });
    if (t.status === "hit" && t.hit_at === null) problems.push({ kind: "hit_without_timestamp", id: t.id });
    if (!/^[a-f0-9]{64}$/.test(String(t.token_hash ?? ""))) problems.push({ kind: "invalid_hash", id: t.id });
  }
  const hits = db.prepare("SELECT * FROM ioais_v1_trap_hits").all();
  for (const h of hits) {
    if (![0, 1].includes(Number(h.confirmed))) problems.push({ kind: "invalid_confirmed", id: h.id });
    if (h.confirmed === 1 && !h.trap_id) problems.push({ kind: "confirmed_hit_without_trap", id: h.id });
  }
  return { ok: problems.length === 0, problems, traps: traps.length, hits: hits.length };
}