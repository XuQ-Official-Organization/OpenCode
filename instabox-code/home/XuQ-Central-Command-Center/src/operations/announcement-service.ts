import type { Env } from "../types";

export interface OrganizationAnnouncement {
  id: string;
  owner_id: string;
  title: string;
  body: string;
  status: "draft" | "published" | "archived";
  created_by: string;
  published_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

const getAnnouncement = async (env: Env, ownerId: string, id: string): Promise<OrganizationAnnouncement | null> =>
  env.DB.prepare(
    "SELECT id, owner_id, title, body, status, created_by, published_by, created_at, updated_at, published_at " +
    "FROM organization_announcements WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<OrganizationAnnouncement>();

const announcementEvent = (
  env: Env, ownerId: string, actorSubject: string, announcementId: string,
  eventType: "created" | "updated" | "published" | "archived", details: Record<string, unknown>
) => env.DB.prepare(
  "INSERT INTO organization_announcement_events (id, owner_id, announcement_id, actor_subject, event_type, details_json) " +
  "SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1 AND EXISTS (" +
  "SELECT 1 FROM organization_announcements WHERE id = ? AND owner_id = ?)"
).bind(
  crypto.randomUUID(), ownerId, announcementId, actorSubject, eventType,
  JSON.stringify(details), announcementId, ownerId
);

export async function listAnnouncements(
  env: Env, ownerId: string, includeDrafts: boolean
): Promise<OrganizationAnnouncement[]> {
  const result = await env.DB.prepare(
    "SELECT id, owner_id, title, body, status, created_by, published_by, created_at, updated_at, published_at " +
    "FROM organization_announcements WHERE owner_id = ? AND (status = 'published' OR ? = 1) " +
    "ORDER BY CASE status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, " +
    "COALESCE(published_at, updated_at) DESC, id DESC LIMIT 100"
  ).bind(ownerId, includeDrafts ? 1 : 0).all<OrganizationAnnouncement>();
  return result.results;
}

export async function createAnnouncement(
  env: Env, ownerId: string, actorSubject: string, title: string, body: string
): Promise<OrganizationAnnouncement> {
  const cleanTitle = title.trim().slice(0, 160);
  const cleanBody = body.trim().slice(0, 4000);
  if (!cleanTitle || !cleanBody) throw new Error("announcement_invalid");
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO organization_announcements (id, owner_id, title, body, status, created_by) " +
      "VALUES (?, ?, ?, ?, 'draft', ?)"
    ).bind(id, ownerId, cleanTitle, cleanBody, actorSubject),
    announcementEvent(env, ownerId, actorSubject, id, "created", { title: cleanTitle })
  ]);
  const created = await getAnnouncement(env, ownerId, id);
  if (!created) throw new Error("announcement_create_failed");
  return created;
}

export async function updateAnnouncement(
  env: Env, ownerId: string, actorSubject: string, id: string, title: string, body: string
): Promise<OrganizationAnnouncement | null> {
  const cleanTitle = title.trim().slice(0, 160);
  const cleanBody = body.trim().slice(0, 4000);
  if (!cleanTitle || !cleanBody) throw new Error("announcement_invalid");
  const result = await env.DB.batch([
    env.DB.prepare(
      "UPDATE organization_announcements SET title = ?, body = ?, updated_at = CURRENT_TIMESTAMP " +
      "WHERE id = ? AND owner_id = ? AND status = 'draft'"
    ).bind(cleanTitle, cleanBody, id, ownerId),
    announcementEvent(env, ownerId, actorSubject, id, "updated", { title: cleanTitle })
  ]);
  if (Number(result[0]?.meta?.changes ?? 0) !== 1) return null;
  return await getAnnouncement(env, ownerId, id);
}

export async function publishAnnouncement(
  env: Env, ownerId: string, actorSubject: string, id: string
): Promise<OrganizationAnnouncement | null> {
  const result = await env.DB.batch([
    env.DB.prepare(
      "UPDATE organization_announcements SET status = 'published', published_by = ?, " +
      "published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP " +
      "WHERE id = ? AND owner_id = ? AND status = 'draft'"
    ).bind(actorSubject, id, ownerId),
    announcementEvent(env, ownerId, actorSubject, id, "published", {})
  ]);
  if (Number(result[0]?.meta?.changes ?? 0) !== 1) return null;
  return await getAnnouncement(env, ownerId, id);
}

export async function archiveAnnouncement(
  env: Env, ownerId: string, actorSubject: string, id: string
): Promise<OrganizationAnnouncement | null> {
  const result = await env.DB.batch([
    env.DB.prepare(
      "UPDATE organization_announcements SET status = 'archived', updated_at = CURRENT_TIMESTAMP " +
      "WHERE id = ? AND owner_id = ? AND status IN ('draft','published')"
    ).bind(id, ownerId),
    announcementEvent(env, ownerId, actorSubject, id, "archived", {})
  ]);
  if (Number(result[0]?.meta?.changes ?? 0) !== 1) return null;
  return await getAnnouncement(env, ownerId, id);
}

export async function listAnnouncementEvents(
  env: Env, ownerId: string, announcementId: string
): Promise<Array<Record<string, unknown>>> {
  const result = await env.DB.prepare(
    "SELECT id, announcement_id, actor_subject, event_type, details_json, created_at " +
    "FROM organization_announcement_events WHERE owner_id = ? AND announcement_id = ? " +
    "ORDER BY created_at DESC, id DESC LIMIT 100"
  ).bind(ownerId, announcementId).all<Record<string, unknown>>();
  return result.results.map((row) => {
    let details: unknown = {};
    try { details = JSON.parse(String(row.details_json ?? "{}")); } catch { details = {}; }
    return { ...row, details };
  });
}
