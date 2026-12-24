import type { Env } from "../types";

export type AccessReviewDecision = "retain" | "revoke" | "change_role" | "follow_up";
export type AccessReviewRole = "owner" | "administrator" | "operator" | "viewer";

const isReviewRole = (value: unknown): value is AccessReviewRole =>
  ["owner", "administrator", "operator", "viewer"].includes(String(value));

const requireReviewManager = async (
  env: Env,
  ownerId: string,
  actorSubject: string,
  ownerOnly = false
): Promise<AccessReviewRole> => {
  const member = await env.DB.prepare(
    "SELECT role FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND status = 'active' LIMIT 1"
  ).bind(ownerId, actorSubject).first<{ role: string }>();
  if (!member || !isReviewRole(member.role) ||
      (ownerOnly ? member.role !== "owner" : !["owner", "administrator"].includes(member.role))) {
    throw new Error(ownerOnly ? "access_review_owner_required" : "access_review_permission_denied");
  }
  return member.role;
};

const parseDetails = (value: unknown): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(String(value ?? "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export async function listAccessReviews(
  env: Env,
  ownerId: string,
  actorSubject: string
): Promise<Array<Record<string, unknown>>> {
  await requireReviewManager(env, ownerId, actorSubject);
  const result = await env.DB.prepare(
    "SELECT review.id, review.title, review.status, review.due_at, review.created_by, review.completed_by, review.completed_at, review.created_at, review.updated_at, COUNT(item.id) AS item_count, SUM(CASE WHEN item.decision = 'pending' THEN 1 ELSE 0 END) AS pending_count FROM access_review_cycles review LEFT JOIN access_review_items item ON item.owner_id = review.owner_id AND item.review_id = review.id WHERE review.owner_id = ? GROUP BY review.id ORDER BY review.created_at DESC, review.id DESC LIMIT 50"
  ).bind(ownerId).all<Record<string, unknown>>();
  return result.results.map((row) => ({
    ...row,
    item_count: Number(row.item_count ?? 0),
    pending_count: Number(row.pending_count ?? 0)
  }));
}

export async function getAccessReview(
  env: Env,
  ownerId: string,
  actorSubject: string,
  reviewId: string
): Promise<Record<string, unknown> | null> {
  const actorRole = await requireReviewManager(env, ownerId, actorSubject);
  if (!reviewId || reviewId.length > 80) return null;
  const cycle = await env.DB.prepare(
    "SELECT id, owner_id, title, status, due_at, created_by, completed_by, completed_at, created_at, updated_at FROM access_review_cycles WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(reviewId, ownerId).first<Record<string, unknown>>();
  if (!cycle) return null;

  const [items, events] = await Promise.all([
    env.DB.prepare(
      "SELECT item.id, item.subject_id, item.snapshot_role, item.snapshot_status, item.snapshot_created_at, item.snapshot_joined_at, item.decision, item.decision_role, item.notes, item.reviewed_by, item.reviewed_at, item.created_at, item.updated_at, member.role AS current_role, member.status AS current_status, member.subject_id AS current_subject_id FROM access_review_items item LEFT JOIN organization_memberships member ON member.organization_id = item.owner_id AND member.subject_id = item.subject_id WHERE item.owner_id = ? AND item.review_id = ? ORDER BY CASE item.snapshot_role WHEN 'owner' THEN 0 WHEN 'administrator' THEN 1 WHEN 'operator' THEN 2 ELSE 3 END, item.subject_id"
    ).bind(ownerId, reviewId).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT id, actor_subject, event_type, target_subject, details_json, created_at FROM access_review_events WHERE owner_id = ? AND review_id = ? ORDER BY created_at DESC, id DESC LIMIT 200"
    ).bind(ownerId, reviewId).all<Record<string, unknown>>()
  ]);

  const normalizedItems: Array<Record<string, unknown> & { member_missing: boolean; changed_since_snapshot: boolean }> = items.results.map((item) => ({
    ...item,
    member_missing: item.current_subject_id == null,
    changed_since_snapshot: item.current_subject_id != null &&
      (item.current_role !== item.snapshot_role || item.current_status !== item.snapshot_status)
  }));
  const pendingCount = normalizedItems.filter((item) => item.decision === "pending").length;
  return {
    cycle,
    items: normalizedItems,
    events: events.results.map((event) => ({ ...event, details: parseDetails(event.details_json) })),
    item_count: normalizedItems.length,
    pending_count: pendingCount,
    drift_count: normalizedItems.filter((item) => item.member_missing || item.changed_since_snapshot).length,
    can_complete: actorRole === "owner" && cycle.status === "in_progress" && pendingCount === 0
  };
}

export async function createAccessReview(
  env: Env,
  ownerId: string,
  actorSubject: string,
  input: { title: string; dueAt?: string | null }
): Promise<Record<string, unknown>> {
  await requireReviewManager(env, ownerId, actorSubject);
  const title = input.title.trim();
  if (!title || title.length > 160) throw new Error("access_review_title_invalid");
  let dueAt: string | null = null;
  if (input.dueAt) {
    const parsed = new Date(input.dueAt);
    if (!Number.isFinite(parsed.getTime())) throw new Error("access_review_due_date_invalid");
    dueAt = parsed.toISOString();
  }

  const members = await env.DB.prepare(
    "SELECT subject_id, role, status, created_at, joined_at FROM organization_memberships WHERE organization_id = ? AND status IN ('active','suspended','invited') ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'administrator' THEN 1 WHEN 'operator' THEN 2 ELSE 3 END, subject_id LIMIT 501"
  ).bind(ownerId).all<{
    subject_id: string; role: string; status: string; created_at: string; joined_at: string | null;
  }>();
  if (!members.results.length) throw new Error("access_review_no_members");
  if (members.results.length > 500) throw new Error("access_review_member_limit_exceeded");

  const reviewId = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO access_review_cycles (id, owner_id, title, status, due_at, created_by) VALUES (?, ?, ?, 'in_progress', ?, ?)"
    ).bind(reviewId, ownerId, title, dueAt, actorSubject),
    ...members.results.map((member) => env.DB.prepare(
      "INSERT INTO access_review_items (id, owner_id, review_id, subject_id, snapshot_role, snapshot_status, snapshot_created_at, snapshot_joined_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      crypto.randomUUID(), ownerId, reviewId, member.subject_id, member.role,
      member.status, member.created_at, member.joined_at
    )),
    env.DB.prepare(
      "INSERT INTO access_review_events (id, owner_id, review_id, actor_subject, event_type, details_json) VALUES (?, ?, ?, ?, 'access_review.created', ?)"
    ).bind(crypto.randomUUID(), ownerId, reviewId, actorSubject, JSON.stringify({
      title, due_at: dueAt, snapshot_member_count: members.results.length
    }))
  ];
  await env.DB.batch(statements);
  const result = await getAccessReview(env, ownerId, actorSubject, reviewId);
  if (!result) throw new Error("access_review_create_failed");
  return result;
}

export async function recordAccessReviewDecision(
  env: Env,
  ownerId: string,
  actorSubject: string,
  reviewId: string,
  itemId: string,
  input: { decision: AccessReviewDecision; decisionRole?: AccessReviewRole | null; notes?: string }
): Promise<boolean> {
  await requireReviewManager(env, ownerId, actorSubject);
  if (!reviewId || reviewId.length > 80 || !itemId || itemId.length > 80 ||
      !["retain", "revoke", "change_role", "follow_up"].includes(input.decision)) {
    throw new Error("access_review_decision_invalid");
  }
  const decisionRole = input.decision === "change_role" ? input.decisionRole : null;
  if (input.decision === "change_role" && !isReviewRole(decisionRole)) {
    throw new Error("access_review_decision_role_invalid");
  }
  if (input.decision !== "change_role" && input.decisionRole != null) {
    throw new Error("access_review_decision_role_invalid");
  }
  const notes = String(input.notes ?? "").trim();
  if (notes.length > 1000) throw new Error("access_review_notes_invalid");

  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE access_review_items SET decision = ?, decision_role = ?, notes = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND review_id = ? AND EXISTS (SELECT 1 FROM access_review_cycles review WHERE review.id = access_review_items.review_id AND review.owner_id = access_review_items.owner_id AND review.status = 'in_progress')"
    ).bind(input.decision, decisionRole ?? null, notes, actorSubject, itemId, ownerId, reviewId),
    env.DB.prepare(
      "INSERT INTO access_review_events (id, owner_id, review_id, actor_subject, event_type, target_subject, details_json) SELECT ?, ?, ?, ?, 'access_review.decision_recorded', subject_id, ? FROM access_review_items WHERE id = ? AND owner_id = ? AND review_id = ? AND changes() = 1"
    ).bind(
      crypto.randomUUID(), ownerId, reviewId, actorSubject,
      JSON.stringify({ decision: input.decision, decision_role: decisionRole, notes }),
      itemId, ownerId, reviewId
    )
  ]);
  if (Number(results[0]?.meta?.changes ?? 0) !== 1 || Number(results[1]?.meta?.changes ?? 0) !== 1) {
    throw new Error("access_review_item_not_found_or_closed");
  }
  return true;
}

export async function completeAccessReview(
  env: Env,
  ownerId: string,
  actorSubject: string,
  reviewId: string
): Promise<boolean> {
  await requireReviewManager(env, ownerId, actorSubject, true);
  if (!reviewId || reviewId.length > 80) throw new Error("access_review_not_found");
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE access_review_cycles SET status = 'completed', completed_by = ?, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND status = 'in_progress' AND NOT EXISTS (SELECT 1 FROM access_review_items item WHERE item.owner_id = access_review_cycles.owner_id AND item.review_id = access_review_cycles.id AND item.decision = 'pending') AND EXISTS (SELECT 1 FROM organization_memberships owner WHERE owner.organization_id = access_review_cycles.owner_id AND owner.subject_id = ? AND owner.role = 'owner' AND owner.status = 'active')"
    ).bind(actorSubject, reviewId, ownerId, actorSubject),
    env.DB.prepare(
      "INSERT INTO access_review_events (id, owner_id, review_id, actor_subject, event_type, details_json) SELECT ?, ?, ?, ?, 'access_review.completed', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, reviewId, actorSubject, JSON.stringify({ status: "completed" }))
  ]);
  if (Number(results[0]?.meta?.changes ?? 0) !== 1 || Number(results[1]?.meta?.changes ?? 0) !== 1) {
    throw new Error("access_review_incomplete_or_not_found");
  }
  return true;
}
