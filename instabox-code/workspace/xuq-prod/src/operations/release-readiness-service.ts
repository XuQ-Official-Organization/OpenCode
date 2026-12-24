import type { Env } from "../types";

export type ReleaseReadinessStatus = "pending" | "met" | "unmet" | "not_applicable";
export type ReleaseReadinessCategory = "security" | "quality" | "operations" | "documentation" | "other";
export type ReleaseReadinessVerdict = "ready" | "blocked" | "in_progress";

export const RELEASE_READINESS_STATUSES: ReadonlySet<ReleaseReadinessStatus> = new Set(["pending", "met", "unmet", "not_applicable"]);
export const RELEASE_READINESS_CATEGORIES: ReadonlySet<ReleaseReadinessCategory> =
  new Set(["security", "quality", "operations", "documentation", "other"]);

export interface ReleaseReadinessEntry {
  release_ref: string;
  verdict: ReleaseReadinessVerdict;
  required_met: number;
  required_total: number;
}

export interface ReleaseReadinessOverview {
  criteria: Array<Record<string, unknown>>;
  readiness: ReleaseReadinessEntry[];
}

export async function createReleaseReadinessCriterion(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { releaseRef: string; criterionKey: string; criterionLabel?: string; category?: ReleaseReadinessCategory; required?: boolean; notes?: string }
): Promise<Record<string, unknown>> {
  const releaseRef = (input.releaseRef ?? "").trim();
  if (releaseRef.length < 1 || releaseRef.length > 120) throw new Error("release_readiness_ref_invalid");
  const criterionKey = (input.criterionKey ?? "").trim();
  if (criterionKey.length < 1 || criterionKey.length > 60) throw new Error("release_readiness_key_invalid");
  const criterionLabel = (input.criterionLabel ?? "").trim();
  if (criterionLabel.length > 200) throw new Error("release_readiness_label_invalid");
  const category = input.category ?? "quality";
  if (!RELEASE_READINESS_CATEGORIES.has(category)) throw new Error("release_readiness_category_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("release_readiness_notes_invalid");
  const required = input.required === false ? 0 : 1;
  const duplicate = await env.DB.prepare(
    "SELECT id FROM release_readiness_criteria WHERE owner_id = ? AND release_ref = ? AND criterion_key = ?"
  ).bind(ownerId, releaseRef, criterionKey).first<{ id: string }>();
  if (duplicate) throw new Error("release_readiness_duplicate");
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO release_readiness_criteria (id, owner_id, release_ref, criterion_key, criterion_label, category, required, criterion_status, notes, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)"
    ).bind(id, ownerId, releaseRef, criterionKey, criterionLabel, category, required, notes, actorId, actorId),
    env.DB.prepare(
      "INSERT INTO release_readiness_events (id, owner_id, criterion_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'release_readiness.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId, JSON.stringify({ release_ref: releaseRef, criterion_key: criterionKey, category }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("release_readiness_create_failed");
  const criterion = await env.DB.prepare("SELECT * FROM release_readiness_criteria WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!criterion) throw new Error("release_readiness_create_failed");
  return criterion;
}

// Deterministic per-release verdict derivation: blocked if any required
// criterion is unmet; ready if every required criterion is met or
// not-applicable and at least one required criterion is met; otherwise
// in_progress. Derived on read — never stored.
export function deriveReleaseReadiness(rows: Array<Record<string, unknown>>): ReleaseReadinessEntry[] {
  const grouped = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const ref = String(row.release_ref ?? "");
    if (!grouped.has(ref)) grouped.set(ref, []);
    grouped.get(ref)!.push(row);
  }
  const entries: ReleaseReadinessEntry[] = [];
  for (const [releaseRef, criteria] of grouped) {
    const required = criteria.filter((row) => Number(row.required) === 1);
    const requiredMet = required.filter((row) => row.criterion_status === "met").length;
    const anyUnmet = required.some((row) => row.criterion_status === "unmet");
    let verdict: ReleaseReadinessVerdict;
    if (anyUnmet) verdict = "blocked";
    else if (requiredMet > 0 && required.every((row) => row.criterion_status === "met" || row.criterion_status === "not_applicable")) verdict = "ready";
    else verdict = "in_progress";
    entries.push({ release_ref: releaseRef, verdict, required_met: requiredMet, required_total: required.length });
  }
  entries.sort((a, b) => a.release_ref.localeCompare(b.release_ref));
  return entries;
}

export async function listReleaseReadiness(
  env: Env,
  ownerId: string,
  filters: { releaseRef?: string | null; limit?: number } = {}
): Promise<ReleaseReadinessOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.releaseRef) {
    where.push("release_ref = ?");
    bindings.push(filters.releaseRef);
  }
  const result = await env.DB.prepare(
    "SELECT id, release_ref, criterion_key, criterion_label, category, required, criterion_status, notes, created_by, updated_by, created_at, updated_at FROM release_readiness_criteria WHERE " +
    where.join(" AND ") + " ORDER BY release_ref DESC, category, criterion_key LIMIT ?"
  ).bind(...bindings, limit).all<Record<string, unknown>>();
  return { criteria: result.results, readiness: deriveReleaseReadiness(result.results) };
}

export async function updateReleaseReadinessCriterionStatus(
  env: Env,
  ownerId: string,
  actorId: string,
  criterionId: string,
  input: { status: ReleaseReadinessStatus }
): Promise<Record<string, unknown> | null> {
  if (!RELEASE_READINESS_STATUSES.has(input.status)) throw new Error("release_readiness_status_invalid");
  const current = await env.DB.prepare("SELECT id, criterion_status FROM release_readiness_criteria WHERE id = ? AND owner_id = ?")
    .bind(criterionId, ownerId).first<{ id: string; criterion_status: string }>();
  if (!current) return null;
  if (current.criterion_status === input.status) {
    return await env.DB.prepare("SELECT * FROM release_readiness_criteria WHERE id = ? AND owner_id = ?")
      .bind(criterionId, ownerId).first<Record<string, unknown>>();
  }
  // Compare-and-swap: the status write and its audit event commit or roll back together.
  const update = env.DB.prepare(
    "UPDATE release_readiness_criteria SET criterion_status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ? AND criterion_status = ?"
  ).bind(input.status, actorId, criterionId, ownerId, current.criterion_status);
  const event = env.DB.prepare(
    "INSERT INTO release_readiness_events (id, owner_id, criterion_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'release_readiness.status_changed', ? WHERE changes() = 1"
  ).bind(crypto.randomUUID(), ownerId, criterionId, actorId, JSON.stringify({ from: current.criterion_status, to: input.status }));
  const results = await env.DB.batch([update, event]);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("release_readiness_update_conflict");
  return await env.DB.prepare("SELECT * FROM release_readiness_criteria WHERE id = ? AND owner_id = ?")
    .bind(criterionId, ownerId).first<Record<string, unknown>>();
}

export async function listReleaseReadinessEvents(
  env: Env,
  ownerId: string,
  criterionId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, criterion_id, actor_id, event_type, details_json, created_at FROM release_readiness_events WHERE owner_id = ? AND criterion_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, criterionId, bounded).all<Record<string, unknown>>();
  return result.results;
}