import type { Env } from "../types";

export type ModelEvaluationDimension = "capability" | "quality" | "latency" | "cost" | "safety" | "other";
export type ModelEvaluationVerdict = "pass" | "fail" | "unknown";

export const MODEL_EVALUATION_DIMENSIONS: ReadonlySet<ModelEvaluationDimension> =
  new Set(["capability", "quality", "latency", "cost", "safety", "other"]);
export const MODEL_EVALUATION_VERDICTS: ReadonlySet<ModelEvaluationVerdict> =
  new Set(["pass", "fail", "unknown"]);

export interface ModelEvaluationOverview {
  records: Array<Record<string, unknown>>;
  totals: {
    record_count: number;
    by_model: Array<{ provider_key: string; model_key: string; record_count: number; latest_verdict: string; latest_recorded_at: string; average_score: number | null }>;
  };
}

export async function recordModelEvaluation(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { providerKey: string; modelKey: string; dimension?: ModelEvaluationDimension; score?: number | null; verdict?: ModelEvaluationVerdict; notes?: string }
): Promise<Record<string, unknown>> {
  const providerKey = (input.providerKey ?? "").trim();
  if (providerKey.length < 2 || providerKey.length > 64) throw new Error("model_evaluation_provider_invalid");
  const modelKey = (input.modelKey ?? "").trim();
  if (modelKey.length < 1 || modelKey.length > 120) throw new Error("model_evaluation_model_invalid");
  const dimension = input.dimension ?? "other";
  if (!MODEL_EVALUATION_DIMENSIONS.has(dimension)) throw new Error("model_evaluation_dimension_invalid");
  let score: number | null = null;
  if (input.score !== undefined && input.score !== null) {
    score = Number(input.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error("model_evaluation_score_invalid");
  }
  const verdict = input.verdict ?? "unknown";
  if (!MODEL_EVALUATION_VERDICTS.has(verdict)) throw new Error("model_evaluation_verdict_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("model_evaluation_notes_invalid");
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO model_evaluation_records (id, owner_id, provider_key, model_key, dimension, score, verdict, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, providerKey, modelKey, dimension, score, verdict, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("model_evaluation_record_failed");
  return await env.DB.prepare(
    "SELECT id, provider_key, model_key, dimension, score, verdict, notes, recorded_by, recorded_at FROM model_evaluation_records WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

export async function listModelEvaluations(
  env: Env,
  ownerId: string,
  filters: { providerKey?: string | null; modelKey?: string | null; dimension?: ModelEvaluationDimension | null; limit?: number } = {}
): Promise<ModelEvaluationOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.providerKey) {
    where.push("provider_key = ?");
    bindings.push(filters.providerKey);
  }
  if (filters.modelKey) {
    where.push("model_key = ?");
    bindings.push(filters.modelKey);
  }
  if (filters.dimension && MODEL_EVALUATION_DIMENSIONS.has(filters.dimension)) {
    where.push("dimension = ?");
    bindings.push(filters.dimension);
  }
  const whereSql = where.join(" AND ");
  const [records, byModel] = await Promise.all([
    env.DB.prepare(
      "SELECT id, provider_key, model_key, dimension, score, verdict, notes, recorded_by, recorded_at FROM model_evaluation_records WHERE " +
      whereSql + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
    ).bind(...bindings, limit).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT provider_key, model_key, COUNT(*) AS record_count, AVG(score) AS average_score FROM model_evaluation_records WHERE " +
      whereSql + " GROUP BY provider_key, model_key ORDER BY provider_key, model_key"
    ).bind(...bindings).all<{ provider_key: string; model_key: string; record_count: number; average_score: number | null }>()
  ]);
  const latestByModel = new Map<string, { verdict: string; recorded_at: string }>();
  for (const record of records.results) {
    const key = String(record.provider_key) + "::" + String(record.model_key);
    if (!latestByModel.has(key)) {
      latestByModel.set(key, { verdict: String(record.verdict ?? "unknown"), recorded_at: String(record.recorded_at ?? "") });
    }
  }
  return {
    records: records.results,
    totals: {
      record_count: records.results.length,
      by_model: byModel.results.map((row) => {
        const key = row.provider_key + "::" + row.model_key;
        const latest = latestByModel.get(key);
        return {
          provider_key: row.provider_key,
          model_key: row.model_key,
          record_count: Number(row.record_count ?? 0),
          latest_verdict: latest?.verdict ?? "unknown",
          latest_recorded_at: latest?.recorded_at ?? "",
          average_score: row.average_score === null || row.average_score === undefined ? null : Math.round(Number(row.average_score) * 10) / 10
        };
      })
    }
  };
}