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
    federation: { providerEvent: async () => { calls += 1; } },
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
    federation: { providerEvent: async () => { throw new Error("secret-bearing-error"); } },
    onError: (event) => diagnostics.push(event),
  });
  assert.equal(bridge.handleAlert({
    type: "provider-circuit-transition", providerId: "provider-x", to: "OPEN",
  }).forwarded, true);
  const result = await bridge.drain();
  assert.deepEqual(result.errors, [{
    providerId: "provider-x", event: "unavailable", reason: "federation-event-failed",
  }]);
  assert.deepEqual(diagnostics, result.errors);
  assert.equal(JSON.stringify(result).includes("secret-bearing-error"), false);
});
