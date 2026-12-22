// Memory & Knowledge lifecycle (Modules 14–15).
// create → inspect → search → correct → supersede → archive → tombstone →
// expire → purge → deletion verification. Provenance + revision chain on
// every change; FTS search excludes archived/tombstoned/superseded.
// Secrets are rejected at write and never stored as ordinary memory (U6/U7).
import { randomUUID } from "node:crypto";
import { canonical, sha256 } from "./db.mjs";
import { appendAudit } from "./audit.mjs";
import { scanSecrets } from "./egress.mjs";
import { recordDeletion, markPurged, verifyLedger } from "./ledger.mjs";

export class MemoryError extends Error {
  constructor(code, message) { super(message); this.name = "MemoryError"; this.code = code; }
}
const err = (code, m) => new MemoryError(code, m);
const DAY_MS = 86400000;
// O1 defaults (Owner confirmation pending; documented in MASTER_CHECKLIST).
export const RETENTION_DEFAULTS = { project: null, episodic: 90 * DAY_MS, audit: 180 * DAY_MS };
export const TRUST_ORDER = { untrusted: 0, reviewed: 1, trusted: 2 };
const WRITE_ROLES = new Set(["owner", "administrator", "operator"]);
const DESTRUCTIVE_ROLES = new Set(["owner", "administrator"]);

function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
}
function requireRole(role, allowed) {
  if (!allowed.has(role)) throw err("RBAC_DENIED", `role ${role ?? "(none)"} may not perform this operation`);
}
function assertNoSecrets(...texts) {
  for (const t of texts) if (t && scanSecrets(String(t)).length)
    throw err("SECRET_REJECTED", "secret-shaped content is never stored as memory");
}
function rebuildMemoryFts(db) {
  db.exec("INSERT INTO ioais_memory_fts(ioais_memory_fts) VALUES('rebuild')");
}
function payloadHash({ title, body, sensitivityClass, kind }) {
  return sha256(canonical({ title, body, sensitivityClass, kind }));
}
function lastRevision(db, memoryId) {
  return db.prepare("SELECT * FROM ioais_memory_revisions WHERE memory_id=? ORDER BY revision_no DESC LIMIT 1").get(memoryId) ?? null;
}
function addRevision(db, { memoryId, changeKind, actor, summary, hash, now }) {
  const prev = lastRevision(db, memoryId);
  const no = (prev?.revision_no ?? 0) + 1;
  const id = `mrev-${randomUUID()}`;
  db.prepare("INSERT INTO ioais_memory_revisions(id,memory_id,revision_no,change_kind,actor,summary,payload_hash,prev_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, memoryId, no, changeKind, actor, summary ?? null, hash, prev ? prev.payload_hash : "", now);
  return { id, revisionNo: no };
}
function requireItem(db, id) {
  const row = db.prepare("SELECT * FROM ioais_memory_items WHERE id=?").get(id);
  if (!row) throw err("PLAN_INVALID", `memory item ${id} not found`);
  return row;
}
function requireLive(row, what = "mutate") {
  if (row.tombstoned_at) throw err("INVALID_TRANSITION", `cannot ${what} a tombstoned memory`);
}

// ---------- create / inspect ----------
export function createMemory(db, {
  id = `mem-${randomUUID()}`, projectId = null, kind = "note", title, body,
  sourceRef = null, provenance, sensitivityClass = "INTERNAL", retentionClass = "project",
  expiresAt = undefined, actor, role = "operator", now = Date.now(),
} = {}) {
  requireRole(role, WRITE_ROLES);
  if (!title || !body) throw err("PLAN_INVALID", "title and body required");
  if (!provenance || !(provenance.source || provenance.sourceRef))
    throw err("PLAN_INVALID", "provenance with source/sourceRef is required for every memory");
  if (!["PUBLIC", "INTERNAL", "CONFIDENTIAL"].includes(sensitivityClass))
    throw err("PLAN_INVALID", `sensitivityClass ${sensitivityClass} not storable as memory (SECRET/SENSITIVE never stored)`);
  if (!(retentionClass in RETENTION_DEFAULTS)) throw err("PLAN_INVALID", `unknown retentionClass ${retentionClass}`);
  assertNoSecrets(title, body, JSON.stringify(provenance));
  const resolvedExpiry = expiresAt !== undefined ? expiresAt
    : (RETENTION_DEFAULTS[retentionClass] ? now + RETENTION_DEFAULTS[retentionClass] : null);
  return tx(db, () => {
    db.prepare(`INSERT INTO ioais_memory_items(id,project_id,kind,title,body,source_ref,provenance_json,sensitivity_class,retention_class,current_revision_no,created_at,updated_at,expires_at)
      VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)`)
      .run(id, projectId, kind, title, body, sourceRef, JSON.stringify(provenance), sensitivityClass, retentionClass, now, now, resolvedExpiry);
    const rev = addRevision(db, { memoryId: id, changeKind: "create", actor, summary: "created", hash: payloadHash({ title, body, sensitivityClass, kind }), now });
    rebuildMemoryFts(db);
    appendAudit(db, { actor, role, action: "memory.create", targetRef: id, detail: { kind, sensitivityClass, revision: rev.revisionNo }, ts: now });
    return { ...requireItem(db, id), revisionId: rev.id };
  });
}

export function inspectMemory(db, id, { includeRevisions = false } = {}) {
  const row = db.prepare("SELECT * FROM ioais_memory_items WHERE id=?").get(id);
  if (!row) return null;
  const out = { ...row, tombstoned: Boolean(row.tombstoned_at), archived: Boolean(row.archived_at), superseded: Boolean(row.superseded_by_id) };
  if (includeRevisions)
    out.revisions = db.prepare("SELECT * FROM ioais_memory_revisions WHERE memory_id=? ORDER BY revision_no").all(id);
  return out;
}
export function listMemories(db, { projectId = null, status = "active" } = {}) {
  const where = [], args = [];
  if (projectId) { where.push("project_id=?"); args.push(projectId); }
  if (status === "active") where.push("tombstoned_at IS NULL", "archived_at IS NULL", "superseded_by_id IS NULL");
  else if (status === "archived") where.push("tombstoned_at IS NULL", "archived_at IS NOT NULL");
  else if (status === "tombstoned") where.push("tombstoned_at IS NOT NULL");
  const sql = `SELECT * FROM ioais_memory_items${where.length ? " WHERE " + where.join(" AND ") : ""} ORDER BY updated_at DESC`;
  return db.prepare(sql).all(...args);
}

// ---------- correct / supersede / archive ----------
export function correctMemory(db, id, { title, body, actor, role = "operator", summary = "corrected", provenance, now = Date.now() } = {}) {
  requireRole(role, WRITE_ROLES);
  if (!actor) throw err("PLAN_INVALID", "actor required");
  return tx(db, () => {
    const row = requireItem(db, id);
    requireLive(row, "correct");
    if (row.archived_at) throw err("INVALID_TRANSITION", "cannot correct archived memory; create a superseding item");
    const nextTitle = title ?? row.title, nextBody = body ?? row.body;
    assertNoSecrets(nextTitle, nextBody, provenance ? JSON.stringify(provenance) : "");
    const prov = provenance ? JSON.stringify(provenance) : row.provenance_json;
    if (provenance && !(provenance.source || provenance.sourceRef))
      throw err("PLAN_INVALID", "provenance.source required when provenance is supplied");
    db.prepare("UPDATE ioais_memory_items SET title=?, body=?, provenance_json=?, current_revision_no=current_revision_no+1, updated_at=? WHERE id=?")
      .run(nextTitle, nextBody, prov, now, id);
    const rev = addRevision(db, { memoryId: id, changeKind: "correct", actor, summary, hash: payloadHash({ title: nextTitle, body: nextBody, sensitivityClass: row.sensitivity_class, kind: row.kind }), now });
    rebuildMemoryFts(db);
    appendAudit(db, { actor, role, action: "memory.correct", targetRef: id, detail: { revision: rev.revisionNo }, ts: now });
    return { ...requireItem(db, id), revisionId: rev.id };
  });
}

export function supersedeMemory(db, oldId, {
  title, body, kind, sensitivityClass, sourceRef = null, provenance,
  actor, role = "operator", now = Date.now(),
} = {}) {
  requireRole(role, WRITE_ROLES);
  return tx(db, () => {
    const old = requireItem(db, oldId);
    requireLive(old, "supersede");
    if (old.superseded_by_id) throw err("INVALID_TRANSITION", "memory already superseded");
    if (!title || !body) throw err("PLAN_INVALID", "title and body required for superseding item");
    if (!provenance || !(provenance.source || provenance.sourceRef))
      throw err("PLAN_INVALID", "provenance with source/sourceRef required");
    assertNoSecrets(title, body, JSON.stringify(provenance));
    const newId = `mem-${randomUUID()}`;
    const klass = sensitivityClass ?? old.sensitivity_class;
    db.prepare(`INSERT INTO ioais_memory_items(id,project_id,kind,title,body,source_ref,provenance_json,sensitivity_class,retention_class,supersedes_id,current_revision_no,created_at,updated_at,expires_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?)`)
      .run(newId, old.project_id, kind ?? old.kind, title, body, sourceRef, JSON.stringify(provenance), klass, old.retention_class, oldId, now, now, old.expires_at);
    addRevision(db, { memoryId: newId, changeKind: "supersede", actor, summary: `supersedes ${oldId}`, hash: payloadHash({ title, body, sensitivityClass: klass, kind: kind ?? old.kind }), now });
    db.prepare("UPDATE ioais_memory_items SET superseded_by_id=?, archived_at=?, current_revision_no=current_revision_no+1, updated_at=? WHERE id=?")
      .run(newId, old.archived_at ?? now, now, oldId);
    addRevision(db, { memoryId: oldId, changeKind: "supersede", actor, summary: `superseded by ${newId}`, hash: sha256(`superseded:${newId}`), now });
    rebuildMemoryFts(db);
    appendAudit(db, { actor, role, action: "memory.supersede", targetRef: oldId, detail: { supersededBy: newId }, ts: now });
    return { ...requireItem(db, newId), supersedesId: oldId };
  });
}

export function archiveMemory(db, id, { actor, role = "operator", reason = "archived", now = Date.now() } = {}) {
  requireRole(role, WRITE_ROLES);
  return tx(db, () => {
    const row = requireItem(db, id);
    requireLive(row, "archive");
    if (row.archived_at) throw err("INVALID_TRANSITION", "memory already archived");
    db.prepare("UPDATE ioais_memory_items SET archived_at=?, current_revision_no=current_revision_no+1, updated_at=? WHERE id=?").run(now, now, id);
    const rev = addRevision(db, { memoryId: id, changeKind: "archive", actor, summary: reason, hash: sha256(canonical({ archived: id, at: now })), now });
    rebuildMemoryFts(db);
    appendAudit(db, { actor, role, action: "memory.archive", targetRef: id, detail: { revision: rev.revisionNo }, ts: now });
    return requireItem(db, id);
  });
}

// ---------- search ----------
function ftsQuery(q) {
  const terms = String(q).match(/[\p{L}\p{N}_-]+/gu) ?? [];
  if (!terms.length) return null;
  return terms.map((t) => `"${t.replace(/"/g, "")}"`).join(" AND ");
}
export function searchMemory(db, q, { projectId = null, limit = 20 } = {}) {
  rebuildMemoryFts(db);
  const match = ftsQuery(q);
  const filters = ["m.tombstoned_at IS NULL", "m.archived_at IS NULL", "m.superseded_by_id IS NULL"];
  const args = [];
  if (projectId) { filters.push("m.project_id=?"); args.push(projectId); }
  if (!match) {
    const sql = `SELECT m.* FROM ioais_memory_items m WHERE ${filters.join(" AND ")} ORDER BY m.updated_at DESC LIMIT ?`;
    return db.prepare(sql).all(...args, Math.min(limit, 100));
  }
  const sql = `SELECT m.id, m.project_id, m.kind, m.title, m.body, m.sensitivity_class, m.current_revision_no,
      snippet(ioais_memory_fts, 1, '[', ']', '…', 12) AS snippet, bm25(ioais_memory_fts) AS rank
    FROM ioais_memory_fts JOIN ioais_memory_items m ON m.rowid = ioais_memory_fts.rowid
    WHERE ioais_memory_fts MATCH ? AND ${filters.join(" AND ")}
    ORDER BY rank LIMIT ?`;
  return db.prepare(sql).all(match, ...args, Math.min(limit, 100));
}

// ---------- tombstone / expire / purge / verification ----------
function tombstoneInTx(db, row, { actor, role, deletionRequestId, now, purgeGraceMs, summary }) {
  const purgeAfter = now + (purgeGraceMs ?? 0);
  db.prepare("UPDATE ioais_memory_items SET tombstoned_at=?, body='', title='(deleted)', purge_after=?, current_revision_no=current_revision_no+1, updated_at=? WHERE id=?")
    .run(now, purgeAfter, now, row.id);
  const rev = addRevision(db, { memoryId: row.id, changeKind: "tombstone", actor, summary, hash: sha256(`tombstone:${row.id}:${deletionRequestId}`), now });
  rebuildMemoryFts(db);
  appendAudit(db, { actor, role, action: "memory.tombstone", targetRef: row.id, detail: { deletionRequestId, revision: rev.revisionNo }, ts: now });
  return rev;
}

// Ledger is written first (separate DB): if the primary update then fails,
// the ledger still records a pending deletion — fail-closed direction.
export function tombstoneMemory(db, ledger, id, {
  actor, role = "owner", deletionRequestId = `del-${randomUUID()}`,
  backupBoundaryGeneration = "unknown", purgeGraceMs = 0, now = Date.now(),
} = {}) {
  requireRole(role, DESTRUCTIVE_ROLES);
  if (!ledger || !verifyLedger(ledger).ok) throw err("DELETION_LEDGER_UNAVAILABLE", "independent deletion ledger required and must verify");
  const row = requireItem(db, id);
  if (row.tombstoned_at) throw err("INVALID_TRANSITION", "memory already tombstoned");
  const revisionIds = db.prepare("SELECT id FROM ioais_memory_revisions WHERE memory_id=? ORDER BY revision_no").all(id).map((r) => r.id);
  const ledgerRow = recordDeletion(ledger, { deletionRequestId, memoryId: id, revisionIds, actor, backupBoundaryGeneration, now });
  tx(db, () => {
    const fresh = requireItem(db, id);
    if (fresh.tombstoned_at) throw err("INVALID_TRANSITION", "memory already tombstoned");
    tombstoneInTx(db, fresh, { actor, role, deletionRequestId, now, purgeGraceMs, summary: "tombstoned by owner" });
  });
  return { ...requireItem(db, id), deletionRequestId, ledgerSeq: ledgerRow.ledger_seq };
}

export function expireDueMemories(db, ledger, { actor = "system/retention", role = "owner", now = Date.now(), purgeGraceMs = 0 } = {}) {
  if (!ledger || !verifyLedger(ledger).ok) throw err("DELETION_LEDGER_UNAVAILABLE", "ledger required for retention expiry");
  const due = db.prepare("SELECT id FROM ioais_memory_items WHERE expires_at IS NOT NULL AND expires_at<=? AND tombstoned_at IS NULL").all(now);
  const out = [];
  for (const { id } of due) {
    const deletionRequestId = `del-exp-${randomUUID()}`;
    const revisionIds = db.prepare("SELECT id FROM ioais_memory_revisions WHERE memory_id=? ORDER BY revision_no").all(id).map((r) => r.id);
    recordDeletion(ledger, { deletionRequestId, memoryId: id, revisionIds, actor, backupBoundaryGeneration: "retention-sweep", now });
    tx(db, () => {
      const fresh = requireItem(db, id);
      if (!fresh.tombstoned_at) tombstoneInTx(db, fresh, { actor, role, deletionRequestId, now, purgeGraceMs, summary: "retention expired" });
    });
    out.push(id);
  }
  return out;
}

export function purgeMemory(db, ledger, id, { actor, role = "owner", approvedBy, now = Date.now() } = {}) {
  requireRole(role, DESTRUCTIVE_ROLES);
  if (!approvedBy) throw err("APPROVAL_REQUIRED", "purge requires explicit per-item/batch approval (O3)");
  if (!ledger || !verifyLedger(ledger).ok) throw err("DELETION_LEDGER_UNAVAILABLE", "independent deletion ledger required");
  const row = db.prepare("SELECT * FROM ioais_memory_items WHERE id=?").get(id);
  if (!row) {
    const rec = ledger.db.prepare("SELECT purge_status FROM deletion_ledger WHERE memory_id=? ORDER BY ledger_seq DESC LIMIT 1").get(id);
    if (rec?.purge_status === "purged_active") return { memoryId: id, alreadyPurged: true };
    throw err("PLAN_INVALID", `memory item ${id} not found`);
  }
  if (!row.tombstoned_at) throw err("INVALID_TRANSITION", "only tombstoned memory may be purged");
  if (row.purge_after !== null && row.purge_after > now) throw err("INVALID_TRANSITION", "purge grace period has not elapsed");
  tx(db, () => {
    db.prepare("UPDATE ioais_memory_items SET supersedes_id=NULL WHERE supersedes_id=?").run(id);
    db.prepare("DELETE FROM ioais_memory_revisions WHERE memory_id=?").run(id);
    db.prepare("DELETE FROM ioais_memory_items WHERE id=?").run(id);
    rebuildMemoryFts(db);
    appendAudit(db, { actor, role, action: "memory.purge", targetRef: id, detail: { approvedBy }, ts: now });
  });
  const rec = ledger.db.prepare("SELECT deletion_request_id FROM deletion_ledger WHERE memory_id=? ORDER BY ledger_seq DESC LIMIT 1").get(id);
  if (rec) markPurged(ledger, rec.deletion_request_id, now);
  return { memoryId: id, purged: true, deletionRequestId: rec?.deletion_request_id ?? null };
}

export function purgeDueMemories(db, ledger, { actor, role = "owner", approvedBy, now = Date.now(), limit = 100 } = {}) {
  if (!approvedBy) throw err("APPROVAL_REQUIRED", "batch purge requires explicit approval (O3)");
  const due = db.prepare("SELECT id FROM ioais_memory_items WHERE tombstoned_at IS NOT NULL AND (purge_after IS NULL OR purge_after<=?) ORDER BY tombstoned_at LIMIT ?").all(now, limit);
  return due.map((r) => purgeMemory(db, ledger, r.id, { actor, role, approvedBy, now }));
}

// States: logically_unavailable → purged_active → backups_expired → verified.
// backups_expired is never claimed locally (no universal-erasure claim).
export function deletionState(db, ledger, memoryId) {
  const row = db.prepare("SELECT * FROM ioais_memory_items WHERE id=?").get(memoryId);
  const rec = ledger?.db.prepare("SELECT * FROM deletion_ledger WHERE memory_id=? ORDER BY ledger_seq DESC LIMIT 1").get(memoryId) ?? null;
  const logicallyUnavailable = Boolean(row?.tombstoned_at && row.body === "") || (!row && Boolean(rec));
  const purgedActive = rec?.purge_status === "purged_active";
  const state = purgedActive && !row ? "purged_active" : logicallyUnavailable ? "logically_unavailable" : row ? "active" : rec ? "purged_active" : "unknown";
  return {
    memoryId, state, logicallyUnavailable, purgedActive, backupsExpired: false,
    ledgerVerified: ledger ? verifyLedger(ledger).ok : false,
    deletionRequestId: rec?.deletion_request_id ?? null,
    note: "backups_expired/verified cannot be claimed from this node alone; old backups are neutralized at restore by ledger replay",
  };
}

export function exportMemory(db, id, { actor, role = "operator" } = {}) {
  requireRole(role, WRITE_ROLES);
  const row = requireItem(db, id);
  if (row.tombstoned_at) throw err("INVALID_TRANSITION", "tombstoned memory has no exportable body");
  appendAudit(db, { actor, role, action: "memory.export", targetRef: id, detail: {}, ts: Date.now() });
  return {
    item: row,
    warning: "EXPORTED DATA MAY PERSIST BEYOND DELETION. Deletion covers this store and ledger-replayed restores; exported copies are the exporter's responsibility.",
  };
}

// Revision chain linkage: contiguous numbers, prev_hash == previous payload_hash.
export function verifyMemoryChain(db, memoryId) {
  const revs = db.prepare("SELECT * FROM ioais_memory_revisions WHERE memory_id=? ORDER BY revision_no").all(memoryId);
  if (!revs.length) return { ok: false, reason: "no revisions" };
  let prevHash = "";
  for (let i = 0; i < revs.length; i++) {
    if (revs[i].revision_no !== i + 1) return { ok: false, atRevision: revs[i].revision_no, reason: "non-contiguous revision numbering" };
    if (revs[i].prev_hash !== prevHash) return { ok: false, atRevision: revs[i].revision_no, reason: "prev_hash discontinuity" };
    prevHash = revs[i].payload_hash;
  }
  return { ok: true, count: revs.length };
}

// ---------- knowledge ingestion ----------
export function chunkText(text, { size = 800, overlap = 120 } = {}) {
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];
  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) {
      const breakAt = clean.lastIndexOf(" ", end);
      if (breakAt > start) end = breakAt;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks.filter(Boolean);
}

export function registerKnowledgeSource(db, {
  id = `src-${randomUUID()}`, uri, title = null, content, trustGrade = "untrusted",
  actor, now = Date.now(),
} = {}) {
  if (!uri || content === undefined || content === null) throw err("PLAN_INVALID", "uri and content required");
  if (!(trustGrade in TRUST_ORDER)) throw err("PLAN_INVALID", `unknown trustGrade ${trustGrade}`);
  assertNoSecrets(String(content).slice(0, 200000));
  const contentHash = sha256(String(content));
  const chunks = chunkText(String(content));
  return tx(db, () => {
    const existing = db.prepare("SELECT * FROM ioais_knowledge_sources WHERE uri=?").get(uri);
    let sourceId = id, changed = true;
    if (existing) {
      sourceId = existing.id; changed = existing.content_hash !== contentHash;
      db.prepare("UPDATE ioais_knowledge_sources SET title=?, fetched_at=?, content_hash=? WHERE id=?").run(title ?? existing.title, now, contentHash, sourceId);
      db.prepare("DELETE FROM ioais_knowledge_fts WHERE rowid IN (SELECT rowid FROM ioais_knowledge_chunks WHERE source_id=?)").run(sourceId);
      db.prepare("DELETE FROM ioais_knowledge_chunks WHERE source_id=?").run(sourceId);
    } else {
      db.prepare("INSERT INTO ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade) VALUES (?,?,?,?,?,?)")
        .run(sourceId, uri, title, now, contentHash, trustGrade);
    }
    chunks.forEach((text, i) => {
      const cid = `kch-${randomUUID()}`;
      const info = db.prepare("INSERT INTO ioais_knowledge_chunks(id,source_id,chunk_no,text,content_hash,created_at) VALUES (?,?,?,?,?,?)")
        .run(cid, sourceId, i + 1, text, sha256(text), now);
      db.prepare("INSERT INTO ioais_knowledge_fts(rowid,text) VALUES (?,?)").run(Number(info.lastInsertRowid), text);
    });
    appendAudit(db, { actor: actor ?? "system/ingest", role: "operator", action: "knowledge.register", targetRef: sourceId, detail: { uri, chunks: chunks.length, changed, trustGrade }, ts: now });
    return { source: db.prepare("SELECT * FROM ioais_knowledge_sources WHERE id=?").get(sourceId), chunkCount: chunks.length, changed };
  });
}

// Unverified model output enters ONLY as untrusted knowledge.
export function ingestModelOutput(db, { uri, content, actor, now = Date.now() } = {}) {
  return registerKnowledgeSource(db, { uri, title: "model output (unverified)", content, trustGrade: "untrusted", actor, now });
}

export function verifyKnowledgeSource(db, id, { actor, evidenceRef, toTrust = "trusted", now = Date.now() } = {}) {
  if (!evidenceRef) throw err("VERIFICATION_REQUIRED", "evidence reference required to trust a source");
  if (!(toTrust in TRUST_ORDER)) throw err("PLAN_INVALID", `unknown trust grade ${toTrust}`);
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_knowledge_sources WHERE id=?").get(id);
    if (!row) throw err("PLAN_INVALID", "knowledge source not found");
    db.prepare("UPDATE ioais_knowledge_sources SET trust_grade=?, last_verified_at=? WHERE id=?").run(toTrust, now, id);
    appendAudit(db, { actor, role: "verifier", action: "knowledge.verify", targetRef: id, detail: { evidenceRef, toTrust }, ts: now });
    return db.prepare("SELECT * FROM ioais_knowledge_sources WHERE id=?").get(id);
  });
}

export function retrieveKnowledge(db, q, { limit = 10, minTrust = null } = {}) {
  const match = ftsQuery(q);
  if (!match) return [];
  const rows = db.prepare(`SELECT s.id AS sourceId, s.uri, s.title, s.trust_grade, c.chunk_no,
      snippet(ioais_knowledge_fts, 0, '[', ']', '…', 12) AS snippet, bm25(ioais_knowledge_fts) AS rank
    FROM ioais_knowledge_fts JOIN ioais_knowledge_chunks c ON c.rowid = ioais_knowledge_fts.rowid
    JOIN ioais_knowledge_sources s ON s.id = c.source_id
    WHERE ioais_knowledge_fts MATCH ? ORDER BY rank LIMIT ?`).all(match, Math.min(limit * 4, 200));
  return rows.filter((r) => !minTrust || (TRUST_ORDER[r.trust_grade] ?? -1) >= TRUST_ORDER[minTrust]).slice(0, limit);
}
