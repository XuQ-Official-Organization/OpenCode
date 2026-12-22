import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { seedVerifiedProviders } from "../src/registry.mjs";
import { liveReasoning, compareReasoningApproaches } from "../src/reasoning-live.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-reasoning-"));
  const store = openStore({ primaryPath: join(d, "p.db") });
  seedVerifiedProviders(store.db);
  return { d, store };
}

test("live reasoning: routes to free provider when available", async () => {
  const { d, store } = setup();
  const result = await liveReasoning(store.db, "Design a distributed cache");
  assert.equal(result.status, "ROUTED");
  assert.ok(result.route.providerId);
  assert.ok(result.route.prompt.system);
  assert.ok(result.pipeline);
  assert.match(result.note, /requires provider credentials/);
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("live reasoning: deterministic fallback when no free provider", async () => {
  const d = mkdtempSync(join(tmpdir(), "ioais-reasoning-empty-"));
  const store = openStore({ primaryPath: join(d, "p.db") });
  // No providers seeded
  const result = await liveReasoning(store.db, "Simple task");
  assert.equal(result.status, "NO_FREE_PROVIDER_AVAILABLE");
  assert.ok(result.fallback);
  assert.match(result.reason, /no free providers registered/);
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("compare reasoning approaches: deterministic vs live", async () => {
  const { d, store } = setup();
  const live = await liveReasoning(store.db, "Complex reasoning task");
  const comparison = compareReasoningApproaches(live.pipeline, live);
  assert.ok(comparison.deterministic.selectedApproach);
  assert.ok(comparison.deterministic.uncertainty);
  assert.equal(comparison.live.provider, live.route.providerId);
  assert.equal(comparison.recommendation, "compare outputs for quality");
  store.close();
  rmSync(d, { recursive: true, force: true });
});
