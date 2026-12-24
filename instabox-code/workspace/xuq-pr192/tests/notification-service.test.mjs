import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

import { writeFile as __writeTempModule, unlink as __unlinkTempModule } from "node:fs/promises";
import { join as __tempModuleJoin } from "node:path";
import { tmpdir as __tempModuleDir } from "node:os";
import { pathToFileURL as __tempModuleURL } from "node:url";

let __tempModuleSeq = 0;

const __importCompiledModule = async (name, counter, compiled) => {
  const file = __tempModuleJoin(__tempModuleDir(), `xuq-test-${name}-${++__tempModuleSeq}-${process.pid}.mjs`);
  await __writeTempModule(file, compiled, "utf8");
  try {
    return await import(__tempModuleURL(file).href);
  } finally {
    __unlinkTempModule(file).catch(() => {});
  }
};


let instance = 0;
const loadService = async () => {
  const source = await readFile(new URL("../src/operations/notification-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("notification-service", instance, compiled);
};

const makeEnv = ({ preferences = 1, recipients = [{ subject_id: "owner-b" }, { subject_id: "owner-c" }], batchChanges = [] } = {}) => {
  const calls = [];
  const batches = [];
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() {
            calls.push({ kind: "first", sql: this.sql, values: this.values });
            if (this.sql.includes("in_app_tasks")) return preferences === null ? null : { in_app_tasks: preferences };
            if (this.sql.includes("in_app_automation")) return preferences === null ? null : { in_app_automation: preferences };
            if (this.sql.includes("in_app_announcements")) return preferences === null ? null : { in_app_announcements: preferences };
            if (this.sql.includes("in_app_security")) return preferences === null ? null : { in_app_security: preferences };
            if (this.sql.includes("admin_notification_preferences")) return preferences === null ? null : { in_app_approvals: preferences };
            if (this.sql.includes("COUNT(*)")) return { total: 3 };
            return null;
          },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            if (this.sql.includes("organization_memberships")) return { results: recipients };
            return { results: [] };
          }
        };
        return statement;
      },
      async batch(statements) {
        batches.push(statements);
        return statements.map((statement, index) => ({ meta: { changes: batchChanges[index] ?? 1 } }));
      }
    }
  };
  return { env, calls, batches };
};

test("approval notifications honor the workspace preference and target only other active Owners", async () => {
  const { createApprovalNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ batchChanges: [1, 1, 0, 0] });
  const created = await createApprovalNotifications(env, {
    ownerId: "workspace-1", requesterSubject: "owner-a", approvalId: "approval-1",
    action: "project.delete", targetType: "project", targetId: "project-1"
  });
  assert.equal(created, 1, "duplicate notification inserts are not counted as new notifications");
  assert.equal(calls[0].values[0], "workspace-1");
  assert.match(calls[1].sql, /role = 'owner'/);
  assert.match(calls[1].sql, /m\.subject_id <> \?/);
  assert.deepEqual(calls[1].values, ["workspace-1", "owner-a"]);
  assert.equal(batches[0].length, 4);
  assert.match(batches[0][0].sql, /INSERT OR IGNORE INTO in_app_notifications/);
  assert.match(batches[0][0].sql, /'approvals', 'approval\.requested'/);
  assert.match(batches[0][1].sql, /WHERE changes\(\) = 1/);
});

test("disabled approval notifications do not query recipients or write records", async () => {
  const { createApprovalNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ preferences: 0 });
  const created = await createApprovalNotifications(env, {
    ownerId: "workspace-1", requesterSubject: "owner-a", approvalId: "approval-2",
    action: "provider.connect", targetType: "provider", targetId: "cloudflare"
  });
  assert.equal(created, 0);
  assert.equal(calls.length, 1);
  assert.equal(batches.length, 0);
});

test("notification inbox and unread count are scoped to the authenticated recipient", async () => {
  const { listInAppNotifications } = await loadService();
  const { env, calls } = makeEnv();
  const result = await listInAppNotifications(env, "workspace-1", "owner-b");
  assert.equal(result.unread_count, 3);
  assert.match(calls[0].sql, /owner_id = \? AND recipient_subject = \?/);
  assert.deepEqual(calls[0].values, ["workspace-1", "owner-b"]);
  assert.match(calls[1].sql, /owner_id = \? AND recipient_subject = \?/);
  assert.deepEqual(calls[1].values, ["workspace-1", "owner-b"]);
});

test("mark-read uses owner and recipient guards and appends an event only for a changed row", async () => {
  const { markInAppNotificationRead } = await loadService();
  const { env, batches } = makeEnv({ batchChanges: [1, 1] });
  const changed = await markInAppNotificationRead(env, "workspace-1", "owner-b", "notification-1");
  assert.equal(changed, true);
  assert.match(batches[0][0].sql, /id = \? AND owner_id = \? AND recipient_subject = \?/);
  assert.match(batches[0][1].sql, /INSERT INTO in_app_notification_events/);
  assert.match(batches[0][1].sql, /WHERE id = \? AND owner_id = \?/);
  assert.match(batches[0][1].sql, /changes\(\) = 1/);
});

test("mark-all-read writes append-only events and updates only the current recipient inbox", async () => {
  const { markAllInAppNotificationsRead } = await loadService();
  const { env, batches } = makeEnv({ batchChanges: [3, 3] });
  const updated = await markAllInAppNotificationsRead(env, "workspace-1", "owner-b");
  assert.equal(updated, 3);
  assert.match(batches[0][0].sql, /INSERT INTO in_app_notification_events/);
  assert.match(batches[0][0].sql, /recipient_subject = \?/);
  assert.match(batches[0][1].sql, /UPDATE in_app_notifications SET read_at/);
  assert.match(batches[0][1].sql, /recipient_subject = \?/);
});

test("notification schema enforces active recipients, immutable content, and append-only history", async () => {
  const migration = await readFile(new URL("../migrations/0036_in_app_notifications.sql", import.meta.url), "utf8");
  assert.match(migration, /FOREIGN KEY\(owner_id, recipient_subject\)/);
  assert.match(migration, /in_app_notifications_active_recipient_guard/);
  assert.match(migration, /in_app_notifications_identity_immutable/);
  assert.match(migration, /in_app_notifications_no_delete/);
  assert.match(migration, /in_app_notification_events_no_update/);
  assert.match(migration, /in_app_notification_events_no_delete/);
});

test("monitoring notifications target active responders and only open warning or critical incidents", async () => {
  const { createMonitoringIncidentNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ batchChanges: [1, 1, 0, 0] });
  const created = await createMonitoringIncidentNotifications(env, {
    ownerId: "workspace-1",
    actorSubject: "operator-a",
    incidents: [
      { id: "incident-1", issue_code: "database_unavailable", severity: "critical", status: "open", summary: "Database unavailable" },
      { id: "incident-2", issue_code: "task_backlog", severity: "warning", status: "acknowledged", summary: "Task backlog" },
      { id: "incident-3", issue_code: "old_info", severity: "info", status: "open", summary: "Informational signal" }
    ]
  });
  assert.equal(created, 1, "only eligible open incidents are emitted and duplicate inserts are ignored");
  assert.equal(calls[0].values[0], "workspace-1");
  assert.match(calls[1].sql, /role IN \('owner','administrator','operator'\)/);
  assert.match(calls[1].sql, /m\.subject_id <> \?/);
  assert.deepEqual(calls[1].values, ["workspace-1", "operator-a"]);
  assert.equal(batches[0].length, 4);
  assert.match(batches[0][0].sql, /'incidents', 'monitoring\.incident\.opened'/);
  assert.match(batches[0][0].sql, /monitoring_incident/);
});

test("disabled security notification preference suppresses monitoring incident alerts", async () => {
  const { createMonitoringIncidentNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ preferences: 0 });
  const created = await createMonitoringIncidentNotifications(env, {
    ownerId: "workspace-1",
    actorSubject: "operator-a",
    incidents: [
      { id: "incident-1", issue_code: "database_unavailable", severity: "critical", status: "open", summary: "Database unavailable" }
    ]
  });
  assert.equal(created, 0);
  assert.equal(calls.length, 1);
  assert.equal(batches.length, 0);
});

test("published announcements notify other active workspace members with deduplication", async () => {
  const { createAnnouncementNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ batchChanges: [1, 1, 0, 0] });
  const created = await createAnnouncementNotifications(env, {
    ownerId: "workspace-1", actorSubject: "owner-a", announcementId: "announcement-1",
    title: "Release", body: "The workspace update is ready."
  });
  assert.equal(created, 1);
  assert.equal(calls[0].values[0], "workspace-1");
  assert.match(calls[1].sql, /m\.status = 'active'/);
  assert.match(calls[1].sql, /m\.subject_id <> \?/);
  assert.doesNotMatch(calls[1].sql, /m\.role =/);
  assert.deepEqual(calls[1].values, ["workspace-1", "owner-a"]);
  assert.match(batches[0][0].sql, /'announcements', 'announcement\.published'/);
  assert.equal(batches[0][0].values[5], "announcement:announcement-1:published");
});

test("disabled announcement preference suppresses workspace announcement delivery", async () => {
  const { createAnnouncementNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ preferences: 0 });
  const created = await createAnnouncementNotifications(env, {
    ownerId: "workspace-1", actorSubject: "owner-a", announcementId: "announcement-2",
    title: "Release", body: "The workspace update is ready."
  });
  assert.equal(created, 0);
  assert.equal(calls.length, 1);
  assert.equal(batches.length, 0);
});

test("task events notify other active workspace members with event-level deduplication", async () => {
  const { createTaskNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ batchChanges: [1, 1, 0, 0] });
  const created = await createTaskNotifications(env, {
    ownerId: "workspace-1", actorSubject: "operator-a", taskId: "task-1",
    taskEventId: "task-event-1", eventType: "task.created",
    title: "Prepare release", status: "inbox", priority: "high"
  });
  assert.equal(created, 1);
  assert.equal(calls[0].values[0], "workspace-1");
  assert.match(calls[1].sql, /m\.status = 'active'/);
  assert.match(calls[1].sql, /m\.subject_id <> \?/);
  assert.deepEqual(calls[1].values, ["workspace-1", "operator-a"]);
  assert.match(batches[0][0].sql, /'tasks'/);
  assert.equal(batches[0][0].values[7], "task-event:task-event-1");
  assert.equal(batches[0][0].values[3], "task.created");
});

test("disabled task notification preference suppresses task event delivery", async () => {
  const { createTaskNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ preferences: 0 });
  const created = await createTaskNotifications(env, {
    ownerId: "workspace-1", actorSubject: "operator-a", taskId: "task-1",
    taskEventId: "task-event-2", eventType: "task.updated",
    title: "Prepare release", status: "in_progress", priority: "high"
  });
  assert.equal(created, 0);
  assert.equal(calls.length, 1);
  assert.equal(batches.length, 0);
});


test("automation notifications honor the workspace preference and target other active members", async () => {
  const { createAutomationNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ batchChanges: [1, 1, 0, 0] });
  const created = await createAutomationNotifications(env, {
    ownerId: "workspace-1", actorSubject: "owner-a",
    eventKey: "run:run-1:planned", eventType: "automation.run.planned",
    targetType: "automation_run", targetId: "run-1",
    title: "Automation dry-run planned", message: "No steps were executed."
  });
  assert.equal(created, 1);
  assert.match(calls[0].sql, /in_app_automation/);
  assert.deepEqual(calls[0].values, ["workspace-1"]);
  assert.match(calls[1].sql, /m.status = 'active'/);
  assert.match(calls[1].sql, /o.status = 'active'/);
  assert.match(calls[1].sql, /m.subject_id <> \?/);
  assert.deepEqual(calls[1].values, ["workspace-1", "owner-a"]);
  assert.equal(batches[0].length, 4);
  assert.match(batches[0][0].sql, /'automation'/);
  assert.match(batches[0][0].sql, /INSERT OR IGNORE INTO in_app_notifications/);
  assert.match(batches[0][1].sql, /WHERE changes\(\) = 1/);
});

test("disabled automation notification preference suppresses recipient lookup and writes", async () => {
  const { createAutomationNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ preferences: 0 });
  const created = await createAutomationNotifications(env, {
    ownerId: "workspace-1", actorSubject: "owner-a",
    eventKey: "workflow:wf-1:created", eventType: "automation.workflow.created",
    targetType: "automation_workflow", targetId: "wf-1",
    title: "Workflow created", message: "Workflow created."
  });
  assert.equal(created, 0);
  assert.equal(calls.length, 1);
  assert.equal(batches.length, 0);
});


test("security event notifications honor the security preference and reach other active Owners and Administrators", async () => {
  const { createSecurityEventNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ batchChanges: [1, 1, 0, 0] });
  const created = await createSecurityEventNotifications(env, {
    ownerId: "workspace-1", actorSubject: "owner-a",
    eventKey: "provider-health:connection-1:credential_invalid:2026-12-10",
    eventType: "security.provider_connection.health_check_failed",
    targetType: "provider_connection", targetId: "connection-1",
    title: "Provider connection check failed", message: "Review the connection and credential status."
  });
  assert.equal(created, 1);
  assert.match(calls[0].sql, /in_app_security/);
  assert.match(calls[1].sql, /role IN \('owner','administrator'\)/);
  assert.match(calls[1].sql, /m\.status = 'active'/);
  assert.match(calls[1].sql, /o\.status = 'active'/);
  assert.match(calls[1].sql, /m\.subject_id <> \?/);
  assert.deepEqual(calls[1].values, ["workspace-1", "owner-a"]);
  assert.match(batches[0][0].sql, /'security'/);
  assert.match(batches[0][0].sql, /INSERT OR IGNORE INTO in_app_notifications/);
  assert.match(batches[0][1].sql, /WHERE changes\(\) = 1/);
});

test("disabled security notifications suppress recipient lookup and writes", async () => {
  const { createSecurityEventNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ preferences: 0 });
  const created = await createSecurityEventNotifications(env, {
    ownerId: "workspace-1", actorSubject: "owner-a",
    eventKey: "provider-health:connection-1:credential_invalid:2026-12-10",
    eventType: "security.provider_connection.health_check_failed",
    targetType: "provider_connection", targetId: "connection-1",
    title: "Provider connection check failed", message: "Review the connection."
  });
  assert.equal(created, 0);
  assert.equal(calls.length, 1);
  assert.equal(batches.length, 0);
});


test("monitoring incident acknowledgement and resolution notify other active responders", async () => {
  const { createMonitoringIncidentStatusNotifications } = await loadService();
  const { env, calls, batches } = makeEnv({ batchChanges: [1, 1, 0, 0] });
  const created = await createMonitoringIncidentStatusNotifications(env, {
    ownerId: "workspace-1", actorSubject: "operator-a",
    incident: {
      id: "incident-1", issue_code: "provider_unavailable", severity: "critical",
      status: "resolved", summary: "Provider unavailable", updated_at: "2026-12-10T00:00:00Z"
    },
    previousStatus: "acknowledged"
  });
  assert.equal(created, 1);
  assert.match(calls[0].sql, /in_app_security/);
  assert.match(calls[1].sql, /role IN \('owner','administrator','operator'\)/);
  assert.match(calls[1].sql, /m\.status = 'active'/);
  assert.match(calls[1].sql, /o\.status = 'active'/);
  assert.match(calls[1].sql, /m\.subject_id <> \?/);
  assert.deepEqual(calls[1].values, ["workspace-1", "operator-a"]);
  assert.equal(batches[0][0].values[3], "monitoring.incident.resolved");
  assert.match(batches[0][0].sql, /INSERT OR IGNORE INTO in_app_notifications/);
  assert.match(batches[0][1].sql, /WHERE changes\(\) = 1/);
});

test("monitoring incident notification publisher ignores unchanged and low-severity incidents", async () => {
  const { createMonitoringIncidentStatusNotifications } = await loadService();
  const unchanged = makeEnv();
  const result = await createMonitoringIncidentStatusNotifications(unchanged.env, {
    ownerId: "workspace-1", actorSubject: "operator-a",
    incident: { id: "incident-1", issue_code: "x", severity: "critical", status: "resolved", summary: "Done" },
    previousStatus: "resolved"
  });
  assert.equal(result, 0);
  assert.equal(unchanged.calls.length, 0);
  const low = makeEnv();
  const lowResult = await createMonitoringIncidentStatusNotifications(low.env, {
    ownerId: "workspace-1", actorSubject: "operator-a",
    incident: { id: "incident-2", issue_code: "x", severity: "info", status: "resolved", summary: "Done" },
    previousStatus: "open"
  });
  assert.equal(lowResult, 0);
  assert.equal(low.calls.length, 0);
});
