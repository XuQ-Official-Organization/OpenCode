import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/provider-failover-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], policyRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? policyRows : groupRows;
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

test("migration 0058 defines the owner-scoped failover register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0058_provider_failover.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS provider_failover_policies/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS provider_failover_events/);
  assert.match(sql, /trigger_class TEXT NOT NULL DEFAULT 'any' CHECK\(trigger_class IN \('error','timeout','quota','unavailable','any'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'draft' CHECK\(status IN \('draft','active','disabled'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_provider_failover_owner_name/);
  assert.match(sql, /json_valid\(fallback_providers_json\)/);
  assert.match(sql, /provider_failover_policy_identity_immutable/);
  assert.match(sql, /provider_failover_events_owner_insert/);
  assert.match(sql, /provider_failover_events_no_update/);
  assert.match(sql, /provider_failover_events_no_delete/);
});

test("policy creation validates name, providers, fallbacks, trigger and duplicates", async () => {
  const service = await loadService();
  const policy = { id: "policy-1", owner_id: "owner-a", name: "Anthropic failover", status: "draft" };
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, policy] });
  await assert.rejects(() => service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "  ", primaryProviderKey: "anthropic", fallbackProviders: ["openai"] }), /failover_policy_name_invalid/);
  await assert.rejects(() => service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "x", primaryProviderKey: "a", fallbackProviders: ["openai"] }), /failover_policy_primary_invalid/);
  await assert.rejects(() => service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "x", primaryProviderKey: "anthropic", fallbackProviders: [] }), /failover_policy_fallbacks_invalid/);
  await assert.rejects(() => service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "x", primaryProviderKey: "anthropic", fallbackProviders: ["anthropic"] }), /failover_policy_primary_in_fallbacks/);
  await assert.rejects(() => service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "x", primaryProviderKey: "anthropic", fallbackProviders: ["openai", "openai"] }), /failover_policy_duplicate_fallback/);
  await assert.rejects(() => service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "x", primaryProviderKey: "anthropic", fallbackProviders: ["openai"], triggerClass: "catastrophe" }), /failover_policy_trigger_invalid/);
  assert.equal(calls.length, 0, "invalid input must not touch the database");
  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createFailoverPolicy(dupEnv.env, "owner-a", "actor-a", { name: "Dup", primaryProviderKey: "anthropic", fallbackProviders: ["openai"] }),
    /failover_policy_duplicate/
  );
  const created = await service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "Anthropic failover", primaryProviderKey: "anthropic", fallbackProviders: ["openai", "mistral"], triggerClass: "quota" });
  assert.equal(created.id, "policy-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO provider_failover_policies/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[4], '["openai","mistral"]');
  assert.match(inserts[1].sql, /'failover_policy\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createFailoverPolicy(env, "owner-a", "actor-a", { name: "Nope", primaryProviderKey: "anthropic", fallbackProviders: ["openai"] }),
    /failover_policy_create_failed/
  );
});

test("policy overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const policies = [{ id: "policy-1", name: "A", status: "draft" }];
  const groups = [{ status: "draft", count: 2 }, { status: "active", count: 1 }];
  const { env, calls } = makeEnv({ policyRows: policies, groupRows: groups });
  const overview = await service.listFailoverPolicies(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.draft, 2);
  assert.equal(overview.counts.by_status.active, 1);
  assert.deepEqual(overview.policies, policies);
  const listCall = calls.find((call) => call.kind === "all" && /FROM provider_failover_policies WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "policy-1", status: "draft" }, { id: "policy-1", status: "active" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateFailoverPolicyStatus(env, "owner-a", "actor-a", "policy-1", { status: "active" });
  assert.equal(updated.status, "active");
  const update = calls.find((call) => call.sql.startsWith("UPDATE provider_failover_policies"));
  assert.deepEqual(update.values, ["active", "actor-a", "policy-1", "owner-a", "draft"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO provider_failover_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"draft"/);
  await assert.rejects(
    () => service.updateFailoverPolicyStatus(env, "owner-a", "actor-a", "policy-1", { status: "retired" }),
    /failover_policy_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "policy-1", status: "draft" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateFailoverPolicyStatus(conflictEnv.env, "owner-a", "actor-a", "policy-1", { status: "disabled" }),
    /failover_policy_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateFailoverPolicyStatus(missingEnv.env, "owner-a", "actor-a", "policy-x", { status: "active" }), null);
});

test("failover routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/provider-failover-policies" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/provider-failover-policies" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/provider-failover-policies\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/provider-failover-policies\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createFailoverPolicy(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateFailoverPolicyStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/provider-failover-policies$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/provider-failover-policies\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="failover-policy-form"'));
  assert.ok(html.includes('id="failover-policy-list"'));
  assert.ok(app.includes("loadFailoverPolicies()"));
  assert.ok(app.includes("data-failover-policy-status"));
  assert.ok(app.includes('api("/api/provider-failover-policies"'));
  assert.ok(app.includes("escapeHtml(String(item.name"));
});