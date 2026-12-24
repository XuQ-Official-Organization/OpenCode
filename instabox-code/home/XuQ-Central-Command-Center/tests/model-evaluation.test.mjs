import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/model-evaluation-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ firstRows = [], allRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
          async all() { calls.push({ kind: "all", sql: this.sql, values: this.values }); return { results: allRows }; },
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch() { return []; }
    }
  };
  return { env, calls };
};

test("migration 0059 defines immutable owner-scoped model evaluation records", async () => {
  const sql = await readFile(new URL("../migrations/0059_model_evaluation.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS model_evaluation_records/);
  assert.match(sql, /dimension TEXT NOT NULL DEFAULT 'other' CHECK\(dimension IN \('capability','quality','latency','cost','safety','other'\)\)/);
  assert.match(sql, /score REAL CHECK\(score IS NULL OR \(score >= 0 AND score <= 100\)\)/);
  assert.match(sql, /verdict TEXT NOT NULL DEFAULT 'unknown' CHECK\(verdict IN \('pass','fail','unknown'\)\)/);
  assert.match(sql, /model_evaluation_record_immutable/);
  assert.match(sql, /model_evaluation_record_no_delete/);
});

test("evaluation recording validates provider, model, dimension, score range, verdict and notes", async () => {
  const service = await loadService();
  const { env } = makeEnv({ firstRows: [{ id: "eval-1", provider_key: "anthropic", model_key: "claude-sonnet", dimension: "capability", score: 92, verdict: "pass" }] });
  await assert.rejects(
    () => service.recordModelEvaluation(env, "owner-a", "actor-a", { providerKey: "a", modelKey: "m", dimension: "capability" }),
    /model_evaluation_provider_invalid/
  );
  await assert.rejects(
    () => service.recordModelEvaluation(env, "owner-a", "actor-a", { providerKey: "anthropic", modelKey: "  ", dimension: "capability" }),
    /model_evaluation_model_invalid/
  );
  await assert.rejects(
    () => service.recordModelEvaluation(env, "owner-a", "actor-a", { providerKey: "anthropic", modelKey: "m", dimension: "vibes" }),
    /model_evaluation_dimension_invalid/
  );
  await assert.rejects(
    () => service.recordModelEvaluation(env, "owner-a", "actor-a", { providerKey: "anthropic", modelKey: "m", dimension: "capability", score: 101 }),
    /model_evaluation_score_invalid/
  );
  await assert.rejects(
    () => service.recordModelEvaluation(env, "owner-a", "actor-a", { providerKey: "anthropic", modelKey: "m", dimension: "capability", verdict: "maybe" }),
    /model_evaluation_verdict_invalid/
  );
  const recorded = await service.recordModelEvaluation(env, "owner-a", "actor-a", { providerKey: "anthropic", modelKey: "claude-sonnet", dimension: "capability", score: 92, verdict: "pass" });
  assert.equal(recorded.id, "eval-1");
  const unscored = await service.recordModelEvaluation(makeEnv({ firstRows: [{ id: "eval-2" }] }).env, "owner-a", "actor-a", { providerKey: "anthropic", modelKey: "m", dimension: "safety" });
  assert.equal(unscored.id, "eval-2");
});

test("listing aggregates per model owner-scoped with latest verdict", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: []
  });
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/GROUP BY provider_key, model_key/.test(sql)) {
      statement.all = async () => ({ results: [{ provider_key: "anthropic", model_key: "claude-sonnet", record_count: 2, average_score: 86.25 }] });
    } else {
      statement.all = async () => ({ results: [
        { provider_key: "anthropic", model_key: "claude-sonnet", verdict: "pass", recorded_at: "t2" },
        { provider_key: "anthropic", model_key: "claude-sonnet", verdict: "fail", recorded_at: "t1" }
      ] });
    }
    return statement;
  };
  const overview = await service.listModelEvaluations(env, "owner-a", {});
  assert.equal(overview.totals.by_model[0].record_count, 2);
  assert.equal(overview.totals.by_model[0].average_score, 86.3);
  assert.equal(overview.totals.by_model[0].latest_verdict, "pass", "newest record determines the latest verdict");
  for (const call of calls.filter((c) => c.kind === "all")) {
    assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
  }
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/INSERT INTO model_evaluation_records/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  };
  await assert.rejects(
    () => service.recordModelEvaluation(env, "owner-a", "actor-a", { providerKey: "anthropic", modelKey: "m" }),
    /model_evaluation_record_failed/
  );
});

test("model evaluation routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/model-evaluations" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/model-evaluations" && request.method === "POST"'));
  assert.ok(api.includes("recordModelEvaluation(env, ownerId, actorSubject"));
  assert.ok(api.includes("listModelEvaluations(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/model-evaluations$/]'));
  assert.ok(html.includes('id="model-evaluation-form"'));
  assert.ok(html.includes('id="model-evaluation-list"'));
  assert.ok(app.includes("loadModelEvaluations()"));
  assert.ok(app.includes('api("/api/model-evaluations"'));
  assert.ok(app.includes("escapeHtml(String(item.provider_key"));
});