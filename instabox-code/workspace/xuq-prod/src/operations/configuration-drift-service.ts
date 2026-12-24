import type { Env } from "../types";

export type DriftState = "unavailable_evidence" | "insufficient_observations" | "drift_detected" | "no_drift_detected";

export interface DriftReport {
  state: DriftState;
  resource_id: string;
  observation_count: number;
  baseline_recorded_at: string | null;
  current_recorded_at: string | null;
  changed: Array<{ key: string; baseline: unknown; current: unknown }>;
  added: Array<{ key: string; current: unknown }>;
  removed: Array<{ key: string; baseline: unknown }>;
}

// Deterministic canonicalization: object keys sorted recursively so the same
// configuration always serializes identically regardless of insertion order.
const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
};

const stableJson = (value: unknown): string => JSON.stringify(canonicalize(value));

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export async function recordInfrastructureBaseline(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { resourceId: string; config: unknown }
): Promise<Record<string, unknown>> {
  if (!input.resourceId || input.resourceId.length > 128) throw new Error("config_baseline_resource_invalid");
  const resource = await env.DB.prepare("SELECT id FROM resource_inventory WHERE id = ? AND owner_id = ?")
    .bind(input.resourceId, ownerId).first<{ id: string }>();
  if (!resource) throw new Error("config_baseline_resource_not_found");
  if (!isPlainObject(input.config)) throw new Error("config_baseline_payload_invalid");
  const serialized = stableJson(input.config);
  if (new TextEncoder().encode(serialized).byteLength > 8192) throw new Error("config_baseline_too_large");
  const id = crypto.randomUUID();
  const result = await env.DB.prepare(
    "INSERT INTO infrastructure_config_baselines (id, owner_id, resource_id, config_json, recorded_by) VALUES (?, ?, ?, ?, ?)"
  ).bind(id, ownerId, input.resourceId, serialized, actorId).run();
  if ((result.meta?.changes ?? 0) !== 1) throw new Error("config_baseline_record_failed");
  return await env.DB.prepare(
    "SELECT id, resource_id, config_json, recorded_by, recorded_at FROM infrastructure_config_baselines WHERE id = ? AND owner_id = ?"
  ).bind(id, ownerId).first<Record<string, unknown>>() ?? { id };
}

const parseConfig = (value: unknown): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(String(value ?? "{}"));
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export async function getInfrastructureDriftReport(
  env: Env,
  ownerId: string,
  resourceId: string
): Promise<DriftReport> {
  const empty: DriftReport = {
    state: "unavailable_evidence", resource_id: resourceId, observation_count: 0,
    baseline_recorded_at: null, current_recorded_at: null, changed: [], added: [], removed: []
  };
  if (!resourceId || resourceId.length > 128) return { ...empty, state: "unavailable_evidence" };
  const observations = await env.DB.prepare(
    "SELECT config_json, recorded_at FROM infrastructure_config_baselines WHERE owner_id = ? AND resource_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 2"
  ).bind(ownerId, resourceId).all<{ config_json: string; recorded_at: string }>();
  const rows = observations.results;
  if (rows.length === 0) return empty;
  if (rows.length === 1) {
    return {
      state: "insufficient_observations", resource_id: resourceId, observation_count: 1,
      baseline_recorded_at: null, current_recorded_at: rows[0]!.recorded_at, changed: [], added: [], removed: []
    };
  }
  // The newest observation is the current state; the previous one is the baseline.
  const current = parseConfig(rows[0]!.config_json);
  const baseline = parseConfig(rows[1]!.config_json);
  const changed: DriftReport["changed"] = [];
  const added: DriftReport["added"] = [];
  const removed: DriftReport["removed"] = [];
  for (const key of Object.keys(current).sort()) {
    if (Object.hasOwn(baseline, key)) {
      if (stableJson(baseline[key]) !== stableJson(current[key])) {
        changed.push({ key, baseline: baseline[key], current: current[key] });
      }
    } else {
      added.push({ key, current: current[key] });
    }
  }
  for (const key of Object.keys(baseline).sort()) {
    if (!Object.hasOwn(current, key)) removed.push({ key, baseline: baseline[key] });
  }
  const hasDrift = changed.length + added.length + removed.length > 0;
  return {
    state: hasDrift ? "drift_detected" : "no_drift_detected",
    resource_id: resourceId,
    observation_count: rows.length,
    baseline_recorded_at: rows[1]!.recorded_at,
    current_recorded_at: rows[0]!.recorded_at,
    changed, added, removed
  };
}