import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/error-tracking-service.ts", import.meta.url), "utf8");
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

test("migration 0066 defines the owner-scoped error register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0066_error_and_exception_tracking.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS error_tracking_records/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS error_tracking_events/);
  assert.match(sql, /severity TEXT NOT NULL DEFAULT 'medium' CHECK\(severity IN \('low','medium','high','critical'\)\)/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'open' CHECK\(status IN \('open','acknowledged','resolved'\)\)/);
  assert.match(sql, /occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK\(occurrence_count >= 1\)/);
  assert.match(sql, /error_tracking_record_identity_immutable/);
  assert.match(sql, /error_tracking_events_owner_insert/);
  assert.match(sql, /error_tracking_events_no_update/);
  assert.match(sql, /error_tracking_events_no_delete/);
});

test("error recording validates source, type, message, severity and occurrence count", async () => {
  const service = await loadService();
  const record = { id: "err-1", owner_id: "owner-a", source: "command-center-api", error_type: "TimeoutError", status: "open" };
  await assert.rejects(() => service.createErrorRecord(makeEnv().env, "owner-a", "actor-a", { source: "  ", errorType: "T" }), /error_tracking_source_invalid/);
  await assert.rejects(() => service.createErrorRecord(makeEnv().env, "owner-a", "actor-a", { source: "s", errorType: "  " }), /error_tracking_type_invalid/);
  await assert.rejects(() => service.createErrorRecord(makeEnv().env, "owner-a", "actor-a", { source: "s", errorType: "T", message: "m".repeat(501) }), /error_tracking_message_invalid/);
  await assert.rejects(() => service.createErrorRecord(makeEnv().env, "owner-a", "actor-a", { source: "s", errorType: "T", severity: "fatal" }), /error_tracking_severity_invalid/);
  await assert.rejects(() => service.createErrorRecord(makeEnv().env, "owner-a", "actor-a", { source: "s", errorType: "T", occurrenceCount: 0 }), /error_tracking_occurrences_invalid/);
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [record] });
  const created = await service.createErrorRecord(env, "owner-a", "actor-a", { source: "command-center-api", errorType: "TimeoutError", severity: "high" });
  assert.equal(created.id, "err-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO error_tracking_records/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[5], 1, "default occurrence count is 1");
  assert.match(inserts[1].sql, /'error_tracking\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createErrorRecord(env, "owner-a", "actor-a", { source: "s", errorType: "T" }),
    /error_tracking_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts and occurrence totals", async () => {
  const service = await loadService();
  const records = [{ id: "err-1", error_type: "TimeoutError", status: "open", occurrence_count: 3 }];
  const groups = [{ status: "open", count: 2, occurrences: 5 }, { status: "resolved", count: 1, occurrences: 4 }];
  const { env, calls } = makeEnv({ recordRows: records, groupRows: groups });
  const overview = await service.listErrorRecords(env, "owner-a", { limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.total_occurrences, 9);
  assert.equal(overview.counts.by_status.open, 2);
  assert.equal(overview.counts.by_status.resolved, 1);
  assert.deepEqual(overview.records, records);
  const listCall = calls.find((call) => call.kind === "all" && /FROM error_tracking_records WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap and recurrence bumps monotonically", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "err-1", status: "open" }, { id: "err-1", status: "acknowledged" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateErrorRecordStatus(env, "owner-a", "actor-a", "err-1", { status: "acknowledged" });
  assert.equal(updated.status, "acknowledged");
  const update = calls.find((call) => call.sql.startsWith("UPDATE error_tracking_records"));
  assert.deepEqual(update.values, ["acknowledged", "actor-a", "err-1", "owner-a", "open"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO error_tracking_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"open"/);
  await assert.rejects(
    () => service.updateErrorRecordStatus(env, "owner-a", "actor-a", "err-1", { status: "deleted" }),
    /error_tracking_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "err-1", status: "open" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateErrorRecordStatus(conflictEnv.env, "owner-a", "actor-a", "err-1", { status: "resolved" }),
    /error_tracking_update_conflict/
  );
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateErrorRecordStatus(missingEnv.env, "owner-a", "actor-a", "err-x", { status: "open" }), null);

  const recurEnv = makeEnv({
    firstRows: [{ id: "err-1", occurrence_count: 3 }, { id: "err-1", occurrence_count: 4 }],
    batchChanges: [1, 1]
  });
  const bumped = await service.bumpErrorRecurrence(recurEnv.env, "owner-a", "actor-a", "err-1");
  assert.equal(bumped.occurrence_count, 4);
  const recurUpdate = recurEnv.calls.find((call) => call.sql.startsWith("UPDATE error_tracking_records"));
  assert.equal(recurUpdate.values[0], 4, "recurrence increments monotonically from the recorded count");
  const recurEvent = recurEnv.calls.find((call) => /'error_tracking\.recurrence'/.test(call.sql));
  assert.ok(recurEvent);
  const missingRecur = makeEnv({ firstRows: [null] });
  assert.equal(await service.bumpErrorRecurrence(missingRecur.env, "owner-a", "actor-a", "err-x"), null);
});

test("error tracking routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/error-tracking" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/error-tracking" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/error-tracking\\/([\\w-]+)\\/recurrence$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/error-tracking\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/error-tracking\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createErrorRecord(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateErrorRecordStatus(env, ownerId, actorSubject"));
  assert.ok(api.includes("bumpErrorRecurrence(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/error-tracking$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/error-tracking\\/[\\w-]+$/]'));
  assert.ok(policy.includes('["POST", /^\\/api\\/error-tracking\\/[\\w-]+\\/recurrence$/]'));
  assert.ok(html.includes('id="error-tracking-form"'));
  assert.ok(html.includes('id="error-tracking-list"'));
  assert.ok(app.includes("loadErrorTracking()"));
  assert.ok(app.includes("data-error-tracking-recurrence"));
  assert.ok(app.includes('api("/api/error-tracking"'));
  assert.ok(app.includes("escapeHtml(String(item.error_type"));
});