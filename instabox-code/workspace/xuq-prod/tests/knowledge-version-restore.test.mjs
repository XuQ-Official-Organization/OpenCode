import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

const serviceSource = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(serviceSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
}).outputText;
const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));

const makeDb = async () => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec(await readFile(new URL("../migrations/0010_knowledge_library.sql", import.meta.url), "utf8"));
  database.exec(await readFile(new URL("../migrations/0025_knowledge_search_tokens.sql", import.meta.url), "utf8"));
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        sql,
        get values() { return values; },
        bind(...args) { values = args; return this; },
        async first() { return database.prepare(sql).get(...values) ?? null; },
        async all() { return { results: database.prepare(sql).all(...values) }; },
        async run() {
          const result = database.prepare(sql).run(...values);
          return { meta: { changes: Number(result.changes) } };
        }
      };
    },
    async batch(statements) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => {
          const result = database.prepare(statement.sql).run(...statement.values);
          return { meta: { changes: Number(result.changes) } };
        });
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    }
  };
  return { database, env: { DB } };
};

test("Knowledge restore appends a new immutable version and preserves current publication state", async () => {
  const { database, env } = await makeDb();
  try {
    const created = await service.createKnowledgeDocument(env, "owner-a", "actor-a", {
      title: "Initial guide",
      description: "Approved baseline",
      content: "Original knowledge content",
      sourceType: "note",
      tags: ["approved", "baseline"]
    });
    const initialVersion = database.prepare(
      "SELECT id FROM knowledge_versions WHERE owner_id = ? AND document_id = ? AND version_number = 1"
    ).get("owner-a", created.id);
    const updated = await service.updateKnowledgeDocument(env, "owner-a", "actor-a", created.id, {
      title: "Updated guide",
      description: "Updated description",
      content: "Revised knowledge content",
      status: "published",
      tags: ["revised", "current"]
    });
    assert.equal(updated.current_version, 2);
    const restored = await service.restoreKnowledgeVersion(
      env, "owner-a", "actor-a", created.id, initialVersion.id, "Return to approved baseline"
    );
    assert.equal(restored.current_version, 3);
    assert.equal(restored.title, "Initial guide");
    assert.equal(restored.description, "Approved baseline");
    assert.equal(restored.content, "Original knowledge content");
    assert.deepEqual(JSON.parse(restored.tags_json), ["approved", "baseline"]);
    assert.equal(restored.status, "published");

    const versions = database.prepare(
      "SELECT version_number, title, content FROM knowledge_versions WHERE owner_id = ? AND document_id = ? ORDER BY version_number"
    ).all("owner-a", created.id);
    assert.deepEqual(versions.map((row) => row.version_number), [1, 2, 3]);
    assert.equal(versions[0].content, "Original knowledge content");
    assert.equal(versions[1].content, "Revised knowledge content");
    assert.equal(versions[2].content, "Original knowledge content");

    const event = database.prepare(
      "SELECT event_type, details_json FROM knowledge_events WHERE owner_id = ? AND document_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1"
    ).get("owner-a", created.id);
    assert.equal(event.event_type, "knowledge.restored");
    assert.equal(JSON.parse(event.details_json).restored_from_version, 1);
    assert.equal(JSON.parse(event.details_json).restore_note, "Return to approved baseline");

    const index = database.prepare(
      "SELECT indexed_version, verified_at FROM knowledge_search_index_documents WHERE owner_id = ? AND document_id = ?"
    ).get("owner-a", created.id);
    assert.equal(index.indexed_version, 3);
    assert.equal(index.verified_at, null);
  } finally {
    database.close();
  }
});

test("Knowledge restore rejects cross-tenant, missing, already-current, and invalid-note requests", async () => {
  const { database, env } = await makeDb();
  try {
    const created = await service.createKnowledgeDocument(env, "owner-a", "actor-a", {
      title: "Single version",
      content: "Current content"
    });
    const version = database.prepare(
      "SELECT id FROM knowledge_versions WHERE owner_id = ? AND document_id = ?"
    ).get("owner-a", created.id);
    await assert.rejects(
      () => service.restoreKnowledgeVersion(env, "owner-b", "actor-b", created.id, version.id, "Cross tenant"),
      /knowledge_document_not_found/
    );
    await assert.rejects(
      () => service.restoreKnowledgeVersion(env, "owner-a", "actor-a", created.id, "missing-version", "Missing"),
      /knowledge_version_not_found/
    );
    await assert.rejects(
      () => service.restoreKnowledgeVersion(env, "owner-a", "actor-a", created.id, version.id, "Already current"),
      /knowledge_version_already_current/
    );
    await assert.rejects(
      () => service.restoreKnowledgeVersion(env, "owner-a", "actor-a", created.id, version.id, " "),
      /knowledge_restore_note_invalid/
    );
  } finally {
    database.close();
  }
});
