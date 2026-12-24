import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/contextual-help-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], entryRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? entryRows : groupRows;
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

test("migration 0081 defines the owner-scoped help register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0081_contextual_help.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS contextual_help_entries/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS contextual_help_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'draft' CHECK\(status IN \('draft','published','archived'\)\)/);
  assert.match(sql, /body TEXT NOT NULL DEFAULT '' CHECK\(length\(body\) <= 4000\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_contextual_help_owner_key/);
  assert.match(sql, /contextual_help_entry_identity_immutable/);
  assert.match(sql, /contextual_help_events_owner_insert/);
  assert.match(sql, /contextual_help_events_no_update/);
  assert.match(sql, /contextual_help_events_no_delete/);
});

test("help entry creation validates key, scope, title, body and duplicates", async () => {
  const service = await loadService();
  const entry = { id: "help-1", owner_id: "owner-a", entry_key: "tasks_getting_started", status: "draft" };
  await assert.rejects(() => service.createContextualHelpEntry(makeEnv().env, "owner-a", "actor-a", { entryKey: "  ", viewScope: "tasks", title: "T" }), /contextual_help_key_invalid/);
  await assert.rejects(() => service.createContextualHelpEntry(makeEnv().env, "owner-a", "actor-a", { entryKey: "k", viewScope: "  ", title: "T" }), /contextual_help_scope_invalid/);
  await assert.rejects(() => service.createContextualHelpEntry(makeEnv().env, "owner-a", "actor-a", { entryKey: "k", viewScope: "tasks", title: "  " }), /contextual_help_title_invalid/);
  await assert.rejects(() => service.createContextualHelpEntry(makeEnv().env, "owner-a", "actor-a", { entryKey: "k", viewScope: "tasks", title: "T", body: "b".repeat(4001) }), /contextual_help_body_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createContextualHelpEntry(dupEnv.env, "owner-a", "actor-a", { entryKey: "Dup", viewScope: "tasks", title: "T" }),
    /contextual_help_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, entry] });
  const created = await service.createContextualHelpEntry(env, "owner-a", "actor-a", { entryKey: "tasks_getting_started", viewScope: "tasks", title: "Getting started with tasks", body: "Create a task, assign it, track runs." });
  assert.equal(created.id, "help-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO contextual_help_entries/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[3], "tasks");
  assert.match(inserts[1].sql, /'contextual_help\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createContextualHelpEntry(env, "owner-a", "actor-a", { entryKey: "k", viewScope: "tasks", title: "T" }),
    /contextual_help_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts, filters and clamps limits", async () => {
  const service = await loadService();
  const entries = [{ id: "help-1", entry_key: "a", view_scope: "tasks", status: "draft" }];
  const groups = [{ status: "draft", count: 2 }, { status: "published", count: 1 }];
  const { env, calls } = makeEnv({ entryRows: entries, groupRows: groups });
  const overview = await service.listContextualHelpEntries(env, "owner-a", { status: "published", viewScope: "tasks", limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.draft, 2);
  assert.equal(overview.counts.by_status.published, 1);
  assert.deepEqual(overview.entries, entries);
  const listCall = calls.find((call) => call.kind === "all" && /FROM contextual_help_entries WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("status = ?"));
  assert.ok(listCall.sql.includes("view_scope = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "help-1", status: "draft" }, { id: "help-1", status: "published" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateContextualHelpStatus(env, "owner-a", "actor-a", "help-1", { status: "published" });
  assert.equal(updated.status, "published");
  const update = calls.find((call) => call.sql.startsWith("UPDATE contextual_help_entries"));
  assert.deepEqual(update.values, ["published", "actor-a", "help-1", "owner-a", "draft"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO contextual_help_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"draft"/);
  await assert.rejects(
    () => service.updateContextualHelpStatus(env, "owner-a", "actor-a", "help-1", { status: "deleted" }),
    /contextual_help_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "help-1", status: "draft" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateContextualHelpStatus(conflictEnv.env, "owner-a", "actor-a", "help-1", { status: "published" }),
    /contextual_help_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "help-1", status: "draft" }, { id: "help-1", status: "draft" }] });
  const same = await service.updateContextualHelpStatus(sameEnv.env, "owner-a", "actor-a", "help-1", { status: "draft" });
  assert.equal(same.status, "draft", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateContextualHelpStatus(missingEnv.env, "owner-a", "actor-a", "help-x", { status: "published" }), null);
});

test("contextual help routes, policy and UI wiring stay connected end to end (operator-authored surface)", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/contextual-help" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/contextual-help" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/contextual-help\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/contextual-help\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createContextualHelpEntry(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateContextualHelpStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/contextual-help$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/contextual-help\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="contextual-help-form"'));
  assert.ok(html.includes('id="contextual-help-list"'));
  assert.ok(app.includes("loadContextualHelp()"));
  assert.ok(app.includes("data-contextual-help-status"));
  assert.ok(app.includes('api("/api/contextual-help"'));
  assert.ok(app.includes("escapeHtml(String(item.title"));
  // Operator-authored surface: no generation or auto-population route exists.
  assert.ok(!api.includes("/api/contextual-help/generate"));
});