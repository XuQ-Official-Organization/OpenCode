import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/platform-version-service.ts", import.meta.url), "utf8");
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

test("migration 0083 defines the owner-scoped version register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0083_platform_version_management.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS platform_version_records/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS platform_version_events/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'current' CHECK\(status IN \('current','previous','deprecated'\)\)/);
  assert.match(sql, /platform_version_record_identity_immutable/);
  assert.match(sql, /platform_version_events_owner_insert/);
  assert.match(sql, /platform_version_events_no_update/);
  assert.match(sql, /platform_version_events_no_delete/);
});

test("version recording validates input and demotes the prior current in the same batch", async () => {
  const service = await loadService();
  const record = { id: "pv-1", owner_id: "owner-a", component_key: "worker_build", version_ref: "0.0.0-20261223", status: "current" };
  await assert.rejects(() => service.createPlatformVersionRecord(makeEnv().env, "owner-a", "actor-a", { componentKey: "  ", versionRef: "v" }), /platform_version_component_invalid/);
  await assert.rejects(() => service.createPlatformVersionRecord(makeEnv().env, "owner-a", "actor-a", { componentKey: "k", versionRef: "  " }), /platform_version_ref_invalid/);
  await assert.rejects(() => service.createPlatformVersionRecord(makeEnv().env, "owner-a", "actor-a", { componentKey: "k", versionRef: "v", status: "retired" }), /platform_version_status_invalid/);
  await assert.rejects(() => service.createPlatformVersionRecord(makeEnv().env, "owner-a", "actor-a", { componentKey: "k", versionRef: "v", notes: "n".repeat(501) }), /platform_version_notes_invalid/);
  const { env, calls } = makeEnv({ batchChanges: [1, 1, 1], firstRows: [record] });
  const created = await service.createPlatformVersionRecord(env, "owner-a", "actor-a", { componentKey: "worker_build", versionRef: "0.0.0-20261223" });
  assert.equal(created.id, "pv-1");
  const batch = calls.filter((call) => call.kind === "batch");
  assert.equal(batch.length, 3, "fixed three-statement shape: demote, insert, event");
  assert.match(batch[0].sql, /UPDATE platform_version_records SET status = 'previous'/, "prior current demoted in the same batch");
  assert.match(batch[0].sql, /AND id != \?/, "demote never touches the record being created");
  assert.match(batch[1].sql, /INSERT INTO platform_version_records/);
  assert.equal(batch[1].values[1], "owner-a");
  assert.equal(batch[1].values[4], "current", "status defaults to current");
  assert.match(batch[2].sql, /'platform_version\.created'/);
});

test("failed recording surfaces a stable conflict code keyed on the insert result", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [1, 0, 0], firstRows: [null] });
  await assert.rejects(
    () => service.createPlatformVersionRecord(env, "owner-a", "actor-a", { componentKey: "k", versionRef: "v" }),
    /platform_version_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts, filters and clamps limits", async () => {
  const service = await loadService();
  const records = [{ id: "pv-1", component_key: "worker_build", status: "current" }];
  const groups = [{ status: "current", count: 1 }, { status: "previous", count: 2 }];
  const { env, calls } = makeEnv({ recordRows: records, groupRows: groups });
  const overview = await service.listPlatformVersions(env, "owner-a", { status: "previous", componentKey: "worker_build", limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.current, 1);
  assert.equal(overview.counts.by_status.previous, 2);
  assert.deepEqual(overview.records, records);
  const listCall = calls.find((call) => call.kind === "all" && /FROM platform_version_records WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("status = ?"));
  assert.ok(listCall.sql.includes("component_key = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap and demote siblings when promoting to current", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "pv-1", status: "previous", component_key: "worker_build" }, { id: "pv-1", status: "current" }],
    batchChanges: [1, 1, 1]
  });
  const updated = await service.updatePlatformVersionStatus(env, "owner-a", "actor-a", "pv-1", { status: "current" });
  assert.equal(updated.status, "current");
  const batch = calls.filter((call) => call.kind === "batch");
  assert.equal(batch.length, 3, "fixed three-statement shape: demote, CAS update, event");
  assert.match(batch[0].sql, /UPDATE platform_version_records SET status = 'previous'/);
  assert.match(batch[0].sql, /AND id != \?/, "demote skips the record being promoted");
  assert.deepEqual(batch[1].values, ["current", "actor-a", "pv-1", "owner-a", "previous"], "CAS pins the prior status");
  const event = batch[2];
  assert.match(event.sql, /'platform_version\.status_changed'/);
  assert.match(String(event.values[4]), /"from":"previous"/);
  await assert.rejects(
    () => service.updatePlatformVersionStatus(env, "owner-a", "actor-a", "pv-1", { status: "deleted" }),
    /platform_version_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "pv-1", status: "previous", component_key: "k" }], batchChanges: [0, 0, 0] });
  await assert.rejects(
    () => service.updatePlatformVersionStatus(conflictEnv.env, "owner-a", "actor-a", "pv-1", { status: "current" }),
    /platform_version_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "pv-1", status: "current", component_key: "k" }, { id: "pv-1", status: "current" }] });
  const same = await service.updatePlatformVersionStatus(sameEnv.env, "owner-a", "actor-a", "pv-1", { status: "current" });
  assert.equal(same.status, "current", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updatePlatformVersionStatus(missingEnv.env, "owner-a", "actor-a", "pv-x", { status: "current" }), null);
});

test("platform version routes, policy and UI wiring stay connected end to end (register-only surface)", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/platform-versions" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/platform-versions" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/platform-versions\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/platform-versions\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createPlatformVersionRecord(env, ownerId, actorSubject"));
  assert.ok(api.includes("updatePlatformVersionStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/platform-versions$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/platform-versions\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="platform-version-form"'));
  assert.ok(html.includes('id="platform-version-list"'));
  assert.ok(app.includes("loadPlatformVersions()"));
  assert.ok(app.includes("data-platform-version-status"));
  assert.ok(app.includes('api("/api/platform-versions"'));
  assert.ok(app.includes("escapeHtml(String(item.component_key"));
  // Register-only surface: no upgrade/rollout/deploy route exists.
  assert.ok(!api.includes("platform-versions/upgrade"));
  assert.ok(!api.includes("platform-versions/rollout"));
  assert.ok(!api.includes("platform-versions/deploy"));
});