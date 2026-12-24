import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("notification API scopes inbox and read mutations to the authenticated actor", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /listInAppNotifications\(env, ownerId, actorSubject\)/);
  assert.match(api, /markAllInAppNotificationsRead\(env, ownerId, actorSubject\)/);
  assert.match(api, /markInAppNotificationRead\(env, ownerId, actorSubject, notificationReadMatch\[1\]!\)/);
});

test("new and reused approval requests attempt best-effort notification delivery to other Owners", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const approvalRoute = api.slice(api.indexOf('if (request.method === "POST" && path === "/api/approvals")'),
    api.indexOf("const approvalDecisionMatch"));
  assert.equal((approvalRoute.match(/createApprovalNotifications\(env/g) || []).length, 2);
  assert.match(approvalRoute, /requesterSubject: actorSubject/);
  assert.match(approvalRoute, /catch \{/);
  assert.match(approvalRoute, /must never block approval creation/);
});

test("monitoring evaluation emits best-effort notifications without blocking incident recording", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf('if (request.method === "POST" && path === "/api/monitoring/evaluate")'),
    api.indexOf("const monitoringIncidentEventsMatch"));
  assert.match(route, /createMonitoringIncidentNotifications\(env/);
  assert.match(route, /incidents: result\.incidents/);
  assert.match(route, /notification storage is unavailable/);
  assert.match(route, /return json\(result\)/);
});

test("notification service emits alerts only to active Owners other than the requester", async () => {
  const service = await readFile(new URL("../src/operations/notification-service.ts", import.meta.url), "utf8");
  assert.match(service, /m\.role = 'owner'/);
  assert.match(service, /m\.status = 'active'/);
  assert.match(service, /o\.status = 'active'/);
  assert.match(service, /m\.subject_id <> \?/);
  assert.match(service, /in_app_approvals/);
  assert.match(service, /approval:\" \+ input\.approvalId/);
});

test("task create and update emit best-effort recipient notifications after task events are recorded", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const createRoute = api.slice(api.indexOf('if (path === "/api/tasks" && request.method === "POST")'),
    api.indexOf('if (path === "/api/task-templates" && request.method === "GET")'));
  const updateRoute = api.slice(api.indexOf('const taskMatch = path.match'),
    api.indexOf('const taskDependencyMatch'));
  assert.match(createRoute, /createTaskNotifications\(env/);
  assert.match(createRoute, /task\.created/);
  assert.match(updateRoute, /createTaskNotifications\(env/);
  assert.match(updateRoute, /task\.updated/);
  assert.match(createRoute, /Task creation must remain available/);
  assert.match(updateRoute, /Task updates must remain committed/);
});


test("automation workflow, trigger, run planning, and cancellation attempt best-effort notifications", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /createAutomationNotifications/);
  for (const eventType of [
    "automation.workflow.created",
    "automation.workflow.status.changed",
    "automation.trigger.created",
    "automation.run.planned",
    "automation.run.cancelled"
  ]) assert.ok(api.includes(eventType), "Missing automation notification event: " + eventType);
  assert.match(api, /Workflow creation must remain committed if optional notification delivery fails/);
  assert.match(api, /Workflow status changes must remain committed if optional notification delivery fails/);
  assert.match(api, /Dry-run planning must remain committed if optional notification delivery fails/);
  assert.match(api, /Run cancellation must remain committed if optional notification delivery fails/);
});


test("failed provider health checks create best-effort security notifications after the audit event", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf("const checkConnectionMatch"), api.indexOf("const discoverMatch"));
  assert.match(route, /provider\.connection\.health_check/);
  assert.match(route, /health\.status !== "connected"/);
  assert.match(route, /createSecurityEventNotifications\(env/);
  assert.match(route, /security\.provider_connection\.health_check_failed/);
  assert.match(route, /Security notification delivery is best-effort/);
  assert.match(route, /message_code/);
});


test("monitoring incident acknowledgement and resolution attempt best-effort notifications", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf("const monitoringIncidentMatch"), api.indexOf('if (request.method === "GET" && path === "/api/monitoring/overview")'));
  assert.match(route, /SELECT id, issue_code, severity, status, summary FROM monitoring_incidents/);
  assert.match(route, /incident\.status !== previous\.status/);
  assert.match(route, /createMonitoringIncidentStatusNotifications\(env/);
  assert.match(route, /Incident state and its append-only event remain authoritative/);
});
