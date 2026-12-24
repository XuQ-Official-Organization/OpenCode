import type { Env } from "../types";

export interface InAppNotification {
  id: string;
  category: string;
  event_type: string;
  title: string;
  message: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
  read_at: string | null;
}

export async function createApprovalNotifications(
  env: Env,
  input: {
    ownerId: string;
    requesterSubject: string;
    approvalId: string;
    action: string;
    targetType: string;
    targetId: string;
  }
): Promise<number> {
  const preferences = await env.DB.prepare(
    "SELECT in_app_approvals FROM admin_notification_preferences WHERE owner_id = ?"
  ).bind(input.ownerId).first<{ in_app_approvals: number }>();
  if (Number(preferences?.in_app_approvals ?? 1) !== 1) return 0;

  const recipients = await env.DB.prepare(
    "SELECT m.subject_id FROM organization_memberships m " +
    "JOIN organizations o ON o.id = m.organization_id " +
    "WHERE m.organization_id = ? AND m.role = 'owner' AND m.status = 'active' " +
    "AND o.status = 'active' AND m.subject_id <> ? ORDER BY m.subject_id LIMIT 50"
  ).bind(input.ownerId, input.requesterSubject).all<{ subject_id: string }>();

  const statements = recipients.results.flatMap((recipient) => {
    const notificationId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const dedupeKey = "approval:" + input.approvalId;
    const details = JSON.stringify({
      approval_id: input.approvalId,
      action: input.action,
      target_type: input.targetType,
      target_id: input.targetId
    });
    return [
      env.DB.prepare(
        "INSERT OR IGNORE INTO in_app_notifications " +
        "(id, owner_id, recipient_subject, category, event_type, title, message, target_type, target_id, dedupe_key) " +
        "VALUES (?, ?, ?, 'approvals', 'approval.requested', 'Owner approval requested', ?, 'approval', ?, ?)"
      ).bind(
        notificationId, input.ownerId, recipient.subject_id,
        input.action + " · " + input.targetType + ": " + input.targetId,
        input.approvalId, dedupeKey
      ),
      env.DB.prepare(
        "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
        "SELECT ?, ?, ?, ?, 'created', ? WHERE changes() = 1"
      ).bind(eventId, input.ownerId, notificationId, input.requesterSubject, details)
    ];
  });
  if (!statements.length) return 0;
  const results = await env.DB.batch(statements);
  return results.reduce((count, result, index) =>
    index % 2 === 0 ? count + Number(result.meta?.changes ?? 0) : count, 0);
}

export async function listInAppNotifications(
  env: Env,
  ownerId: string,
  recipientSubject: string
): Promise<{ notifications: InAppNotification[]; unread_count: number }> {
  const [rows, unread] = await Promise.all([
    env.DB.prepare(
      "SELECT id, category, event_type, title, message, target_type, target_id, created_at, read_at " +
      "FROM in_app_notifications WHERE owner_id = ? AND recipient_subject = ? AND archived_at IS NULL " +
      "ORDER BY created_at DESC, id DESC LIMIT 100"
    ).bind(ownerId, recipientSubject).all<InAppNotification>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS total FROM in_app_notifications " +
      "WHERE owner_id = ? AND recipient_subject = ? AND archived_at IS NULL AND read_at IS NULL"
    ).bind(ownerId, recipientSubject).first<{ total: number }>()
  ]);
  return { notifications: rows.results, unread_count: Number(unread?.total ?? 0) };
}

export async function markInAppNotificationRead(
  env: Env,
  ownerId: string,
  recipientSubject: string,
  notificationId: string
): Promise<boolean> {
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE in_app_notifications SET read_at = CURRENT_TIMESTAMP " +
      "WHERE id = ? AND owner_id = ? AND recipient_subject = ? AND archived_at IS NULL AND read_at IS NULL"
    ).bind(notificationId, ownerId, recipientSubject),
    env.DB.prepare(
      "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
      "SELECT ?, ?, id, ?, 'read', '{}' FROM in_app_notifications WHERE id = ? AND owner_id = ? " +
      "AND recipient_subject = ? AND read_at IS NOT NULL AND changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, recipientSubject, notificationId, ownerId, recipientSubject)
  ]);
  return Number(results[0]?.meta?.changes ?? 0) === 1;
}

export async function markAllInAppNotificationsRead(
  env: Env,
  ownerId: string,
  recipientSubject: string
): Promise<number> {
  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
      "SELECT lower(hex(randomblob(16))), owner_id, id, ?, 'read_all', '{}' FROM in_app_notifications " +
      "WHERE owner_id = ? AND recipient_subject = ? AND archived_at IS NULL AND read_at IS NULL"
    ).bind(recipientSubject, ownerId, recipientSubject),
    env.DB.prepare(
      "UPDATE in_app_notifications SET read_at = CURRENT_TIMESTAMP " +
      "WHERE owner_id = ? AND recipient_subject = ? AND archived_at IS NULL AND read_at IS NULL"
    ).bind(ownerId, recipientSubject)
  ]);
  return Number(results[1]?.meta?.changes ?? 0);
}


export async function createMonitoringIncidentNotifications(
  env: Env,
  input: {
    ownerId: string;
    actorSubject: string;
    incidents: Array<{
      id: string;
      issue_code: string;
      severity: string;
      status: string;
      summary: string;
    }>;
  }
): Promise<number> {
  const preferences = await env.DB.prepare(
    "SELECT in_app_security FROM admin_notification_preferences WHERE owner_id = ?"
  ).bind(input.ownerId).first<{ in_app_security: number }>();
  if (Number(preferences?.in_app_security ?? 1) !== 1) return 0;

  const activeIncidents = input.incidents.filter((incident) =>
    incident.status === "open" && (incident.severity === "warning" || incident.severity === "critical")
  );
  if (!activeIncidents.length) return 0;

  const recipients = await env.DB.prepare(
    "SELECT m.subject_id FROM organization_memberships m " +
    "JOIN organizations o ON o.id = m.organization_id " +
    "WHERE m.organization_id = ? AND m.role IN ('owner','administrator','operator') " +
    "AND m.status = 'active' AND o.status = 'active' AND m.subject_id <> ? " +
    "ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'administrator' THEN 1 ELSE 2 END, m.subject_id LIMIT 100"
  ).bind(input.ownerId, input.actorSubject).all<{ subject_id: string }>();

  const statements = activeIncidents.flatMap((incident) =>
    recipients.results.flatMap((recipient) => {
      const notificationId = crypto.randomUUID();
      const eventId = crypto.randomUUID();
      const dedupeKey = "monitoring-incident:" + incident.id + ":opened";
      const details = JSON.stringify({
        incident_id: incident.id,
        issue_code: incident.issue_code,
        severity: incident.severity
      });
      return [
        env.DB.prepare(
          "INSERT OR IGNORE INTO in_app_notifications " +
          "(id, owner_id, recipient_subject, category, event_type, title, message, target_type, target_id, dedupe_key) " +
          "VALUES (?, ?, ?, 'incidents', 'monitoring.incident.opened', 'Monitoring incident opened', ?, 'monitoring_incident', ?, ?)"
        ).bind(
          notificationId, input.ownerId, recipient.subject_id,
          incident.summary.slice(0, 1000), incident.id, dedupeKey
        ),
        env.DB.prepare(
          "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
          "SELECT ?, ?, ?, ?, 'created', ? WHERE changes() = 1"
        ).bind(eventId, input.ownerId, notificationId, input.actorSubject, details)
      ];
    })
  );
  if (!statements.length) return 0;
  const results = await env.DB.batch(statements);
  return results.reduce((count, result, index) =>
    index % 2 === 0 ? count + Number(result.meta?.changes ?? 0) : count, 0);
}


export async function createAnnouncementNotifications(
  env: Env,
  input: {
    ownerId: string;
    actorSubject: string;
    announcementId: string;
    title: string;
    body: string;
  }
): Promise<number> {
  const preferences = await env.DB.prepare(
    "SELECT in_app_announcements FROM admin_notification_preferences WHERE owner_id = ?"
  ).bind(input.ownerId).first<{ in_app_announcements: number }>();
  if (Number(preferences?.in_app_announcements ?? 1) !== 1) return 0;

  const recipients = await env.DB.prepare(
    "SELECT m.subject_id FROM organization_memberships m " +
    "JOIN organizations o ON o.id = m.organization_id " +
    "WHERE m.organization_id = ? AND m.status = 'active' AND o.status = 'active' " +
    "AND m.subject_id <> ? ORDER BY m.subject_id LIMIT 200"
  ).bind(input.ownerId, input.actorSubject).all<{ subject_id: string }>();

  const statements = recipients.results.flatMap((recipient) => {
    const notificationId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const dedupeKey = "announcement:" + input.announcementId + ":published";
    const details = JSON.stringify({ announcement_id: input.announcementId });
    return [
      env.DB.prepare(
        "INSERT OR IGNORE INTO in_app_notifications " +
        "(id, owner_id, recipient_subject, category, event_type, title, message, target_type, target_id, dedupe_key) " +
        "VALUES (?, ?, ?, 'announcements', 'announcement.published', 'Workspace announcement', ?, 'announcement', ?, ?)"
      ).bind(
        notificationId, input.ownerId, recipient.subject_id,
        (input.title + "\n" + input.body).slice(0, 1000),
        input.announcementId, dedupeKey
      ),
      env.DB.prepare(
        "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
        "SELECT ?, ?, ?, ?, 'created', ? WHERE changes() = 1"
      ).bind(eventId, input.ownerId, notificationId, input.actorSubject, details)
    ];
  });
  if (!statements.length) return 0;
  const results = await env.DB.batch(statements);
  return results.reduce((count, result, index) =>
    index % 2 === 0 ? count + Number(result.meta?.changes ?? 0) : count, 0);
}


export async function createTaskNotifications(
  env: Env,
  input: {
    ownerId: string;
    actorSubject: string;
    taskId: string;
    taskEventId: string;
    eventType: "task.created" | "task.updated";
    title: string;
    status: string;
    priority: string;
  }
): Promise<number> {
  const preferences = await env.DB.prepare(
    "SELECT in_app_tasks FROM admin_notification_preferences WHERE owner_id = ?"
  ).bind(input.ownerId).first<{ in_app_tasks: number }>();
  if (Number(preferences?.in_app_tasks ?? 1) !== 1) return 0;

  const recipients = await env.DB.prepare(
    "SELECT m.subject_id FROM organization_memberships m " +
    "JOIN organizations o ON o.id = m.organization_id " +
    "WHERE m.organization_id = ? AND m.status = 'active' AND o.status = 'active' " +
    "AND m.subject_id <> ? ORDER BY m.subject_id LIMIT 200"
  ).bind(input.ownerId, input.actorSubject).all<{ subject_id: string }>();

  const statements = recipients.results.flatMap((recipient) => {
    const notificationId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const dedupeKey = "task-event:" + input.taskEventId;
    const details = JSON.stringify({
      task_id: input.taskId, task_event_id: input.taskEventId, event_type: input.eventType
    });
    return [
      env.DB.prepare(
        "INSERT OR IGNORE INTO in_app_notifications " +
        "(id, owner_id, recipient_subject, category, event_type, title, message, target_type, target_id, dedupe_key) " +
        "VALUES (?, ?, ?, 'tasks', ?, ?, ?, 'task', ?, ?)"
      ).bind(
        notificationId, input.ownerId, recipient.subject_id, input.eventType,
        input.eventType === "task.created" ? "Task created" : "Task updated",
        (input.title + " · " + input.status + " · " + input.priority).slice(0, 1000),
        input.taskId, dedupeKey
      ),
      env.DB.prepare(
        "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
        "SELECT ?, ?, ?, ?, 'created', ? WHERE changes() = 1"
      ).bind(eventId, input.ownerId, notificationId, input.actorSubject, details)
    ];
  });
  if (!statements.length) return 0;
  const results = await env.DB.batch(statements);
  return results.reduce((count, result, index) =>
    index % 2 === 0 ? count + Number(result.meta?.changes ?? 0) : count, 0);
}


export async function createAutomationNotifications(
  env: Env,
  input: {
    ownerId: string;
    actorSubject: string;
    eventKey: string;
    eventType: string;
    targetType: "automation_workflow" | "automation_run" | "automation_trigger";
    targetId: string;
    title: string;
    message: string;
  }
): Promise<number> {
  const preferences = await env.DB.prepare(
    "SELECT in_app_automation FROM admin_notification_preferences WHERE owner_id = ?"
  ).bind(input.ownerId).first<{ in_app_automation: number }>();
  if (Number(preferences?.in_app_automation ?? 1) !== 1) return 0;

  const recipients = await env.DB.prepare(
    "SELECT m.subject_id FROM organization_memberships m " +
    "JOIN organizations o ON o.id = m.organization_id " +
    "WHERE m.organization_id = ? AND m.status = 'active' AND o.status = 'active' " +
    "AND m.subject_id <> ? ORDER BY m.subject_id LIMIT 200"
  ).bind(input.ownerId, input.actorSubject).all<{ subject_id: string }>();

  const statements = recipients.results.flatMap((recipient) => {
    const notificationId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const dedupeKey = "automation:" + input.eventKey;
    const details = JSON.stringify({
      event_type: input.eventType,
      target_type: input.targetType,
      target_id: input.targetId
    });
    return [
      env.DB.prepare(
        "INSERT OR IGNORE INTO in_app_notifications " +
        "(id, owner_id, recipient_subject, category, event_type, title, message, target_type, target_id, dedupe_key) " +
        "VALUES (?, ?, ?, 'automation', ?, ?, ?, ?, ?, ?)"
      ).bind(
        notificationId, input.ownerId, recipient.subject_id, input.eventType,
        input.title.slice(0, 160), input.message.slice(0, 1000),
        input.targetType, input.targetId, dedupeKey
      ),
      env.DB.prepare(
        "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
        "SELECT ?, ?, ?, ?, 'created', ? WHERE changes() = 1"
      ).bind(eventId, input.ownerId, notificationId, input.actorSubject, details)
    ];
  });
  if (!statements.length) return 0;
  const results = await env.DB.batch(statements);
  return results.reduce((count, result, index) =>
    index % 2 === 0 ? count + Number(result.meta?.changes ?? 0) : count, 0);
}


export async function createSecurityEventNotifications(
  env: Env,
  input: {
    ownerId: string;
    actorSubject: string;
    eventKey: string;
    eventType: string;
    targetType: string;
    targetId: string;
    title: string;
    message: string;
  }
): Promise<number> {
  const preferences = await env.DB.prepare(
    "SELECT in_app_security FROM admin_notification_preferences WHERE owner_id = ?"
  ).bind(input.ownerId).first<{ in_app_security: number }>();
  if (Number(preferences?.in_app_security ?? 1) !== 1) return 0;

  const recipients = await env.DB.prepare(
    "SELECT m.subject_id FROM organization_memberships m " +
    "JOIN organizations o ON o.id = m.organization_id " +
    "WHERE m.organization_id = ? AND m.role IN ('owner','administrator') " +
    "AND m.status = 'active' AND o.status = 'active' AND m.subject_id <> ? " +
    "ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, m.subject_id LIMIT 50"
  ).bind(input.ownerId, input.actorSubject).all<{ subject_id: string }>();

  const statements = recipients.results.flatMap((recipient) => {
    const notificationId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const dedupeKey = "security:" + input.eventKey;
    const details = JSON.stringify({
      event_type: input.eventType,
      target_type: input.targetType,
      target_id: input.targetId
    });
    return [
      env.DB.prepare(
        "INSERT OR IGNORE INTO in_app_notifications " +
        "(id, owner_id, recipient_subject, category, event_type, title, message, target_type, target_id, dedupe_key) " +
        "VALUES (?, ?, ?, 'security', ?, ?, ?, ?, ?, ?)"
      ).bind(
        notificationId, input.ownerId, recipient.subject_id, input.eventType,
        input.title.slice(0, 160), input.message.slice(0, 1000),
        input.targetType, input.targetId, dedupeKey
      ),
      env.DB.prepare(
        "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
        "SELECT ?, ?, ?, ?, 'created', ? WHERE changes() = 1"
      ).bind(eventId, input.ownerId, notificationId, input.actorSubject, details)
    ];
  });
  if (!statements.length) return 0;
  const results = await env.DB.batch(statements);
  return results.reduce((count, result, index) =>
    index % 2 === 0 ? count + Number(result.meta?.changes ?? 0) : count, 0);
}


export async function createMonitoringIncidentStatusNotifications(
  env: Env,
  input: {
    ownerId: string;
    actorSubject: string;
    incident: {
      id: string;
      issue_code: string;
      severity: string;
      status: string;
      summary: string;
      updated_at?: string;
    };
    previousStatus: string;
  }
): Promise<number> {
  if (input.incident.status === input.previousStatus) return 0;
  if (!["acknowledged", "resolved"].includes(input.incident.status)) return 0;
  if (!["warning", "critical"].includes(input.incident.severity)) return 0;
  const preferences = await env.DB.prepare(
    "SELECT in_app_security FROM admin_notification_preferences WHERE owner_id = ?"
  ).bind(input.ownerId).first<{ in_app_security: number }>();
  if (Number(preferences?.in_app_security ?? 1) !== 1) return 0;

  const recipients = await env.DB.prepare(
    "SELECT m.subject_id FROM organization_memberships m " +
    "JOIN organizations o ON o.id = m.organization_id " +
    "WHERE m.organization_id = ? AND m.role IN ('owner','administrator','operator') " +
    "AND m.status = 'active' AND o.status = 'active' AND m.subject_id <> ? " +
    "ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'administrator' THEN 1 ELSE 2 END, m.subject_id LIMIT 100"
  ).bind(input.ownerId, input.actorSubject).all<{ subject_id: string }>();

  const eventType = input.incident.status === "resolved"
    ? "monitoring.incident.resolved" : "monitoring.incident.acknowledged";
  const dedupeKey = "monitoring-incident:" + input.incident.id + ":" + input.incident.status;
  const details = JSON.stringify({
    incident_id: input.incident.id, issue_code: input.incident.issue_code,
    severity: input.incident.severity, from: input.previousStatus, to: input.incident.status
  });
  const statements = recipients.results.flatMap((recipient) => {
    const notificationId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const title = input.incident.status === "resolved"
      ? "Monitoring incident resolved" : "Monitoring incident acknowledged";
    const message = (input.incident.summary + " · " + input.incident.status).slice(0, 1000);
    return [
      env.DB.prepare(
        "INSERT OR IGNORE INTO in_app_notifications " +
        "(id, owner_id, recipient_subject, category, event_type, title, message, target_type, target_id, dedupe_key) " +
        "VALUES (?, ?, ?, 'incidents', ?, ?, ?, 'monitoring_incident', ?, ?)"
      ).bind(notificationId, input.ownerId, recipient.subject_id, eventType, title, message, input.incident.id, dedupeKey),
      env.DB.prepare(
        "INSERT INTO in_app_notification_events (id, owner_id, notification_id, actor_subject, event_type, details_json) " +
        "SELECT ?, ?, ?, ?, 'created', ? WHERE changes() = 1"
      ).bind(eventId, input.ownerId, notificationId, input.actorSubject, details)
    ];
  });
  if (!statements.length) return 0;
  const results = await env.DB.batch(statements);
  return results.reduce((count, result, index) =>
    index % 2 === 0 ? count + Number(result.meta?.changes ?? 0) : count, 0);
}
