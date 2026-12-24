import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/knowledge-gap-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], gapRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  let allIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            const rows = allIndex === 0 ? gapRows : groupRows;
            allIndex += 1;
            return { results: rows };
          },
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch(statements) {
        for (const statement of statements) calls.push({ kind: "batch", sql: statement.sql, values: statement.values });
        return batchChanges.map((changes) => ({ meta: { changes } }));
      }
    }
  };
  return { env, calls };
};

test("migration 0052 defines the owner-scoped knowledge gap register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0052_knowledge_gap_detection.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS knowledge_gaps/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS knowledge_gap_events/);
  assert.match(sql, /priority TEXT NOT NULL DEFAULT 'medium' CHECK\(priority IN \('low','medium','high','critical'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'open' CHECK\(status IN \('open','investigating','resolved'\)\)/);
  assert.match(sql, /knowledge_gaps_identity_immutable/);
  assert.match(sql, /knowledge_gap_events_owner_insert/);
  assert.match(sql, /knowledge_gap_events_no_update/);
  assert.match(sql, /knowledge_gap_events_no_delete/);
});

test("gap creation validates input and records an owner-scoped audit event", async () => {
  const service = await loadService();
  const gap = { id: "gap-1", owner_id: "owner-a", topic: "Rollback procedure", status: "open", priority: "high" };
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [gap] });
  await assert.rejects(() => service.createKnowledgeGap(env, "owner-a", "actor-a", { topic: "   " }), /knowledge_gap_topic_invalid/);
  await assert.rejects(() => service.createKnowledgeGap(env, "owner-a", "actor-a", { topic: "x", priority: "urgent" }), /knowledge_gap_priority_invalid/);
  await assert.rejects(() => service.createKnowledgeGap(env, "owner-a", "actor-a", { topic: "x", sourceHint: "s".repeat(241) }), /knowledge_gap_source_invalid/);
  assert.equal(calls.length, 0, "invalid input must not touch the database");
  const created = await service.createKnowledgeGap(env, "owner-a", "actor-a", { topic: "Rollback procedure", priority: "high", sourceHint: "incident review" });
  assert.equal(created.id, "gap-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO knowledge_gaps/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.match(inserts[1].sql, /INSERT INTO knowledge_gap_events[\s\S]*'knowledge_gap\.created'[\s\S]*WHERE changes\(\) = 1/);
  assert.equal(inserts[1].values[1], "owner-a");
});

test("failed gap creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createKnowledgeGap(env, "owner-a", "actor-a", { topic: "Nope" }),
    /knowledge_gap_create_failed/
  );
});

test("gap overview aggregates owner-scoped counts and clamps limits", async () => {
  const service = await loadService();
  const gaps = [{ id: "gap-1", topic: "A", priority: "critical", status: "open" }];
  const groups = [
    { status: "open", priority: "critical", count: 2 },
    { status: "open", priority: "low", count: 1 },
    { status: "resolved", priority: "medium", count: 4 }
  ];
  const { env, calls } = makeEnv({ gapRows: gaps, groupRows: groups });
  const overview = await service.listKnowledgeGaps(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 7);
  assert.equal(overview.counts.by_status.open, 3);
  assert.equal(overview.counts.by_status.resolved, 4);
  assert.equal(overview.counts.by_priority.critical, 2);
  assert.equal(overview.counts.open_critical, 2);
  assert.deepEqual(overview.gaps, gaps);
  const listCall = calls.find((call) => call.kind === "all" && /FROM knowledge_gaps WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
  const filtered = await service.listKnowledgeGaps(env, "owner-a", { status: "open", priority: "critical" });
  const filteredCall = calls.filter((call) => call.kind === "all" && /status = \?/.test(call.sql)).pop();
  assert.ok(filteredCall, "status filter is parameterized");
  assert.ok(filteredCall.sql.includes("owner_id = ?"), "filter stays owner-scoped");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "gap-1", status: "open" }, { id: "gap-1", status: "investigating" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateKnowledgeGapStatus(env, "owner-a", "actor-a", "gap-1", { status: "investigating", resolutionNotes: "" });
  assert.equal(updated.status, "investigating");
  const update = calls.find((call) => call.sql.startsWith("UPDATE knowledge_gaps"));
  assert.deepEqual(update.values, ["investigating", "", "actor-a", "gap-1", "owner-a", "open"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO knowledge_gap_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"open"/);
  await assert.rejects(
    () => service.updateKnowledgeGapStatus(env, "owner-a", "actor-a", "gap-1", { status: "closed" }),
    /knowledge_gap_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "gap-1", status: "open" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateKnowledgeGapStatus(conflictEnv.env, "owner-a", "actor-a", "gap-1", { status: "resolved" }),
    /knowledge_gap_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateKnowledgeGapStatus(missingEnv.env, "owner-a", "actor-a", "gap-x", { status: "open" }), null);
});

test("gap routes register before generic document matchers; policy and UI stay connected", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/knowledge/gaps" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/knowledge/gaps" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/knowledge\\/gaps\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/knowledge\\/gaps\\/([\\w-]+)$/)'));
  // Route-order guard: the gaps matchers must precede the generic document matcher.
  const gapsIndex = api.indexOf('/api/knowledge/gaps" && request.method === "GET"');
  const documentMatcherIndex = api.indexOf("const knowledgeMatch = path.match(");
  assert.ok(gapsIndex >= 0 && documentMatcherIndex > gapsIndex, "gaps routes must register before the generic /api/knowledge/:id matcher");
  assert.ok(policy.includes('["POST", /^\\/api\\/knowledge\\/gaps$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/knowledge\\/gaps\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="knowledge-gap-form"'));
  assert.ok(html.includes('id="knowledge-gap-list"'));
  assert.ok(app.includes("loadKnowledgeGaps()"));
  assert.ok(app.includes("data-knowledge-gap-status"));
  assert.ok(app.includes('api("/api/knowledge/gaps"'));
  assert.ok(app.includes("escapeHtml(String(item.topic"));
});