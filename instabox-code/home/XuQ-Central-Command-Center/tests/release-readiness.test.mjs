import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/release-readiness-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], criterionRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? criterionRows : [];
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

test("migration 0072 defines the owner-scoped readiness register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0072_release_readiness_checklist.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS release_readiness_criteria/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS release_readiness_events/);
  assert.match(sql, /criterion_status TEXT NOT NULL DEFAULT 'pending' CHECK\(criterion_status IN \('pending','met','unmet','not_applicable'\)\)/);
  assert.match(sql, /category TEXT NOT NULL DEFAULT 'quality' CHECK\(category IN \('security','quality','operations','documentation','other'\)\)/);
  assert.match(sql, /required INTEGER NOT NULL DEFAULT 1 CHECK\(required IN \(0, 1\)\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_release_readiness_owner_release_key/);
  assert.match(sql, /release_readiness_criterion_identity_immutable/);
  assert.match(sql, /release_readiness_events_owner_insert/);
  assert.match(sql, /release_readiness_events_no_update/);
  assert.match(sql, /release_readiness_events_no_delete/);
});

test("criterion creation validates input and rejects duplicates per release", async () => {
  const service = await loadService();
  const criterion = { id: "crit-1", owner_id: "owner-a", release_ref: "release 2026-12", criterion_status: "pending" };
  await assert.rejects(() => service.createReleaseReadinessCriterion(makeEnv().env, "owner-a", "actor-a", { releaseRef: "  ", criterionKey: "k" }), /release_readiness_ref_invalid/);
  await assert.rejects(() => service.createReleaseReadinessCriterion(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", criterionKey: "  " }), /release_readiness_key_invalid/);
  await assert.rejects(() => service.createReleaseReadinessCriterion(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", criterionKey: "k", criterionLabel: "l".repeat(201) }), /release_readiness_label_invalid/);
  await assert.rejects(() => service.createReleaseReadinessCriterion(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", criterionKey: "k", category: "vibes" }), /release_readiness_category_invalid/);
  await assert.rejects(() => service.createReleaseReadinessCriterion(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", criterionKey: "k", notes: "n".repeat(501) }), /release_readiness_notes_invalid/);

  const dupEnv = makeEnv({ firstRows: [{ id: "existing" }] });
  await assert.rejects(
    () => service.createReleaseReadinessCriterion(dupEnv.env, "owner-a", "actor-a", { releaseRef: "r", criterionKey: "k" }),
    /release_readiness_duplicate/
  );

  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [null, criterion] });
  const created = await service.createReleaseReadinessCriterion(env, "owner-a", "actor-a", { releaseRef: "release 2026-12", criterionKey: "rollback_plan", category: "operations" });
  assert.equal(created.id, "crit-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO release_readiness_criteria/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[6], 1, "criteria are required by default");
  assert.match(inserts[1].sql, /'release_readiness\.created'/);

  const optionalEnv = makeEnv({ batchChanges: [1], firstRows: [null, criterion] });
  await service.createReleaseReadinessCriterion(optionalEnv.env, "owner-a", "actor-a", { releaseRef: "r", criterionKey: "k", required: false });
  const optionalInsert = optionalEnv.calls.find((call) => call.kind === "batch" && /INSERT INTO release_readiness_criteria/.test(call.sql));
  assert.equal(optionalInsert.values[6], 0, "explicitly optional criteria bind 0");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null, null] });
  await assert.rejects(
    () => service.createReleaseReadinessCriterion(env, "owner-a", "actor-a", { releaseRef: "r", criterionKey: "k" }),
    /release_readiness_create_failed/
  );
});

test("per-release verdicts derive deterministically in all three states", async () => {
  const service = await loadService();
  const row = (ref, key, required, status) => ({ release_ref: ref, criterion_key: key, required, criterion_status: status });
  const ready = service.deriveReleaseReadiness([row("r1", "a", 1, "met"), row("r1", "b", 1, "not_applicable"), row("r1", "c", 0, "pending")]);
  assert.equal(ready[0].verdict, "ready");
  assert.equal(ready[0].required_met, 1);
  assert.equal(ready[0].required_total, 2);
  const blocked = service.deriveReleaseReadiness([row("r2", "a", 1, "met"), row("r2", "b", 1, "unmet")]);
  assert.equal(blocked[0].verdict, "blocked", "any unmet required criterion blocks the release");
  const inProgress = service.deriveReleaseReadiness([row("r3", "a", 1, "met"), row("r3", "b", 1, "pending")]);
  assert.equal(inProgress[0].verdict, "in_progress");
  const noRequiredMet = service.deriveReleaseReadiness([row("r4", "a", 1, "not_applicable")]);
  assert.equal(noRequiredMet[0].verdict, "in_progress", "all-not-applicable without any met required criterion is not ready");
});

test("listing stays owner-scoped, filters by release and clamps limits", async () => {
  const service = await loadService();
  const criteria = [{ id: "crit-1", release_ref: "r1", criterion_key: "a", required: 1, criterion_status: "met" }];
  const { env, calls } = makeEnv({ criterionRows: criteria });
  const overview = await service.listReleaseReadiness(env, "owner-a", { releaseRef: "r1", limit: 9999 });
  assert.deepEqual(overview.criteria, criteria);
  assert.equal(overview.readiness[0].verdict, "ready");
  const query = calls.find((call) => call.kind === "all");
  assert.equal(query.values[0], "owner-a");
  assert.ok(query.sql.includes("release_ref = ?"));
  assert.equal(query.values[query.values.length - 1], 200, "limit clamps to 200");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "crit-1", criterion_status: "pending" }, { id: "crit-1", criterion_status: "met" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateReleaseReadinessCriterionStatus(env, "owner-a", "actor-a", "crit-1", { status: "met" });
  assert.equal(updated.criterion_status, "met");
  const update = calls.find((call) => call.sql.startsWith("UPDATE release_readiness_criteria"));
  assert.deepEqual(update.values, ["met", "actor-a", "crit-1", "owner-a", "pending"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO release_readiness_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"pending"/);
  await assert.rejects(
    () => service.updateReleaseReadinessCriterionStatus(env, "owner-a", "actor-a", "crit-1", { status: "shipped" }),
    /release_readiness_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "crit-1", criterion_status: "pending" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateReleaseReadinessCriterionStatus(conflictEnv.env, "owner-a", "actor-a", "crit-1", { status: "met" }),
    /release_readiness_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "crit-1", criterion_status: "pending" }, { id: "crit-1", criterion_status: "pending" }] });
  const same = await service.updateReleaseReadinessCriterionStatus(sameEnv.env, "owner-a", "actor-a", "crit-1", { status: "pending" });
  assert.equal(same.criterion_status, "pending", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateReleaseReadinessCriterionStatus(missingEnv.env, "owner-a", "actor-a", "crit-x", { status: "met" }), null);
});

test("release readiness routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/release-readiness" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/release-readiness" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/release-readiness\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/release-readiness\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createReleaseReadinessCriterion(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateReleaseReadinessCriterionStatus(env, ownerId, actorSubject"));
  assert.ok(api.includes('required: !(body.required === "0"'), "form string required flag is negated at the route (truthy means required)");
  assert.ok(policy.includes('["POST", /^\\/api\\/release-readiness$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/release-readiness\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="release-readiness-form"'));
  assert.ok(html.includes('id="release-readiness-list"'));
  assert.ok(app.includes("loadReleaseReadiness()"));
  assert.ok(app.includes("data-release-readiness-status"));
  assert.ok(app.includes('api("/api/release-readiness"'));
  assert.ok(app.includes("escapeHtml(String(item.criterion_label"));
});