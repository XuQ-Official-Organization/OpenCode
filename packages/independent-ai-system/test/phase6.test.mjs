import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { openLedger } from "../src/ledger.mjs";
import { createBackup, restoreWithReplay } from "../src/backup.mjs";
import {
  createMemory, inspectMemory, correctMemory, supersedeMemory, archiveMemory,
  searchMemory, listMemories, tombstoneMemory, purgeMemory, purgeDueMemories,
  expireDueMemories, deletionState, exportMemory, verifyMemoryChain,
  registerKnowledgeSource, ingestModelOutput, verifyKnowledgeSource, retrieveKnowledge, chunkText,
} from "../src/memory.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-p6-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  const ledger = openLedger(join(d, "ledger", "ioais_deletion_ledger.db"));
  return { d, store, db: store.db, ledger };
}
const prov = { source: "test-suite", ref: "case-1" };
let n = 0;
const mem = (db, over = {}) => createMemory(db, {
  title: `Note ${++n}`, body: "alpha bravo charlie", provenance: prov, actor: "owner1", role: "owner", ...over,
});

test("create requires provenance; secrets rejected and never stored", () => {
  const { d, store, db, ledger } = setup();
  assert.throws(() => createMemory(db, { title: "x", body: "y", actor: "o", role: "owner" }), (e) => e.code === "PLAN_INVALID");
  assert.throws(() => mem(db, { body: "api_key = abcdefghijklmnop" }), (e) => e.code === "SECRET_REJECTED");
  assert.throws(() => mem(db, { sensitivityClass: "SECRET" }), (e) => e.code === "PLAN_INVALID");
  const count = db.prepare("SELECT COUNT(*) n FROM ioais_memory_items").get().n;
  assert.equal(count, 0);
  const m = mem(db);
  assert.equal(m.current_revision_no, 1);
  assert.equal(verifyMemoryChain(db, m.id).ok, true);
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("correct/supersede/archive: revision chain linked; search excludes archived & superseded", () => {
  const { d, store, db, ledger } = setup();
  const a = mem(db, { title: "Deployment notes", body: "deploy staging friday" });
  const corrected = correctMemory(db, a.id, { body: "deploy staging saturday", actor: "owner1", role: "owner" });
  assert.equal(corrected.current_revision_no, 2);
  assert.equal(corrected.body, "deploy staging saturday");
  const b = supersedeMemory(db, a.id, { title: "Deployment notes v2", body: "deploy production monday", provenance: prov, actor: "owner1", role: "owner" });
  assert.equal(b.supersedes_id, a.id);
  const old = inspectMemory(db, a.id, { includeRevisions: true });
  assert.equal(old.superseded_by_id, b.id);
  assert.equal(verifyMemoryChain(db, a.id).ok, true);
  assert.equal(verifyMemoryChain(db, b.id).ok, true);
  assert.throws(() => correctMemory(db, a.id, { body: "x", actor: "o", role: "owner" }), (e) => e.code === "INVALID_TRANSITION");
  const hits = searchMemory(db, "deploy");
  assert.deepEqual(hits.map((h) => h.id), [b.id]);
  const c = mem(db, { title: "Old runbook", body: "rollback steps quixotic" });
  archiveMemory(db, c.id, { actor: "owner1", role: "owner" });
  assert.equal(searchMemory(db, "quixotic").length, 0);
  assert.equal(inspectMemory(db, c.id).body.includes("rollback"), true);
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("tombstone: ledger-first, body scrubbed, excluded from search; purge gated by approval; deletion state honest", () => {
  const { d, store, db, ledger } = setup();
  const m = mem(db, { title: "Personal note", body: "zebra confidential body" });
  assert.throws(() => tombstoneMemory(db, ledger, m.id, { actor: "w", role: "worker" }), (e) => e.code === "RBAC_DENIED");
  assert.throws(() => tombstoneMemory(db, null, m.id, { actor: "o", role: "owner" }), (e) => e.code === "DELETION_LEDGER_UNAVAILABLE");
  const t = tombstoneMemory(db, ledger, m.id, { actor: "owner1", role: "owner", backupBoundaryGeneration: "gen-x" });
  assert.equal(t.body, ""); assert.equal(t.title, "(deleted)");
  assert.ok(t.deletionRequestId);
  assert.equal(searchMemory(db, "zebra").length, 0);
  assert.equal(deletionState(db, ledger, m.id).state, "logically_unavailable");
  assert.equal(deletionState(db, ledger, m.id).backupsExpired, false);
  assert.throws(() => purgeMemory(db, ledger, m.id, { actor: "owner1", role: "owner" }), (e) => e.code === "APPROVAL_REQUIRED");
  const purged = purgeMemory(db, ledger, m.id, { actor: "owner1", role: "owner", approvedBy: "owner1" });
  assert.equal(purged.purged, true);
  assert.equal(inspectMemory(db, m.id), null);
  const st = deletionState(db, ledger, m.id);
  assert.equal(st.state, "purged_active"); assert.equal(st.ledgerVerified, true);
  assert.throws(() => exportMemory(db, m.id, { actor: "o", role: "owner" }), /not found/);
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("export warns copies outlive deletion; tombstoned cannot export", () => {
  const { d, store, db, ledger } = setup();
  const m = mem(db);
  const ex = exportMemory(db, m.id, { actor: "owner1", role: "owner" });
  assert.match(ex.warning, /MAY PERSIST BEYOND DELETION/);
  tombstoneMemory(db, ledger, m.id, { actor: "owner1", role: "owner", backupBoundaryGeneration: "g" });
  assert.throws(() => exportMemory(db, m.id, { actor: "owner1", role: "owner" }), (e) => e.code === "INVALID_TRANSITION");
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("retention: episodic expiry tombstones via ledger; purgeDue respects grace + approval", () => {
  const { d, store, db, ledger } = setup();
  const now = 1_700_000_000_000;
  const old = mem(db, { retentionClass: "episodic", expiresAt: now - 1000, now: now - 91 * 86400000 });
  const fresh = mem(db, { retentionClass: "episodic", now });
  const expired = expireDueMemories(db, ledger, { now });
  assert.deepEqual(expired, [old.id]);
  assert.equal(inspectMemory(db, old.id).body, "");
  assert.ok(inspectMemory(db, fresh.id).body.length > 0);
  const purged = purgeDueMemories(db, ledger, { actor: "owner1", role: "owner", approvedBy: "owner1", now });
  assert.equal(purged.length, 1);
  assert.equal(inspectMemory(db, old.id), null);
  // project-retention items never expire (the episodic `fresh` one is due by then)
  const p = mem(db, { now });
  const expiredLater = expireDueMemories(db, ledger, { now: now + 400 * 86400000 });
  assert.ok(!expiredLater.includes(p.id));
  assert.ok(expiredLater.includes(fresh.id));
  assert.ok(inspectMemory(db, p.id).body.length > 0);
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("restore interplay: memory created via lifecycle tombstoned after backup stays deleted after restore replay", () => {
  const { d, store, db, ledger } = setup();
  const m = mem(db, { title: "Restore victim", body: "ghostbody content" });
  createBackup(store, ledger, { generationId: "gen-p6", outPath: join(d, "backups", "gen-p6.db"), now: 1000 });
  tombstoneMemory(db, ledger, m.id, { actor: "owner1", role: "owner", backupBoundaryGeneration: "gen-p6", now: 2000 });
  store.close();
  const res = restoreWithReplay({ backupPath: join(d, "backups", "gen-p6.db"), ledger, targetPath: join(d, "restored", "primary.db"), generationId: "gen-p6", now: 3000 });
  assert.equal(res.servable, true);
  const restored = openStore({ primaryPath: join(d, "restored", "primary.db") });
  const row = inspectMemory(restored.db, m.id);
  assert.equal(row.body, ""); assert.equal(row.title, "(deleted)");
  assert.equal(searchMemory(restored.db, "ghostbody").length, 0);
  restored.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("knowledge: chunked ingestion, attributed retrieval, re-ingest replaces chunks on hash change", () => {
  const { d, store, db, ledger } = setup();
  const long = Array.from({ length: 60 }, (_, i) => `sentence ${i} about photonics`).join(". ");
  const r1 = registerKnowledgeSource(db, { uri: "https://example.test/photonics", title: "Photonics", content: long, actor: "ingest" });
  assert.ok(r1.chunkCount >= 2);
  assert.equal(r1.source.trust_grade, "untrusted");
  const hits = retrieveKnowledge(db, "photonics");
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].uri, "https://example.test/photonics");
  assert.ok(hits[0].snippet.includes("["));
  const r2 = registerKnowledgeSource(db, { uri: "https://example.test/photonics", content: "volcanoes erupt loudly recumbent", actor: "ingest" });
  assert.equal(r2.changed, true);
  assert.equal(retrieveKnowledge(db, "photonics").length, 0);
  assert.equal(retrieveKnowledge(db, "volcanoes").length, 1);
  const chunks = chunkText("word ".repeat(300), { size: 100, overlap: 20 });
  assert.ok(chunks.length > 5); assert.ok(chunks.every((c) => c.length <= 100));
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("knowledge trust: model output only untrusted; promotion requires evidence; minTrust filters", () => {
  const { d, store, db, ledger } = setup();
  const ing = ingestModelOutput(db, { uri: "https://example.test/model-out", content: "quasar pulsar nebula", actor: "worker-1" });
  assert.equal(ing.source.trust_grade, "untrusted");
  assert.equal(retrieveKnowledge(db, "quasar", { minTrust: "trusted" }).length, 0);
  assert.throws(() => verifyKnowledgeSource(db, ing.source.id, { actor: "v1" }), (e) => e.code === "VERIFICATION_REQUIRED");
  const v = verifyKnowledgeSource(db, ing.source.id, { actor: "v1", evidenceRef: "evidence://ev-9", toTrust: "trusted" });
  assert.equal(v.trust_grade, "trusted");
  assert.equal(retrieveKnowledge(db, "quasar", { minTrust: "trusted" }).length, 1);
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("revision chain detects tampering", () => {
  const { d, store, db, ledger } = setup();
  const m = mem(db);
  correctMemory(db, m.id, { body: "second version", actor: "owner1", role: "owner" });
  assert.equal(verifyMemoryChain(db, m.id).ok, true);
  db.prepare("UPDATE ioais_memory_revisions SET prev_hash='deadbeef' WHERE memory_id=? AND revision_no=2").run(m.id);
  const v = verifyMemoryChain(db, m.id);
  assert.equal(v.ok, false);
  store.close(); ledger.close(); rmSync(d, { recursive: true, force: true });
});
