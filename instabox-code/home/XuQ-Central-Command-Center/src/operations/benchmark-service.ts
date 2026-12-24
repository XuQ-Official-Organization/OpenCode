import type { Env } from "../types";

export type BenchmarkVerdict = "improved" | "regressed" | "unchanged";

export interface BenchmarkRecord {
  [key: string]: unknown;
  verdict: BenchmarkVerdict;
  delta: number;
}

export interface BenchmarkOverview {
  records: BenchmarkRecord[];
  totals: { record_count: number; improved: number; regressed: number; unchanged: number };
}

const deriveVerdict = (baseline: unknown, observed: unknown, higherIsBetter: unknown): { verdict: BenchmarkVerdict; delta: number } => {
  const base = Number(baseline);
  const obs = Number(observed);
  const delta = Math.round((obs - base) * 1000) / 1000;
  if (!Number.isFinite(base) || !Number.isFinite(obs) || delta === 0) return { verdict: "unchanged", delta: 0 };
  const better = higherIsBetter === 1 || higherIsBetter === true ? delta > 0 : delta < 0;
  return { verdict: better ? "improved" : "regressed", delta };
};

export async function recordBenchmark(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { benchmarkKey: string; subjectLabel?: string; baselineValue: number; observedValue: number; higherIsBetter?: boolean | number; unit?: string; benchmarkPeriod: string; notes?: string }
): Promise<BenchmarkRecord> {
  const benchmarkKey = (input.benchmarkKey ?? "").trim();
  if (benchmarkKey.length < 1 || benchmarkKey.length > 80) throw new Error("benchmark_key_invalid");
  const subjectLabel = (input.subjectLabel ?? "").trim();
  if (subjectLabel.length > 120) throw new Error("benchmark_subject_invalid");
  const baseline = Number(input.baselineValue);
  if (!Number.isFinite(baseline)) throw new Error("benchmark_baseline_invalid");
  const observed = Number(input.observedValue);
  if (!Number.isFinite(observed)) throw new Error("benchmark_observed_invalid");
  const unit = (input.unit ?? "").trim();
  if (unit.length > 40) throw new Error("benchmark_unit_invalid");
  const benchmarkPeriod = (input.benchmarkPeriod ?? "").trim();
  if (benchmarkPeriod.length < 1 || benchmarkPeriod.length > 20) throw new Error("benchmark_period_invalid");
  const notes = (input.notes ?? "").trim();
  if (notes.length > 500) throw new Error("benchmark_notes_invalid");
  const higherIsBetter = input.higherIsBetter === true || input.higherIsBetter === 1 ? 1 : 0;
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO performance_benchmark_records (id, owner_id, benchmark_key, subject_label, baseline_value, observed_value, higher_is_better, unit, benchmark_period, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, ownerId, benchmarkKey, subjectLabel, baseline, observed, higherIsBetter, unit, benchmarkPeriod, notes, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("benchmark_record_failed");
  const row = await env.DB.prepare(
    "SELECT id, benchmark_key, subject_label, baseline_value, observed_value, higher_is_better, unit, benchmark_period, notes, recorded_by, recorded_at FROM performance_benchmark_records WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>();
  if (!row) throw new Error("benchmark_record_failed");
  return { ...row, ...deriveVerdict(row.baseline_value, row.observed_value, row.higher_is_better) };
}

export async function listBenchmarks(
  env: Env,
  ownerId: string,
  filters: { benchmarkKey?: string | null; benchmarkPeriod?: string | null; limit?: number } = {}
): Promise<BenchmarkOverview> {
  const limit = Number.isSafeInteger(filters.limit) ? Math.min(Math.max(Number(filters.limit), 1), 200) : 100;
  const where: string[] = ["owner_id = ?"];
  const bindings: unknown[] = [ownerId];
  if (filters.benchmarkKey) {
    where.push("benchmark_key = ?");
    bindings.push(filters.benchmarkKey);
  }
  if (filters.benchmarkPeriod) {
    where.push("benchmark_period = ?");
    bindings.push(filters.benchmarkPeriod);
  }
  const result = await env.DB.prepare(
    "SELECT id, benchmark_key, subject_label, baseline_value, observed_value, higher_is_better, unit, benchmark_period, notes, recorded_by, recorded_at FROM performance_benchmark_records WHERE " +
    where.join(" AND ") + " ORDER BY recorded_at DESC, id DESC LIMIT ?"
  ).bind(...bindings, limit).all<Record<string, unknown>>();
  let improved = 0;
  let regressed = 0;
  let unchanged = 0;
  const records = result.results.map((row) => {
    const derived = deriveVerdict(row.baseline_value, row.observed_value, row.higher_is_better);
    if (derived.verdict === "improved") improved += 1;
    else if (derived.verdict === "regressed") regressed += 1;
    else unchanged += 1;
    return { ...row, ...derived };
  });
  return {
    records,
    totals: { record_count: records.length, improved, regressed, unchanged }
  };
}