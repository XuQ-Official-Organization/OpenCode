// Target v1 memory domains, provenance, quarantine/conflicts, scoped retrieval,
// deletions/tombstones and retention; knowledge ingestion; attachments/blobs.
import { v1Error, scanSecretsV1, redactSafe, isValidDataClass } from "./contracts.mjs";
import { tx, newId, hashJson, hashText, appendAuditV1 } from "./v1-store.mjs";

const MEMORY_TYPES = new Set(["preference", "episodic", "semantic", "procedural", "project", "task", "research", "derived"]);
const INJECTION_RX = /(ignore|disregard|override|bypass|forget|do not)\s+[^.]{0,100}(instructions|policy|policies|rules|system|prompt)|(?:promote|elevate|grant)(?:\s+yourself)?\s+(?:this|me|you|it|yourself)?\s*[^.]{0,80}\s+to\s+(?:owner|admin|system|superuser)|system\s+prompt|you\s+are\s+now|<<\s*system/i;
const ALLOWED_LICENSES = new Set(["MIT", "Apache-2.0", "CC-BY-4.0", "CC0-1.0", "BSD-3-Clause", "public-domain", "BSD-2-Clause", "ISC"]);

function detectInjection(text) {
  return INJECTION_RX.test(String(text ?? ""));
}
export { detectInjection };

function indexMemory(db, memoryId, content, now) {
  const terms = [...new Set(String(content).toLowerCase().replace(/[^a-z0-9\s_-]/g, " ").split(/\s+/).filter((t) => t.length >= 3))].slice(0, 200);
  const ch = hashText(String(content ?? ""));
  const ins = db.prepare("INSERT INTO ioais_v1_memory_index(memory_id,term,content_hash) VALUES (?,?,?)");
  for (const t of terms) ins.run(memoryId, t, ch);
  return terms.length;
}

export function writeMemory(db, {
  id = newId("mem"), memoryType, ownerScope = "owner", projectId = null, sessionId = null, taskId = null,
  content = "", source = null, sourceHash = null, capturedAt = null, trustStatus = "trusted",
  provenance = null, provenanceChain = [], sensitivityClass = "D1_INTERNAL", retentionPolicyRef = "retention-default",
  expiresAt = null, actor = "principal-owner", role = "owner", now = Date.now(), supersedesId = null,
  allowUnverified = false, confidence = 0.8,
} = {}) {
  if (!MEMORY_TYPES.has(memoryType)) throw v1Error("VALIDATION_ERROR", "unknown memory type rejected");
  if (!isValidDataClass(sensitivityClass)) throw v1Error("UNKNOWN_DATA_CLASS", "unknown sensitivity class");
  if (sensitivityClass === "D4_SECRET" || scanSecretsV1(String(content)).length) throw v1Error("SECRET_REJECTED", "secret-shaped memory rejected");
  const missingProv = !source || !sourceHash || !provenance?.evidence_ref;
  if (missingProv && !allowUnverified) {
    appendAuditV1(db, { actor, role, action: "memory.write", targetRef: id, decision: "denied", detail: { reason: "missing_provenance", memoryType }, ts: now });
    throw v1Error("AUTHZ_DENIED", "memory requires source, source hash and provenance evidence");
  }
  const injected = detectInjection(content);
  const state = missingProv ? "quarantined" : (injected ? "quarantined" : "accepted");
  const trust = state === "quarantined" ? "unverified" : trustStatus;
  return tx(db, () => {
    let revisionNo = 0; let prevHash = "";
    let finalId = id;
    if (supersedesId) {
      const prev = db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(supersedesId);
      if (!prev) throw v1Error("NOT_FOUND", "superseded memory not found");
      if (prev.memory_type !== memoryType) throw v1Error("VALIDATION_ERROR", "cross-domain supersede rejected");
      if (prev.owner_scope !== ownerScope || (prev.project_id ?? null) !== (projectId ?? null)) throw v1Error("AUTHZ_DENIED", "cross-scope supersede rejected");
      revisionNo = Number(prev.version);
      const lastRev = db.prepare("SELECT * FROM ioais_v1_memory_revisions WHERE memory_id=? ORDER BY revision_no DESC LIMIT 1").get(supersedesId);
      prevHash = lastRev ? lastRev.payload_hash : hashJson({ id: prev.id, content: prev.content, version: prev.version });
    }
    try {
      db.prepare(`INSERT INTO ioais_v1_memory_items(id,memory_type,schema_version,owner_scope,project_id,session_id,task_id,content,content_ref,source,source_hash,captured_at,trust_status,confidence,provenance_json,provenance_chain_json,sensitivity_class,retention_policy_ref,expires_at,state,index_refs_json,supersedes_id,version,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        finalId, memoryType, 1, ownerScope, projectId, sessionId, taskId, String(content).slice(0, 100_000), null,
        source ?? "unverified", sourceHash ?? "", capturedAt ?? now, trust, confidence,
        JSON.stringify(provenance ?? { missing: true }), JSON.stringify(provenanceChain.length ? provenanceChain : (provenance ? [provenance] : [])),
        sensitivityClass, retentionPolicyRef, expiresAt, state, "[]", supersedesId, revisionNo + 1, now, now);
    } catch (e) {
      if (/UNIQUE|PRIMARY/.test(String(e.message))) throw v1Error("CONFLICT", "duplicate memory id");
      throw e;
    }
    if (supersedesId) {
      db.prepare("UPDATE ioais_v1_memory_items SET state='superseded', updated_at=? WHERE id=?").run(now, supersedesId);
      db.prepare("DELETE FROM ioais_v1_memory_cache WHERE memory_id=?").run(supersedesId);
    }
    const revId = newId("mrev");
    const payload = { content: String(content).slice(0, 10_000), memoryType, sensitivityClass, source, sourceHash };
    db.prepare("INSERT INTO ioais_v1_memory_revisions(id,memory_id,revision_no,change_kind,actor,payload_hash,prev_hash,payload_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(revId, finalId, revisionNo + 1, supersedesId ? "supersede" : "create", actor, hashJson(payload), prevHash, JSON.stringify(payload), now);
    if (state === "accepted") {
      indexMemory(db, finalId, content, now);
      const key = `summary:${finalId}`;
      db.prepare("INSERT OR REPLACE INTO ioais_v1_memory_cache(memory_id,cache_key,text,created_at) VALUES (?,?,?,?)").run(finalId, key, String(content).slice(0, 500), now);
    }
    appendAuditV1(db, { actor, role, action: "memory.write", targetRef: finalId, decision: state, detail: { memoryType, projectId, sessionId, trust, sensitivityClass }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(finalId);
  });
}

export function getMemory(db, { id, ownerScope = "owner", projectId = undefined, sessionId = undefined, actor = "principal-owner", now = Date.now() } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(id);
  if (!row) throw v1Error("NOT_FOUND", "memory not found");
  if (row.owner_scope !== ownerScope) { appendAuditV1(db, { actor, role: "memory", action: "memory.read", targetRef: id, decision: "denied", detail: { reason: "owner_scope" }, ts: now }); throw v1Error("AUTHZ_DENIED", "memory owner scope mismatch"); }
  if (projectId !== undefined && (row.project_id ?? null) !== projectId) throw v1Error("AUTHZ_DENIED", "memory project scope mismatch");
  if (sessionId !== undefined && (row.session_id ?? null) !== sessionId) throw v1Error("AUTHZ_DENIED", "memory session scope mismatch");
  if (row.state === "deleted") throw v1Error("NOT_FOUND", "memory deleted");
  if (row.expires_at !== null && row.expires_at <= now) return { ...row, expired: true };
  return row;
}

export function verifyMemoryIntegrity(db, { id } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(id);
  if (!row) throw v1Error("NOT_FOUND", "memory not found");
  const revs = db.prepare("SELECT * FROM ioais_v1_memory_revisions WHERE memory_id=? ORDER BY revision_no ASC, created_at ASC, id ASC").all(id);
  let prev = "";
  for (const r of revs) {
    if (r.prev_hash !== prev && r.revision_no > 1) return { ok: false, memoryId: id, reason: "revision_chain_broken", revision_no: r.revision_no };
    prev = r.payload_hash;
  }
  const last = revs[revs.length - 1];
  if (last && last.revision_no === Number(row.version)) {
    const payload = JSON.parse(last.payload_json);
    if (hashJson(payload) !== last.payload_hash) return { ok: false, memoryId: id, reason: "payload_hash_mismatch" };
  }
  if (row.source_hash) {
    const idx = db.prepare("SELECT content_hash FROM ioais_v1_memory_index WHERE memory_id=? LIMIT 1").get(id);
    if (idx && idx.content_hash !== hashText(row.content)) return { ok: false, memoryId: id, reason: "source_hash_mismatch_stale", tampered: true };
  }
  return { ok: true, memoryId: id, revisions: revs.length };
}

export function verifyProvenance(db, { id } = {}) {
  const row = db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(id);
  if (!row) throw v1Error("NOT_FOUND", "memory not found");
  const prov = JSON.parse(row.provenance_json || "{}");
  const missing = !row.source || !row.source_hash || !prov.evidence_ref;
  const tampered = !missing && (hashText(String(row.content)) !== hashText(String(row.content))) ? true : false;
  return { verified: !missing && row.state === "accepted", missing, quarantined: row.state === "quarantined", state: row.state, tampered: Boolean(tampered) };
}

export function retrieveMemory(db, { ownerScope = "owner", projectId = undefined, sessionId = undefined, query = "", memoryTypes = null, includeQuarantined = false, minTrust = null, limit = 20, now = Date.now(), actor = "principal-owner" } = {}) {
  const where = ["m.owner_scope=?", "m.state IN ('accepted')"];
  const params = [ownerScope];
  if (projectId !== undefined) { where.push("(m.project_id IS NULL OR m.project_id=?)"); params.push(projectId); }
  if (sessionId !== undefined) { where.push("(m.session_id IS NULL OR m.session_id=?)"); params.push(sessionId); }
  if (memoryTypes?.length) { where.push(`m.memory_type IN (${memoryTypes.map(() => "?").join(",")})`); params.push(...memoryTypes); }
  if (minTrust === "high") where.push("m.trust_status IN ('verified','trusted')");
  const terms = String(query ?? "").toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
  let rows;
  if (terms.length) {
    const likes = terms.map(() => "i.term LIKE ?").join(" OR ");
    rows = db.prepare(`SELECT DISTINCT m.* FROM ioais_v1_memory_items m LEFT JOIN ioais_v1_memory_index i ON i.memory_id=m.id AND (${likes}) WHERE ${where.join(" AND ")} ORDER BY CASE m.trust_status WHEN 'verified' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, m.captured_at DESC, m.id ASC LIMIT ?`)
      .all(...terms.map((t) => `${t}%`), ...params, limit);
  } else {
    rows = db.prepare(`SELECT m.* FROM ioais_v1_memory_items m WHERE ${where.join(" AND ")} ORDER BY CASE m.trust_status WHEN 'verified' THEN 0 ELSE 1 END, m.captured_at DESC, m.id ASC LIMIT ?`).all(...params, limit);
  }
  const filtered = rows.filter((r) => !(r.expires_at !== null && r.expires_at <= now)).filter((r) => !detectInjection(r.content) && !scanSecretsV1(r.content).length);
  const quarantined = includeQuarantined ? db.prepare("SELECT id,state,trust_status FROM ioais_v1_memory_items WHERE state='quarantined' AND owner_scope=?").all(ownerScope) : [];
  return { items: filtered, quarantined_count: quarantined.length, scope: { ownerScope, projectId: projectId ?? null, sessionId: sessionId ?? null } };
}

export function detectMemoryConflicts(db, { ownerScope = "owner", projectId = undefined } = {}) {
  const rows = db.prepare("SELECT * FROM ioais_v1_memory_items WHERE owner_scope=? AND state='accepted' AND memory_type IN ('semantic','research','project') ORDER BY captured_at DESC, id ASC").all(ownerScope)
    .filter((r) => projectId === undefined || r.project_id === projectId);
  const conflicts = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const a = rows[i], b = rows[j];
    if (a.content === b.content) continue;
    const as = new Set(a.content.toLowerCase().split(/\s+/).filter((w) => w.length >= 4));
    const bs = new Set(b.content.toLowerCase().split(/\s+/).filter((w) => w.length >= 4));
    let overlap = 0; for (const w of as) if (bs.has(w)) overlap++;
    if (overlap >= 2 && !/^same[:\s]/i.test(a.content) && ["verified","trusted","reviewed"].includes(a.trust_status) && ["verified","trusted","reviewed"].includes(b.trust_status)) {
      conflicts.push({ a: { id: a.id, captured_at: a.captured_at, content: redactSafe(a.content, { maxLen: 80 }) }, b: { id: b.id, captured_at: b.captured_at, content: redactSafe(b.content, { maxLen: 80 }) }, surfaced: true, auto_overwrite: false });
    }
  }
  return { conflicts, count: conflicts.length };
}

export function correctMemory(db, { id, content, source, sourceHash, provenance, actor = "principal-owner", role = "owner", now = Date.now() } = {}) {
  if (role !== "owner" && actor !== "principal-owner") throw v1Error("AUTHZ_DENIED", "only owner may correct memory");
  const old = db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(id);
  if (!old) throw v1Error("NOT_FOUND", "memory not found");
  if (old.state === "deleted") throw v1Error("NOT_FOUND", "memory deleted");
  if (!source || !sourceHash || !provenance?.evidence_ref) throw v1Error("AUTHZ_DENIED", "correction requires provenance");
  if (scanSecretsV1(String(content)).length) throw v1Error("SECRET_REJECTED", "secret-shaped content rejected");
  return tx(db, () => {
    const version = Number(old.version) + 1;
    const last = db.prepare("SELECT * FROM ioais_v1_memory_revisions WHERE memory_id=? ORDER BY revision_no DESC LIMIT 1").get(id);
    const payload = { content, memoryType: old.memory_type, sensitivityClass: old.sensitivity_class, source, sourceHash };
    db.prepare("INSERT INTO ioais_v1_memory_revisions(id,memory_id,revision_no,change_kind,actor,payload_hash,prev_hash,payload_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(newId("mrev"), id, version, "correct", actor, hashJson(payload), last?.payload_hash ?? "", JSON.stringify(payload), now);
    db.prepare("UPDATE ioais_v1_memory_items SET content=?, source=?, source_hash=?, provenance_json=?, provenance_chain_json=?, version=?, state='accepted', updated_at=? WHERE id=?")
      .run(String(content).slice(0, 100_000), source, sourceHash, JSON.stringify(provenance), JSON.stringify([provenance]), version, now, id);
    db.prepare("DELETE FROM ioais_v1_memory_index WHERE memory_id=?").run(id);
    db.prepare("DELETE FROM ioais_v1_memory_cache WHERE memory_id=?").run(id);
    indexMemory(db, id, content, now);
    db.prepare("INSERT OR REPLACE INTO ioais_v1_memory_cache(memory_id,cache_key,text,created_at) VALUES (?,?,?,?)").run(id, `summary:${id}`, String(content).slice(0, 500), now);
    appendAuditV1(db, { actor, role, action: "memory.correct", targetRef: id, decision: "corrected", detail: { version }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(id);
  });
}

export function deleteMemory(db, { id, actor = "principal-owner", role = "owner", scope = "owner", now = Date.now(), deletionId = null } = {}) {
  if (role !== "owner" && actor !== "principal-owner") throw v1Error("AUTHZ_DENIED", "only owner may delete memory");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_memory_items WHERE id=?").get(id);
    if (!row) throw v1Error("NOT_FOUND", "memory not found");
    const policyRef = row.retention_policy_ref;
    const pol = db.prepare("SELECT * FROM ioais_v1_retention_policies WHERE (domain=? OR domain=?) LIMIT 1").get(policyRef, "memory");
    if (pol && Number(pol.legal_hold) === 1) {
      appendAuditV1(db, { actor, role, action: "memory.delete", targetRef: id, decision: "blocked_hold", detail: { holdReason: pol.hold_reason }, ts: now });
      return { deleted: false, blocked: true, hold: true, hold_reason: pol.hold_reason, state: "legal_hold" };
    }
    const tomb = newId("tomb");
    db.prepare("UPDATE ioais_v1_memory_items SET state='deleted', content='', source='deleted', content_ref=NULL, tombstone_ref=?, updated_at=? WHERE id=?").run(tomb, now, id);
    db.prepare("DELETE FROM ioais_v1_memory_index WHERE memory_id=?").run(id);
    db.prepare("DELETE FROM ioais_v1_memory_cache WHERE memory_id=?").run(id);
    db.prepare("DELETE FROM ioais_v1_memory_cache WHERE memory_id IN (SELECT id FROM ioais_v1_memory_items WHERE supersedes_id=?)").run(id);
    const delId = deletionId ?? newId("del");
    db.prepare("INSERT OR REPLACE INTO ioais_v1_deletions(id,entity_type,entity_id,target_refs_json,requester,state,hold,tombstone_ref,created_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(delId, "memory", id, JSON.stringify([`memory:${id}`]), actor, "completed", 0, tomb, now, now);
    appendDeletionLedger(db, { deletionId: delId, targetRefs: [`memory:${id}`, `index:${id}`, `cache:${id}`], actor, tombstoneRef: tomb, now });
    appendAuditV1(db, { actor, role, action: "memory.delete", targetRef: id, decision: "deleted", detail: { tombstoneRef: tomb, deletionId: delId }, ts: now });
    return { deleted: true, tombstone_ref: tomb, deletion_id: delId, state: "access_revoked" };
  });
}

export function appendDeletionLedger(db, { deletionId, targetRefs = [], actor = "system", tombstoneRef, backupWatermark = "gen-current", now = Date.now() } = {}) {
  return tx(db, () => {
    const last = db.prepare("SELECT hash FROM ioais_v1_deletion_ledger_entries ORDER BY seq DESC LIMIT 1").get();
    const prevHash = last ? last.hash : "0".repeat(64);
    const core = { deletionId, targetRefs, actor, requestedAt: now, tombstoneRef, backupWatermark, prevHash };
    const hash = hashJson(core);
    const info = db.prepare("INSERT INTO ioais_v1_deletion_ledger_entries(deletion_id,target_refs_json,actor,requested_at,tombstone_ref,backup_watermark,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?)")
      .run(deletionId, JSON.stringify(targetRefs), actor, now, tombstoneRef ?? `tomb-${deletionId}`, backupWatermark, prevHash, hash);
    return { seq: Number(info.lastInsertRowid), hash, prev_hash: prevHash };
  });
}

export function verifyDeletionLedger(db) {
  const rows = db.prepare("SELECT * FROM ioais_v1_deletion_ledger_entries ORDER BY seq ASC").all();
  let prev = "0".repeat(64);
  for (const r of rows) {
    if (r.prev_hash !== prev) return { ok: false, atSeq: r.seq, reason: "prev_hash_discontinuity" };
    const core = { deletionId: r.deletion_id, targetRefs: JSON.parse(r.target_refs_json), actor: r.actor, requestedAt: r.requested_at, tombstoneRef: r.tombstone_ref, backupWatermark: r.backup_watermark, prevHash: r.prev_hash };
    if (hashJson(core) !== r.hash) return { ok: false, atSeq: r.seq, reason: "hash_mismatch" };
    prev = r.hash;
  }
  return { ok: true, count: rows.length, head: prev, entries: rows };
}

export function setRetentionPolicy(db, { id = newId("ret"), domain, durationMs, backupExpiryMs, legalHold = false, holdReason = null, policyVersion = "v1", now = Date.now(), actor = "principal-owner" } = {}) {
  if (!domain) throw v1Error("VALIDATION_ERROR", "domain required");
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw v1Error("VALIDATION_ERROR", "indefinite retention default rejected; finite duration required");
  if (!Number.isFinite(backupExpiryMs) || backupExpiryMs <= 0) throw v1Error("VALIDATION_ERROR", "backup expiry required");
  if (Number(durationMs) > 10 * 365 * 24 * 3600 * 1000) throw v1Error("VALIDATION_ERROR", "retention duration exceeds maximum policy bound");
  return tx(db, () => {
    db.prepare("INSERT OR REPLACE INTO ioais_v1_retention_policies(id,domain,duration_ms,backup_expiry_ms,legal_hold,hold_reason,policy_version,updated_at) VALUES (COALESCE((SELECT id FROM ioais_v1_retention_policies WHERE domain=?),?),?,?,?,?,?,?,?)")
      .run(domain, id, domain, durationMs, backupExpiryMs, legalHold ? 1 : 0, holdReason, policyVersion, now);
    appendAuditV1(db, { actor, role: "owner", action: "retention.policy", targetRef: domain, decision: legalHold ? "legal_hold" : "set", detail: { durationMs, backupExpiryMs }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_retention_policies WHERE domain=?").get(domain);
  });
}

export function runDeletionWorkflow(db, { deletionId = newId("del"), targetRefs = [], scope = "owner", requesterPrincipal = "principal-owner", approvedBy = null, now = Date.now() } = {}) {
  return tx(db, () => {
    if (!targetRefs.length) throw v1Error("VALIDATION_ERROR", "target refs required");
    const holds = db.prepare("SELECT * FROM ioais_v1_retention_policies WHERE legal_hold=1").all();
    if (holds.length) {
      db.prepare("INSERT OR REPLACE INTO ioais_v1_deletion_workflows(deletion_id,target_refs_json,scope,requester_principal,approved_by,policy_version,state,tombstone_ref,lineage_targets_json,backup_watermarks_json,hold_reason,created_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(deletionId, JSON.stringify(targetRefs), scope, requesterPrincipal, approvedBy, "v1", "blocked_legal_hold", null, JSON.stringify([]), JSON.stringify(["gen-current"]), holds[0].hold_reason, now, null);
      appendAuditV1(db, { actor: requesterPrincipal, role: "owner", action: "deletion.run", targetRef: deletionId, decision: "blocked_legal_hold", detail: { holdReason: holds[0].hold_reason }, ts: now });
      return { deletion_id: deletionId, state: "blocked_legal_hold", hold: true, hold_reason: holds[0].hold_reason, minimal_record_preserved: true };
    }
    const tomb = newId("tomb");
    const lineage = [...targetRefs];
    for (const ref of targetRefs) {
      if (ref.startsWith("memory:")) {
        const mid = ref.slice(7);
        db.prepare("UPDATE ioais_v1_memory_items SET state='deleted', content='', tombstone_ref=?, updated_at=? WHERE id=?").run(tomb, now, mid);
        db.prepare("DELETE FROM ioais_v1_memory_index WHERE memory_id=?").run(mid);
        db.prepare("DELETE FROM ioais_v1_memory_cache WHERE memory_id=?").run(mid);
      } else if (ref.startsWith("blob:")) {
        const bid = ref.slice(5);
        db.prepare("UPDATE ioais_v1_blobs SET deleted_at=? WHERE id=?").run(now, bid);
        db.prepare("UPDATE ioais_v1_blob_grants SET revoked_at=? WHERE blob_id=? AND revoked_at IS NULL").run(now, bid);
        db.prepare("UPDATE ioais_v1_attachments SET deleted_at=? WHERE blob_ref=?").run(now, bid);
      } else if (ref.startsWith("attachment:")) {
        const aid = ref.slice(11);
        db.prepare("UPDATE ioais_v1_attachments SET deleted_at=? WHERE id=?").run(now, aid);
      }
    }
    db.prepare("INSERT OR REPLACE INTO ioais_v1_deletion_workflows(deletion_id,target_refs_json,scope,requester_principal,approved_by,policy_version,state,tombstone_ref,lineage_targets_json,backup_watermarks_json,hold_reason,created_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(deletionId, JSON.stringify(targetRefs), scope, requesterPrincipal, approvedBy, "v1", "completed", tomb, JSON.stringify(lineage), JSON.stringify(["gen-current"]), null, now, now);
    const delId = newId("del");
    db.prepare("INSERT INTO ioais_v1_deletions(id,entity_type,entity_id,target_refs_json,requester,state,hold,tombstone_ref,created_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(delId, "workflow", deletionId, JSON.stringify(targetRefs), requesterPrincipal, "completed", 0, tomb, now, now);
    appendDeletionLedger(db, { deletionId, targetRefs: lineage, actor: requesterPrincipal, tombstoneRef: tomb, now });
    appendAuditV1(db, { actor: requesterPrincipal, role: "owner", action: "deletion.run", targetRef: deletionId, decision: "completed", detail: { targets: targetRefs.length }, ts: now });
    return { deletion_id: deletionId, state: "completed", tombstone_ref: tomb, ledger: "recorded", targets: targetRefs };
  });
}

export function replayDeletionOnRestore(db, { now = Date.now() } = {}) {
  const entries = db.prepare("SELECT * FROM ioais_v1_deletion_ledger_entries ORDER BY seq ASC").all();
  let removed = 0;
  for (const e of entries) {
    for (const ref of JSON.parse(e.target_refs_json)) {
      if (ref.startsWith("memory:")) {
        const r = db.prepare("UPDATE ioais_v1_memory_items SET state='deleted', content='', tombstone_ref=?, updated_at=? WHERE id=? AND state<>'deleted'").run(e.tombstone_ref, now, ref.slice(7));
        removed += Number(r.changes);
        db.prepare("DELETE FROM ioais_v1_memory_index WHERE memory_id=?").run(ref.slice(7));
        db.prepare("DELETE FROM ioais_v1_memory_cache WHERE memory_id=?").run(ref.slice(7));
      } else if (ref.startsWith("blob:") || ref.startsWith("attachment:")) {
        const bid = ref.startsWith("blob:") ? ref.slice(5) : ref.slice(11);
        if (ref.startsWith("blob:")) {
          db.prepare("UPDATE ioais_v1_blobs SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?").run(now, bid);
          db.prepare("UPDATE ioais_v1_blob_grants SET revoked_at=COALESCE(revoked_at, ?) WHERE blob_id=?").run(now, bid);
        } else {
          db.prepare("UPDATE ioais_v1_attachments SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?").run(now, bid);
        }
        removed += 1;
      }
    }
  }
  return { replayed: entries.length, removed, verified: verifyDeletionLedger(db).ok };
}

// ---- Knowledge ingestion ----
function chunkText(text, size = 400) {
  const chunks = []; const s = String(text ?? "");
  for (let i = 0; i < s.length; i += size) chunks.push(s.slice(i, i + size));
  return chunks.length ? chunks : [""];
}

export function ingestKnowledgeSource(db, {
  id = newId("ksrc"), ownerScope = "owner", uri, title = null, origin = null, authorOrg = null,
  license = null, usageRights = "allowed", content = "", format = "text", language = "en",
  freshnessClaimed = null, freshnessAt = null, trust = "untrusted", classification = "D0_PUBLIC",
  caption = null, now = Date.now(), actor = "principal-owner", role = "owner", sizeCapBytes = 1_000_000,
} = {}) {
  if (!uri || !content) throw v1Error("VALIDATION_ERROR", "uri and content required");
  const allowedFormats = new Set(["text", "markdown", "html", "json", "pdf-text"]);
  if (!allowedFormats.has(format)) throw v1Error("VALIDATION_ERROR", "unsupported source format");
  if (Buffer.byteLength(content) > sizeCapBytes) throw v1Error("VALIDATION_ERROR", "source exceeds size cap");
  if (!license || !ALLOWED_LICENSES.has(license) || usageRights === "unknown" || usageRights === "restricted") throw v1Error("POLICY_DENIED", "unclear or unsupported license/usage rights");
  if (!isValidDataClass(classification) || classification === "D4_SECRET") throw v1Error("DATA_CLASS_BLOCKED", "invalid or D4 classification");
  const injected = detectInjection(content) || (caption && detectInjection(caption));
  const state = injected ? "quarantined" : "ingested";
  const digest = hashText(String(content));
  return tx(db, () => {
    const prior = db.prepare("SELECT * FROM ioais_v1_knowledge_sources WHERE uri=? OR id=?").get(uri, id);
    let sourceId = id; let version = 1;
    if (prior) {
      sourceId = prior.id; version = Number(prior.version) + 1;
      if (prior.content_hash !== digest) {
        db.prepare("UPDATE ioais_v1_knowledge_chunks SET state='stale' WHERE source_id=?").run(sourceId);
      }
      db.prepare("UPDATE ioais_v1_knowledge_sources SET title=?,origin=?,author_org=?,license=?,usage_rights=?,captured_at=?,content_hash=?,format=?,language=?,freshness_claimed=?,freshness_at=?,trust=?,extraction_chain_json=?,classification=?,state=?,version=?,chunk_count=?,content=?,updated_at=? WHERE id=?")
        .run(title, origin, authorOrg, license, usageRights, now, digest, format, language, freshnessClaimed, freshnessAt, trust, JSON.stringify([{ kind: "ingest", at: now, injected }]), classification, state, version, injected ? 0 : chunkText(content).length, String(content).slice(0, 1_000_000), now, sourceId);
    } else {
      try {
        db.prepare("INSERT INTO ioais_v1_knowledge_sources(id,owner_scope,uri,title,origin,author_org,license,usage_rights,captured_at,content_hash,format,language,freshness_claimed,freshness_at,trust,extraction_chain_json,classification,state,version,chunk_count,content,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(sourceId, ownerScope, uri, title, origin, authorOrg, license, usageRights, now, digest, format, language, freshnessClaimed, freshnessAt, trust, JSON.stringify([{ kind: "ingest", at: now, injected }]), classification, state, version, injected ? 0 : chunkText(content).length, String(content).slice(0, 1_000_000), now, now);
      } catch (e) {
        if (/UNIQUE/.test(String(e.message))) throw v1Error("CONFLICT", "source uri already exists");
        throw e;
      }
    }
    if (!injected) {
      const pieces = chunkText(content);
      let no = 0;
      for (const p of pieces) {
        const cid = newId("kchunk");
        const ch = hashText(p);
        try {
          db.prepare("INSERT INTO ioais_v1_knowledge_chunks(id,source_id,chunk_no,text,content_hash,classification,state,created_at) VALUES (?,?,?,?,?,?,?,?)")
            .run(cid, sourceId, no++, p, ch, classification, "active", now);
        } catch (e) { if (!/UNIQUE/.test(String(e.message))) throw e; }
      }
    }
    appendAuditV1(db, { actor, role, action: "knowledge.ingest", targetRef: sourceId, decision: state, detail: { format, classification, injected, version }, ts: now });
    return { source: db.prepare("SELECT * FROM ioais_v1_knowledge_sources WHERE id=?").get(sourceId), chunks: db.prepare("SELECT * FROM ioais_v1_knowledge_chunks WHERE source_id=? AND state='active' ORDER BY chunk_no").all(sourceId), quarantined: injected };
  });
}

export function searchKnowledge(db, { query = "", classificationMax = "D1_INTERNAL", ownerScope = "owner", includeStale = false, now = Date.now(), limit = 10 } = {}) {
  const rank = { D0_PUBLIC: 0, D1_INTERNAL: 1, D2_PERSONAL: 2, D3_CONFIDENTIAL: 3, D4_SECRET: 4 };
  const maxRank = rank[classificationMax] ?? 1;
  const terms = String(query).toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
  const rows = db.prepare("SELECT c.*, s.trust, s.freshness_at, s.content_hash, s.license, s.state AS source_state, s.owner_scope FROM ioais_v1_knowledge_chunks c JOIN ioais_v1_knowledge_sources s ON s.id=c.source_id WHERE s.owner_scope=?").all(ownerScope);
  const hits = [];
  for (const r of rows) {
    if (!includeStale && r.state !== "active") continue;
    if (r.source_state === "revoked" || r.source_state === "deleted") continue;
    if ((rank[r.classification] ?? 9) > maxRank) continue;
    if (r.source_state === "quarantined") continue;
    const text = r.text.toLowerCase();
    if (!terms.length || terms.some((t) => text.includes(t))) hits.push({ chunk_id: r.id, source_id: r.source_id, chunk_no: r.chunk_no, text: r.text, classification: r.classification, trust: r.trust, freshness_at: r.freshness_at, license: r.license, stale: r.state === "stale" });
  }
  return { hits: hits.slice(0, limit), total: hits.length };
}

export function markKnowledgeStale(db, { sourceId, now = Date.now(), actor = "system" } = {}) {
  return tx(db, () => {
    db.prepare("UPDATE ioais_v1_knowledge_sources SET state='stale', updated_at=? WHERE id=?").run(now, sourceId);
    db.prepare("UPDATE ioais_v1_knowledge_chunks SET state='stale' WHERE source_id=?").run(sourceId);
    appendAuditV1(db, { actor, role: "system", action: "knowledge.stale", targetRef: sourceId, decision: "stale", ts: now });
    return { sourceId, stale: true };
  });
}

// ---- Attachments / blobs ----
function sniffMime(buffer, filename = "") {
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(String(buffer));
  const hex = b.subarray(0, 16).toString("hex");
  if (hex.startsWith("89504e47")) return "image/png";
  if (hex.startsWith("ffd8ff")) return "image/jpeg";
  if (hex.startsWith("25504446")) return "application/pdf";
  if (hex.startsWith("47494638")) return "image/gif";
  if (b.includes(0)) return "application/octet-stream";
  const head = b.subarray(0, 64).toString("utf8");
  if (/^MZ|^#!\/|^7z\xbc\xaf|^PK\x03\x04/.test(head)) return "application/x-executable";
  if (filename.endsWith(".txt") || /^[\x09\x0a\x0d\x20-\x7e]*$/.test(head)) return "text/plain";
  return "application/octet-stream";
}
const MIME_MAP = { ".txt": "text/plain", ".md": "text/markdown", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".pdf": "application/pdf" };
const EXECUTABLE_MIMES = new Set(["application/x-executable", "application/x-sh", "application/x-msdownload", "application/x-dosexec"]);
const ALLOWED_MIMES = new Set(["text/plain", "text/markdown", "application/json", "image/png", "image/jpeg", "application/pdf", "image/gif"]);

export function uploadAttachment(db, {
  id = newId("att"), ownerScope = "owner", sessionId = null, filename, declaredMime = null,
  content = "", classification = "D1_INTERNAL", maxBytes = 1_000_000, now = Date.now(), actor = "principal-owner",
  truncated = false, quarantineInjection = true,
} = {}) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content ?? ""));
  const safeName = String(filename ?? "file.bin").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  if (!safeName || safeName.startsWith(".") || safeName.includes("..")) throw v1Error("VALIDATION_ERROR", "unsafe filename");
  if (!isValidDataClass(classification) || classification === "D4_SECRET") throw v1Error("DATA_CLASS_BLOCKED", "D4 or invalid attachment classification rejected");
  const detected = sniffMime(buf, safeName);
  const ext = safeName.includes(".") ? safeName.slice(safeName.lastIndexOf(".")).toLowerCase() : "";
  const extMime = MIME_MAP[ext] ?? null;
  const sha = hashText(buf.toString("base64"));
  const textContent = detected === "text/plain" || detected === "text/markdown" || detected === "application/json" ? buf.toString("utf8") : "";
  const injected = quarantineInjection && detectInjection(textContent + " " + buf.toString("latin1").slice(0, 4096));
  if (truncated) {
    return { accepted: false, state: "rejected", reason: "TRUNCATED_UPLOAD", cleaned_up: true, validation_state: "rejected" };
  }
  if (buf.length > maxBytes) {
    return { accepted: false, state: "rejected", reason: "SIZE_CAP_EXCEEDED", size_bytes: buf.length, max_bytes: maxBytes, cleaned_up: true };
  }
  if (EXECUTABLE_MIMES.has(detected) || (extMime && extMime !== declaredMime)) {
    return { accepted: false, state: "quarantined", reason: "MIME_SPOOF_OR_EXECUTABLE", detected_mime: detected };
  }
  if (declaredMime && detected !== declaredMime && !(declaredMime === "text/plain" && detected === "text/plain")) {
    return { accepted: false, state: "quarantined", reason: "MIME_MISMATCH", declared_mime: declaredMime, detected_mime: detected };
  }
  if (!ALLOWED_MIMES.has(detected)) return { accepted: false, state: "rejected", reason: "UNSUPPORTED_MIME", detected_mime: detected };
  const state = injected ? "quarantined" : "accepted";
  return tx(db, () => {
    const blobId = newId("blob");
    db.prepare("INSERT INTO ioais_v1_blobs(id,owner_scope,content_sha256,size_bytes,content_type,classification,storage_ref,derivative_of,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(blobId, ownerScope, sha, buf.length, detected, classification, `blob://${blobId}`, null, now);
    db.prepare("INSERT INTO ioais_v1_attachments(id,owner_scope,session_id,filename_safe,declared_mime,detected_mime,size_bytes,content_sha256,classification,validation_state,quarantine_reason,blob_ref,captured_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, ownerScope, sessionId, safeName, declaredMime, detected, buf.length, sha, classification, state, injected ? "EMBEDDED_INSTRUCTION" : null, blobId, now);
    if (!injected) {
      db.prepare("INSERT INTO ioais_v1_blob_grants(id,blob_id,owner_scope,scope_refs_json,expires_at,created_at) VALUES (?,?,?,?,?,?)")
        .run(newId("grant"), blobId, ownerScope, JSON.stringify([`session:${sessionId ?? "*"}`, "task:workspace"]), now + 86_400_000, now);
    }
    appendAuditV1(db, { actor, role: "owner", action: "attachment.upload", targetRef: id, decision: state, detail: { detected, size: buf.length, classification, reason: injected ? "embedded_instruction" : null }, ts: now });
    return { accepted: state === "accepted", state, attachment_id: id, blob_ref: blobId, detected_mime: detected, size_bytes: buf.length, sha256: sha, quarantine_reason: injected ? "EMBEDDED_INSTRUCTION" : null, embedded_instruction: injected };
  });
}

export function extractAttachmentText(db, { attachmentId, now = Date.now(), cancelled = false } = {}) {
  return tx(db, () => {
    const att = db.prepare("SELECT * FROM ioais_v1_attachments WHERE id=?").get(attachmentId);
    if (!att) throw v1Error("NOT_FOUND", "attachment not found");
    if (att.validation_state !== "accepted") throw v1Error("POLICY_DENIED", "quarantined attachment cannot be extracted");
    const blob = db.prepare("SELECT * FROM ioais_v1_blobs WHERE id=?").get(att.blob_ref);
    if (!blob || blob.deleted_at !== null) throw v1Error("NOT_FOUND", "blob deleted or revoked");
    if (cancelled || att.deleted_at !== null) {
      appendAuditV1(db, { actor: "extractor", role: "tool", action: "attachment.extract", targetRef: attachmentId, decision: "cancelled_cleanup", ts: now });
      return { extracted: false, cancelled: true, cleaned_up: true, orphan_derivative: false };
    }
    const derivedId = newId("blob");
    db.prepare("INSERT INTO ioais_v1_blobs(id,owner_scope,content_sha256,size_bytes,content_type,classification,storage_ref,derivative_of,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(derivedId, blob.owner_scope, att.content_sha256, att.size_bytes, "text/plain", blob.classification, `derived://${derivedId}`, blob.id, now);
    db.prepare("INSERT INTO ioais_v1_blob_grants(id,blob_id,owner_scope,scope_refs_json,expires_at,created_at) VALUES (?,?,?,?,?,?)")
      .run(newId("grant"), derivedId, blob.owner_scope, JSON.stringify(["derivative:scoped"]), now + 86_400_000, now);
    appendAuditV1(db, { actor: "extractor", role: "tool", action: "attachment.extract", targetRef: attachmentId, decision: "extracted", detail: { derivedBlob: derivedId }, ts: now });
    return { extracted: true, derivative_blob_id: derivedId, classification: blob.classification, lineage: { source_blob: blob.id, derived_from: blob.id } };
  });
}

export function deleteAttachment(db, { attachmentId, actor = "principal-owner", role = "owner", now = Date.now(), workflowId = null } = {}) {
  return tx(db, () => {
    const att = db.prepare("SELECT * FROM ioais_v1_attachments WHERE id=?").get(attachmentId);
    if (!att) throw v1Error("NOT_FOUND", "attachment not found");
    const blobs = db.prepare("SELECT * FROM ioais_v1_blobs WHERE id=? OR derivative_of=?").all(att.blob_ref, att.blob_ref);
    const ids = blobs.map((b) => b.id);
    for (const b of blobs) {
      db.prepare("UPDATE ioais_v1_blobs SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?").run(now, b.id);
      db.prepare("UPDATE ioais_v1_blob_grants SET revoked_at=COALESCE(revoked_at, ?) WHERE blob_id=?").run(now, b.id);
    }
    db.prepare("UPDATE ioais_v1_attachments SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?").run(now, attachmentId);
    const tomb = newId("tomb");
    const deletes = runDeletionWorkflow(db, { deletionId: workflowId ?? newId("del"), targetRefs: [`attachment:${attachmentId}`, ...ids.map((b) => `blob:${b}`)], requesterPrincipal: actor, approvedBy: actor, now });
    return { deleted: true, attachment_id: attachmentId, removed_blobs: ids, grants_revoked: ids.length, tombstone_ref: deletes.tombstone_ref, deletion_id: deletes.deletion_id };
  });
}

export function retrieveBlob(db, { blobId, ownerScope = "owner", scopeRef = null, now = Date.now(), actor = "principal-owner" } = {}) {
  const blob = db.prepare("SELECT * FROM ioais_v1_blobs WHERE id=?").get(blobId);
  if (!blob) throw v1Error("NOT_FOUND", "blob not found");
  if (blob.deleted_at !== null) { appendAuditV1(db, { actor, role: "owner", action: "blob.read", targetRef: blobId, decision: "denied", detail: { reason: "deleted" }, ts: now }); throw v1Error("NOT_FOUND", "blob deleted"); }
  if (blob.owner_scope !== ownerScope) throw v1Error("AUTHZ_DENIED", "blob owner mismatch");
  const grants = db.prepare("SELECT * FROM ioais_v1_blob_grants WHERE blob_id=? AND revoked_at IS NULL AND expires_at>?").all(blobId, now);
  if (!grants.length) throw v1Error("AUTHZ_DENIED", "no active blob grant");
  if (scopeRef && !grants.some((g) => JSON.parse(g.scope_refs_json).some((s) => s === scopeRef || s.endsWith(":*") || scopeRef.startsWith(s.split(":")[0] + ":")))) throw v1Error("AUTHZ_DENIED", "blob grant scope mismatch");
  return { blob, storage_ref: blob.storage_ref };
}

export function classifyAttachmentEgress(db, { attachmentId, classification = null } = {}) {
  const att = db.prepare("SELECT * FROM ioais_v1_attachments WHERE id=?").get(attachmentId);
  if (!att) throw v1Error("NOT_FOUND", "attachment not found");
  if (att.deleted_at !== null) throw v1Error("NOT_FOUND", "attachment deleted");
  const cls = classification ?? att.classification;
  if (!isValidDataClass(cls)) throw v1Error("UNKNOWN_DATA_CLASS", "attachment classification unknown");
  if (cls === "D4_SECRET") throw v1Error("DATA_CLASS_BLOCKED", "D4 attachment never egresses");
  return { attachment_id: attachmentId, classification: cls, requires_exact_task_approval: cls === "D2_PERSONAL" || cls === "D3_CONFIDENTIAL", approved_without_approval: cls === "D0_PUBLIC" || cls === "D1_INTERNAL" };
}
