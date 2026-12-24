import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/webhook-endpoint-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], endpointRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? endpointRows : groupRows;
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

test("migration 0082 defines the owner-scoped webhook register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0082_webhook_management.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS webhook_endpoints/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS webhook_endpoint_events/);
  assert.match(sql, /target_url TEXT NOT NULL CHECK\(length\(target_url\) BETWEEN 1 AND 500\) CHECK\(target_url LIKE 'https:\/\/%'\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','paused','disabled'\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_webhook_endpoints_owner_key/);
  assert.match(sql, /webhook_endpoint_identity_immutable/);
  assert.match(sql, /webhook_endpoint_events_owner_insert/);
  assert.match(sql, /webhook_endpoint_events_no_update/);
  assert.match(sql, /webhook_endpoint_events_no_delete/);
});

test("endpoint creation validates key, name, https-only URL, event types and duplicates", async () => {
  const service = await loadService();
  const endpoint = { id: "wh-1", owner_id: "owner-a", webhook_key: "ops_alerts", status: "active" };
  await assert.rejects(() => service.createWebhookEndpoint(makeEnv().env, "owner-a", "actor-a", { webhookKey: "  ", webhookName: "N", targetUrl: "https://x.test/h" }), /webhook_key_invalid/);
  await assert.rejects(() => service.createWebhookEndpoint(makeEnv().env, "owner-a", "actor-a", { webhookKey: "k", webhookName: "  ", targetUrl: "https://x.test/h" }), /webhook_name_invalid/);
  await assert.rejects(() => service.createWebhookEndpoint(makeEnv().env, "owner-a", "actor-a", { webhookKey: "k", webhookName: "N", targetUrl: "  " }), /webhook_url_invalid/);
  await assert.rejects(() => service.createWebhookEndpoint(makeEnv().env, "owner-a", "actor-a", { webhookKey: "k", webhookName: "N", targetUrl: "http://x.test/h" }), /webhook_url_not_https/);
  await assert.rejects(() => service.createWebhookEndpoint(makeEnv().env, "owner-a", "actor-a", { webhookKey: "k", webhookName: "N", targetUrl: "https://x.test/h", eventTypes: "e".repeat(1001) }), /webhook_events_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createWebhookEndpoint(dupEnv.env, "owner-a", "actor-a", { webhookKey: "Dup", webhookName: "N", targetUrl: "https://x.test/h" }),
    /webhook_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, endpoint] });
  const created = await service.createWebhookEndpoint(env, "owner-a", "actor-a", { webhookKey: "ops_alerts", webhookName: "Operations alerts relay", targetUrl: "https://example.com/hooks/ops", eventTypes: "task.created, incident.opened" });
  assert.equal(created.id, "wh-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO webhook_endpoints/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[4], "https://example.com/hooks/ops");
  assert.match(inserts[1].sql, /'webhook\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createWebhookEndpoint(env, "owner-a", "actor-a", { webhookKey: "k", webhookName: "N", targetUrl: "https://x.test/h" }),
    /webhook_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const endpoints = [{ id: "wh-1", webhook_key: "a", status: "active" }];
  const groups = [{ status: "active", count: 2 }, { status: "disabled", count: 1 }];
  const { env, calls } = makeEnv({ endpointRows: endpoints, groupRows: groups });
  const overview = await service.listWebhookEndpoints(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.disabled, 1);
  assert.deepEqual(overview.endpoints, endpoints);
  const listCall = calls.find((call) => call.kind === "all" && /FROM webhook_endpoints WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "wh-1", status: "active" }, { id: "wh-1", status: "paused" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateWebhookEndpointStatus(env, "owner-a", "actor-a", "wh-1", { status: "paused" });
  assert.equal(updated.status, "paused");
  const update = calls.find((call) => call.sql.startsWith("UPDATE webhook_endpoints"));
  assert.deepEqual(update.values, ["paused", "actor-a", "wh-1", "owner-a", "active"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO webhook_endpoint_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"active"/);
  await assert.rejects(
    () => service.updateWebhookEndpointStatus(env, "owner-a", "actor-a", "wh-1", { status: "deleted" }),
    /webhook_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "wh-1", status: "active" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateWebhookEndpointStatus(conflictEnv.env, "owner-a", "actor-a", "wh-1", { status: "disabled" }),
    /webhook_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "wh-1", status: "active" }, { id: "wh-1", status: "active" }] });
  const same = await service.updateWebhookEndpointStatus(sameEnv.env, "owner-a", "actor-a", "wh-1", { status: "active" });
  assert.equal(same.status, "active", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateWebhookEndpointStatus(missingEnv.env, "owner-a", "actor-a", "wh-x", { status: "active" }), null);
});

test("webhook routes, policy and UI wiring stay connected end to end (register-only surface)", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/webhook-endpoints" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/webhook-endpoints" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/webhook-endpoints\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/webhook-endpoints\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createWebhookEndpoint(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateWebhookEndpointStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/webhook-endpoints$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/webhook-endpoints\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="webhook-endpoint-form"'));
  assert.ok(html.includes('id="webhook-endpoint-list"'));
  assert.ok(app.includes("loadWebhookEndpoints()"));
  assert.ok(app.includes("data-webhook-endpoint-status"));
  assert.ok(app.includes('api("/api/webhook-endpoints"'));
  assert.ok(app.includes("escapeHtml(String(item.webhook_name"));
  // Register-only surface: only the two collection path literals exist
  // (GET/POST); the :id and events routes use escaped regex sources, and no
  // delivery/signing/probe route exists.
  assert.equal(api.split("api/webhook-endpoints").length - 1, 2, "only collection-level string paths registered");
  assert.ok(!api.includes("webhook-delivery"));
  assert.ok(!api.includes("test-fire"));
});