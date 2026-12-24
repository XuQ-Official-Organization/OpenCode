export interface AIRoutingPreviewModel {
  id: string;
  model_key?: unknown;
  display_name?: unknown;
  capabilities_json?: unknown;
  context_window?: unknown;
  status?: unknown;
  execution_enabled?: unknown;
  provider_key?: unknown;
  provider_name?: unknown;
  provider_status?: unknown;
  credential_configured?: unknown;
  binding_configured?: unknown;
}

const asFlag = (value: unknown): boolean => value === true || value === 1 || value === "1";

const parseCapabilities = (value: unknown): string[] => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};

/**
 * Builds a read-only routing preview. Configuration readiness is not a live
 * health check and never grants permission to invoke a provider.
 */
export function buildAIRoutingPreview(
  profile: Record<string, unknown>,
  orderedModelIds: string[],
  models: AIRoutingPreviewModel[]
): Record<string, unknown> {
  const byId = new Map(models.map((model) => [model.id, model]));
  const primary = byId.get(orderedModelIds[0] ?? "");
  const candidates = orderedModelIds.map((id, index) => {
    const model = byId.get(id);
    const role = index === 0 ? "primary" : "fallback";
    if (!model) {
      return {
        id,
        role,
        configuration_ready: false,
        readiness_issues: ["model_profile_unavailable"],
        capabilities: []
      };
    }
    const providerKey = String(model.provider_key ?? "");
    const providerStatus = String(model.provider_status ?? "unknown");
    const modelStatus = String(model.status ?? "unknown");
    const issues: string[] = [];
    if (modelStatus !== "available") issues.push("model_not_available");
    if (providerStatus !== "connected") issues.push("provider_not_connected");
    if (providerKey === "cloudflare_workers_ai" && !asFlag(model.binding_configured)) {
      issues.push("provider_binding_unavailable");
    } else if (providerKey !== "cloudflare_workers_ai" && !asFlag(model.credential_configured)) {
      issues.push("provider_credential_missing");
    }
    return {
      id: model.id,
      role,
      model_key: model.model_key,
      display_name: model.display_name,
      provider_key: providerKey,
      provider_name: model.provider_name,
      status: modelStatus,
      model_status: modelStatus,
      provider_status: providerStatus,
      capabilities: parseCapabilities(model.capabilities_json),
      context_window: model.context_window ?? null,
      configuration_ready: issues.length === 0,
      readiness_issues: issues
    };
  });
  const providerKeys = [...new Set(candidates
    .map((candidate) => "provider_key" in candidate ? String(candidate.provider_key) : "")
    .filter(Boolean))];
  const primaryProvider = primary ? String(primary.provider_key ?? "") : "";
  const crossProviderFallbackAvailable = candidates.some((candidate, index) =>
    index > 0 && "provider_key" in candidate && String(candidate.provider_key) !== primaryProvider
  );
  return {
    profile,
    candidates,
    provider_diversity: {
      distinct_provider_count: providerKeys.length,
      cross_provider_fallback_available: crossProviderFallbackAvailable,
      fallback_count: Math.max(0, orderedModelIds.length - 1),
      missing_candidate_count: candidates.filter((candidate) =>
        Array.isArray(candidate.readiness_issues) && candidate.readiness_issues.includes("model_profile_unavailable")
      ).length
    },
    primary_configuration_ready: candidates[0]?.configuration_ready === true,
    execution_allowed: false,
    reason: "ai_model_execution_disabled"
  };
}
