import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/post-deployment-assessment-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], assessmentRows = [] } = {}) => {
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
            const rows = allIndex === 0 ? assessmentRows : groupRows;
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

test("migration 0074 defines the owner-scoped assessment register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0074_post_deployment_assessment.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS post_deployment_assessments/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS post_deployment_assessment_events/);
  assert.match(sql, /assessment_status TEXT NOT NULL DEFAULT 'pending_review' CHECK\(assessment_status IN \('pending_review','healthy','degraded','incident'\)\)/);
  assert.match(sql, /follow_up_required INTEGER NOT NULL DEFAULT 0 CHECK\(follow_up_required IN \(0, 1\)\)/);
  assert.match(sql, /post_deployment_assessment_identity_immutable/);
  assert.match(sql, /post_deployment_assessment_events_owner_insert/);
  assert.match(sql, /post_deployment_assessment_events_no_update/);
  assert.match(sql, /post_deployment_assessment_events_no_delete/);
});

test("assessment creation validates release ref, environment, findings and follow-up flag", async () => {
  const service = await loadService();
  const assessment = { id: "asm-1", owner_id: "owner-a", release_ref: "release 2026-12", assessment_status: "pending_review" };
  await assert.rejects(() => service.createPostDeploymentAssessment(makeEnv().env, "owner-a", "actor-a", { releaseRef: "  ", environment: "production" }), /post_deployment_ref_invalid/);
  await assert.rejects(() => service.createPostDeploymentAssessment(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", environment: "  " }), /post_deployment_environment_invalid/);
  await assert.rejects(() => service.createPostDeploymentAssessment(makeEnv().env, "owner-a", "actor-a", { releaseRef: "r", environment: "production", findings: "f".repeat(1001) }), /post_deployment_findings_invalid/);
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [assessment] });
  const created = await service.createPostDeploymentAssessment(env, "owner-a", "actor-a", { releaseRef: "release 2026-12", environment: "production", findings: "Elevated p95", followUpRequired: true });
  assert.equal(created.id, "asm-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO post_deployment_assessments/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.equal(inserts[0].values[5], 1, "follow-up flag binds 1 when requested");
  assert.match(inserts[1].sql, /'post_deployment_assessment\.created'/);

  const plainEnv = makeEnv({ batchChanges: [1], firstRows: [assessment] });
  await service.createPostDeploymentAssessment(plainEnv.env, "owner-a", "actor-a", { releaseRef: "r", environment: "staging" });
  const plainInsert = plainEnv.calls.find((call) => call.kind === "batch" && /INSERT INTO post_deployment_assessments/.test(call.sql));
  assert.equal(plainInsert.values[5], 0, "follow-up defaults to 0");
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createPostDeploymentAssessment(env, "owner-a", "actor-a", { releaseRef: "r", environment: "production" }),
    /post_deployment_assessment_create_failed/
  );
});

test("register overview aggregates owner-scoped status counts, follow-ups, filters and clamps limits", async () => {
  const service = await loadService();
  const assessments = [{ id: "asm-1", release_ref: "r1", assessment_status: "pending_review" }];
  const groups = [{ assessment_status: "pending_review", count: 2, follow_ups: 1 }, { assessment_status: "incident", count: 1, follow_ups: 1 }];
  const { env, calls } = makeEnv({ assessmentRows: assessments, groupRows: groups });
  const overview = await service.listPostDeploymentAssessments(env, "owner-a", { status: "incident", releaseRef: "r1", limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_status.pending_review, 2);
  assert.equal(overview.counts.by_status.incident, 1);
  assert.equal(overview.counts.follow_up_required, 2);
  assert.deepEqual(overview.assessments, assessments);
  const listCall = calls.find((call) => call.kind === "all" && /FROM post_deployment_assessments WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("assessment_status = ?"));
  assert.ok(listCall.sql.includes("release_ref = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("status transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "asm-1", assessment_status: "pending_review" }, { id: "asm-1", assessment_status: "incident" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updatePostDeploymentAssessmentStatus(env, "owner-a", "actor-a", "asm-1", { status: "incident" });
  assert.equal(updated.assessment_status, "incident");
  const update = calls.find((call) => call.sql.startsWith("UPDATE post_deployment_assessments"));
  assert.deepEqual(update.values, ["incident", "actor-a", "asm-1", "owner-a", "pending_review"], "CAS pins the prior status");
  const event = calls.find((call) => /INSERT INTO post_deployment_assessment_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"pending_review"/);
  await assert.rejects(
    () => service.updatePostDeploymentAssessmentStatus(env, "owner-a", "actor-a", "asm-1", { status: "shipped" }),
    /post_deployment_assessment_status_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "asm-1", assessment_status: "pending_review" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updatePostDeploymentAssessmentStatus(conflictEnv.env, "owner-a", "actor-a", "asm-1", { status: "healthy" }),
    /post_deployment_assessment_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "asm-1", assessment_status: "pending_review" }, { id: "asm-1", assessment_status: "pending_review" }] });
  const same = await service.updatePostDeploymentAssessmentStatus(sameEnv.env, "owner-a", "actor-a", "asm-1", { status: "pending_review" });
  assert.equal(same.assessment_status, "pending_review", "same-status updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updatePostDeploymentAssessmentStatus(missingEnv.env, "owner-a", "actor-a", "asm-x", { status: "healthy" }), null);
});

test("post-deployment assessment routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/post-deployment-assessments" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/post-deployment-assessments" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/post-deployment-assessments\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/post-deployment-assessments\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createPostDeploymentAssessment(env, ownerId, actorSubject"));
  assert.ok(api.includes("updatePostDeploymentAssessmentStatus(env, ownerId, actorSubject"));
  assert.ok(api.includes('body.follow_up_required === "1"'), "form string follow-up flag is normalized at the route");
  assert.ok(policy.includes('["POST", /^\\/api\\/post-deployment-assessments$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/post-deployment-assessments\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="post-deployment-assessment-form"'));
  assert.ok(html.includes('id="post-deployment-assessment-list"'));
  assert.ok(app.includes("loadPostDeploymentAssessments()"));
  assert.ok(app.includes("data-post-deployment-status"));
  assert.ok(app.includes('api("/api/post-deployment-assessments"'));
  assert.ok(app.includes("escapeHtml(String(item.release_ref"));
});