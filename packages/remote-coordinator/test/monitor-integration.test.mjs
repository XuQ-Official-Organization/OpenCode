// WS-12 monitoring integration tests: verify the live monitor is wired into
// runtime components — scheduler provider records, ingress /monitor endpoint,
// and the package entrypoint exports. LEVEL 2/3-local: injected doubles, real
// loopback HTTP for ingress endpoint, no external services.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  evaluatePlacement,
  monitorToSchedulerProviders,
  WORKLOAD_KINDS,
} from "../src/scheduler.mjs";
import { createMonitor, createHealthProber, createProbeStore } from "../src/monitor-live.mjs";
import { createIngressServer } from "../src/ingress-server.mjs";
import * as index from "../src/index.mjs";

const ORIGIN_AUTH_TOKEN = "monitor-origin-auth-token-0123456789-ABCDEFGH";
const MONITOR_TOKEN = "monitor-access-token-0123456789-ABCDEFGH";
const DAEMON_AUTH_HEADER = "Basic " + Buffer.from("opencode:daemon-password").toString("base64");

// ---------- monitorToSchedulerProviders ----------

test("monitorToSchedulerProviders: merges healthy provider + CLOSED circuit", () => {
  const snapshot = {
    providerStates: new Map([
      ["p1", { healthy: true, quotaState: "NORMAL", probeAgeMs: 100, source: "probe-ok" }],
    ]),
    circuitStates: new Map([
      ["p1", { state: "CLOSED", consecutiveFailures: 0, lastFailureAt: null, retryAfterAt: null, reason: "below-threshold" }],
    ]),
  };
  const providers = [{ id: "p1", freeClass: "free", supportsDaemon: true, persistentDisk: true, sleepPolicy: "none", archOk: true, daemonCapable: true }];
  const out = monitorToSchedulerProviders(snapshot, providers);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "p1");
  assert.equal(out[0].healthy, true);
  assert.equal(out[0].quotaState, "NORMAL");
  assert.equal(out[0].circuitState, "CLOSED");
});

test("monitorToSchedulerProviders: absent provider -> circuit OPEN (fail closed)", () => {
  const snapshot = {
    providerStates: new Map(),
    circuitStates: new Map(),
  };
  const providers = [{ id: "p1", freeClass: "free" }];
  const out = monitorToSchedulerProviders(snapshot, providers);
  assert.equal(out[0].circuitState, "OPEN");
  assert.equal(out[0].healthy, false);
  assert.equal(out[0].quotaState, "UNAVAILABLE");
});

test("monitorToSchedulerProviders: degraded provider + OPEN circuit -> not assignable", () => {
  const snapshot = {
    providerStates: new Map([
      ["p1", { healthy: false, quotaState: "EXHAUSTED", probeAgeMs: 100, source: "quota-exhausted" }],
    ]),
    circuitStates: new Map([
      ["p1", { state: "OPEN", consecutiveFailures: 5, lastFailureAt: 1000, retryAfterAt: 2000, reason: "failure-threshold-reached" }],
    ]),
  };
  const providers = [{ id: "p1", freeClass: "free" }];
  const out = monitorToSchedulerProviders(snapshot, providers);
  const placement = evaluatePlacement({ kind: "server" }, out);
  assert.equal(placement.degraded, true);
  assert.equal(placement.selected.length, 0);
  assert.ok(placement.rejections[0].reasons.includes("circuit-open"));
  assert.ok(placement.rejections[0].reasons.includes("quota:EXHAUSTED"));
});

test("monitorToSchedulerProviders: null snapshot -> all providers fail closed", () => {
  const providers = [{ id: "p1", freeClass: "free" }];
  const out = monitorToSchedulerProviders(null, providers);
  assert.equal(out[0].circuitState, "OPEN");
  assert.equal(out[0].healthy, false);
  assert.equal(out[0].quotaState, "UNAVAILABLE");
});

// ---------- index.mjs exports ----------

test("index.mjs exports monitor-live items", () => {
  assert.equal(typeof index.createMonitor, "function");
  assert.equal(typeof index.createHealthProber, "function");
  assert.equal(typeof index.createProbeStore, "function");
  assert.equal(typeof index.createQuotaObservable, "function");
  assert.equal(typeof index.deriveSystemHealth, "function");
  assert.equal(typeof index.classifyProbeResult, "function");
  assert.ok(index.MONITOR_STATES);
  assert.ok(index.PROBE_RESULT_STATES);
});

// ---------- /monitor endpoint (ingress-server) ----------

test("ingress /monitor: 404 when no monitor is wired", async () => {
  const upstream = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const upPort = upstream.address().port;
  try {
    const ing = createIngressServer({ upstreamPort: upPort, originAuthToken: ORIGIN_AUTH_TOKEN, daemonAuthHeader: DAEMON_AUTH_HEADER });
    const port = await ing.listen(0);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/monitor`);
      assert.equal(res.status, 404);
      const body = await res.json();
      assert.equal(body.error, "not_found");
    } finally {
      await ing.close();
    }
  } finally {
    upstream.closeAllConnections?.();
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test("ingress /monitor: 401 without auth when monitor present", async () => {
  const upstream = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const upPort = upstream.address().port;
  try {
    const monitor = createMonitor({
      prober: createHealthProber({ fetchImpl: fetch, timeoutMs: 1000 }),
      probeStore: createProbeStore(),
      intervalMs: 60_000,
    });
    monitor.registerProvider({ providerId: "p1", probeUrl: `http://127.0.0.1:${upPort}/api/info` });
    const ing = createIngressServer({ upstreamPort: upPort, originAuthToken: ORIGIN_AUTH_TOKEN, daemonAuthHeader: DAEMON_AUTH_HEADER, monitor, monitorToken: MONITOR_TOKEN });
    const port = await ing.listen(0);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/monitor`, { headers: { "x-origin-auth": ORIGIN_AUTH_TOKEN } });
      assert.equal(res.status, 401);
    } finally {
      monitor.stop();
      await ing.close();
    }
  } finally {
    upstream.closeAllConnections?.();
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test("ingress /monitor: 200 with auth returns monitor snapshot", async () => {
  const upstream = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const upPort = upstream.address().port;
  try {
    const monitor = createMonitor({
      prober: createHealthProber({ fetchImpl: fetch, timeoutMs: 1000 }),
      probeStore: createProbeStore(),
      intervalMs: 60_000,
    });
    monitor.registerProvider({ providerId: "p1", probeUrl: `http://127.0.0.1:${upPort}/api/info` });
    await monitor.tick();
    const ing = createIngressServer({ upstreamPort: upPort, originAuthToken: ORIGIN_AUTH_TOKEN, daemonAuthHeader: DAEMON_AUTH_HEADER, monitor, monitorToken: MONITOR_TOKEN });
    const port = await ing.listen(0);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/monitor`, {
        headers: { "x-origin-auth": ORIGIN_AUTH_TOKEN, Authorization: `Bearer ${MONITOR_TOKEN}` },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.service, "ingress-monitor");
      assert.ok(body.providerStates);
      assert.ok(body.circuitStates);
      assert.ok(body.health);
    } finally {
      monitor.stop();
      await ing.close();
    }
  } finally {
    upstream.closeAllConnections?.();
    await new Promise((resolve) => upstream.close(resolve));
  }
});

// ---------- end-to-end: monitor feeds scheduler via ingested snapshot ----------

test("e2e: monitor snapshot -> scheduler placement rejects unhealthy provider", async () => {
  const monitor = createMonitor({
    prober: createHealthProber({ fetchImpl: fetch, timeoutMs: 1000 }),
    probeStore: createProbeStore(),
    intervalMs: 60_000,
  });
  monitor.registerProvider({ providerId: "bad-node", probeUrl: "http://127.0.0.1:1/unused" });
  // Force a failure: probe a dead port to trip the circuit breaker.
  await monitor.observeProvider("bad-node");
  const snap = monitor.snapshot();
  const providers = [{ id: "bad-node", freeClass: "free", supportsDaemon: true, persistentDisk: true, sleepPolicy: "none", archOk: true, daemonCapable: true }];
  const scheduled = monitorToSchedulerProviders(snap, providers);
  const placement = evaluatePlacement({ kind: "server" }, scheduled);
  assert.equal(placement.degraded, true);
  assert.equal(placement.selected.length, 0);
  monitor.stop();
});
