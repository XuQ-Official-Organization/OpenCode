// Task G — Ingress endpoint validation regression tests.
// Endpoint config validation + route independence (no live writes).
import test from "node:test";
import assert from "node:assert/strict";
import { validateEndpointConfig, routesIndependent } from "../src/ingress.mjs";

// ---------- validateEndpointConfig ----------

test("ingress: valid endpoint config passes", () => {
  const r = validateEndpointConfig({
    scheme: "https",
    hostname: "example.com",
    port: 443,
    authRequired: true,
    daemonBind: "loopback",
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test("ingress: wss scheme accepted", () => {
  const r = validateEndpointConfig({
    scheme: "wss",
    hostname: "example.com",
    port: 443,
    authRequired: true,
    daemonBind: "loopback",
  });
  assert.equal(r.ok, true);
});

test("ingress: config required", () => {
  assert.deepEqual(validateEndpointConfig(null), { ok: false, errors: ["config required"], warnings: [] });
  assert.deepEqual(validateEndpointConfig(undefined), { ok: false, errors: ["config required"], warnings: [] });
  assert.deepEqual(validateEndpointConfig("not-object"), { ok: false, errors: ["config required"], warnings: [] });
});

test("ingress: daemonBind must be loopback", () => {
  const r = validateEndpointConfig({ scheme: "https", hostname: "example.com", port: 443, authRequired: true, daemonBind: "public" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("daemonBind must be explicitly \"loopback\"")));
});

test("ingress: daemonBind missing/refused", () => {
  const r = validateEndpointConfig({ scheme: "https", hostname: "example.com", port: 443, authRequired: true });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("daemonBind must be explicitly \"loopback\"")));
});

test("ingress: plaintext scheme refused", () => {
  const r = validateEndpointConfig({ scheme: "http", hostname: "example.com", port: 80, authRequired: true, daemonBind: "loopback" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("plaintext ingress refused")));
});

test("ingress: authRequired must be true", () => {
  const r = validateEndpointConfig({ scheme: "https", hostname: "example.com", port: 443, authRequired: false, daemonBind: "loopback" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("authRequired must be true")));
});

test("ingress: hostname required", () => {
  const r = validateEndpointConfig({ scheme: "https", port: 443, authRequired: true, daemonBind: "loopback" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("hostname required")));
});

test("ingress: invalid hostname refused", () => {
  const r = validateEndpointConfig({ scheme: "https", hostname: "bad host!", port: 443, authRequired: true, daemonBind: "loopback" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("invalid hostname")));
});

test("ingress: port validation", () => {
  const r1 = validateEndpointConfig({ scheme: "https", hostname: "example.com", port: 0, authRequired: true, daemonBind: "loopback" });
  assert.equal(r1.ok, false);
  const r2 = validateEndpointConfig({ scheme: "https", hostname: "example.com", port: 70000, authRequired: true, daemonBind: "loopback" });
  assert.equal(r2.ok, false);
  const r3 = validateEndpointConfig({ scheme: "https", hostname: "example.com", port: 443, authRequired: true, daemonBind: "loopback" });
  assert.equal(r3.ok, true);
});

test("ingress: loopback hostname valid", () => {
  for (const h of ["127.0.0.1", "::1", "localhost"]) {
    const r = validateEndpointConfig({ scheme: "https", hostname: h, port: 443, authRequired: true, daemonBind: "loopback" });
    assert.equal(r.ok, true, `hostname ${h} should be valid`);
  }
});

test("ingress: no stableDomain warning", () => {
  const r = validateEndpointConfig({ scheme: "https", hostname: "example.com", port: 443, authRequired: true, daemonBind: "loopback" });
  assert.ok(r.warnings.some((w) => w.includes("no stable custom domain")));
});

test("ingress: loopback+https warning", () => {
  const r = validateEndpointConfig({ scheme: "https", hostname: "127.0.0.1", port: 443, authRequired: true, daemonBind: "loopback" });
  assert.ok(r.warnings.some((w) => w.includes("local TLS terminator")));
});

// ---------- routesIndependent ----------

test("ingress: routesIndependent requires both routes", () => {
  assert.equal(routesIndependent(null, null), false);
  assert.equal(routesIndependent(null, {}), false);
  assert.equal(routesIndependent({}, null), false);
  assert.equal(routesIndependent({}, {}), false);
});

test("ingress: same route reference is not independent", () => {
  const route = { tunnelHostId: "t1" };
  assert.equal(routesIndependent(route, route), false);
});

test("ingress: missing identity evidence on either side => not independent", () => {
  assert.equal(routesIndependent({ tunnelHostId: "t1" }, {}), false);
  assert.equal(routesIndependent({}, { tunnelHostId: "t2" }), false);
});

test("ingress: shared tunnelHostId => not independent", () => {
  assert.equal(
    routesIndependent({ tunnelHostId: "shared-tunnel" }, { tunnelHostId: "shared-tunnel" }),
    false,
  );
});

test("ingress: shared computeHostId => not independent", () => {
  assert.equal(
    routesIndependent({ computeHostId: "host-1" }, { computeHostId: "host-1" }),
    false,
  );
});

test("ingress: shared providerId => not independent", () => {
  assert.equal(
    routesIndependent({ providerId: "prov-a" }, { providerId: "prov-a" }),
    false,
  );
});

test("ingress: different tunnelHostIds => independent", () => {
  assert.equal(
    routesIndependent({ tunnelHostId: "tunnel-a" }, { tunnelHostId: "tunnel-b" }),
    true,
  );
});

test("ingress: different computeHostIds => independent", () => {
  assert.equal(
    routesIndependent({ computeHostId: "host-a" }, { computeHostId: "host-b" }),
    true,
  );
});

test("ingress: partial overlap (one dimension shared, others differ) => not independent", () => {
  assert.equal(
    routesIndependent(
      { tunnelHostId: "t1", computeHostId: "h1" },
      { tunnelHostId: "t1", computeHostId: "h2" },
    ),
    false,
  );
});

test("ingress: only one route has identity dimension each, no overlap => independent", () => {
  // Different identity dimensions with no shared value => no conflict => independent.
  assert.equal(
    routesIndependent({ tunnelHostId: "t1" }, { computeHostId: "h2" }),
    true,
  );
});
