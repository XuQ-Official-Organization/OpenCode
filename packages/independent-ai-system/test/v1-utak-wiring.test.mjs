// UTAK wiring (v1-utak-dispatch) + provider auto-sync (v1-provider-sync).
// All synthetic / $0 / local — no model calls, no real keys, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { registerProvider, createQuotaBucket } from "../src/v1-gateway.mjs";
import { defineIdentity } from "../src/v1-identity.mjs";
import { recordProviderOutcome, getCircuitState } from "../src/v1-resilience.mjs";
import { runUtakDispatch } from "../src/v1-utak-dispatch.mjs";
import { attestFreeTier, revokeFreeTierAttestation, syncProviders, listFreeTierAttestations } from "../src/v1-provider-sync.mjs";
import { v1Error } from "../src/contracts.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";
function setup() { const { db } = openV1MemoryStore(); seedOwnerPrincipal(db, { principalId: OWNER, now: NOW }); return db; }

function registerQualified(db, providerId) {
  const reg = registerProvider(db, { providerId, freeStatus: "verified_free_no_card", regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], termsDigest: `t-${providerId}`, evidenceRef: `EV-${providerId}`, checkedAt: NOW, expiresAt: NOW + 86_400_000, now: NOW });
  createQuotaBucket(db, { providerId, resetAt: NOW + 86_400_000, limit: 100, now: NOW });
  return reg;
}

function spyAdapter(providerId, { failWith = null, secretResponse = false } = {}) {
  const captured = [];
  return {
    providerId, modelId: null, adapter_version: "test-1.0.0",
    conformance: { streaming: false, tool_call: false, structured_output: false, cancellation: true, usage: true },
    captured,
    async dispatch(request = {}) {
      captured.push({ messages: Array.isArray(request.messages) ? request.messages.map((m) => ({ role: m.role, content: String(m.content).slice(0, 300) })) : null });
      if (failWith) throw failWith;
      return secretResponse
        ? { status: "completed", output: "leaked sk-1234567890abcdefghij", tool_calls: [], usage: { tokens: { in: 1, out: 1 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "stop", provenance: { adapter: "test" } }
        : { status: "completed", output: "ok", tool_calls: [], usage: { tokens: { in: 2, out: 3 }, latency_ms: 1, cost_must_be_zero: true, cost_usd: 0 }, finish_reason: "stop", provenance: { adapter: "test" } };
    },
  };
}

const AETHERX = {
  identityKey: "aetherx", name: "AétherX",
  persona: { tone: "warm, concise, honest", boundaries: ["never fabricate"] },
  systemPromptTemplate: "You are {{name}}. Tone: {{tone}}.",
  allowedCapabilities: ["text"],
};

// ====================== wiring: identity attachment ======================
test("utak dispatch: identity system prompt is prepended to the request", async () => {
  const db = setup();
  defineIdentity(db, { ...AETHERX, actor: OWNER, now: NOW });
  registerQualified(db, "prov-w1");
  const spy = spyAdapter("prov-w1");
  const res = await runUtakDispatch(db, { request: { prompt: "hello" }, identityKey: "aetherx", providerHints: ["prov-w1"], adapters: { "prov-w1": spy }, now: NOW });
  assert.equal(res.status, "completed");
  assert.equal(res.provider_id, "prov-w1");
  assert.equal(res.identity.version, 1);
  assert.equal(res.identity.identityKey, "aetherx");
  const msgs = spy.captured[0].messages;
  assert.equal(msgs[0].role, "system");
  assert.match(msgs[0].content, /You are AétherX\./);
  assert.equal(msgs[1].role, "user");
  assert.equal(msgs[1].content, "hello");
});

test("utak dispatch: no identityKey → request passes through untouched", async () => {
  const db = setup();
  registerQualified(db, "prov-w2");
  const spy = spyAdapter("prov-w2");
  const res = await runUtakDispatch(db, { request: { prompt: "hi" }, providerHints: ["prov-w2"], adapters: { "prov-w2": spy }, now: NOW });
  assert.equal(res.status, "completed");
  assert.equal(res.identity, null);
  // no identity ⇒ no system message injected; the original request shape reaches
  // the adapter verbatim (the adapter itself builds messages from prompt)
  assert.equal(spy.captured[0].messages, null);
});

test("utak dispatch: identity render failure refuses the dispatch (fail-closed)", async () => {
  const db = setup();
  defineIdentity(db, { ...AETHERX, systemPromptTemplate: "You are {{name}}. Extra: {{missing}}.", actor: OWNER, now: NOW });
  registerQualified(db, "prov-w3");
  const spy = spyAdapter("prov-w3");
  await assert.rejects(runUtakDispatch(db, { request: { prompt: "hi" }, identityKey: "aetherx", providerHints: ["prov-w3"], adapters: { "prov-w3": spy }, now: NOW }), (e) => e.code === "VALIDATION_ERROR");
  assert.equal(spy.captured.length, 0, "adapter never called on identity render failure");
});

// ====================== wiring: health-aware routing ======================
test("utak dispatch: tripped provider skipped, healthy one used", async () => {
  const db = setup();
  registerQualified(db, "prov-ok");
  registerQualified(db, "prov-trip");
  for (let i = 0; i < 3; i++) recordProviderOutcome(db, { providerId: "prov-trip", success: false, now: NOW });
  assert.equal(getCircuitState(db, { providerId: "prov-trip", now: NOW }).state, "open");
  const tripSpy = spyAdapter("prov-trip", { failWith: v1Error("PROVIDER_UNAVAILABLE", "should never be called") });
  const okSpy = spyAdapter("prov-ok");
  const res = await runUtakDispatch(db, { request: { prompt: "hi" }, providerHints: ["prov-trip", "prov-ok"], adapters: { "prov-trip": tripSpy, "prov-ok": okSpy }, now: NOW });
  assert.equal(res.provider_id, "prov-ok");
  assert.equal(res.status, "completed");
  assert.equal(tripSpy.captured.length, 0, "tripped provider never attempted");
  assert.ok(res.attempts.some((a) => a.provider_id === "prov-trip" && a.skipped === "circuit_open"));
  assert.equal(res.circuit["prov-trip"], "open");
});

test("utak dispatch: all candidates fail → queued_degraded + failures recorded", async () => {
  const db = setup();
  registerQualified(db, "prov-bad");
  const spy = spyAdapter("prov-bad", { failWith: v1Error("PROVIDER_UNAVAILABLE", "down") });
  const res = await runUtakDispatch(db, { request: { prompt: "hi" }, providerHints: ["prov-bad"], adapters: { "prov-bad": spy }, now: NOW });
  assert.equal(res.status, "queued_degraded");
  assert.equal(res.no_paid_fallback, true);
  assert.equal(spy.captured.length, 1, "attempted exactly once");
  const st = getCircuitState(db, { providerId: "prov-bad", now: NOW });
  assert.equal(st.consecutive_failures, 1, "failure fed the circuit breaker");
});

test("utak dispatch: success recorded as healthy (circuit stays closed)", async () => {
  const db = setup();
  registerQualified(db, "prov-good");
  const spy = spyAdapter("prov-good");
  const res = await runUtakDispatch(db, { request: { prompt: "hi" }, providerHints: ["prov-good"], adapters: { "prov-good": spy }, now: NOW });
  assert.equal(res.status, "completed");
  const st = getCircuitState(db, { providerId: "prov-good", now: NOW });
  assert.equal(st?.state ?? "closed", "closed");
  assert.equal(st?.consecutive_failures ?? 0, 0);
});

test("utak dispatch: hard guard rejection (secret output) rethrows without polluting health", async () => {
  const db = setup();
  registerQualified(db, "prov-sec");
  const spy = spyAdapter("prov-sec", { secretResponse: true });
  await assert.rejects(runUtakDispatch(db, { request: { prompt: "hi" }, providerHints: ["prov-sec"], adapters: { "prov-sec": spy }, now: NOW }), (e) => e.code === "SECRET_REJECTED");
  assert.equal(getCircuitState(db, { providerId: "prov-sec", now: NOW }), null, "guard rejection is not a health signal");
});

test("utak dispatch: no hints → delegates to registry failover and records outcome", async () => {
  const db = setup();
  registerQualified(db, "prov-deleg");
  const spy = spyAdapter("prov-deleg");
  const res = await runUtakDispatch(db, { request: { prompt: "hi" }, adapters: { "prov-deleg": spy }, now: NOW });
  assert.equal(res.status, "completed");
  assert.equal(res.provider_id, "prov-deleg");
  const st = getCircuitState(db, { providerId: "prov-deleg", now: NOW });
  assert.equal(st?.consecutive_failures ?? 0, 0);
});

// ====================== provider auto-sync ======================
test("sync: attestation is owner/admin-only", () => {
  const db = setup();
  assert.throws(() => attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", role: "scheduler", actor: "sched", now: NOW }), (e) => e.code === "RBAC_DENIED");
  const att = attestFreeTier(db, { providerId: "groq", evidenceRef: "EV-groq-docs", termsDigest: "td-groq", actor: OWNER, now: NOW });
  assert.equal(att.provider_id, "groq");
  assert.equal(listFreeTierAttestations(db).length, 1);
});

test("sync: attested allowlisted key → registered with fingerprint (never the key)", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV-groq-docs", termsDigest: "td-groq", actor: OWNER, now: NOW });
  const fp = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
  const report = await syncProviders(db, { authSource: { list: () => [{ providerId: "groq", keyFingerprint: fp }] }, now: NOW });
  assert.equal(report.registered.length, 1);
  const row = db.prepare("SELECT * FROM ioais_v1_providers WHERE provider_id='groq'").get();
  assert.ok(row, "provider registered");
  assert.equal(row.account_fingerprint, fp);
  assert.equal(row.free_status, "verified_free_no_card");
  assert.ok(row.qualification_id, "qualification created");
});

test("sync: unknown provider skipped (fail-closed, never auto-registered)", async () => {
  const db = setup();
  const report = await syncProviders(db, { authSource: { list: () => [{ providerId: "randomai", keyFingerprint: "b1b2c3d4e5f60718293a4b5c6d7e8f90" }] }, now: NOW });
  assert.equal(report.registered.length, 0);
  assert.equal(report.skipped[0].reason, "NOT_IN_FREE_TIER_ALLOWLIST");
  assert.equal(db.prepare("SELECT COUNT(*) c FROM ioais_v1_providers WHERE provider_id='randomai'").get().c, 0);
});

test("sync: allowlisted but NOT attested → skipped", async () => {
  const db = setup();
  const report = await syncProviders(db, { authSource: { list: () => [{ providerId: "groq", keyFingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }] }, now: NOW });
  assert.equal(report.registered.length, 0);
  assert.equal(report.skipped[0].reason, "FREE_TIER_NOT_ATTESTED");
});

test("sync: revoked attestation → skipped on next pass", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", actor: OWNER, now: NOW });
  revokeFreeTierAttestation(db, { providerId: "groq", actor: OWNER, now: NOW + 1 });
  const report = await syncProviders(db, { authSource: { list: () => [{ providerId: "groq", keyFingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }] }, now: NOW + 2 });
  assert.equal(report.skipped[0].reason, "FREE_TIER_NOT_ATTESTED");
});

test("sync: idempotent re-sync refreshes (no duplicate registration)", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", actor: OWNER, now: NOW });
  const src = { list: () => [{ providerId: "groq", keyFingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }] };
  await syncProviders(db, { authSource: src, now: NOW });
  const second = await syncProviders(db, { authSource: src, now: NOW + 1000 });
  assert.equal(second.registered.length, 0);
  assert.equal(second.refreshed.length, 1);
});

test("sync: key fingerprint rotation → skipped (ACCOUNT_ROTATION guard), no crash", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", actor: OWNER, now: NOW });
  await syncProviders(db, { authSource: { list: () => [{ providerId: "groq", keyFingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }] }, now: NOW });
  const second = await syncProviders(db, { authSource: { list: () => [{ providerId: "groq", keyFingerprint: "ffffffffffffffffffffffffffffffff" }] }, now: NOW + 1000 });
  assert.equal(second.registered.length, 0);
  assert.equal(second.skipped[0].reason, "POLICY_DENIED");
  assert.match(second.skipped[0].message, /ACCOUNT_ROTATION_BLOCKED/);
  assert.equal(db.prepare("SELECT account_fingerprint FROM ioais_v1_providers WHERE provider_id='groq'").get().account_fingerprint, "a1b2c3d4e5f60718293a4b5c6d7e8f90", "original fingerprint retained");
});

test("sync: removed credential → provider suspended (credential_removed)", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", actor: OWNER, now: NOW });
  await syncProviders(db, { authSource: { list: () => [{ providerId: "groq", keyFingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }] }, now: NOW });
  const report = await syncProviders(db, { authSource: { list: () => [] }, now: NOW + 1000 });
  assert.equal(report.suspended[0].reason, "credential_removed");
  assert.equal(db.prepare("SELECT status FROM ioais_v1_providers WHERE provider_id='groq'").get().status, "suspended");
});

test("sync: invalid probe (401) → suspended credential_invalid", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", actor: OWNER, now: NOW });
  const report = await syncProviders(db, {
    authSource: { list: () => [{ providerId: "groq", keyFingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }] },
    probe: async () => ({ valid: false, status: 401 }), now: NOW,
  });
  assert.equal(report.probesRun, 1);
  assert.equal(report.suspended[0].reason, "credential_invalid");
  assert.equal(db.prepare("SELECT status FROM ioais_v1_providers WHERE provider_id='groq'").get().status, "suspended");
});

test("sync: valid probe → stays eligible", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", actor: OWNER, now: NOW });
  const report = await syncProviders(db, {
    authSource: { list: () => [{ providerId: "groq", keyFingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90" }] },
    probe: async () => ({ valid: true }), now: NOW,
  });
  assert.equal(report.suspended.length, 0);
  assert.equal(db.prepare("SELECT status FROM ioais_v1_providers WHERE provider_id='groq'").get().status, "eligible");
});

test("sync: invalid entries (bad fingerprint) skipped, valid ones still processed", async () => {
  const db = setup();
  attestFreeTier(db, { providerId: "groq", evidenceRef: "EV", termsDigest: "td", actor: OWNER, now: NOW });
  const report = await syncProviders(db, {
    authSource: { list: () => [{ providerId: "groq", keyFingerprint: "not-a-fingerprint" }, { providerId: "openrouter", keyFingerprint: "deadbeefdeadbeefdeadbeefdeadbeef" }] },
    now: NOW,
  });
  assert.ok(report.skipped.some((s) => s.reason === "INVALID_ENTRY"));
  assert.ok(report.skipped.some((s) => s.reason === "FREE_TIER_NOT_ATTESTED")); // openrouter not attested
  assert.equal(report.registered.length, 0);
});
