import type { Env } from "../types";

export interface RiskIndicator {
  key: string;
  label: string;
  count: number;
  severity: "critical" | "elevated" | "clear";
  source: string;
}

export interface RiskIndicatorOverview {
  indicators: RiskIndicator[];
  active_indicator_count: number;
  generated_at: string;
}

const severityFor = (count: number, criticalAt: number, elevatedAt: number): RiskIndicator["severity"] => {
  if (count >= criticalAt) return "critical";
  if (count >= elevatedAt) return "elevated";
  return "clear";
};

// Deterministic, read-only risk indicators derived from recorded operational
// signals in the owner-scoped registers. These are current-state indicators,
// not forecasts; no model inference is performed and nothing is fabricated.
export async function getRiskIndicators(env: Env, ownerId: string): Promise<RiskIndicatorOverview> {
  const [gaps, recoveries, integrations, capacity, health] = await Promise.all([
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM knowledge_gaps WHERE owner_id = ? AND status = 'open' AND priority = 'critical'"
    ).bind(ownerId).first<{ count: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM execution_recovery_cases WHERE owner_id = ? AND status = 'open' AND failure_class = 'blocked'"
    ).bind(ownerId).first<{ count: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM integration_recovery_cases WHERE owner_id = ? AND status = 'open' AND failure_class = 'unavailable'"
    ).bind(ownerId).first<{ count: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM infrastructure_capacity_observations WHERE owner_id = ? AND total_value IS NOT NULL AND total_value > 0 AND used_value >= 0.9 * total_value"
    ).bind(ownerId).first<{ count: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM infrastructure_health_observations WHERE owner_id = ? AND state IN ('down','attention')"
    ).bind(ownerId).first<{ count: number }>()
  ]);
  const indicators: RiskIndicator[] = [
    { key: "open_critical_knowledge_gaps", label: "Open critical knowledge gaps", count: Number(gaps?.count ?? 0), severity: severityFor(Number(gaps?.count ?? 0), 1, 1), source: "knowledge_gaps" },
    { key: "open_blocked_execution_recoveries", label: "Open blocked execution recoveries", count: Number(recoveries?.count ?? 0), severity: severityFor(Number(recoveries?.count ?? 0), 2, 1), source: "execution_recovery_cases" },
    { key: "open_unavailable_integration_failures", label: "Open unavailable integration failures", count: Number(integrations?.count ?? 0), severity: severityFor(Number(integrations?.count ?? 0), 2, 1), source: "integration_recovery_cases" },
    { key: "capacity_observations_over_threshold", label: "Capacity observations at/above 90% of limit", count: Number(capacity?.count ?? 0), severity: severityFor(Number(capacity?.count ?? 0), 2, 1), source: "infrastructure_capacity_observations" },
    { key: "degraded_health_observations", label: "Down/attention health observations", count: Number(health?.count ?? 0), severity: severityFor(Number(health?.count ?? 0), 2, 1), source: "infrastructure_health_observations" }
  ];
  return {
    indicators,
    active_indicator_count: indicators.filter((indicator) => indicator.count > 0).length,
    generated_at: new Date().toISOString()
  };
}