import test from "node:test";
import assert from "node:assert/strict";
import { createMonitorFederationBridge } from "../src/monitor-federation-bridge.mjs";

test("monitor bridge forwards circuit transitions to federation health events", async () => {
  const calls = [];
  const federation = {
    async providerEvent(providerId, event) {
      calls.push({ providerId, event });
      return { ok: true };
    },
    setQuotaSample() { return { ok: true }; },
  };
  const bridge = createMonitorFederationBridge({ federation });

  assert.deepEqual(bridge.handleAlert({
    type: "provider-circuit-transition", providerId: "render-a", from: "CLOSED", to: "OPEN",
  }), { forwarded: true, providerId: "render-a", event: "unavailable" });
  assert.deepEqual(bridge.handleAlert({
    type: "provider-circuit-transition", providerId: "railway-b", from: "OPEN", to: "HALF_OPEN",
  }), { forwarded: true, providerId: "railway-b", event: "degraded" });
  assert.deepEqual(bridge.handleAlert({
    type: "provider-circuit-transition", providerId: "instabox-c", from: "HALF_OPEN", to: "CLOSED",
  }), { forwarded: true, providerId: "instabox-c", event: "healthy" });

  const drained = await bridge.drain();
  assert.equal(drained.pending, 0);
  assert.deepEqual(calls, [
    { providerId: "render-a", event: "unavailable" },
    { providerId: "railway-b", event: "degraded" },
    { providerId: "instabox-c", event: "healthy" },
  ]);
});

test("monitor bridge ignores unrelated, malformed, and unknown circuit alerts", async () => {
  let calls = 0;
  const bridge = createMonitorFederationBridge({
    federation: { providerEvent: async () => { calls += 1; }, setQuotaSample() {} },
  });
  assert.equal(bridge.handleAlert({ type: "system-health-transition" }).forwarded, false);
  assert.equal(bridge.handleAlert({ type: "provider-circuit-transition", to: "OPEN" }).reason, "invalid-provider-id");
  assert.equal(bridge.handleAlert({ type: "provider-circuit-transition", providerId: "x", to: "UNKNOWN" }).reason, "unknown-circuit-state");
  await bridge.drain();
  assert.equal(calls, 0);
});

test("monitor bridge contains federation event failures and reports safe diagnostics", async () => {
  const diagnostics = [];
  const bridge = createMonitorFederationBridge({
    federation: { providerEvent: async () => { throw new Error("secret-bearing-error"); }, setQuotaSample() {} },
    onError: (event) => diagnostics.push(event),
  });
  assert.equal(bridge.handleAlert({
    type: "provider-circuit-transition", providerId: "provider-x", to: "OPEN",
  }).forwarded, true);
  const result = await bridge.drain();
  assert.deepEqual(result.errors, [{
    providerId: "provider-x", operation: "unavailable", reason: "federation-event-failed",
  }]);
  assert.deepEqual(diagnostics, result.errors);
  assert.equal(JSON.stringify(result).includes("secret-bearing-error"), false);
});

test("monitor bridge forwards fresh quota observations and fails closed on missing quota", async () => {
  const samples = [];
  const federation = {
    async providerEvent() { return { ok: true }; },
    setQuotaSample(providerId, used, limit) {
      samples.push({ providerId, used, limit });
      return { ok: true };
    },
  };
  const bridge = createMonitorFederationBridge({ federation });
  assert.equal(bridge.handleObservation({
    providerId: "render-a", at: 100, quota: { used: 70, limit: 100 },
  }).forwarded, true);
  assert.equal(bridge.handleObservation({
    providerId: "render-a", at: 101, quota: null,
  }).forwarded, true);
  assert.equal(bridge.handleObservation({
    providerId: "render-a", at: 100, quota: { used: 1, limit: 100 },
  }).reason, "stale-observation");
  await bridge.drain();
  assert.equal(samples.length, 2);
  assert.deepEqual(samples[0], { providerId: "render-a", used: 70, limit: 100 });
  assert.equal(Number.isNaN(samples[1].used), true);
  assert.equal(Number.isNaN(samples[1].limit), true);
});

test("monitor bridge requires quota sampling capability", () => {
  assert.throws(() => createMonitorFederationBridge({
    federation: { providerEvent: async () => ({ ok: true }) },
  }), /setQuotaSample/);
});

test("monitor bridge reports rejected federation results without exposing provider errors", async () => {
  const bridge = createMonitorFederationBridge({
    federation: {
      providerEvent: async () => ({ ok: false, reason: "provider-not-found" }),
      setQuotaSample: () => ({ ok: false, reason: "provider-not-found" }),
    },
  });
  bridge.handleAlert({ type: "provider-circuit-transition", providerId: "missing", to: "OPEN" });
  bridge.handleObservation({ providerId: "missing", at: 200, quota: { used: 1, limit: 10 } });
  const result = await bridge.drain();
  assert.equal(result.errors.length, 2);
  assert.ok(result.errors.every((e) => e.reason === "federation-event-failed"));
  assert.equal(JSON.stringify(result).includes("provider-not-found"), false);
});

