import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/credential-governance-service.ts", import.meta.url), "utf8");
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

test("migration 0057 defines the append-only credential governance register", async () => {
  const sql = await readFile(new URL("../migrations/0057_credential_governance.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS provider_credential_events/);
  assert.match(sql, /event_type TEXT NOT NULL CHECK\(event_type IN \('issued','rotated','revoked','expiring','expired'\)\)/);
  assert.match(sql, /connection_id TEXT REFERENCES ai_provider_connections\(id\) ON DELETE SET NULL/);
  assert.match(sql, /provider_credential_event_connection_owner_insert/);
  assert.match(sql, /provider_credential_event_no_update/);
  assert.match(sql, /provider_credential_event_no_delete/);
});

test("credential event recording validates provider, type, expiry and connection ownership", async () => {
  const service = await loadService();
  const missingEnv = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.recordProviderCredentialEvent(missingEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", eventType: "rotated" }),
    /credential_event_connection_not_found/
  );
  const invalidEnv = makeEnv({ firstRows: [null, null, null] });
  await assert.rejects(
    () => service.recordProviderCredentialEvent(invalidEnv.env, "owner-a", "actor-a", { providerKey: "a", eventType: "rotated" }),
    /credential_event_provider_invalid/
  );
  await assert.rejects(
    () => service.recordProviderCredentialEvent(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", eventType: "stolen" }),
    /credential_event_type_invalid/
  );
  await assert.rejects(
    () => service.recordProviderCredentialEvent(invalidEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", eventType: "expiring", expiryDate: "d".repeat(41) }),
    /credential_event_expiry_invalid/
  );
  const okEnv = makeEnv({ firstRows: [{ id: "conn-x" }, { id: "evt-1", provider_key: "anthropic", event_type: "rotated", expiry_date: "2027-06-30" }] });
  const recorded = await service.recordProviderCredentialEvent(okEnv.env, "owner-a", "actor-a", { providerKey: "anthropic", connectionId: "conn-x", eventType: "rotated", expiryDate: "2027-06-30", notes: "Quarterly rotation." });
  assert.equal(recorded.id, "evt-1");
  const insert = okEnv.calls.find((call) => call.kind === "run");
  assert.match(insert.sql, /INSERT INTO provider_credential_events/);
  assert.equal(insert.values[1], "owner-a");
  assert.equal(insert.values[3], "conn-x");
});

test("governance listing aggregates owner-scoped provider and type counts", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    allRows: [{ provider_key: "anthropic", event_count: 2 }]
  });
  const overview = await service.listProviderCredentialEvents(env, "owner-a", { providerKey: "anthropic" });
  assert.equal(overview.totals.by_provider[0].event_count, 2);
  for (const call of calls.filter((c) => c.kind === "all")) {
    assert.equal(call.values[0], "owner-a", "every aggregate stays owner-scoped");
    assert.ok(call.sql.includes("provider_key = ?"), "provider filter parameterized");
  }
});

test("failed recording surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({});
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/INSERT INTO provider_credential_events/.test(sql)) statement.run = async () => ({ meta: { changes: 0 } });
    return statement;
  };
  await assert.rejects(
    () => service.recordProviderCredentialEvent(env, "owner-a", "actor-a", { providerKey: "anthropic", eventType: "issued" }),
    /credential_event_record_failed/
  );
});

test("credential governance routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/provider-credential-events" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/provider-credential-events" && request.method === "POST"'));
  assert.ok(api.includes("recordProviderCredentialEvent(env, ownerId, actorSubject"));
  assert.ok(api.includes("listProviderCredentialEvents(env, ownerId"));
  assert.ok(policy.includes('["POST", /^\\/api\\/provider-credential-events$/]'));
  assert.ok(html.includes('id="provider-credential-event-form"'));
  assert.ok(html.includes('id="provider-credential-event-list"'));
  assert.ok(app.includes("loadProviderCredentialEvents()"));
  assert.ok(app.includes('api("/api/provider-credential-events"'));
  assert.ok(app.includes("Latest per provider"));
  assert.ok(app.includes("escapeHtml(String(item.provider_key"));
});