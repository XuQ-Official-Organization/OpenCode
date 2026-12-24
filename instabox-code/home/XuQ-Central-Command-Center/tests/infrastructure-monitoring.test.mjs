import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/infrastructure-watch-service.ts", import.meta.url), "utf8");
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

test("migration 0065 defines the owner-scoped watch register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0065_infrastructure_monitoring.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_watch_entries/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS infrastructure_watch_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'active' CHECK\(status IN \('active','paused'\)\)/);
  assert.match(sql, /expected_severity TEXT NOT NULL DEFAULT 'normal' CHECK\(expected_severity IN \('normal','elevated','critical'\)\)/);
  assert.match(sql, /resource_id TEXT REFERENCES resource_inventory\(id\) ON DELETE SET NULL/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_infrastructure_watches_owner_label/);
  assert.match(sql, /infrastructure_watch_identity_immutable/);
  assert.match(sql, /infrastructure_watch_events_owner_insert/);
  assert.match(sql, /infrastructure_watch_events_no_update/);
  assert.match(sql, /infrastructure_watch_events_no_delete/);
});

test("watch creation validates input, optional owner-checked resource linkage and duplicates", async () => {
  const service = await loadService();
  const entry = { id: "watch-1", owner_id: "owner-a", watch_label: "Worker CPU saturation", status: "active" };
  await assert.rejects(() => service.createInfrastructureWatch(makeEnv().env, "owner-a", "actor-a", { watchLabel: "  " }), /infrastructure_watch_label_invalid/);
  await assert.rejects(() => service.createInfrastructureWatch(makeEnv().env, "owner-a", "actor-a", { watchLabel: "x", watchReason: "r".repeat(501) }), /infrastructure_watch_reason_invalid/);
  await assert.rejects(() => service.createInfrastructureWatch(makeEnv().env, "owner-a", "actor-a", { watchLabel: "x", expectedSeverity: "panic" }), /infrastructure_watch_severity_invalid/);

  const resourceMissing = makeEnv({ firstRows: [null] });
  await assert.rejects(
    () => service.createInfrastructureWatch(resourceMissing.env, "owner-a", "actor-a", { watchLabel: "x", resourceId: "res-x" }),
    /infrastructure_watch_resource_not_found/
  );

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createInfrastructureWatch(dupEnv.env, "owner-a", "actor-a", { watchLabel: "Dup", resourceId: null }),
    /infrastructure_watch_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, entry] });
  const created = await service.createInfrastructureWatch(env, "owner-a", "actor-a", { watchLabel: "Worker CPU saturation" });
  assert.equal(created.id, "watch-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO infrastructure_watch_entries/);
  assert.equal(inserts[0].values[3], null, "unlinked watches bind NULL resource id");
  assert.match(inserts[1].sql, /'infrastructure_watch\.created'/);

  const linkedEnv = makeEnv({ batchChanges: [1], firstRows: [{ id: "res-a" }, null, entry] });
  await service.createInfrastructureWatch(linkedEnv.env, "owner-a", "actor-a", { watchLabel: "Linked", resourceId: "res-a" });
  const linkedInsert = linkedEnv.calls;
  // The resource lookup consumed the first row; verify the insert carried it.
  assert.ok(linkedInsert.some((call) => call.kind === "batch" && call.values.includes("res-a")), "linked watch binds the owner-checked resource id");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createInfrastructureWatch(env, "owner-a", "actor-a", { watchLabel: "Nope" }),
    /infrastructure_watch_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts, joins resource names and clamps limits", async () => {
  const service = await loadService();
  const entries = [{ id: "watch-1", watch_label: "A", status: "active", resource_name: "Worker A" }];
  const groups = [{ status: "active", count: 2 }, { status: "paused", count: 1 }];
  const { env, calls } = makeEnv({ entryRows: entries, groupRows: groups });
  const overview = await service.listInfrastructureWatches(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.active, 2);
  assert.equal(overview.counts.by_status.paused, 1);
  assert.deepEqual(overview.entries, entries);
  const listCall = calls.find((call) => call.kind === "all" && /FROM infrastructure_watch_entries w/.test(call.sql));
  assert.ok(listCall);
  assert.match(listCall.sql, /LEFT JOIN resource_inventory r ON r\.id = w\.resource_id AND r\.owner_id = w\.owner_id/, "resource join stays owner-scoped");
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "watch-1", status: "active" }, { id: "watch-1", status: "paused" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateInfrastructureWatchStatus(env, "owner-a", "actor-a", "watch-1", { status: "paused" });
  assert.equal(updated.status, "paused");
  const update = calls.find((call) => call.sql.startsWith("UPDATE infrastructure_watch_entries"));
  assert.deepEqual(update.values, ["paused", "actor-a", "watch-1", "owner-a", "active"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO infrastructure_watch_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"active"/);
  await assert.rejects(
    () => service.updateInfrastructureWatchStatus(env, "owner-a", "actor-a", "watch-1", { status: "deleted" }),
    /infrastructure_watch_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "watch-1", status: "active" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateInfrastructureWatchStatus(conflictEnv.env, "owner-a", "actor-a", "watch-1", { status: "paused" }),
    /infrastructure_watch_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateInfrastructureWatchStatus(missingEnv.env, "owner-a", "actor-a", "watch-x", { status: "active" }), null);
});

test("watch routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/infrastructure/watches" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/infrastructure/watches" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/watches\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/infrastructure\\/watches\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createInfrastructureWatch(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateInfrastructureWatchStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/infrastructure\\/watches$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/infrastructure\\/watches\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="infrastructure-watch-form"'));
  assert.ok(html.includes('id="infrastructure-watch-list"'));
  assert.ok(app.includes("loadInfrastructureWatches()"));
  assert.ok(app.includes("data-infrastructure-watch-status"));
  assert.ok(app.includes('api("/api/infrastructure/watches"'));
  assert.ok(app.includes("escapeHtml(String(item.watch_label"));
});