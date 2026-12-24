import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

test("Administration schema defines owner-scoped profile, preferences, role permissions, and audit records", async () => {
  const sql = await readFile(new URL("../migrations/0022_administration_control_plane.sql", import.meta.url), "utf8");
  for (const table of ["admin_account_profiles", "admin_preferences", "admin_notification_preferences", "admin_role_permissions", "admin_memberships", "admin_audit_events"]) {
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /PRIMARY KEY\(owner_id, subject_id\)/);
  assert.match(sql, /role IN \('owner','administrator','operator','viewer'\)/);
  assert.match(sql, /admin_owner_role_immutable/);
  assert.match(sql, /admin_owner_membership_no_delete/);
  assert.match(sql, /idx_admin_single_owner_membership/);
  assert.match(sql, /admin_audit_events_actor_owner_guard/);
  assert.match(sql, /administrative audit actor must be an active owner-scoped member/);
  assert.match(sql, /admin_audit_events_no_update/);
  assert.match(sql, /admin_audit_events_no_delete/);
  assert.match(sql, /role permission definitions are immutable/);
  const announcementMigration = await readFile(new URL("../migrations/0037_organization_announcements.sql", import.meta.url), "utf8");
  assert.match(announcementMigration, /ADD COLUMN in_app_announcements/);
});

test("Administration services seed only the authenticated owner and validate bounded preferences", async () => {
  const service = await readFile(new URL("../src/operations/admin-service.ts", import.meta.url), "utf8");
  assert.doesNotMatch(service, /INSERT OR IGNORE INTO admin_memberships/);
  assert.match(service, /organization_memberships WHERE organization_id = \?/);
  assert.match(service, /WHERE owner_id = \?/);
  assert.match(service, /Intl\.DateTimeFormat/);
  assert.match(service, /admin_preferences_invalid/);
  assert.match(service, /admin_notifications_invalid/);
  assert.match(service, /admin\.profile\.updated/);
  assert.match(service, /admin\.preferences\.updated/);
  assert.match(service, /admin\.notifications\.updated/);
  assert.match(service, /in_app_announcements/);
  assert.match(service, /membership_management_enabled: false/);
  assert.doesNotMatch(service, /inviteMember|sendEmail|fetch\(/i);
});

test("Administration APIs expose only owner-scoped profile and preference updates", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/admin\/profile"/);
  assert.match(api, /path === "\/api\/admin\/preferences"/);
  assert.match(api, /path === "\/api\/admin\/notifications"/);
  assert.match(api, /getAdminControlPlane\(env, ownerId\)/);
  assert.match(api, /updateAdminPreferences\(env, ownerId, actorSubject/);
  assert.match(api, /updateAdminNotifications\(env, ownerId, actorSubject/);
  assert.match(api, /typeof value !== "boolean"/);
  // Administration currently exposes owner profile/preferences only; no role, membership,
  // invitation, secret, or security-policy mutation endpoint may be inferred as available.
  assert.doesNotMatch(api, /\/api\/admin\/(members|roles|invitations|security|secrets)(?:\/|"|\?)/);
  assert.match(api, /request\.method === "POST" && path === "\/api\/admin\/access-reviews"/);
  assert.doesNotMatch(api, /request\.method === "(?:POST|PUT|DELETE)" && path === "\/api\/admin\/(?:members|roles|invitations|security|secrets)(?:\/|")/);
});

test("Administration view is wired into the Android-responsive workspace and synchronized source assets", async () => {
  const [html, app, appAsset, css, cssAsset] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8")
  ]);
  assert.match(html, /data-view="admin"/);
  assert.match(html, /id="admin-section"/);
  assert.match(html, /id="admin-profile-form"/);
  assert.match(html, /id="admin-preferences-form"/);
  assert.match(html, /id="admin-notifications-form"/);
  assert.match(html, /name="announcements"/);
  assert.match(app, /const loadAdmin/);
  assert.match(app, /api\("\/api\/admin"\)/);
  assert.match(app, /notificationForm\.elements\.announcements/);
  assert.match(app, /state\.view === "admin"/);
  assert.equal(app, appAsset);
  assert.equal(css, cssAsset);
  assert.match(css, /\.admin-grid/);
});


test("shared-workspace admin audit actors are checked against canonical organization membership", async () => {
  const sql = await readFile(new URL("../migrations/0030_shared_workspace_admin_audit_actor.sql", import.meta.url), "utf8");
  assert.match(sql, /DROP TRIGGER IF EXISTS admin_audit_events_actor_owner_guard/);
  assert.match(sql, /FROM organization_memberships m/);
  assert.match(sql, /m\.organization_id = NEW\.owner_id/);
  assert.match(sql, /m\.subject_id = NEW\.actor_id/);
  assert.match(sql, /m\.status = 'active'/);
  assert.match(sql, /administrative audit actor must be an active workspace member/);
});

test("Administration control-plane reads never create default records or mutate D1", async () => {
  const source = await readFile(new URL("../src/operations/admin-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const statements = [];
  const env = { DB: {
    prepare(sql) {
      const statement = {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          statements.push({ method: "first", sql: this.sql, values: this.values });
          assert.ok(this.sql.trimStart().toUpperCase().startsWith("SELECT"));
          return null;
        },
        async all() {
          statements.push({ method: "all", sql: this.sql, values: this.values });
          assert.ok(this.sql.trimStart().toUpperCase().startsWith("SELECT"));
          return { results: [] };
        },
        async run() {
          statements.push({ method: "run", sql: this.sql, values: this.values });
          throw new Error("Administration reads must not write");
        }
      };
      return statement;
    },
    async batch() {
      throw new Error("Administration reads must not execute D1 batches");
    }
  }};

  const result = await service.getAdminControlPlane(env, "owner-read-only");
  assert.equal(result.profile.organization_display_name, "XûQ");
  assert.equal(result.profile.timezone, "UTC");
  assert.equal(result.preferences.theme, "system");
  assert.equal(result.preferences.default_landing_view, "all");
  assert.equal(result.notifications.in_app_tasks, 1);
  assert.equal(result.notifications.in_app_security, 1);
  assert.equal(result.notifications.in_app_announcements, 1);
  assert.deepEqual(result.members, []);
  assert.deepEqual(result.roles, []);
  assert.deepEqual(result.events, []);
  assert.equal(result.membership_management_enabled, false);
  assert.equal(statements.length, 6);
  assert.ok(statements.every((item) => item.method !== "run"));
  assert.ok(statements.every((item) => item.values.includes("owner-read-only") || item.method === "all"));
});


test("Administration control-plane reads never create default records or mutate D1", async () => {
  const source = await readFile(new URL("../src/operations/admin-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const statements = [];
  const env = { DB: {
    prepare(sql) {
      const statement = {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          statements.push({ method: "first", sql: this.sql, values: this.values });
          assert.ok(this.sql.trimStart().toUpperCase().startsWith("SELECT"));
          return null;
        },
        async all() {
          statements.push({ method: "all", sql: this.sql, values: this.values });
          assert.ok(this.sql.trimStart().toUpperCase().startsWith("SELECT"));
          return { results: [] };
        },
        async run() {
          statements.push({ method: "run", sql: this.sql, values: this.values });
          throw new Error("Administration reads must not write");
        }
      };
      return statement;
    },
    async batch() {
      throw new Error("Administration reads must not execute D1 batches");
    }
  }};

  const result = await service.getAdminControlPlane(env, "owner-read-only");
  assert.equal(result.profile.organization_display_name, "XûQ");
  assert.equal(result.profile.timezone, "UTC");
  assert.equal(result.preferences.theme, "system");
  assert.equal(result.preferences.default_landing_view, "all");
  assert.equal(result.notifications.in_app_tasks, 1);
  assert.equal(result.notifications.in_app_security, 1);
  assert.deepEqual(result.members, []);
  assert.deepEqual(result.roles, []);
  assert.deepEqual(result.events, []);
  assert.equal(result.membership_management_enabled, false);
  assert.equal(statements.length, 6);
  assert.ok(statements.every((item) => item.method !== "run"));
  assert.ok(statements.every((item) => item.values.includes("owner-read-only") || item.method === "all"));
});
