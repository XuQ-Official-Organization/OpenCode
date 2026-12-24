import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdir, readFile } from "node:fs/promises";
import ts from "typescript";
import { webcrypto } from "node:crypto";

globalThis.crypto ??= webcrypto;

class SQLiteD1Statement {
  constructor(database, sql, values = []) {
    this.database = database;
    this.sql = sql;
    this.values = values;
  }
  bind(...values) { return new SQLiteD1Statement(this.database, this.sql, values); }
  all() { return { results: this.database.prepare(this.sql).all(...this.values) }; }
  first() { return this.database.prepare(this.sql).get(...this.values) ?? null; }
  run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}

class SQLiteD1 {
  constructor(database) { this.database = database; }
  prepare(sql) { return new SQLiteD1Statement(this.database, sql); }
  batch(statements) {
    this.database.exec("BEGIN");
    try {
      const results = statements.map((statement) => statement.run());
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

async function createHarness({ withoutSearchIndex = false } = {}) {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  const migrationDirectory = new URL("../migrations/", import.meta.url);
  const names = (await readdir(migrationDirectory))
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  for (const name of names) {
    if (withoutSearchIndex && name === "0025_knowledge_search_tokens.sql") continue;
    database.exec(await readFile(new URL(name, migrationDirectory), "utf8"));
  }
  const source = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  return { database, env: { DB: new SQLiteD1(database) }, service };
}

function insertDocument(database, input) {
  database.prepare(
    "INSERT INTO knowledge_documents (id, owner_id, title, description, content, source_type, status, tags_json, current_version) VALUES (?, ?, ?, ?, ?, 'note', 'draft', ?, 1)"
  ).run(input.id, input.ownerId, input.title, input.description ?? "", input.content ?? "", JSON.stringify(input.tags ?? []));
}

test("Knowledge backfill is bounded, resumable, owner-isolated, and verifies zero-token documents", async () => {
  const { database, env, service } = await createHarness();
  try {
    insertDocument(database, { id: "a-1", ownerId: "owner-a", title: "Café alpha", content: "alpha beta" });
    insertDocument(database, { id: "a-2", ownerId: "owner-a", title: "Alpha guide", tags: ["operations"] });
    insertDocument(database, { id: "a-3", ownerId: "owner-a", title: "!!!" });
    insertDocument(database, { id: "b-1", ownerId: "owner-b", title: "Private beta" });

    const first = await service.backfillKnowledgeSearchIndex(env, "owner-a", "", 2);
    assert.equal(first.processed, 2);
    assert.equal(first.complete, false);
    assert.equal(first.next_cursor, "a-2");
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-a")).ready, false);

    const second = await service.backfillKnowledgeSearchIndex(env, "owner-a", first.next_cursor, 2);
    assert.equal(second.processed, 1);
    assert.equal(second.complete, true);
    const tokensA = database.prepare("SELECT owner_id, document_id, token FROM knowledge_search_tokens WHERE owner_id = ? ORDER BY document_id, token").all("owner-a");
    assert.ok(tokensA.length > 0);
    assert.ok(tokensA.every((row) => row.owner_id === "owner-a"));
    assert.equal(database.prepare("SELECT token_count FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ?").get("owner-a", "a-3").token_count, 0);

    const verifyFirst = await service.verifyKnowledgeSearchIndex(env, "owner-a", "", 2);
    assert.equal(verifyFirst.checked, 2);
    assert.equal(verifyFirst.complete, false);
    const verifySecond = await service.verifyKnowledgeSearchIndex(env, "owner-a", verifyFirst.next_cursor, 2);
    assert.equal(verifySecond.checked, 1);
    assert.equal(verifySecond.complete, true);
    assert.deepEqual(await service.getKnowledgeSearchIndexStatus(env, "owner-a"), {
      total_documents: 3, verified_documents: 3, pending_documents: 0, ready: true
    });
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-b")).ready, false);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM knowledge_search_tokens WHERE owner_id = ?").get("owner-b").count, 0);
  } finally {
    database.close();
  }
});

test("Knowledge indexed search ranks title above tags, description, and body and preserves owner scope", async () => {
  const { database, env, service } = await createHarness();
  try {
    insertDocument(database, { id: "title-hit", ownerId: "owner-a", title: "Quartz", content: "" });
    insertDocument(database, { id: "tag-hit", ownerId: "owner-a", title: "Other note", tags: ["quartz"] });
    insertDocument(database, { id: "description-hit", ownerId: "owner-a", title: "Another note", description: "quartz" });
    insertDocument(database, { id: "body-hit", ownerId: "owner-a", title: "Body note", content: "quartz" });
    insertDocument(database, { id: "private-hit", ownerId: "owner-b", title: "Quartz private" });

    await service.backfillKnowledgeSearchIndex(env, "owner-a", "", 10);
    await service.verifyKnowledgeSearchIndex(env, "owner-a", "", 10);
    const results = await service.listKnowledgeDocuments(env, "owner-a", "quartz", null, 20);
    assert.deepEqual(results.map((row) => row.id), ["title-hit", "tag-hit", "description-hit", "body-hit"]);
    assert.ok(results.every((row) => row.owner_id === "owner-a"));
  } finally {
    database.close();
  }
});

test("Knowledge search falls back to LIKE when a new document makes the owner index unready", async () => {
  const { database, env, service } = await createHarness();
  try {
    insertDocument(database, { id: "indexed", ownerId: "owner-a", title: "Baseline guide", content: "nothing here" });
    await service.backfillKnowledgeSearchIndex(env, "owner-a", "", 10);
    await service.verifyKnowledgeSearchIndex(env, "owner-a", "", 10);
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-a")).ready, true);

    insertDocument(database, { id: "new-doc", ownerId: "owner-a", title: "New Needle reference", content: "needlework" });
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-a")).ready, false);
    const results = await service.listKnowledgeDocuments(env, "owner-a", "needle", null, 20);
    assert.deepEqual(results.map((row) => row.id), ["new-doc"]);
  } finally {
    database.close();
  }
});

test("Knowledge create and content update atomically reset exact-index verification", async () => {
  const { database, env, service } = await createHarness();
  try {
    const created = await service.createKnowledgeDocument(env, "owner-a", "owner-a", {
      title: "Operational runbook", description: "Initial", content: "alpha beta", tags: ["ops"]
    });
    const marker = database.prepare("SELECT indexed_version, token_count, verified_at FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ?").get("owner-a", created.id);
    assert.equal(marker.indexed_version, 1);
    assert.ok(marker.token_count > 0);
    assert.equal(marker.verified_at, null);

    await service.verifyKnowledgeSearchIndex(env, "owner-a", "", 10);
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-a")).ready, true);

    const updated = await service.updateKnowledgeDocument(env, "owner-a", "owner-a", created.id, { content: "gamma delta" });
    assert.equal(updated.current_version, 2);
    const nextMarker = database.prepare("SELECT indexed_version, verified_at FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ?").get("owner-a", created.id);
    assert.equal(nextMarker.indexed_version, 2);
    assert.equal(nextMarker.verified_at, null);
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-a")).ready, false);
    const tokens = database.prepare("SELECT token FROM knowledge_search_tokens WHERE owner_id = ? AND document_id = ? ORDER BY token").all("owner-a", created.id);
    assert.deepEqual(tokens.map((row) => row.token), ["delta", "gamma", "initial", "operational", "ops", "runbook"]);
    assert.ok(!tokens.some((row) => ["alpha", "beta"].includes(row.token)), "old content tokens must be removed");
  } finally {
    database.close();
  }
});

test("Knowledge token and marker tables reject cross-owner writes", async () => {
  const { database } = await createHarness();
  try {
    insertDocument(database, { id: "owner-a-doc", ownerId: "owner-a", title: "Alpha" });
    assert.throws(() => database.prepare(
      "INSERT INTO knowledge_search_tokens (owner_id, document_id, token) VALUES (?, ?, ?)"
    ).run("owner-b", "owner-a-doc", "alpha"), /knowledge search token owner mismatch/);
    assert.throws(() => database.prepare(
      "INSERT INTO knowledge_search_index_documents (owner_id, document_id, indexed_version, token_count) VALUES (?, ?, ?, ?)"
    ).run("owner-b", "owner-a-doc", 1, 1), /knowledge search index document owner mismatch/);
  } finally {
    database.close();
  }
});

test("Knowledge derived token and verification rows cascade with their source document", async () => {
  const { database, env, service } = await createHarness();
  try {
    insertDocument(database, { id: "cascade-doc", ownerId: "owner-a", title: "Cascade test", content: "remove me" });
    await service.backfillKnowledgeSearchIndex(env, "owner-a", "", 10);
    await service.verifyKnowledgeSearchIndex(env, "owner-a", "", 10);
    assert.ok(database.prepare("SELECT COUNT(*) AS count FROM knowledge_search_tokens WHERE owner_id = ? AND document_id = ?").get("owner-a", "cascade-doc").count > 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ?").get("owner-a", "cascade-doc").count, 1);
    database.prepare("DELETE FROM knowledge_documents WHERE id = ? AND owner_id = ?").run("cascade-doc", "owner-a");
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM knowledge_search_tokens WHERE owner_id = ? AND document_id = ?").get("owner-a", "cascade-doc").count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ?").get("owner-a", "cascade-doc").count, 0);
  } finally {
    database.close();
  }
});

test("restored Knowledge documents remain unready until bounded rebuild and exact verification", async () => {
  const { database, env, service } = await createHarness();
  try {
    // Simulate the portable restore engine inserting an authoritative document without derived rows.
    insertDocument(database, { id: "restored-doc", ownerId: "owner-a", title: "Restored knowledge", content: "rebuild required" });
    assert.deepEqual(await service.getKnowledgeSearchIndexStatus(env, "owner-a"), {
      total_documents: 1, verified_documents: 0, pending_documents: 1, ready: false
    });
    await service.backfillKnowledgeSearchIndex(env, "owner-a", "", 10);
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-a")).ready, false);
    await service.verifyKnowledgeSearchIndex(env, "owner-a", "", 10);
    assert.equal((await service.getKnowledgeSearchIndexStatus(env, "owner-a")).ready, true);
  } finally {
    database.close();
  }
});

test("Knowledge create, update, and LIKE search remain available when migration 0025 is absent or rolled back", async () => {
  const { database, env, service } = await createHarness({ withoutSearchIndex: true });
  try {
    const created = await service.createKnowledgeDocument(env, "owner-a", "owner-a", {
      title: "Legacy-safe document", content: "portable fallback phrase"
    });
    assert.equal(created.current_version, 1);
    const updated = await service.updateKnowledgeDocument(env, "owner-a", "owner-a", created.id, {
      content: "updated fallback phrase"
    });
    assert.equal(updated.current_version, 2);
    const results = await service.listKnowledgeDocuments(env, "owner-a", "fallback", null, 10);
    assert.deepEqual(results.map((row) => row.id), [created.id]);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM knowledge_documents WHERE owner_id = ?").get("owner-a").count, 1);
  } finally {
    database.close();
  }
});

test("Knowledge CRUD remains available after a search-index schema rollback", async () => {
  const { database, env, service } = await createHarness();
  try {
    database.exec(`
      DROP TRIGGER IF EXISTS knowledge_search_tokens_owner_insert;
      DROP TRIGGER IF EXISTS knowledge_search_tokens_owner_immutable;
      DROP TRIGGER IF EXISTS knowledge_search_index_documents_owner_insert;
      DROP TRIGGER IF EXISTS knowledge_search_index_documents_owner_immutable;
      DROP INDEX IF EXISTS idx_knowledge_search_owner_token;
      DROP INDEX IF EXISTS idx_knowledge_search_owner_document;
      DROP INDEX IF EXISTS idx_knowledge_search_index_documents_owner_version;
      DROP TABLE IF EXISTS knowledge_search_index_documents;
      DROP TABLE IF EXISTS knowledge_search_tokens;
    `);
    const created = await service.createKnowledgeDocument(env, "owner-a", "owner-a", {
      title: "Rollback-safe document", content: "search migration removed"
    });
    const updated = await service.updateKnowledgeDocument(env, "owner-a", "owner-a", created.id, {
      content: "rollback fallback works"
    });
    assert.equal(updated.current_version, 2);
    assert.deepEqual((await service.listKnowledgeDocuments(env, "owner-a", "rollback", null, 10)).map((row) => row.id), [created.id]);
  } finally {
    database.close();
  }
});
