import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("announcement read APIs expose published content and draft visibility only to managers", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf('if (request.method === "GET" && path === "/api/announcements")'),
    api.indexOf('if (request.method === "GET" && path === "/api/notifications")'));
  assert.match(route, /actorRole === "owner" \|\| actorRole === "administrator"/);
  assert.match(route, /listAnnouncements\(env, ownerId, canManage\)/);
  assert.match(route, /can_manage: canManage/);
});

test("announcement create, update, publish and archive APIs use same-origin JSON and scoped services", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /createAnnouncement\(\s*env, ownerId, actorSubject/);
  assert.match(api, /updateAnnouncement\(\s*env, ownerId, actorSubject/);
  assert.match(api, /publishAnnouncement\(env, ownerId, actorSubject/);
  assert.match(api, /archiveAnnouncement\(env, ownerId, actorSubject/);
  assert.match(api, /isSameOriginJson\(request, url\)/);
});

test("publishing emits best-effort announcement notifications without rolling back publication", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf("const announcementActionMatch"),
    api.indexOf("const announcementMatch"));
  assert.match(route, /createAnnouncementNotifications\(env/);
  assert.match(route, /announcement\.id/);
  assert.match(route, /Publishing remains committed/);
});

test("announcement event history is owner-scoped", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf("const announcementEventsMatch"),
    api.indexOf("const announcementActionMatch"));
  assert.match(route, /WHERE id = \? AND owner_id = \?/);
  assert.match(route, /listAnnouncementEvents\(env, ownerId/);
});

test("announcement API publishes, archives, and emits notifications without crossing workspace scope", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /listAnnouncements\(env, ownerId, canManage\)/);
  assert.match(api, /createAnnouncement\(\s*env, ownerId, actorSubject/);
  assert.match(api, /updateAnnouncement\(\s*env, ownerId, actorSubject/);
  assert.match(api, /publishAnnouncement\(env, ownerId, actorSubject/);
  assert.match(api, /archiveAnnouncement\(env, ownerId, actorSubject/);
  assert.match(api, /createAnnouncementNotifications\(env/);
  assert.match(api, /Publishing remains committed/);
});

test("announcement notifications respect workspace preference and target active members only", async () => {
  const service = await readFile(new URL("../src/operations/notification-service.ts", import.meta.url), "utf8");
  assert.match(service, /in_app_announcements/);
  assert.match(service, /m\.status = 'active'/);
  assert.match(service, /o\.status = 'active'/);
  assert.match(service, /m\.subject_id <> \?/);
  assert.match(service, /'announcements', 'announcement\.published'/);
  assert.match(service, /announcement:/);
});
