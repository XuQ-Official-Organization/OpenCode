import type { Env } from "../types";

export type DeploymentOutcome = "success" | "failed" | "rolled_back";

export const DEPLOYMENT_OUTCOMES: ReadonlySet<DeploymentOutcome> = new Set(["success", "failed", "rolled_back"]);

export interface DeploymentHistoryOverview {
  entries: Array<Record<string, unknown>>;
  latest_by_release: Array<{ release_ref: string; environment: string; outcome: DeploymentOutcome; recorded_at: string }>;
}

export async function recordReleaseDeployment(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { releaseRef: string; environment: string; outcome: DeploymentOutcome; notes?: string }
): Promise<Record<string, unknown>> {
  const releaseRef = (input.releaseRef ?? "").trim();
  if (releaseRef.length < 1 || releaseRef.length > 120) throw new Error("deployment_history_ref_invalid");
  const environment = (input.environment ?? "").trim();
  if (environment.length < 1 || environment.length > 40) throw new Error("deployment_history_environment_invalid");
  if (!DEPLOYMENT_OUTCOMES.has(input.outcome)) throw new Error("deployment_history_outcome_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("deployment_history_notes_invalid");
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO release_deployment_history (id, owner_id, release_ref, environment, outcome, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, releaseRef, environment, input.outcome, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("deployment_history_record_failed");
  const entry = await env.DB.prepare(
    "SELECT id, release_ref, environment, outcome, notes, recorded_by, recorded_at FROM release_deployment_history WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>();
  if (!entry) throw new Error("deployment_history_record_failed");
  return entry;
}

export async function listReleaseDeploymentHistory(
  env: Env,
  ownerId: string,
  filters: { releaseRef?: string | null; environment?: string | null; limit?: number } = {}
): Promise<DeploymentHistoryOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.releaseRef) {
    where.push("release_ref = ?");
    bindings.push(filters.releaseRef);
  }
  if (filters.environment) {
    where.push("environment = ?");
    bindings.push(filters.environment);
  }
  const result = await env.DB.prepare(
    "SELECT id, release_ref, environment, outcome, notes, recorded_by, recorded_at FROM release_deployment_history WHERE " +
    where.join(" AND ") + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
  ).bind(...bindings, limit).all<Record<string, unknown>>();
  // Latest-per-release derivation: pure function of the returned rows, which
  // arrive newest-first. The first occurrence of each release_ref is its
  // latest recorded entry.
  const seen = new Set<string>();
  const latest: DeploymentHistoryOverview["latest_by_release"] = [];
  for (const row of result.results) {
    const ref = String(row.release_ref ?? "");
    if (seen.has(ref)) continue;
    seen.add(ref);
    latest.push({
      release_ref: ref,
      environment: String(row.environment ?? ""),
      outcome: row.outcome as DeploymentOutcome,
      recorded_at: String(row.recorded_at ?? "")
    });
  }
  return { entries: result.results, latest_by_release: latest };
}