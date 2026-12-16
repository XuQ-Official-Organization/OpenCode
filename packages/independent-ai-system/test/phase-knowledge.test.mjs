import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { detectStaleness, detectConflicts, checkPermission, markStale } from "../src/knowledge-staleness.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-knowledge-"));
  const store = openStore({ primaryPath: join(d, "p.db") });
  return { d, store };
}

test("staleness detection: age > 30 days marked stale, untrusted needs refresh", () => {
  const { d, store } = setup();
  const now = Date.now();
  const old = now - 40 * 24 * 60 * 60 * 1000;
  store.db.prepare("INSERT INTO ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade) VALUES (?,?,?,?,?,?)").run("src-old", "knowledge://old", "Old", old, "hash1", "trusted");
  store.db.prepare("INSERT INTO ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade) VALUES (?,?,?,?,?,?)").run("src-new", "knowledge://new", "New", now, "hash2", "trusted");
  const stale = detectStaleness(store.db, "src-old", now);
  assert.equal(stale.stale, true);
  assert.equal(stale.ageDays, 40);
  assert.equal(stale.needsRefresh, true);
  const fresh = detectStaleness(store.db, "src-new", now);
  assert.equal(fresh.stale, false);
  assert.equal(fresh.needsRefresh, false);
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("conflict detection: overlapping content from different sources flagged", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade) VALUES (?,?,?,?,?,?)").run("src-a", "knowledge://a", "A", now, "hash-a", "trusted");
  store.db.prepare("INSERT INTO ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade) VALUES (?,?,?,?,?,?)").run("src-b", "knowledge://b", "B", now, "hash-b", "untrusted");
  const text = "The quick brown fox jumps over the lazy dog";
  store.db.prepare("INSERT INTO ioais_knowledge_chunks(id,source_id,chunk_no,text,content_hash,created_at) VALUES (?,?,?,?,?,?)").run("c1", "src-a", 0, text, "chunk-hash-a", now);
  store.db.prepare("INSERT INTO ioais_knowledge_chunks(id,source_id,chunk_no,text,content_hash,created_at) VALUES (?,?,?,?,?,?)").run("c2", "src-b", 0, text, "chunk-hash-b", now);
  const result = detectConflicts(store.db, ["c1", "c2"]);
  assert.equal(result.count, 1);
  assert.equal(result.conflicts[0].reason, "overlapping content from different sources");
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("permission check: owner sees all, viewer sees PUBLIC only, SECRET blocked for non-owner", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade) VALUES (?,?,?,?,?,?)").run("src-1", "knowledge://x", "X", now, "hash", "trusted");
  store.db.prepare("INSERT INTO ioais_knowledge_chunks(id,source_id,chunk_no,text,content_hash,created_at) VALUES (?,?,?,?,?,?)").run("c-secret", "src-1", 0, "secret data", "hash-s", now);
  const ownerAccess = checkPermission(store.db, "c-secret", "owner", "SECRET");
  assert.equal(ownerAccess.canAccess, true);
  const viewerAccess = checkPermission(store.db, "c-secret", "viewer", "SECRET");
  assert.equal(viewerAccess.canAccess, false);
  assert.match(viewerAccess.reason, /cannot access SECRET/);
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("markStale: source downgraded to untrusted", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_knowledge_sources(id,uri,title,fetched_at,content_hash,trust_grade) VALUES (?,?,?,?,?,?)").run("src-mark", "knowledge://mark", "Mark", now, "hash", "trusted");
  const updated = markStale(store.db, "src-mark", now);
  assert.equal(updated.trust_grade, "untrusted");
  assert.equal(updated.last_verified_at, now);
  store.close();
  rmSync(d, { recursive: true, force: true });
});
