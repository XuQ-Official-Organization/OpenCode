import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/data-retention-service.ts", import.meta.url), "utf8");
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

test("migration 0071 defines the owner-scoped retention register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0071_data_retention_policies.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS data_retention_policies/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS data_retention_policy_events/);
  assert.match(sql, /retention_days INTEGER NOT NULL CHECK\(retention_days >= 1\)/);
  assert.match(sql, /retention_action TEXT NOT NULL DEFAULT 'retain' CHECK\(retention_action IN \('retain','archive','review_then_delete'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','paused','retired'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_data_retention_policies_owner_key/);
  assert.match(sql, /data_retention_policy_identity_immutable/);
  assert.match(sql, /data_retention_policy_events_owner_insert/);
  assert.match(sql, /data_retention_policy_events_no_update/);
  assert.match(sql, /data_retention_policy_events_no_delete/);
});

test("policy creation validates key, domain, days, action and notes, and rejects duplicates", async () => {
  const service = await loadService();
  const policy = { id: "pol-1", owner_id: "owner-a", policy_key: "audit_event_retention", status: "active" };
  await assert.rejects(() => service.createRetentionPolicy(makeEnv().env, "owner-a", "actor-a", { policyKey: "  ", dataDomain: "d", retentionDays: 1 }), /retention_policy_key_invalid/);
  await assert.rejects(() => service.createRetentionPolicy(makeEnv().env, "owner-a", "actor-a", { policyKey: "k", dataDomain: "  ", retentionDays: 1 }), /retention_policy_domain_invalid/);
  await assert.rejects(() => service.createRetentionPolicy(makeEnv().env, "owner-a", "actor-a", { policyKey: "k", dataDomain: "d", retentionDays: 0 }), /retention_policy_days_invalid/);
  await assert.rejects(() => service.createRetentionPolicy(makeEnv().env, "owner-a", "actor-a", { policyKey: "k", dataDomain: "d", retentionDays: 1.5 }), /retention_policy_days_invalid/);
  await assert.rejects(() => service.createRetentionPolicy(makeEnv().env, "owner-a", "actor-a", { policyKey: "k", dataDomain: "d", retentionDays: 1, retentionAction: "purge_now" }), /retention_policy_action_invalid/);
  await assert.rejects(() => service.createRetentionPolicy(makeEnv().env, "owner-a", "actor-a", { policyKey: "k", dataDomain: "d", retentionDays: 1, notes: "n".repeat(501) }), /retention_policy_notes_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createRetentionPolicy(dupEnv.env, "owner-a", "actor-a", { policyKey: "Dup", dataDomain: "d", retentionDays: 1 }),
    /retention_policy_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, policy] });
  const created = await service.createRetentionPolicy(env, "owner-a", "actor-a", { policyKey: "audit_event_retention", dataDomain: "audit_events", retentionDays: 365, retentionAction: "archive" });
  assert.equal(created.id, "pol-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO data_retention_policies/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[5], "archive");
  assert.match(inserts[1].sql, /'retention_policy\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createRetentionPolicy(env, "owner-a", "actor-a", { policyKey: "k", dataDomain: "d", retentionDays: 1 }),
    /retention_policy_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts, filters and clamps limits", async () => {
  const service = await loadService();
  const policies = [{ id: "pol-1", policy_key: "a", status: "active" }];
  const groups = [{ status: "active", count: 2 }, { status: "retired", count: 1 }];
  const { env, calls } = makeEnv({ policyRows: policies, groupRows: groups });
  const overview = await service.listRetentionPolicies(env, "owner-a", { status: "active", dataDomain: "audit_events", limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.retired, 1);
  assert.deepEqual(overview.policies, policies);
  const listCall = calls.find((call) => call.kind === "all" && /FROM data_retention_policies WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("status = ?"));
  assert.ok(listCall.sql.includes("data_domain = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "pol-1", status: "active" }, { id: "pol-1", status: "paused" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateRetentionPolicyStatus(env, "owner-a", "actor-a", "pol-1", { status: "paused" });
  assert.equal(updated.status, "paused");
  const update = calls.find((call) => call.sql.startsWith("UPDATE data_retention_policies"));
  assert.deepEqual(update.values, ["paused", "actor-a", "pol-1", "owner-a", "active"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO data_retention_policy_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"active"/);
  await assert.rejects(
    () => service.updateRetentionPolicyStatus(env, "owner-a", "actor-a", "pol-1", { status: "deleted" }),
    /retention_policy_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "pol-1", status: "active" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateRetentionPolicyStatus(conflictEnv.env, "owner-a", "actor-a", "pol-1", { status: "retired" }),
    /retention_policy_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "pol-1", status: "active" }, { id: "pol-1", status: "active" }] });
  const same = await service.updateRetentionPolicyStatus(sameEnv.env, "owner-a", "actor-a", "pol-1", { status: "active" });
  assert.equal(same.status, "active", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateRetentionPolicyStatus(missingEnv.env, "owner-a", "actor-a", "pol-x", { status: "active" }), null);
});

test("retention policy routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/retention-policies" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/retention-policies" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/retention-policies\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/retention-policies\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createRetentionPolicy(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateRetentionPolicyStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/retention-policies$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/retention-policies\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="retention-policy-form"'));
  assert.ok(html.includes('id="retention-policy-list"'));
  assert.ok(app.includes("loadRetentionPolicies()"));
  assert.ok(app.includes("data-retention-policy-status"));
  assert.ok(app.includes('api("/api/retention-policies"'));
  assert.ok(app.includes("escapeHtml(String(item.policy_key"));
  // Register-only surface: no purge/delete/archive execution route exists.
  assert.ok(!api.includes('path === "/api/retention-policies" && request.method === "DELETE"'));
});