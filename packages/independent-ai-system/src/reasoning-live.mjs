// Module 2 — Advanced Reasoning: live-model integration via provider router (Module 7).
// Routes reasoning tasks to free providers; never paid fallback; fail-closed when no free provider.
import { routeTask } from "./registry.mjs";
import { reasoningPipeline } from "./reasoning.mjs";

export async function liveReasoning(db, task, { dataClass = "INTERNAL", estimatedCalls = 1 } = {}) {
  // 1. Get candidate free providers and their registered models from registry
  const providers = db.prepare("SELECT id FROM ioais_providers WHERE free_verified=1").all();
  const candidates = [];
  for (const p of providers) {
    const models = db.prepare("SELECT model_id FROM ioais_models WHERE provider_id=? AND free_eligible=1").all(p.id);
    for (const m of models) candidates.push({ providerId: p.id, modelId: m.model_id });
  }

  if (candidates.length === 0) {
    return {
      status: "NO_FREE_PROVIDER_AVAILABLE",
      fallback: reasoningPipeline(task),
      reason: "no free providers registered; using deterministic pipeline",
    };
  }

  // 2. Route through provider router (Module 7) — free-first, fail-closed
  let route;
  try {
    route = routeTask(db, { capability: "reasoning", dataClass }, candidates, { estimatedCalls });
  } catch (e) {
    return {
      status: e.code ?? "NO_FREE_PROVIDER_AVAILABLE",
      fallback: reasoningPipeline(task),
      reason: e.message,
    };
  }

  // 3. Build reasoning prompt with structure
  const prompt = {
    system: "You are a reasoning engine. Provide structured multi-step reasoning with evidence, alternatives, and uncertainty estimates.",
    user: `Task: ${task}\n\nProvide:\n1. Problem decomposition\n2. Alternative approaches with tradeoffs\n3. Selected approach with rationale\n4. Uncertainty assessment\n5. Evidence required`,
  };

  // 4. Return structured result (actual inference requires provider credentials)
  return {
    status: "ROUTED",
    route: {
      providerId: route.provider.id,
      modelId: route.model.model_id,
      prompt,
      dataClass,
    },
    pipeline: reasoningPipeline(task),
    note: "live reasoning routed to free provider; actual inference requires provider credentials (O4)",
  };
}

export function compareReasoningApproaches(pipelineResult, liveResult) {
  return {
    deterministic: {
      selectedApproach: pipelineResult.selectedId,
      uncertainty: pipelineResult.uncertainty,
      alternatives: pipelineResult.alternatives.length,
    },
    live: liveResult.status === "ROUTED" ? {
      provider: liveResult.route.providerId,
      model: liveResult.route.modelId,
    } : {
      fallback: true,
      reason: liveResult.reason,
    },
    recommendation: liveResult.status === "ROUTED" ? "compare outputs for quality" : "deterministic only (no live provider)",
  };
}
