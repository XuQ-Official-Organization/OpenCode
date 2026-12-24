import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Administration schema defines immutable role permissions, owner protection, and append-only audit events", async () => {
  const sql = await readFile(new URL("../migrations/0022_administration_control_plane.sql", import.meta.url), "utf8");
  for (const table of ["admin_account_profiles", "admin_preferences", "admin_notification_preferences", "admin_role_permissions", "admin_memberships", "admin_audit_events"]) {
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /admin_owner_role_immutable/);
  assert.match(sql, /admin_owner_membership_no_delete/);
  assert.match(sql, /admin_role_permissions_no_update/);
  assert.match(sql, /admin_role_permissions_no_delete/);
  assert.match(sql, /admin_audit_events_no_update/);
  assert.match(sql, /admin_audit_events_no_delete/);
  assert.match(sql, /'owner','\*'/);
  assert.doesNotMatch(sql, /invite_token|password_hash|session_cookie/i);
  const announcementMigration = await readFile(new URL("../migrations/0037_organization_announcements.sql", import.meta.url), "utf8");
  assert.match(announcementMigration, /ADD COLUMN in_app_announcements/);
});

test("Administration service is owner-scoped and exposes only profile, preferences, notifications, roles, members, and audit", async () => {
  const service = await readFile(new URL("../src/operations/admin-service.ts", import.meta.url), "utf8");
  assert.match(service, /ensureAdminRecords/);
  assert.match(service, /admin_account_profiles WHERE owner_id = \?/);
  assert.match(service, /admin_preferences WHERE owner_id = \?/);
  assert.match(service, /admin_notification_preferences WHERE owner_id = \?/);
  assert.match(service, /organization_memberships WHERE organization_id = \\?/);
  assert.match(service, /admin_audit_events WHERE owner_id = \?/);
  assert.match(service, /membership_management_enabled: false/);
  assert.match(service, /admin\.profile\.updated/);
  assert.match(service, /admin\.preferences\.updated/);
  assert.match(service, /admin\.notifications\.updated/);
  assert.match(service, /in_app_announcements/);
  assert.ok(!service.includes("await audit("), "audit writes must not be a separate operation");
});

test("Administration APIs expose owner-scoped profile, preferences, and in-app notification updates only", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.ok(api.includes('["/api/admin", "/api/admin/overview"]'));
  assert.ok(api.includes('path === "/api/admin/profile"'));
  assert.ok(api.includes('path === "/api/admin/preferences"'));
  assert.ok(api.includes('path === "/api/admin/notifications"'));
  assert.ok(api.includes("updateAdminProfile(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateAdminPreferences(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateAdminNotifications(env, ownerId, actorSubject"));
  assert.ok(api.includes("body.announcements"));
  assert.doesNotMatch(api, /\/api\/admin\/members|\/api\/admin\/invite|\/api\/admin\/sessions/);
});

test("Administration UI wires profile, preferences, notification, role, member, and audit views with synchronized assets", async () => {
  const [html, app, appSource, styles, styleSource] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8")
  ]);
  assert.ok(html.includes('data-view="admin"'));
  assert.ok(html.includes('id="admin-section"'));
  assert.ok(html.includes('id="admin-profile-form"'));
  assert.ok(html.includes('id="admin-preferences-form"'));
  assert.ok(html.includes('id="admin-notifications-form"'));
  assert.ok(html.includes('name="announcements"'));
  assert.ok(app.includes("notificationForm.elements.announcements"));
  assert.ok(app.includes("const loadAdmin = async"));
  assert.ok(app.includes('api("/api/admin")'));
  assert.ok(app.includes('api("/api/admin/profile"'));
  assert.ok(app.includes('api("/api/admin/preferences"'));
  assert.ok(app.includes('api("/api/admin/notifications"'));
  assert.equal(app, appSource);
  assert.ok(styles.includes(".admin-grid"));
  assert.ok(styles.includes(".light{"));
  assert.equal(styles, styleSource);
});

test("Administration setting changes and audit events commit atomically", async () => {
  const service = await readFile(new URL("../src/operations/admin-service.ts", import.meta.url), "utf8");
  for (const [fn, event] of [
    ["updateAdminProfile", "admin.profile.updated"],
    ["updateAdminPreferences", "admin.preferences.updated"],
    ["updateAdminNotifications", "admin.notifications.updated"]
  ]) {
    const start = service.indexOf(`export async function ${fn}`);
    assert.ok(start >= 0, `missing ${fn}`);
    const next = service.indexOf("\\nexport async function ", start + 1);
    const body = service.slice(start, next < 0 ? service.length : next);
    assert.ok(body.includes("env.DB.batch(["), `${fn} must batch its update and audit insert`);
    assert.ok(body.includes(`auditStatement(env, ownerId, actorId, "${event}"`), `${fn} must record its matching audit event`);
  }
  assert.ok(!service.includes("await audit("), "audit writes must not be a separate operation");
});
