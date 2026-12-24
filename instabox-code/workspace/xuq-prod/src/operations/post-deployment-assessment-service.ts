import type { Env } from "../types";

export type PostDeploymentAssessmentStatus = "pending_review" | "healthy" | "degraded" | "incident";

export const POST_DEPLOYMENT_ASSESSMENT_STATUSES: ReadonlySet<PostDeploymentAssessmentStatus> =
  new Set(["pending_review", "healthy", "degraded", "incident"]);

export interface PostDeploymentAssessmentOverview {
  assessments: Array<Record<string, unknown>>;
  counts: { total: number; by_status: Record<PostDeploymentAssessmentStatus, number>; follow_up_required: number };
}

const emptyStatusCounts = (): Record<PostDeploymentAssessmentStatus, number> => ({ pending_review: 0, healthy: 0, degraded: 0, incident: 0 });

export async function createPostDeploymentAssessment(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { releaseRef: string; environment: string; findings?: string; followUpRequired?: boolean }
): Promise<Record<string, unknown>> {
  const releaseRef = (input.releaseRef ?? "").trim();
  if (releaseRef.length < 1 || releaseRef.length > 120) throw new Error("post_deployment_ref_invalid");
  const environment = (input.environment ?? "").trim();
  if (environment.length < 1 || environment.length > 40) throw new Error("post_deployment_environment_invalid");
  const findings = (input.findings ?? "").trim();
  if (findings.length > 1000) throw new Error("post_deployment_findings_invalid");
  const followUpRequired = input.followUpRequired === true ? 1 : 0;
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO post_deployment_assessments (id, owner_id, release_ref, environment, assessment_status, findings, follow_up_required, created_by, updated_by) VALUES (?, ?, ?, ?, 'pending_review', ?, ?, ?, ?)"
    ).bind(id, ownerId, releaseRef, environment, findings, followUpRequired, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO post_deployment_assessment_events (id, owner_id, assessment_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'post_deployment_assessment.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ release_ref: releaseRef, environment }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("post_deployment_assessment_create_failed");
  const assessment = await env.DB.prepare("SELECT * FROM post_deployment_assessments WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!assessment) throw new Error("post_deployment_assessment_create_failed");
  return assessment;
}

export async function listPostDeploymentAssessments(
  env: Env,
  ownerId: string,
  filters: { status?: PostDeploymentAssessmentStatus | null; releaseRef?: string | null; limit?: number } = {}
): Promise<PostDeploymentAssessmentOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 50;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.status && POST_DEPLOYMENT_ASSESSMENT_STATUSES.has(filters.status)) {
    where.push("assessment_status = ?");
    bindings.push(filters.status);
  }
  if (filters.releaseRef) {
    where.push("release_ref = ?");
    bindings.push(filters.releaseRef);
  }
  const [assessments, totals] = await Promise.all([
    env.DB.prepare(
      "SELECT id, release_ref, environment, assessment_status, findings, follow_up_required, created_by, updated_by, created_at, updated_at FROM post_deployment_assessments WHERE " +
      where.join(" AND ") + " ORDER BY assessment_status, created_at DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT assessment_status, COUNT(*) AS count, SUM(follow_up_required) AS follow_ups FROM post_deployment_assessments WHERE owner_id = ? GROUP BY assessment_status"
    ).bind(ownerId).all<{ assessment_status: string; count: number; follow_ups: number }>()
  ]);
  const byStatus = emptyStatusCounts();
  let total = 0;
  let followUpRequired = 0;
  for (const row of totals.results) {
    const count = Number(row.count ?? 0);
    const followUps = Number(row.follow_ups ?? 0);
    total += count;
    followUpRequired += followUps;
    if (POST_DEPLOYMENT_ASSESSMENT_STATUSES.has(row.assessment_status as PostDeploymentAssessmentStatus)) byStatus[row.assessment_status as PostDeploymentAssessmentStatus] += count;
  }
  return { assessments: assessments.results, counts: { total, by_status: byStatus, follow_up_required: followUpRequired } };
}

export async function updatePostDeploymentAssessmentStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  assessmentId: string,
  input: { status: PostDeploymentAssessmentStatus }
): Promise<Record<string, unknown> | null> {
  if (!POST_DEPLOYMENT_ASSESSMENT_STATUSES.has(input.status)) throw new Error("post_deployment_assessment_status_invalid");
  const current = await env.DB.prepare("SELECT id, assessment_status FROM post_deployment_assessments WHERE id = ? AND owner_id = ?")
    .bind(assessmentId, ownerId).first<{ id: string; assessment_status: string }>();
  if (!current) return null;
  if (current.assessment_status === input.status) {
    return await env.DB.prepare("SELECT * FROM post_deployment_assessments WHERE id = ? AND owner_id = ?")
      .bind(assessmentId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE post_deployment_assessments SET assessment_status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND assessment_status = ?"
  ).bind(input.status, actorId, assessmentId, ownerId, current.assessment_status);
  const event = env.DB.prepare(
    "INSERT INTO post_deployment_assessment_events (id, owner_id, assessment_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'post_deployment_assessment.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, assessmentId, actorId, JSON.stringify({ from: current.assessment_status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("post_deployment_assessment_update_conflict");
  return await env.DB.prepare("SELECT * FROM post_deployment_assessments WHERE id = ? AND owner_id = ?")
    .bind(assessmentId, ownerId).first<Record<string, unknown>>();
}

export async function listPostDeploymentAssessmentEvents(
  env: Env,
  ownerId: string,
  assessmentId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, assessment_id, actor_id, event_type, details_json, created_at FROM post_deployment_assessment_events WHERE owner_id = ? AND assessment_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, assessmentId, bounded).all<Record<string, unknown>>();
  return result.results;
}