// UTAK Option 1 (AétherX identity) + Option 2 (resilience/circuit-breaker).
// All synthetic / $0 / local — no model calls, no keys, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { defineIdentity, getActiveIdentity, listIdentityVersions, retireIdentity, renderSystemPrompt } from "../src/v1-identity.mjs";
import { recordProviderOutcome, getCircuitState, isProviderAvailable, healthAwareRouting, resetCircuit, circuitHealthSummary } from "../src/v1-resilience.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";
function setup() { const { db } = openV1MemoryStore(); seedOwnerPrincipal(db, { principalId: OWNER, now: NOW }); return db; }

const AETHERX = {
  identityKey: "aetherx",
  name: "AétherX",
  persona: { tone: "warm, concise, honest", traits: ["evidence-first", "fail-closed"], boundaries: ["never fabricate", "never claim 100% without receipts"] },
  systemPromptTemplate: "You are {{name}}. Tone: {{tone}}. Boundaries: {{boundaries}}. Answer in the user's language; show receipts before claiming success.",
  allowedCapabilities: ["text"],
};

// ============================ Option 1: identity ============================
test("identity: define AétherX v1, render its system prompt deterministically", () => {
  const db = setup();
  const v1 = defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  assert.equal(v1.version, 1);
  assert.equal(v1.status, "active");
  const active = getActiveIdentity(db, { identityKey: "aetherx" });
  assert.equal(active.name, "AétherX");
  const rendered = renderSystemPrompt(db, { identityKey: "aetherx", now: NOW });
  assert.equal(rendered.version, 1);
  assert.match(rendered.prompt, /You are AétherX\./);
  assert.match(rendered.prompt, /Tone: warm, concise, honest/);
  assert.match(rendered.prompt, /show receipts before claiming success/);
  assert.ok(!rendered.prompt.includes("{{"), "no unresolved placeholders");
});

test("identity: append-only versioning (edit = new version, history immutable)", () => {
  const db = setup();
  defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  const v2 = defineIdentity(db, { ...AETHERX, persona: { ...AETHERX.persona, tone: "warm, even more concise" }, actor: OWNER, now: NOW + 1 });
  assert.equal(v2.version, 2, "second define bumps version");
  const hist = listIdentityVersions(db, { identityKey: "aetherx" });
  assert.equal(hist.length, 2);
  assert.equal(hist[0].version, 2, "newest first");
  assert.equal(getActiveIdentity(db, { identityKey: "aetherx" }).version, 2);
});

test("identity: secret-shaped persona/prompt rejected at write", () => {
  const db = setup();
  assert.throws(() => defineIdentity(db, { ...AETHERX, persona: { ...AETHERX.persona, key: "sk-1234567890abcdefghij" }, actor: OWNER, now: NOW }), (e) => e.code === "SECRET_REJECTED");
  assert.throws(() => defineIdentity(db, { ...AETHERX, systemPromptTemplate: "use token sk-1234567890abcdefghij now", actor: OWNER, now: NOW }), (e) => e.code === "SECRET_REJECTED");
});

test("identity: secret injected at render time is caught (defense in depth)", () => {
  const db = setup();
  defineIdentity(db, { ...AETHERX, systemPromptTemplate: "You are {{name}}. Session token: {{token}}.", actor: OWNER, now: NOW });
  assert.throws(() => renderSystemPrompt(db, { identityKey: "aetherx", context: { token: "leaked sk-1234567890abcdefghij" }, now: NOW }), (e) => e.code === "SECRET_REJECTED");
});

test("identity: unresolved placeholder fails closed (never half-templated)", () => {
  const db = setup();
  defineIdentity(db, { ...AETHERX, systemPromptTemplate: "You are {{name}}. Extra: {{missing}}.", actor: OWNER, now: NOW });
  assert.throws(() => renderSystemPrompt(db, { identityKey: "aetherx", now: NOW }), (e) => e.code === "VALIDATION_ERROR" && /unresolved/.test(e.message));
});

test("identity: validation — bad key, D4_SECRET, empty template all rejected", () => {
  const db = setup();
  assert.throws(() => defineIdentity(db, { ...AETHERX, identityKey: "Bad Key!", actor: OWNER, now: NOW }), (e) => e.code === "VALIDATION_ERROR");
  assert.throws(() => defineIdentity(db, { ...AETHERX, dataClass: "D4_SECRET", actor: OWNER, now: NOW }), (e) => e.code === "DATA_CLASS_BLOCKED");
  assert.throws(() => defineIdentity(db, { ...AETHERX, systemPromptTemplate: "  ", actor: OWNER, now: NOW }), (e) => e.code === "VALIDATION_ERROR");
});

test("identity: retire deactivates; history intact; no active → NOT_FOUND", () => {
  const db = setup();
  defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  retireIdentity(db, { identityKey: "aetherx", version: 1, actor: OWNER, now: NOW + 1 });
  assert.equal(listIdentityVersions(db, { identityKey: "aetherx" })[0].status, "retired");
  assert.throws(() => getActiveIdentity(db, { identityKey: "aetherx" }), (e) => e.code === "NOT_FOUND");
});

// ============================ Option 2: resilience ============================
test("resilience: trips open at failure threshold; available flips false", () => {
  const db = setup();
  let s = recordProviderOutcome(db, { providerId: "prov-a", success: false, now: NOW });
  assert.equal(s.state, "closed", "1 failure < 3 → still closed");
  s = recordProviderOutcome(db, { providerId: "prov-a", success: false, now: NOW + 1 });
  assert.equal(s.state, "closed", "2 failures → still closed");
  s = recordProviderOutcome(db, { providerId: "prov-a", success: false, now: NOW + 2 });
  assert.equal(s.state, "open", "3rd failure → tripped open");
  assert.equal(s.total_trips, 1);
  assert.equal(isProviderAvailable(db, { providerId: "prov-a", now: NOW + 2 }), false);
});

test("resilience: no recorded history → available (first call not refused)", () => {
  const db = setup();
  assert.equal(isProviderAvailable(db, { providerId: "prov-never-seen", now: NOW }), true);
  assert.equal(getCircuitState(db, { providerId: "prov-never-seen", now: NOW }), null);
});

test("resilience: open → half_open after cooldown (lazy, probe allowed)", () => {
  const db = setup();
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "prov-b", success: false, now: NOW + i });
  assert.equal(getCircuitState(db, { providerId: "prov-b", now: NOW + 2 }).state, "open");
  assert.equal(isProviderAvailable(db, { providerId: "prov-b", now: NOW + 2 }), false);
  // cooldown default 30000ms
  const half = getCircuitState(db, { providerId: "prov-b", now: NOW + 2 + 30_000 });
  assert.equal(half.state, "half_open", "open past cooldown → half_open (probe)");
  assert.equal(isProviderAvailable(db, { providerId: "prov-b", now: NOW + 2 + 30_000 }), true);
});

test("resilience: half_open success closes; half_open failure re-trips open", () => {
  const db = setup();
  // trip at a fixed instant so opened_at is deterministic
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "prov-c", success: false, now: NOW });
  assert.equal(getCircuitState(db, { providerId: "prov-c", now: NOW }).state, "open");
  const t = NOW + 30_000; // exactly cooldown after opened_at=NOW
  assert.equal(getCircuitState(db, { providerId: "prov-c", now: t }).state, "half_open");
  let s = recordProviderOutcome(db, { providerId: "prov-c", success: true, now: t });
  assert.equal(s.state, "closed", "probe success → recovered");
  // re-trip at t+1 (fixed instant), then fail a probe
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "prov-c", success: false, now: t + 1 });
  assert.equal(getCircuitState(db, { providerId: "prov-c", now: t + 1 }).state, "open");
  const t2 = t + 1 + 30_000;
  assert.equal(getCircuitState(db, { providerId: "prov-c", now: t2 }).state, "half_open");
  s = recordProviderOutcome(db, { providerId: "prov-c", success: false, now: t2 });
  assert.equal(s.state, "open", "failed probe → re-tripped");
  // 3 opens total: initial trip + re-trip after recovery + failed-probe re-trip
  assert.equal(s.total_trips, 3);
});

test("resilience: healthAwareRouting excludes tripped, prefers closed over half_open", () => {
  const db = setup();
  // prov-half: trip at NOW → half_open by NOW+30000 (cooldown elapsed)
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "prov-half", success: false, now: NOW });
  // prov-open: trip at NOW+20000 → still OPEN at NOW+30000 (only 10s into 30s cooldown)
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "prov-open", success: false, now: NOW + 20_000 });
  // prov-closed: never tripped → no circuit row → treated closed/available
  const readAt = NOW + 30_000;
  const r = healthAwareRouting(db, { providerIds: ["prov-open", "prov-half", "prov-closed"], now: readAt });
  assert.deepEqual(r.tripped, ["prov-open"], "open excluded from available");
  assert.equal(r.available[0], "prov-closed", "closed preferred first");
  assert.ok(r.available.includes("prov-half"), "half_open still available (probe)");
  assert.ok(r.available.indexOf("prov-closed") < r.available.indexOf("prov-half"), "closed before half_open");
});

test("resilience: owner reset closes circuit; non-owner denied", () => {
  const db = setup();
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "prov-d", success: false, now: NOW + i });
  assert.throws(() => resetCircuit(db, { providerId: "prov-d", role: "scheduler", actor: "sched", now: NOW + 5 }), (e) => e.code === "RBAC_DENIED");
  const s = resetCircuit(db, { providerId: "prov-d", role: "owner", actor: OWNER, now: NOW + 5 });
  assert.equal(s.state, "closed");
  assert.equal(s.consecutive_failures, 0);
});

test("resilience: summary counts fleet state", () => {
  const db = setup();
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "p1", success: false, now: NOW + i }); // open
  recordProviderOutcome(db, { providerId: "p2", success: true, now: NOW }); // closed
  const sum = circuitHealthSummary(db);
  assert.equal(sum.providers, 2);
  assert.equal(sum.open, 1);
  assert.equal(sum.closed, 1);
  assert.equal(sum.totalTrips, 1);
});

test("resilience: persisted per-provider threshold respected across calls", () => {
  const db = setup();
  // custom threshold 2 for prov-e
  let s = recordProviderOutcome(db, { providerId: "prov-e", success: false, config: { failureThreshold: 2 }, now: NOW });
  assert.equal(s.state, "closed");
  s = recordProviderOutcome(db, { providerId: "prov-e", success: false, now: NOW + 1 }); // no config → uses persisted threshold 2
  assert.equal(s.state, "open", "2nd failure trips at persisted threshold 2 (not reset to default 3)");
});
