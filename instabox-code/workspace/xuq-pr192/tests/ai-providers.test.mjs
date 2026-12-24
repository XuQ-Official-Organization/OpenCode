import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("AI Provider schema keeps paid AI, model execution, and budgets disabled at the database layer", async () => {
  const sql = await readFile(new URL("../migrations/0020_ai_provider_control_plane.sql", import.meta.url), "utf8");
  for (const table of ["ai_provider_policy", "ai_provider_connections", "ai_provider_credentials", "ai_model_profiles", "ai_routing_profiles", "ai_provider_events"]) {
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(sql, /paid_ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK\(paid_ai_enabled = 0\)/);
  assert.match(sql, /model_execution_enabled INTEGER NOT NULL DEFAULT 0 CHECK\(model_execution_enabled = 0\)/);
  assert.match(sql, /monthly_budget_usd REAL NOT NULL DEFAULT 0 CHECK\(monthly_budget_usd = 0\)/);
  assert.match(sql, /execution_enabled INTEGER NOT NULL DEFAULT 0 CHECK\(execution_enabled = 0\)/);
  assert.match(sql, /ai_provider_policy_guard_insert/);
  assert.match(sql, /ai_provider_policy_guard_update/);
  assert.match(sql, /ai_provider_connections_identity_immutable/);
  assert.match(sql, /ai_provider_credentials_owner_insert/);
  assert.match(sql, /ai_provider_credentials_clear_ref/);
  assert.match(sql, /display_name, capabilities_json, context_window, created_by, execution_enabled ON ai_model_profiles/);
  assert.match(sql, /NEW\.capabilities_json <> OLD\.capabilities_json/);
  assert.match(sql, /NEW\.context_window IS NOT OLD\.context_window/);
  assert.match(sql, /ai_model_profiles_identity_immutable/);
  assert.match(sql, /ai_model_profiles_owner_update/);
  assert.match(sql, /ai_routing_profiles_definition_immutable/);
  assert.match(sql, /ai_routing_profiles_owner_update/);
  assert.match(sql, /ai_model_profiles_owner_insert/);
  assert.match(sql, /ai_model_profiles_identity_immutable/);
  assert.match(sql, /ai_routing_profiles_owner_insert/);
  assert.match(sql, /ai_routing_profiles_identity_immutable/);
  assert.match(sql, /ai_routing_profiles_fallback_owner_insert/);
  assert.match(sql, /ai_provider_events_no_update/);
  assert.match(sql, /ai_provider_events_no_delete/);
  assert.match(sql, /json_array_length\(fallback_profile_ids_json\) <= 5/);
  assert.match(sql, /json_array_length\(capabilities_json\) <= 7/);
  assert.doesNotMatch(sql, /api_key TEXT|access_token TEXT|private_key TEXT/i);
});

test("AI Provider catalog is provider-independent and explicitly configuration-only", async () => {
  const registry = await readFile(new URL("../src/ai/providers/registry.ts", import.meta.url), "utf8");
  for (const provider of ["openai", "anthropic", "google", "cloudflare_workers_ai"]) {
    assert.ok(registry.includes('key: "' + provider + '"'));
  }
  assert.match(registry, /executionEnabled: false/);
  assert.match(registry, /catalogStatus: "configuration_only"/);
  assert.match(registry, /AIModelCapability/);
  assert.match(registry, /listAIProviderDefinitions/);
  assert.match(registry, /getAIProviderDefinition/);
});

test("AI Provider service encrypts credentials, scopes profiles by owner, and never invokes a model", async () => {
  const source = await readFile(new URL("../src/ai/providers/service.ts", import.meta.url), "utf8");
  assert.match(source, /encryptProviderCredential/);
  assert.match(source, /decryptProviderCredential/);
  assert.match(source, /ai_provider_credentials/);
  assert.match(source, /ai_provider\.credential\.rotated/);
  assert.match(source, /ai_provider\.credential\.revoked/);
  assert.match(source, /FROM ai_provider_connections WHERE id = \? AND owner_id = \?/);
  assert.match(source, /FROM ai_model_profiles WHERE owner_id = \?/);
  assert.match(source, /SELECT MAX\(version_number\) AS version_number FROM ai_routing_profiles WHERE owner_id = \? AND name = \?/);
  assert.match(source, /version_number: versionNumber/);
  assert.match(source, /ai_provider\.routing\.profile\.version\.created/);
  const routingPreview = await readFile(new URL("../src/ai/providers/routing-preview.ts", import.meta.url), "utf8");
  assert.match(routingPreview, /execution_allowed: false/);
  assert.match(routingPreview, /ai_model_execution_disabled/);
  assert.match(source, /cloudflare_workers_ai/);
  assert.doesNotMatch(source, /fetch\(|invokeModel|runInference|generateText|chatCompletion/);
});

test("AI Provider APIs expose encrypted credential lifecycle and configuration-only routing", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  for (const route of ["/api/ai-providers", "/api/ai-provider-connections", "aiProviderCredentialMatch", "/api/ai-model-profiles", "/api/ai-routing-profiles"]) {
    assert.ok(api.includes(route), "Missing AI Provider API contract: " + route);
  }
  assert.ok(api.includes("storeAIProviderCredential(env, ownerId, actorSubject"));
  assert.ok(api.includes("revokeAIProviderCredential(env, ownerId, actorSubject"));
  assert.ok(api.includes("createAIModelProfile(env, ownerId, actorSubject"));
  assert.ok(api.includes("createAIRoutingProfile(env, ownerId, actorSubject"));
});

test("AI Providers workspace keeps secret entry password-only and clearly disables model execution", async () => {
  const [html, app, appSource, styles, styleSource] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8")
  ]);
  assert.ok(html.includes('data-view="ai-providers"'));
  assert.ok(html.includes('id="ai-providers-section"'));
  assert.ok(html.includes('id="ai-model-search"'));
  assert.ok(html.includes('id="ai-model-provider-filter"'));
  assert.ok(html.includes('id="ai-model-capability-filter"'));
  assert.ok(html.includes("Configured profiles only"));
  assert.ok(app.includes("data-model-provider"));
  assert.ok(app.includes("data-model-capabilities"));
  assert.ok(app.includes("matchesCapability"));
  assert.ok(app.includes("filterAIProviders"));
  assert.ok(app.includes('"#ai-model-capability-filter"'));
  assert.ok(html.includes("Paid AI disabled · Model execution disabled · Budget $0"));
  assert.ok(html.includes('type="password"'));
  assert.ok(app.includes("loadAIProviders"));
  assert.ok(app.includes("Credential encrypted and stored"));
  assert.ok(app.includes("model execution remain disabled"));
  assert.ok(app.includes("configuration_ready"));
  assert.ok(app.includes("readiness_issues"));
  assert.ok(app.includes("cross_provider_fallback_available"));
  assert.ok(app.includes("LIVE HEALTH NOT VERIFIED"));
  assert.equal(app, appSource);
  assert.ok(styles.includes(".ai-provider-form"));
  assert.ok(styles.includes(".ai-model-discovery-controls"));
  assert.equal(styles, styleSource);
});

test("AI Provider mutations commit their audit events in the same D1 batch", async () => {
  const source = await readFile(new URL("../src/ai/providers/service.ts", import.meta.url), "utf8");
  const functionBody = (name) => {
    const start = source.indexOf(`export async function ${name}`);
    assert.ok(start >= 0, `missing ${name}`);
    const next = source.indexOf("\\nexport async function ", start + 1);
    return source.slice(start, next < 0 ? source.length : next);
  };
  for (const name of [
    "createAIProviderConnection", "storeAIProviderCredential", "revokeAIProviderCredential",
    "createAIModelProfile", "createAIRoutingProfile"
  ]) {
    const body = functionBody(name);
    assert.ok(body.includes("env.DB.batch(["), `${name} must use an atomic D1 batch`);
    assert.ok(body.includes("aiProviderEventStatement"), `${name} must include its audit event in the batch`);
  }
  assert.ok(source.includes("const aiProviderEventStatement"));
  assert.ok(!source.includes("appendAIProviderEvent"));
});
