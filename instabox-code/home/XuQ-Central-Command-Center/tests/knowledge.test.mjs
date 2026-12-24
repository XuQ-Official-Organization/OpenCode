import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

test("Knowledge schema is owner-scoped and preserves immutable document versions and events", async () => {
  const sql = await readFile(new URL("../migrations/0010_knowledge_library.sql", import.meta.url), "utf8");
  for (const table of ["knowledge_documents", "knowledge_versions", "knowledge_events"]) {
    assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /knowledge_documents_owner_immutable/);
  assert.match(sql, /knowledge_versions_owner_insert/);
  assert.match(sql, /knowledge_versions_match_current_version/);
  assert.match(sql, /knowledge_versions_no_update/);
  assert.match(sql, /knowledge_versions_no_delete/);
  assert.match(sql, /knowledge_events_owner_insert/);
  assert.match(sql, /knowledge_events_no_update/);
  assert.match(sql, /knowledge_events_no_delete/);
});

test("Knowledge publication lifecycle and HTTPS reference validation reject unsafe transitions and URLs", async () => {
  const source = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  assert.equal(service.canTransitionKnowledgeStatus("draft", "published"), true);
  assert.equal(service.canTransitionKnowledgeStatus("published", "archived"), true);
  assert.equal(service.canTransitionKnowledgeStatus("archived", "draft"), true);
  assert.equal(service.canTransitionKnowledgeStatus("archived", "published"), false);
  assert.equal(service.validateKnowledgeSourceUrl("https://example.com/reference"), "https://example.com/reference");
  assert.throws(() => service.validateKnowledgeSourceUrl("http://example.com"), /knowledge_source_url_invalid/);
  assert.throws(() => service.validateKnowledgeSourceUrl("https://user:pass@example.com"), /knowledge_source_url_invalid/);
  assert.throws(() => service.validateKnowledgeSourceUrl("javascript:alert(1)"), /knowledge_source_url_invalid/);
});

test("Knowledge APIs support bounded 50 KiB content, owner-scoped versions, and safe source links", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const service = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/knowledge"/);
  assert.match(api, /readSmallJson\(request, 60_000\)/);
  assert.match(api, /getKnowledgeDocument\(env, ownerId/);
  assert.match(api, /listKnowledgeVersions\(env, ownerId/);
  assert.match(api, /knowledgeVersionRestoreMatch/);
  assert.match(service, /export async function restoreKnowledgeVersion/);
  assert.match(service, /WHERE id = \? AND owner_id = \?/);
  assert.match(service, /INSERT INTO knowledge_versions/);
  assert.match(service, /env\.DB\.batch\(\[/);
  assert.match(service, /LIKE \? ESCAPE/);
  assert.doesNotMatch(service, /fetch\(/);
});

test("Knowledge writes keep document, immutable version, and audit event changes atomic and concurrency-guarded", async () => {
  const source = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.match(source, /env\.DB\.batch\(\[/);
  assert.match(source, /current_version = \? AND status = \?/);
  assert.match(source, /changes\(\) > 0/);
  assert.match(source, /knowledge_update_conflict/);
  assert.doesNotMatch(source, /appendKnowledgeVersion|appendKnowledgeEvent/);
});

test("Knowledge UI exposes owner-scoped document editing and version history without auto-fetching sources", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(html, /data-view="knowledge"/);
  assert.match(html, /id="knowledge-section"/);
  assert.match(html, /id="knowledge-dialog"/);
  assert.match(app, /api\("\/api\/knowledge/);
  assert.match(app, /data-knowledge-versions/);
  assert.match(app, /data-knowledge-restore/);
  assert.match(app, /Restore as new version/);
  assert.match(app, /Open HTTPS reference/);
  assert.doesNotMatch(app, /fetch\(item\.source_url/);
});

test("Knowledge search includes normalized document tags in both status-filtered and unfiltered queries", async () => {
  const service = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.ok(service.includes("OR tags_json LIKE ? ESCAPE"), "tag JSON must be part of both search predicates");
  assert.match(service, /pattern, pattern, pattern, pattern, safeLimit/);
  assert.match(service, /safeQuery, pattern, pattern, pattern, pattern, safeLimit/);
});

test("Knowledge portable token index schema is relational, owner-scoped, and cascade-safe", async () => {
  const sql = await readFile(new URL("../migrations/0025_knowledge_search_tokens.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS knowledge_search_tokens/);
  assert.match(sql, /PRIMARY KEY\(owner_id, document_id, token\)/);
  assert.match(sql, /REFERENCES knowledge_documents\(id\) ON DELETE CASCADE/);
  assert.match(sql, /idx_knowledge_search_owner_token/);
  assert.match(sql, /knowledge_search_tokens_owner_insert/);
  assert.match(sql, /knowledge search token owner mismatch/);
  assert.doesNotMatch(sql, /VIRTUAL TABLE|fts5/i);
});

test("Knowledge tokenization is deterministic, Unicode-aware, bounded, and field-ranked", async () => {
  const source = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const index = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const input = {
    title: "Café CAFÉ Alpha",
    description: "alpha beta",
    content: "beta beta 東京",
    tagsJson: '["Alpha", "project-X", "東京"]'
  };
  const rows = index.buildKnowledgeSearchTokenRows(input);
  const byToken = new Map(rows.map((row) => [row.token, row]));
  assert.equal(rows.map((row) => row.token).join("|"), index.buildKnowledgeSearchTokenRows(input).map((row) => row.token).join("|"));
  assert.equal(byToken.get("café").title_hits, 2);
  assert.equal(byToken.get("alpha").title_hits, 1);
  assert.equal(byToken.get("alpha").description_hits, 1);
  assert.equal(byToken.get("beta").content_hits, 2);
  assert.equal(byToken.get("東京").content_hits, 1);
  assert.equal(byToken.get("東京").tag_hits, 1);
  assert.equal(byToken.get("project").tag_hits, 1);
  assert.equal(byToken.get("x").tag_hits, 1);
  assert.ok(rows.length <= index.MAX_KNOWLEDGE_SEARCH_TOKENS_PER_DOCUMENT);
});

test("Knowledge tokenization ignores malformed tags and oversized tokens", async () => {
  const source = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const index = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const rows = index.buildKnowledgeSearchTokenRows({
    title: "safe " + "z".repeat(65),
    description: "",
    content: "emoji 😀 punctuation!!!",
    tagsJson: "{broken"
  });
  assert.deepEqual(rows.map((row) => row.token), ["emoji", "punctuation", "safe"]);
  assert.ok(rows.every((row) => row.token !== "z".repeat(65)));
});

test("Knowledge document create and content updates maintain the derived index in the same D1 batch", async () => {
  const service = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.match(service, /buildKnowledgeSearchTokenRows/);
  assert.match(service, /knowledgeSearchIndexStatements/);
  assert.match(service, /DELETE FROM knowledge_search_tokens WHERE owner_id = \? AND document_id = \?/);
  assert.match(service, /INSERT INTO knowledge_search_tokens/);
  assert.match(service, /expected\.version/);
  assert.match(service, /offset \+= 70/);
});

test("Knowledge index backfill and verification are owner-scoped, bounded, and resumable", async () => {
  const service = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.match(service, /export async function backfillKnowledgeSearchIndex/);
  assert.match(service, /export async function verifyKnowledgeSearchIndex/);
  assert.match(service, /id > \? ORDER BY id LIMIT \?/);
  assert.match(service, /Math\.min\(10/);
  assert.match(service, /WHERE owner_id = \? AND document_id = \?/);
  assert.match(service, /indexed_version = d\.current_version/);
  assert.match(service, /verified_at IS NOT NULL/);
  assert.match(service, /JSON\.stringify\(actualRows\) === JSON\.stringify\(expectedRows\)/);
});

test("Knowledge index readiness tracks zero-token documents and owner-safe markers", async () => {
  const migration = await readFile(new URL("../migrations/0025_knowledge_search_tokens.sql", import.meta.url), "utf8");
  assert.match(migration, /CREATE TABLE IF NOT EXISTS knowledge_search_index_documents/);
  assert.match(migration, /token_count INTEGER NOT NULL CHECK\(token_count BETWEEN 0 AND 512\)/);
  assert.match(migration, /verified_at TEXT/);
  assert.match(migration, /knowledge_search_index_documents_owner_insert/);
  assert.match(migration, /knowledge search index document owner mismatch/);
  const service = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.match(service, /pending_documents: Math\.max\(0, total - verified\)/);
  assert.match(service, /ready: total === verified/);
});

test("Knowledge API exposes authenticated owner-scoped index maintenance endpoints", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /\/api\/knowledge\/index\/status/);
  assert.match(api, /\/api\/knowledge\/index\/backfill/);
  assert.match(api, /\/api\/knowledge\/index\/verify/);
  assert.match(api, /backfillKnowledgeSearchIndex/);
  assert.match(api, /verifyKnowledgeSearchIndex/);
});

test("Knowledge index maintenance controls drive bounded backfill and verification from the UI", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const publicApp = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="knowledge-index-maintain"/);
  assert.match(html, /id="knowledge-index-status"/);
  assert.match(app, /const maintainKnowledgeIndex = async/);
  assert.match(app, /api\("\/api\/knowledge\/index\/backfill"/);
  assert.match(app, /api\("\/api\/knowledge\/index\/verify"/);
  assert.match(app, /api\("\/api\/knowledge\/index\/status"/);
  assert.match(app, /limit: 10/);
  assert.equal(publicApp, app, "browser bundle must match the canonical source");
});

test("Knowledge indexed search requires verified owner-wide readiness and keeps LIKE fallback", async () => {
  const service = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.match(service, /const indexStatus = await getKnowledgeSearchIndexStatus\(env, ownerId\)/);
  assert.match(service, /if \(indexStatus\.ready && queryTokens\.length > 0 && queryTokens\.length <= 8\)/);
  assert.match(service, /COUNT\(DISTINCT token\) = \?/);
  assert.match(service, /title_hits \* 8 \+ tag_hits \* 6 \+ description_hits \* 3 \+ content_hits/);
  assert.match(service, /ORDER BY ranked\.relevance DESC, d\.updated_at DESC, d\.id ASC/);
  assert.match(service, /A missing, rebuilding, or unavailable index must never break the existing search/);
  assert.match(service, /title LIKE \? ESCAPE/);
});

test("portable Knowledge backup excludes derived search tokens and readiness markers", async () => {
  const exporter = await readFile(new URL("../src/operations/backup-v2-export.ts", import.meta.url), "utf8");
  assert.match(exporter, /FROM knowledge_documents WHERE owner_id = \?/);
  assert.doesNotMatch(exporter, /knowledge_search_tokens|knowledge_search_index_documents/);
});

test("Knowledge index writes are conditional on the additive search migration being present", async () => {
  const service = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  assert.match(service, /const hasKnowledgeSearchIndex = async/);
  assert.match(service, /sqlite_master WHERE type = 'table'/);
  assert.match(service, /await hasKnowledgeSearchIndex\(env\)/);
  assert.match(service, /versionChanged && await hasKnowledgeSearchIndex\(env\)/);
});


test("Knowledge index readiness UI accurately reports that verified indexed search is active", async () => {
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const publicApp = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /Verified indexed search is active for this owner/);
  assert.match(app, /search safely falls back to the existing database search/);
  assert.doesNotMatch(app, /Indexed search remains disabled until its separate search integration is released/);
  assert.equal(publicApp, app, "browser bundle must match the canonical source");
});

test("Knowledge freshness classification uses stable 60/90 day thresholds and clamps future dates", async () => {
  const source = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const now = Date.parse("2026-12-07T00:00:00.000Z");
  assert.deepEqual(service.classifyKnowledgeFreshness("2026-11-07T00:00:00.000Z", now), { days_since_update: 30, freshness: "fresh" });
  assert.deepEqual(service.classifyKnowledgeFreshness("2026-10-08T00:00:00.000Z", now), { days_since_update: 60, freshness: "aging" });
  assert.deepEqual(service.classifyKnowledgeFreshness("2026-09-08T00:00:00.000Z", now), { days_since_update: 90, freshness: "stale" });
  assert.deepEqual(service.classifyKnowledgeFreshness("2026-12-09T00:00:00.000Z", now), { days_since_update: 0, freshness: "fresh" });
  assert.deepEqual(service.classifyKnowledgeFreshness("not-a-date", now), { days_since_update: 0, freshness: "fresh" });
});

test("Knowledge freshness report scopes both aggregate counts and review queue to the owner", async () => {
  const source = await readFile(new URL("../src/operations/knowledge-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const calls = [];
  const DB = {
    prepare(sql) {
      const query = { sql, bindings: [], bind(...values) { this.bindings = values; calls.push({ sql, bindings: values }); return this; } };
      query.first = async () => ({ total_documents: 3, fresh_documents: 1, aging_documents: 1, stale_documents: 1 });
      query.all = async () => ({ results: [{ id: "old", title: "Old SOP", status: "published", source_type: "note", current_version: 2, updated_at: "2026-09-08T00:00:00.000Z", days_since_update: 90 }] });
      return query;
    }
  };
  const report = await service.getKnowledgeFreshnessReport({ DB }, "owner-1", Date.parse("2026-12-07T00:00:00.000Z"));
  assert.equal(report.summary.total_documents, 3);
  assert.equal(report.summary.stale_documents, 1);
  assert.equal(report.review_queue[0].freshness, "stale");
  assert.ok(calls.every((call) => call.sql.includes("owner_id = ?")));
  assert.ok(calls.every((call) => call.bindings.includes("owner-1")));
});

