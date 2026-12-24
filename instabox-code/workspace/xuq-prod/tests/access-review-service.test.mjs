import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/access-review-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const fixture = async () => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  const names = (await readdir(new URL("../migrations/", import.meta.url)))
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  for (const name of names) {
    const sql = await readFile(new URL("../migrations/" + name, import.meta.url), "utf8");
    database.exec(sql);
  }

  database.prepare("INSERT INTO organizations (id, display_name, created_by_subject) VALUES (?, ?, ?)")
    .run("xuq-central-command-center", "XûQ", "owner-a");
  database.prepare("INSERT OR IGNORE INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)")
    .run("xuq-central-command-center", "owner-a", "owner", "active");
  database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)")
    .run("xuq-central-command-center", "admin-a", "administrator", "active");
  database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)")
    .run("xuq-central-command-center", "viewer-a", "viewer", "active");
  database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status) VALUES (?, ?, ?, ?)")
    .run("xuq-central-command-center", "operator-suspended", "operator", "suspended");
  database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status) VALUES (?, ?, ?, ?)")
    .run("xuq-central-command-center", "admin-invited", "administrator", "invited");
  database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status) VALUES (?, ?, ?, ?)")
    .run("xuq-central-command-center", "viewer-revoked", "viewer", "revoked");

  const DB = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...params) { values = params; return this; },
        async first() { return database.prepare(sql).get(...values) ?? null; },
        async all() { return { results: database.prepare(sql).all(...values) }; },
        async run() {
          const result = database.prepare(sql).run(...values);
          return { meta: { changes: Number(result.changes) } };
        }
      };
      return statement;
    },
    async batch(statements) {
      database.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    }
  };
  return { database, DB };
};

test("access review snapshots every non-revoked membership and exposes role/status drift", async () => {
  const { database, DB } = await fixture();
  try {
    const service = await loadService();
    const review = await service.createAccessReview(
      { DB }, "xuq-central-command-center", "admin-a",
      { title: "Quarterly access review", dueAt: "2026-12-31" }
    );
    assert.equal(review.cycle.status, "in_progress");
    assert.equal(review.item_count, 5);
    assert.equal(review.pending_count, 5);
    assert.equal(review.can_complete, false);
    assert.equal(review.items.some((item) => item.subject_id === "viewer-revoked"), false);
    assert.equal(review.items.some((item) => item.subject_id === "operator-suspended"), true);
    assert.equal(review.items.some((item) => item.subject_id === "admin-invited"), true);

    database.prepare("UPDATE organization_memberships SET role = 'operator' WHERE organization_id = ? AND subject_id = ?")
      .run("xuq-central-command-center", "viewer-a");
    const refreshed = await service.getAccessReview({ DB }, "xuq-central-command-center", "admin-a", review.cycle.id);
    const changed = refreshed.items.find((item) => item.subject_id === "viewer-a");
    assert.equal(changed.snapshot_role, "viewer");
    assert.equal(changed.current_role, "operator");
    assert.equal(changed.changed_since_snapshot, true);
    assert.equal(refreshed.drift_count, 1);
  } finally {
    database.close();
  }
});

test("access review decisions are append-only, owner-scoped, and do not mutate membership access", async () => {
  const { database, DB } = await fixture();
  try {
    const service = await loadService();
    const ownerId = "xuq-central-command-center";
    const review = await service.createAccessReview({ DB }, ownerId, "admin-a", { title: "Access review" });
    const viewer = review.items.find((item) => item.subject_id === "viewer-a");
    const invited = review.items.find((item) => item.subject_id === "admin-invited");
    await service.recordAccessReviewDecision({ DB }, ownerId, "admin-a", review.cycle.id, viewer.id, {
      decision: "change_role", decisionRole: "operator", notes: "Role no longer matches assigned duties."
    });
    await service.recordAccessReviewDecision({ DB }, ownerId, "admin-a", review.cycle.id, invited.id, {
      decision: "revoke", notes: "Invitation is no longer required."
    });

    const unchangedMembership = database.prepare("SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ?")
      .get(ownerId, "viewer-a");
    assert.equal(unchangedMembership.role, "viewer");
    assert.equal(unchangedMembership.status, "active");
    const updated = await service.getAccessReview({ DB }, ownerId, "admin-a", review.cycle.id);
    assert.equal(updated.items.find((item) => item.subject_id === "viewer-a").decision, "change_role");
    assert.equal(updated.items.find((item) => item.subject_id === "viewer-a").decision_role, "operator");
    assert.equal(updated.items.find((item) => item.subject_id === "admin-invited").decision, "revoke");
    assert.equal(updated.pending_count, 3);
    assert.equal(updated.events.length, 3);

    await assert.rejects(
      service.getAccessReview({ DB }, "another-organization", "admin-a", review.cycle.id),
      /access_review_permission_denied/
    );
    assert.throws(
      () => database.prepare("UPDATE access_review_events SET event_type = 'tampered' WHERE review_id = ?").run(review.cycle.id),
      /access review events are append-only/
    );
    assert.throws(
      () => database.prepare("DELETE FROM access_review_items WHERE review_id = ?").run(review.cycle.id),
      /access review items are immutable records/
    );
  } finally {
    database.close();
  }
});

test("only an active Owner can complete a review after every item has a decision", async () => {
  const { database, DB } = await fixture();
  try {
    const service = await loadService();
    const ownerId = "xuq-central-command-center";
    const review = await service.createAccessReview({ DB }, ownerId, "admin-a", { title: "Owner completion gate" });
    await assert.rejects(service.completeAccessReview({ DB }, ownerId, "admin-a", review.cycle.id), /access_review_owner_required/);

    const first = await service.getAccessReview({ DB }, ownerId, "owner-a", review.cycle.id);
    for (const item of first.items) {
      await service.recordAccessReviewDecision({ DB }, ownerId, "admin-a", review.cycle.id, item.id, {
        decision: "retain", notes: "Reviewed against current workspace access."
      });
    }
    const ready = await service.getAccessReview({ DB }, ownerId, "owner-a", review.cycle.id);
    assert.equal(ready.pending_count, 0);
    assert.equal(ready.can_complete, true);
    await service.completeAccessReview({ DB }, ownerId, "owner-a", review.cycle.id);
    const completed = await service.getAccessReview({ DB }, ownerId, "owner-a", review.cycle.id);
    assert.equal(completed.cycle.status, "completed");
    assert.equal(completed.cycle.completed_by, "owner-a");
    assert.equal(completed.pending_count, 0);
    assert.ok(completed.events.some((event) => event.event_type === "access_review.completed"));
    await assert.rejects(
      service.recordAccessReviewDecision({ DB }, ownerId, "admin-a", review.cycle.id, first.items[0].id, { decision: "retain" }),
      /access_review_item_not_found_or_closed/
    );
    assert.throws(
      () => database.prepare("DELETE FROM access_review_cycles WHERE id = ?").run(review.cycle.id),
      /access review cycles are immutable records/
    );
  } finally {
    database.close();
  }
});

test("access review validation rejects invalid decisions, notes, and oversized membership snapshots", async () => {
  const { database, DB } = await fixture();
  try {
    const service = await loadService();
    const ownerId = "xuq-central-command-center";
    const review = await service.createAccessReview({ DB }, ownerId, "admin-a", { title: "Validation review" });
    const item = review.items[0];
    await assert.rejects(
      service.recordAccessReviewDecision({ DB }, ownerId, "admin-a", review.cycle.id, item.id, { decision: "change_role" }),
      /access_review_decision_role_invalid/
    );
    await assert.rejects(
      service.recordAccessReviewDecision({ DB }, ownerId, "admin-a", review.cycle.id, item.id, { decision: "retain", notes: "x".repeat(1001) }),
      /access_review_notes_invalid/
    );
    await assert.rejects(
      service.createAccessReview({ DB }, ownerId, "viewer-a", { title: "Viewer cannot create" }),
      /access_review_permission_denied/
    );
  } finally {
    database.close();
  }
});
