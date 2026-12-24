import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadPolicy = async () => {
  const source = await readFile(new URL("../src/ai/providers/routing-preview.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

test("routing preview preserves primary/fallback order and reports cross-provider diversity", async () => {
  const { buildAIRoutingPreview } = await loadPolicy();
  const result = buildAIRoutingPreview({ id: "route-1" }, ["model-a", "model-b"], [
    { id: "model-a", model_key: "model-a", status: "available", provider_key: "google", provider_status: "connected", credential_configured: 1, capabilities_json: '["text"]' },
    { id: "model-b", model_key: "model-b", status: "available", provider_key: "cloudflare_workers_ai", provider_status: "connected", binding_configured: 1, capabilities_json: '["text","embeddings"]' }
  ]);
  assert.equal(result.execution_allowed, false);
  assert.equal(result.primary_configuration_ready, true);
  assert.equal(result.candidates[0].role, "primary");
  assert.equal(result.candidates[1].role, "fallback");
  assert.equal(result.provider_diversity.distinct_provider_count, 2);
  assert.equal(result.provider_diversity.cross_provider_fallback_available, true);
});

test("routing preview explains missing credentials, unverified providers, and unavailable models", async () => {
  const { buildAIRoutingPreview } = await loadPolicy();
  const result = buildAIRoutingPreview({}, ["model-a", "model-b"], [
    { id: "model-a", status: "draft", provider_key: "openai", provider_status: "connected", credential_configured: 0 },
    { id: "model-b", status: "available", provider_key: "anthropic", provider_status: "unverified", credential_configured: 1 }
  ]);
  assert.deepEqual(result.candidates[0].readiness_issues, ["model_not_available", "provider_credential_missing"]);
  assert.deepEqual(result.candidates[1].readiness_issues, ["provider_not_connected"]);
  assert.equal(result.primary_configuration_ready, false);
  assert.equal(result.execution_allowed, false);
});

test("routing preview never treats an unbound Workers AI entry as configured", async () => {
  const { buildAIRoutingPreview } = await loadPolicy();
  const result = buildAIRoutingPreview({}, ["model-a"], [
    { id: "model-a", status: "available", provider_key: "cloudflare_workers_ai", provider_status: "connected", binding_configured: 0 }
  ]);
  assert.deepEqual(result.candidates[0].readiness_issues, ["provider_binding_unavailable"]);
  assert.equal(result.execution_allowed, false);
});

test("routing preview keeps missing configured fallback references visible", async () => {
  const { buildAIRoutingPreview } = await loadPolicy();
  const result = buildAIRoutingPreview({}, ["model-a", "missing-model"], [
    { id: "model-a", status: "available", provider_key: "google", provider_status: "connected", credential_configured: 1 }
  ]);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates[1].id, "missing-model");
  assert.deepEqual(result.candidates[1].readiness_issues, ["model_profile_unavailable"]);
  assert.equal(result.provider_diversity.missing_candidate_count, 1);
});
