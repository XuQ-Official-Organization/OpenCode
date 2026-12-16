// Module 15 — Knowledge & Retrieval: staleness detection, conflict detection, permission-aware access.
// Schema: ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade,last_verified_at)
//         ioais_knowledge_chunks(id,source_id,chunk_no,text,content_hash,created_at)

export function detectStaleness(db, sourceId, now = Date.now()) {
  const source = db.prepare("SELECT * FROM ioais_knowledge_sources WHERE id=?").get(sourceId);
  if (!source) throw new Error("source not found");
  const ageMs = now - source.fetched_at;
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  return {
    sourceId,
    fetchedAt: source.fetched_at,
    ageDays,
    stale: ageDays > 30,
    trustGrade: source.trust_grade,
    needsRefresh: ageDays > 30 || source.trust_grade === "untrusted",
  };
}

export function detectConflicts(db, chunkIds) {
  const chunks = db.prepare(`SELECT * FROM ioais_knowledge_chunks WHERE id IN (${chunkIds.map(() => "?").join(",")})`).all(...chunkIds);
  const conflicts = [];
  for (let i = 0; i < chunks.length; i++) {
    for (let j = i + 1; j < chunks.length; j++) {
      const a = chunks[i], b = chunks[j];
      if (a.source_id !== b.source_id && a.content_hash !== b.content_hash) {
        const overlap = a.text.substring(0, 100) === b.text.substring(0, 100);
        if (overlap) {
          conflicts.push({
            chunkA: a.id,
            chunkB: b.id,
            reason: "overlapping content from different sources",
            sourceA: a.source_id,
            sourceB: b.source_id,
          });
        }
      }
    }
  }
  return { conflicts, count: conflicts.length };
}

export function checkPermission(db, chunkId, actorRole, sensitivityClass) {
  const chunk = db.prepare("SELECT * FROM ioais_knowledge_chunks WHERE id=?").get(chunkId);
  if (!chunk) throw new Error("chunk not found");
  const allowed = {
    owner: ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "SENSITIVE", "SECRET"],
    administrator: ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "SENSITIVE"],
    operator: ["PUBLIC", "INTERNAL"],
    viewer: ["PUBLIC"],
  };
  const canAccess = (allowed[actorRole] ?? []).includes(sensitivityClass);
  return {
    chunkId,
    sensitivityClass,
    actorRole,
    canAccess,
    reason: canAccess ? "role authorized" : `role ${actorRole} cannot access ${sensitivityClass}`,
  };
}

export function markStale(db, sourceId, now = Date.now()) {
  db.prepare("UPDATE ioais_knowledge_sources SET trust_grade='untrusted', last_verified_at=? WHERE id=?").run(now, sourceId);
  return db.prepare("SELECT * FROM ioais_knowledge_sources WHERE id=?").get(sourceId);
}
