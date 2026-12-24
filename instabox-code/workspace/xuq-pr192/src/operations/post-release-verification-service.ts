import type { Env } from "../types";

export type PostReleaseVerificationStatus = "pending" | "passed" | "failed" | "skipped";

export const POST_RELEASE_VERIFICATION_STATUSES: ReadonlySet<PostReleaseVerificationStatus> =
  new Set(["pending", "passed", "failed", "skipped"]);

export interface PostReleaseVerificationOverview {
  verifications: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<PostReleaseVerificationStatus, number> };
}

const emptyStatusCounts = (): Record<PostReleaseVerificationStatus, number> => ({ pending: 0, passed: 0, failed: 0, skipped: 0 });

export async function createPostReleaseVerification(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { releaseRef: string; checkItem: string; expectedResult?: string; notes?: string }
): Promise<Record<string, unknown>> {
  const releaseRef = (input.releaseRef ?? "").trim();
  if (releaseRef.length < 1 || releaseRef.length > 120) throw new Error("post_release_ref_invalid");
  const checkItem = (input.checkItem ?? "").trim();
  if (checkItem.length < 1 || checkItem.length > 200) throw new Error("post_release_check_invalid");
  const expectedResult = (input.expectedResult ?? "").trim();
  if (expectedResult.length > 500) throw new Error("post_release_expected_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("post_release_notes_invalid");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO post_release_verifications (id, owner_id, release_ref, check_item, expected_result, verification_status, notes, created_by, updated_by) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)"
    ).bind(id, ownerId, releaseRef, checkItem, expectedResult, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO post_release_verification_events (id, owner_id, verification_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'post_release_verification.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ release_ref: releaseRef, check_item: checkItem }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("post_release_verification_create_failed");
  const verification = await env.DB.prepare("SELECT * FROM post_release_verifications WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!verification) throw new Error("post_release_verification_create_failed");
  return verification;
}

export async function listPostReleaseVerifications(
  env: Env,
  ownerId: string,
  filters: { status?: PostReleaseVerificationStatus | null; releaseRef?: string | null; limit?: number } = {}
): Promise<PostReleaseVerificationOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && POST_RELEASE_VERIFICATION_STATUSES.has(filters.status)) {
    where.push("verification_status = ?");
    bindings.push(filters.status);
  }
  if (filters.releaseRef) {
    where.push("release_ref = ?");
    bindings.push(filters.releaseRef);
  }
  const [verifications, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, release_ref, check_item, expected_result, verification_status, notes, created_by, updated_by, created_at, updated_at FROM post_release_verifications WHERE " +
      where.join(" AND ") + " ORDER BY release_ref DESC, verification_status, created_at LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare("SELECT verification_status, COUNT(*) AS count FROM post_release_verifications WHERE owner_id = ? GROUP BY verification_status")
      .bind(ownerId).all<{ verification_status: string; count: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    total += count;
    if (POST_RELEASE_VERIFICATION_STATUSES.has(row.verification_status as PostReleaseVerificationStatus)) byStatus[row.verification_status as PostReleaseVerificationStatus] += count;
  }
  return { verifications: verifications.results, counts: { total, by_status: byStatus } };
}

export async function updatePostReleaseVerificationStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  verificationId: string,
  input: { status: PostReleaseVerificationStatus; notes?: string }
): Promise<Record<string, unknown> | null> {
  if (!POST_RELEASE_VERIFICATION_STATUSES.has(input.status)) throw new Error("post_release_verification_status_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("post_release_notes_invalid");
  const current = await env.DB.prepare("SELECT id, verification_status FROM post_release_verifications WHERE id = ? AND owner_id = ?")
    .bind(verificationId, ownerId).first<{ id: string; verification_status: string }>();
  if (!current) return null;
  if (current.verification_status === input.status) {
    return await env.DB.prepare("SELECT * FROM post_release_verifications WHERE id = ? AND owner_id = ?")
      .bind(verificationId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE post_release_verifications SET verification_status = ?, notes = CASE WHEN ? = '' THEN notes ELSE ? END, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND verification_status = ?"
  ).bind(input.status, notes, notes, actorId, verificationId, ownerId, current.verification_status);
  const event = env.DB.prepare(
    "INSERT INTO post_release_verification_events (id, owner_id, verification_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'post_release_verification.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, verificationId, actorId, JSON.stringify({ from: current.verification_status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("post_release_verification_update_conflict");
  return await env.DB.prepare("SELECT * FROM post_release_verifications WHERE id = ? AND owner_id = ?")
    .bind(verificationId, ownerId).first<Record<string, unknown>>();
}

export async function listPostReleaseVerificationEvents(
  env: Env,
  ownerId: string,
  verificationId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, verification_id, actor_id, event_type, details_json, created_at FROM post_release_verification_events WHERE owner_id = ? AND verification_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, verificationId, bounded).all<Record<string, unknown>>();
  return result.results;
}