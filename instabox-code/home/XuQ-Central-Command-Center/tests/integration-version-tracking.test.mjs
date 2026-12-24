import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/integration-version-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], recordRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? recordRows : groupRows;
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

test("migration 0061 defines the owner-scoped version register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0061_integration_version_tracking.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS integration_version_records/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS integration_version_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'current' CHECK\(status IN \('current','superseded','retired'\)\)/);
  assert.match(sql, /mcp_server_id TEXT REFERENCES mcp_servers\(id\) ON DELETE SET NULL/);
  assert.match(sql, /integration_version_record_server_owner_insert/);
  assert.match(sql, /integration_version_record_identity_immutable/);
  assert.match(sql, /integration_version_events_no_update/);
  assert.match(sql, /integration_version_events_no_delete/);
});

test("version record creation validates input and optional server linkage", async () => {
  const service = await loadService();
  const record = { id: "ver-1", owner_id: "owner-a", version_ref: "2.1.0", status: "current" };
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [record] });
  await assert.rejects(() => service.createIntegrationVersionRecord(env, "owner-a", "actor-a", { versionRef: "  " }), /integration_version_ref_invalid/);
  await assert.rejects(() => service.createIntegrationVersionRecord(env, "owner-a", "actor-a", { versionRef: "1.0", changeSummary: "s".repeat(501) }), /integration_version_summary_invalid/);
  const created = await service.createIntegrationVersionRecord(env, "owner-a", "actor-a", { versionRef: "2.1.0", changeSummary: "Added tool scopes." });
  assert.equal(created.id, "ver-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO integration_version_records/);
  assert.equal(inserts[0].values[2], null, "unlinked records bind NULL server id");
  assert.match(inserts[1].sql, /'integration_version\.created'/);

  const serverMissing = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.createIntegrationVersionRecord(serverMissing.env, "owner-a", "actor-a", { versionRef: "1.0", mcpServerId: "srv-x" }),
    /integration_version_server_not_found/
  );
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createIntegrationVersionRecord(env, "owner-a", "actor-a", { versionRef: "1.0" }),
    /integration_version_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and clamps limits", async () => {
  const service = await loadService();
  const records = [{ id: "ver-1", version_ref: "2.1.0", status: "current" }];
  const groups = [{ status: "current", count: 2 }, { status: "retired", count: 1 }];
  const { env, calls } = makeEnv({ recordRows: records, groupRows: groups });
  const overview = await service.listIntegrationVersionRecords(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.current, 2);
  assert.equal(overview.counts.by_status.retired, 1);
  assert.deepEqual(overview.records, records);
  const listCall = calls.find((call) => call.kind === "all" && /FROM integration_version_records WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "ver-1", status: "current", change_summary: "Summary." }, { id: "ver-1", status: "superseded", change_summary: "Summary." }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateIntegrationVersionStatus(env, "owner-a", "actor-a", "ver-1", { status: "superseded" });
  assert.equal(updated.status, "superseded");
  const update = calls.find((call) => call.sql.startsWith("UPDATE integration_version_records"));
  assert.deepEqual(update.values, ["superseded", "Summary.", "actor-a", "ver-1", "owner-a", "current"], "CAS pins the prior status and preserves the summary");
  const event = calls.find((call) => /INSERT INTO integration_version_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"current"/);
  await assert.rejects(
    () => service.updateIntegrationVersionStatus(env, "owner-a", "actor-a", "ver-1", { status: "deleted" }),
    /integration_version_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "ver-1", status: "current", change_summary: "" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateIntegrationVersionStatus(conflictEnv.env, "owner-a", "actor-a", "ver-1", { status: "retired" }),
    /integration_version_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateIntegrationVersionStatus(missingEnv.env, "owner-a", "actor-a", "ver-x", { status: "current" }), null);
});

test("version routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/integration-versions" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/integration-versions" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/integration-versions\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/integration-versions\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createIntegrationVersionRecord(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateIntegrationVersionStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/integration-versions$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/integration-versions\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="integration-version-form"'));
  assert.ok(html.includes('id="integration-version-list"'));
  assert.ok(app.includes("loadIntegrationVersions()"));
  assert.ok(app.includes("data-integration-version-status"));
  assert.ok(app.includes('api("/api/integration-versions"'));
  assert.ok(app.includes("escapeHtml(String(item.version_ref"));
});