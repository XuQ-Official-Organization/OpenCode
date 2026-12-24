import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("notification center is reachable from desktop, top bar, and Android More navigation", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /id="notifications-button"/);
  assert.match(html, /id="nav-notification-count"/);
  assert.match(html, /data-view="notifications"/);
  assert.match(html, /id="notifications-section"/);
  assert.match(html, /id="mobile-more-dialog"[\s\S]*data-view="notifications"/);
  assert.match(html, /id="mark-all-notifications-read"/);
});

test("notification UI loads recipient-scoped data and exposes read actions", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /const loadNotifications = async/);
  assert.match(app, /api\("\/api\/notifications"\)/);
  assert.match(app, /api\("\/api\/notifications\/read-all"/);
  assert.match(app, /data-notification-read/);
  assert.match(app, /notificationUnreadCount/);
  assert.match(app, /setView\("notifications"\)/);
  assert.match(app, /escapeHtml\(item\.title\)/);
  assert.match(app, /escapeHtml\(item\.message/);
});

test("published browser asset stays byte-for-byte synchronized with source", async () => {
  const [app, asset] = await Promise.all([
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8")
  ]);
  assert.equal(asset, app);
});

test("workspace announcements feed and manager composer are wired into Notifications and Administration", async () => {
  const [html, app] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8")
  ]);
  assert.match(html, /id="announcements-list"/);
  assert.match(html, /id="announcement-form"/);
  assert.match(html, /id="admin-announcements-list"/);
  assert.match(html, /name="announcements"/);
  assert.match(app, /const loadAnnouncements = async/);
  assert.match(app, /api\("\/api\/announcements"\)/);
  assert.match(app, /data-announcement-action/);
  assert.match(app, /editingId \? "PATCH" : "POST"/);
  assert.match(app, /announcement_id/);
  assert.match(app, /announcement-cancel-edit/);
  assert.match(app, /Workspace announcement draft saved|Announcement draft saved/);
});
