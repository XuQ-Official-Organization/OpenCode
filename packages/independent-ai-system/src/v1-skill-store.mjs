// v1 skill store (§27 continual learning, zero weight updates): crystallize
// successful task traces into reusable playbooks; record negative examples
// (failed tool calls, dead-end plans, corrected hallucinations) as an
// anti-pattern registry that gates future proposals. Local, deterministic, $0.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export const ANTI_PATTERN_KINDS = ["failed_tool_call", "dead_end_plan", "corrected_hallucination", "policy_violation"];

// Crystallize a successful (or partial) task trace into a reusable playbook.
// Fail-closed: the source task must exist and be in a terminal success state.
export function crystallizePlaybook(db, { id = newId("pb"), taskId, domain, title, steps, outcome = "success", evidenceRefs = [], now = Date.now(), actor = "system/skill-store" } = {}) {
  if (!taskId) throw v1Error("VALIDATION_ERROR", "source task required");
  if (!domain || typeof domain !== "string") throw v1Error("VALIDATION_ERROR", "domain required");
  if (!title || typeof title !== "string") throw v1Error("VALIDATION_ERROR", "title required");
  if (!Array.isArray(steps) || !steps.length) throw v1Error("VALIDATION_ERROR", "at least one step required");
  if (!["success", "partial"].includes(outcome)) throw v1Error("VALIDATION_ERROR", "outcome must be success|partial");
  const task = db.prepare("SELECT id, status FROM ioais_v1_tasks WHERE id=?").get(taskId);
  if (!task) throw v1Error("NOT_FOUND", "source task not found");
  if (!["completed", "partial"].includes(task.status)) throw v1Error("EVIDENCE_REQUIRED", "playbooks crystallize only completed/partial tasks");
  return tx(db, () => {
    db.prepare(`INSERT INTO ioais_v1_playbooks(id,source_task_id,domain,title,steps_json,outcome,evidence_refs_json,usage_count,last_used_at,created_at)
      VALUES (?,?,?,?,?,?,?,0,NULL,?)`)
      .run(id, taskId, redactSafe(domain, { maxLen: 100 }), redactSafe(title, { maxLen: 300 }), JSON.stringify(steps.map((s) => redactSafe(String(s), { maxLen: 500 }))), outcome, JSON.stringify((evidenceRefs ?? []).map((r) => String(r).slice(0, 200))), now);
    appendAuditV1(db, { actor, role: "improvement", action: "skill.playbook.crystallize", targetRef: id, decision: outcome, detail: { taskId, domain }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_playbooks WHERE id=?").get(id);
  });
}

export function recordPlaybookUsage(db, { playbookId, now = Date.now(), actor = "system" }) {
  return tx(db, () => {
    const pb = db.prepare("SELECT * FROM ioais_v1_playbooks WHERE id=?").get(playbookId);
    if (!pb) throw v1Error("NOT_FOUND", "playbook not found");
    db.prepare("UPDATE ioais_v1_playbooks SET usage_count=usage_count+1, last_used_at=? WHERE id=?").run(now, playbookId);
    appendAuditV1(db, { actor, role: "improvement", action: "skill.playbook.use", targetRef: playbookId, decision: "used", ts: now });
    return { playbookId, usage: Number(pb.usage_count) + 1 };
  });
}

export function listPlaybooks(db, { domain = null, outcome = null, limit = 100 } = {}) {
  const where = []; const params = [];
  if (domain) { where.push("domain=?"); params.push(domain); }
  if (outcome) { where.push("outcome=?"); params.push(outcome); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return db.prepare(`SELECT * FROM ioais_v1_playbooks ${w} ORDER BY usage_count DESC, created_at DESC LIMIT ?`).all(...params, limit);
}

// Record a negative example. Signatures are hashed so the registry never
// stores raw failure payloads (secret-safety by construction).
export function recordAntiPattern(db, { id = newId("ap"), kind, signature, context = {}, now = Date.now(), actor = "system/skill-store" } = {}) {
  if (!ANTI_PATTERN_KINDS.includes(kind)) throw v1Error("VALIDATION_ERROR", `unknown anti-pattern kind ${String(kind).slice(0, 40)}`);
  if (!signature || typeof signature !== "string") throw v1Error("VALIDATION_ERROR", "signature required");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_anti_patterns(id,kind,signature,context_json,active,created_at) VALUES (?,?,?,?,1,?)")
      .run(id, kind, hashJson({ signature }), JSON.stringify({ hash: hashJson(context ?? {}) }), now);
    appendAuditV1(db, { actor, role: "improvement", action: "skill.anti_pattern.record", targetRef: id, decision: "recorded", detail: { kind }, ts: now });
    return { id, kind, signature_hash: hashJson({ signature }) };
  });
}

// Gate check: a proposal matching an active anti-pattern signature is refused
// (fail-closed). Exact signature-hash match; callers pass the raw signature.
export function checkAntiPatterns(db, { signature, kind = null, now = Date.now(), actor = "system" } = {}) {
  if (!signature || typeof signature !== "string") throw v1Error("VALIDATION_ERROR", "signature required");
  const sigHash = hashJson({ signature });
  const rows = kind
    ? db.prepare("SELECT * FROM ioais_v1_anti_patterns WHERE active=1 AND signature=? AND kind=?").all(sigHash, kind)
    : db.prepare("SELECT * FROM ioais_v1_anti_patterns WHERE active=1 AND signature=?").all(sigHash);
  const blocked = rows.length > 0;
  if (blocked) appendAuditV1(db, { actor, role: "improvement", action: "skill.anti_pattern.gate", targetRef: rows[0].id, decision: "blocked", detail: { kind: rows[0].kind, matches: rows.length }, ts: now });
  return { blocked, matches: rows.map((r) => ({ id: r.id, kind: r.kind })) };
}

export function deactivateAntiPattern(db, { id, now = Date.now(), actor = "principal-owner", role = "owner" }) {
  return tx(db, () => {
    const ap = db.prepare("SELECT * FROM ioais_v1_anti_patterns WHERE id=?").get(id);
    if (!ap) throw v1Error("NOT_FOUND", "anti-pattern not found");
    db.prepare("UPDATE ioais_v1_anti_patterns SET active=0 WHERE id=?").run(id);
    appendAuditV1(db, { actor, role, action: "skill.anti_pattern.deactivate", targetRef: id, decision: "deactivated", ts: now });
    return { deactivated: true, id };
  });
}

export function verifySkillStoreIntegrity(db) {
  const problems = [];
  const pbs = db.prepare("SELECT * FROM ioais_v1_playbooks").all();
  for (const pb of pbs) {
    if (!["success", "partial"].includes(pb.outcome)) problems.push({ kind: "invalid_outcome", id: pb.id });
    if (pb.usage_count < 0 || pb.last_used_at === null && pb.usage_count > 0) problems.push({ kind: "usage_inconsistent", id: pb.id });
    try { JSON.parse(pb.steps_json); } catch { problems.push({ kind: "invalid_steps", id: pb.id }); }
  }
  const aps = db.prepare("SELECT * FROM ioais_v1_anti_patterns").all();
  for (const ap of aps) {
    if (!ANTI_PATTERN_KINDS.includes(ap.kind)) problems.push({ kind: "invalid_kind", id: ap.id });
    if (!/^[a-f0-9]{64}$/.test(String(ap.signature ?? ""))) problems.push({ kind: "signature_not_hashed", id: ap.id });
  }
  return { ok: problems.length === 0, problems, playbooks: pbs.length, anti_patterns: aps.length };
}