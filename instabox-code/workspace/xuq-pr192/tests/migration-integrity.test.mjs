import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

test("all ordered D1 migrations execute against a fresh SQLite database", async () => {
  const directory = new URL("../migrations/", import.meta.url);
  const names = (await readdir(directory))
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();

  assert.equal(names.length, 83, "migration sequence should include all 83 checked-in migrations");
  assert.deepEqual(names, names.map((name, index) => {
    const expected = String(index + 1).padStart(4, "0");
    assert.equal(name.slice(0, 4), expected, "migration numbering must be contiguous");
    return name;
  }));

  const database = new DatabaseSync(":memory:");
  try {
    database.exec("PRAGMA foreign_keys = ON;");
    for (const name of names) {
      const sql = await readFile(new URL(name, directory), "utf8");
      assert.ok(sql.trim().length > 0, name + " must not be empty");
      try {
        database.exec(sql);
      } catch (error) {
        throw new Error("Migration " + name + " failed: " + (error instanceof Error ? error.message : String(error)));
      }
    }

    const violations = database.prepare("PRAGMA foreign_key_check").all();
    assert.deepEqual(violations, [], "fresh schema must have no foreign-key violations");

    database.prepare("INSERT INTO tasks (id, owner_id, title) VALUES (?, ?, ?)")
      .run("retry-lineage-task", "retry-lineage-owner", "Retry lineage test");
    database.prepare(
      "INSERT INTO task_runs (id, owner_id, task_id, execution_mode, status) VALUES (?, ?, ?, 'manual', 'failed')"
    ).run("retry-lineage-parent", "retry-lineage-owner", "retry-lineage-task");
    database.prepare(
      "INSERT INTO task_runs (id, owner_id, task_id, execution_mode, status, retry_of_run_id, attempt_number) VALUES (?, ?, ?, 'manual', 'queued', ?, 2)"
    ).run("retry-lineage-child", "retry-lineage-owner", "retry-lineage-task", "retry-lineage-parent");
    assert.throws(
      () => database.prepare("DELETE FROM task_runs WHERE id = ?").run("retry-lineage-parent"),
      /FOREIGN KEY constraint failed/,
      "retry parent records must not be deleted while a child attempt references them"
    );
    assert.throws(
      () => database.prepare(
        "INSERT INTO task_runs (id, owner_id, task_id, execution_mode, status, attempt_number) VALUES (?, ?, ?, 'manual', 'queued', 2)"
      ).run("retry-lineage-invalid-root", "retry-lineage-owner", "retry-lineage-task"),
      /task run root attempt must start at one/
    );

    const migrationTables = database.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all().map((row) => row.name);
    assert.ok(migrationTables.includes("projects"));
    assert.ok(migrationTables.includes("provider_connections"));
    assert.ok(migrationTables.includes("action_approvals"));
    assert.ok(migrationTables.includes("tasks"));
    assert.ok(migrationTables.includes("ai_provider_connections"));
    assert.ok(migrationTables.includes("mcp_servers"));
    assert.ok(migrationTables.includes("automation_workflows"));
    assert.ok(migrationTables.includes("api_rate_limit_buckets"));
    assert.ok(migrationTables.includes("backup_restore_receipts"));
    assert.ok(migrationTables.includes("project_dependencies"));
    assert.ok(migrationTables.includes("organizations"));
    assert.ok(migrationTables.includes("organization_memberships"));
    assert.ok(migrationTables.includes("organization_invitations"));
    assert.ok(migrationTables.includes("organization_audit_events"));
    assert.ok(migrationTables.includes("in_app_notifications"));
    assert.ok(migrationTables.includes("in_app_notification_events"));
    assert.ok(migrationTables.includes("organization_announcements"));
    assert.ok(migrationTables.includes("organization_announcement_events"));
    assert.ok(database.prepare("PRAGMA table_info(admin_notification_preferences)").all().some((column) => column.name === "in_app_announcements"));
    assert.ok(database.prepare("PRAGMA table_info(cloudflare_access_sessions)").all().some((column) => column.name === "authenticated_email"));
    assert.ok(database.prepare("PRAGMA table_info(monitoring_incidents)").all().some((column) => column.name === "assigned_to_subject"));
    for (const trigger of ["security_incident_assignee_active_insert", "security_incident_assignee_active_update"]) {
      assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(trigger), trigger + " must exist");
    }
    assert.ok(database.prepare("PRAGMA table_info(analytics_snapshots)").all().some((column) => column.name === "capture_source"));
    assert.ok(database.prepare("PRAGMA table_info(automation_run_steps)").all().some((column) => column.name === "dependency_json"));
    assert.ok(migrationTables.includes("knowledge_relationships"));
    assert.ok(migrationTables.includes("access_review_cycles"));
    assert.ok(migrationTables.includes("access_review_items"));
    assert.ok(migrationTables.includes("access_review_events"));
    assert.ok(database.prepare("PRAGMA table_info(task_runs)").all().some((column) => column.name === "retry_of_run_id"));
    assert.ok(database.prepare("PRAGMA table_info(task_runs)").all().some((column) => column.name === "attempt_number"));

    database.prepare("INSERT INTO analytics_snapshots (id, owner_id, captured_at, metrics_json, capture_source) VALUES (?, ?, ?, ?, ?)")
      .run("snapshot-scheduled-a", "owner-a", "2026-12-09T00:17:00.000Z", "{}", "scheduled");
    assert.throws(
      () => database.prepare("INSERT INTO analytics_snapshots (id, owner_id, captured_at, metrics_json, capture_source) VALUES (?, ?, ?, ?, ?)")
        .run("snapshot-scheduled-b", "owner-a", "2026-12-09T12:17:00.000Z", "{}", "scheduled"),
      /UNIQUE constraint failed/
    );
    database.prepare("INSERT INTO analytics_snapshots (id, owner_id, captured_at, metrics_json, capture_source) VALUES (?, ?, ?, ?, ?)")
      .run("snapshot-manual-a", "owner-a", "2026-12-09T12:18:00.000Z", "{}", "manual");

    database.prepare("INSERT INTO organizations (id, display_name, created_by_subject) VALUES (?, ?, ?)")
      .run("xuq-central-command-center", "XûQ", "owner-a");
    database.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, ?, 'active', CURRENT_TIMESTAMP)")
      .run("xuq-central-command-center", "owner-b", "owner");
    database.prepare("INSERT INTO monitoring_incidents (id, owner_id, issue_code, severity, status, summary, assigned_to_subject) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("security-incident-assigned", "xuq-central-command-center", "security:test-assigned", "warning", "open", "Test security incident", "owner-b");
    assert.throws(
      () => database.prepare("INSERT INTO monitoring_incidents (id, owner_id, issue_code, severity, status, summary, assigned_to_subject) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run("security-incident-foreign-assignee", "xuq-central-command-center", "security:test-foreign", "warning", "open", "Foreign assignee", "owner-from-another-tenant"),
      /security incident assignee must be an active workspace member/
    );

    database.prepare("INSERT INTO monitoring_incidents (id, owner_id, issue_code, severity, status, summary) VALUES (?, ?, ?, ?, ?, ?)")
      .run("security-incident-inactive-org", "xuq-central-command-center", "security:test-inactive-org", "warning", "open", "Incident in an inactive workspace");
    database.prepare("UPDATE organizations SET status = 'suspended' WHERE id = ?").run("xuq-central-command-center");
    assert.throws(
      () => database.prepare("UPDATE monitoring_incidents SET assigned_to_subject = ? WHERE id = ?")
        .run("owner-b", "security-incident-inactive-org"),
      /security incident assignee must be an active workspace member/
    );
    database.prepare("UPDATE organizations SET status = 'active' WHERE id = ?").run("xuq-central-command-center");

    database.prepare("INSERT INTO in_app_notifications (id, owner_id, recipient_subject, category, event_type, title, message, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("notification-a", "xuq-central-command-center", "owner-b", "approvals", "approval.requested", "Approval requested", "Review a request", "approval:test-a");
    database.prepare("INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type) VALUES (?, ?, ?, ?, ?)")
      .run("notification-event-a", "xuq-central-command-center", "notification-a", "owner-a", "created");
    assert.throws(
      () => database.prepare("UPDATE in_app_notifications SET title = ? WHERE id = ?").run("Changed", "notification-a"),
      /notification content and identity are immutable/
    );
    assert.throws(
      () => database.prepare("DELETE FROM in_app_notifications WHERE id = ?").run("notification-a"),
      /in-app notifications cannot be deleted/
    );
    assert.throws(
      () => database.prepare("UPDATE in_app_notification_events SET event_type = ? WHERE id = ?").run("read", "notification-event-a"),
      /notification events are append-only/
    );
    database.prepare("INSERT INTO organization_announcements (id, owner_id, title, body, status, created_by) VALUES (?, ?, ?, ?, 'draft', ?)")
      .run("announcement-a", "xuq-central-command-center", "Release notice", "The workspace update is ready.", "owner-a");
    database.prepare("INSERT INTO organization_announcement_events (id, owner_id, announcement_id, actor_subject, event_type) VALUES (?, ?, ?, ?, ?)")
      .run("announcement-event-a", "xuq-central-command-center", "announcement-a", "owner-a", "created");
    assert.throws(
      () => database.prepare("UPDATE organization_announcements SET status = 'published', published_by = ?, published_at = CURRENT_TIMESTAMP WHERE id = ?")
        .run("unknown-member", "announcement-a"),
      /announcement publisher must be an active workspace member/
    );
    database.prepare("UPDATE organization_announcements SET status = 'published', published_by = ?, published_at = CURRENT_TIMESTAMP WHERE id = ?")
      .run("owner-a", "announcement-a");
    assert.throws(
      () => database.prepare("UPDATE organization_announcements SET title = ? WHERE id = ?").run("Changed title", "announcement-a"),
      /published announcement content is immutable/
    );
    assert.throws(
      () => database.prepare("UPDATE organization_announcements SET status = 'draft' WHERE id = ?").run("announcement-a"),
      /announcement status transition is invalid/
    );
    assert.throws(
      () => database.prepare("DELETE FROM organization_announcements WHERE id = ?").run("announcement-a"),
      /announcements cannot be deleted/
    );
    assert.throws(
      () => database.prepare("DELETE FROM organization_announcement_events WHERE id = ?").run("announcement-event-a"),
      /announcement events are append-only/
    );
    database.prepare("INSERT INTO projects (id, owner_id, name) VALUES (?, ?, ?)").run("project-a", "owner-a", "Project A");
    database.prepare("INSERT INTO projects (id, owner_id, name) VALUES (?, ?, ?)").run("project-b", "owner-a", "Project B");
    database.prepare("INSERT INTO projects (id, owner_id, name) VALUES (?, ?, ?)").run("project-foreign", "owner-b", "Foreign Project");
    database.prepare("INSERT INTO projects (id, owner_id, name) VALUES (?, ?, ?)").run("project-c", "owner-a", "Project C");
    database.prepare("INSERT INTO projects (id, owner_id, name) VALUES (?, ?, ?)").run("project-d", "owner-a", "Project D");
    database.prepare("INSERT INTO project_dependencies (id, owner_id, project_id, depends_on_project_id, created_by) VALUES (?, ?, ?, ?, ?)")
      .run("dependency-a-b", "owner-a", "project-a", "project-b", "owner-a");
    assert.throws(
      () => database.prepare("INSERT INTO project_dependencies (id, owner_id, project_id, depends_on_project_id, created_by) VALUES (?, ?, ?, ?, ?)")
        .run("dependency-a-foreign", "owner-a", "project-a", "project-foreign", "owner-a"),
      /project dependency owner mismatch/
    );
    assert.throws(
      () => database.prepare("INSERT INTO project_dependencies (id, owner_id, project_id, depends_on_project_id, created_by) VALUES (?, ?, ?, ?, ?)")
        .run("dependency-self", "owner-a", "project-a", "project-a", "owner-a"),
      /CHECK constraint failed/
    );

    database.prepare("INSERT INTO project_dependencies (id, owner_id, project_id, depends_on_project_id, created_by) VALUES (?, ?, ?, ?, ?)")
      .run("dependency-b-c", "owner-a", "project-b", "project-c", "owner-a");
    assert.throws(
      () => database.prepare("INSERT INTO project_dependencies (id, owner_id, project_id, depends_on_project_id, created_by) VALUES (?, ?, ?, ?, ?)")
        .run("dependency-c-a", "owner-a", "project-c", "project-a", "owner-a"),
      /project dependency cycle/
    );

    database.prepare("INSERT INTO project_dependencies (id, owner_id, project_id, depends_on_project_id, created_by) VALUES (?, ?, ?, ?, ?)")
      .run("dependency-c-d", "owner-a", "project-c", "project-d", "owner-a");
    assert.throws(
      () => database.prepare("UPDATE project_dependencies SET depends_on_project_id = ? WHERE id = ?")
        .run("project-a", "dependency-c-d"),
      /project dependency cycle/
    );

    database.prepare(
      "INSERT INTO backup_restore_receipts (id, owner_id, idempotency_key, source_sha256, result_json) VALUES (?, ?, ?, ?, ?)"
    ).run("receipt-test", "owner-test", "restore-idempotency-0001", "a".repeat(64), "{}");
    assert.throws(
      () => database.prepare("UPDATE backup_restore_receipts SET result_json = ? WHERE id = ?").run("{}", "receipt-test"),
      /backup restore receipts are immutable/
    );
    assert.throws(
      () => database.prepare("DELETE FROM backup_restore_receipts WHERE id = ?").run("receipt-test"),
      /backup restore receipts are immutable/
    );
  } finally {
    database.close();
  }
});
