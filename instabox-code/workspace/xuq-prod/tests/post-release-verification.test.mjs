import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/post-release-verification-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], verificationRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? verificationRows : groupRows;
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

test("migration 0070 defines the owner-scoped verification register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0070_post_release_verification.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS post_release_verifications/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS post_release_verification_events/);
  assert.match(sql, /verification_status TEXT NOT NULL DEFAULT 'pending' CHECK\(verification_status IN \('pending','passed','failed','skipped'\)\)/);
  assert.match(sql, /post_release_verification_identity_immutable/);
  assert.match(sql, /post_release_verification_events_owner_insert/);
  assert.match(sql, /post_release_verification_events_no_update/);
  assert.match(sql, /post_release_verification_events_no_delete/);
});

test("verification creation validates release ref, check item, expected result and notes", async () => {
  const service = await loadService();
  const verification = { id: "ver-1", owner_id: "owner-a", release_ref: "release 2026-12", verification_status: "pending" };
  await assert.rejects(() => service.createPostReleaseVerification(makeEnv().env, "owner-a", "actor-a", { releaseRef: "  ", checkItem: "C" }), /post_release_ref_invalid/);
  await assert.rejects(() => service.createPostReleaseVerification(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", checkItem: "  " }), /post_release_check_invalid/);
  await assert.rejects(() => service.createPostReleaseVerification(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", checkItem: "C", expectedResult: "e".repeat(501) }), /post_release_expected_invalid/);
  await assert.rejects(() => service.createPostReleaseVerification(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", checkItem: "C", notes: "n".repeat(501) }), /post_release_notes_invalid/);
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [verification] });
  const created = await service.createPostReleaseVerification(env, "owner-a", "actor-a", { releaseRef: "release 2026-12", checkItem: "Health endpoint returns 200", expectedResult: "200 OK" });
  assert.equal(created.id, "ver-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO post_release_verifications/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.match(inserts[1].sql, /'post_release_verification\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createPostReleaseVerification(env, "owner-a", "actor-a", { releaseRef: "r", checkItem: "C" }),
    /post_release_verification_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts, filters and clamps limits", async () => {
  const service = await loadService();
  const verifications = [{ id: "ver-1", check_item: "C", verification_status: "pending" }];
  const groups = [{ verification_status: "pending", count: 2 }, { verification_status: "passed", count: 1 }];
  const { env, calls } = makeEnv({ verificationRows: verifications, groupRows: groups });
  const overview = await service.listPostReleaseVerifications(env, "owner-a", { status: "pending", releaseRef: "release 2026-12", limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.pending, 2);
  assert.equal(overview.counts.by_status.passed, 1);
  assert.deepEqual(overview.verifications, verifications);
  const listCall = calls.find((call) => call.kind === "all" && /FROM post_release_verifications WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("verification_status = ?"));
  assert.ok(listCall.sql.includes("release_ref = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap preserving notes when none supplied", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "ver-1", verification_status: "pending" }, { id: "ver-1", verification_status: "passed" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updatePostReleaseVerificationStatus(env, "owner-a", "actor-a", "ver-1", { status: "passed" });
  assert.equal(updated.verification_status, "passed");
  const update = calls.find((call) => call.sql.startsWith("UPDATE post_release_verifications"));
  assert.deepEqual(update.values, ["passed", "", "", "actor-a", "ver-1", "owner-a", "pending"], "CAS pins the prior status and preserves notes when none supplied");
  const event = calls.find((call) => /INSERT INTO post_release_verification_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"pending"/);
  await assert.rejects(
    () => service.updatePostReleaseVerificationStatus(env, "owner-a", "actor-a", "ver-1", { status: "ignored" }),
    /post_release_verification_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "ver-1", verification_status: "pending" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updatePostReleaseVerificationStatus(conflictEnv.env, "owner-a", "actor-a", "ver-1", { status: "failed" }),
    /post_release_verification_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "ver-1", verification_status: "pending" }, { id: "ver-1", verification_status: "pending" }] });
  const same = await service.updatePostReleaseVerificationStatus(sameEnv.env, "owner-a", "actor-a", "ver-1", { status: "pending" });
  assert.equal(same.verification_status, "pending", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updatePostReleaseVerificationStatus(missingEnv.env, "owner-a", "actor-a", "ver-x", { status: "passed" }), null);
});

test("post-release verification routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/post-release-verifications" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/post-release-verifications" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/post-release-verifications\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/post-release-verifications\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createPostReleaseVerification(env, ownerId, actorSubject"));
  assert.ok(api.includes("updatePostReleaseVerificationStatus(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/post-release-verifications$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/post-release-verifications\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="post-release-verification-form"'));
  assert.ok(html.includes('id="post-release-verification-list"'));
  assert.ok(app.includes("loadPostReleaseVerifications()"));
  assert.ok(app.includes("data-post-release-status"));
  assert.ok(app.includes('api("/api/post-release-verifications"'));
  assert.ok(app.includes("escapeHtml(String(item.check_item"));
});