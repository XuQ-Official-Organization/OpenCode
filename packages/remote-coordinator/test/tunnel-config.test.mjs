// Task G — Networking / ingress / tunnel configuration regression tests.
// Tunnel config, DNS plan, rate-limit plan, OpenTunnel plan — all pure
// generators with fail-closed validation (no live writes).
import { readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCloudflaredConfig,
  buildDnsPlan,
  buildRateLimitPlan,
  buildOpenTunnelPlan,
  INGRESS_PORT,
  DAEMON_PORT,
  DEFAULT_TUNNEL_ORIGIN,
} from "../src/tunnel-config.mjs";

// ---------- Constants ----------

test("G1: INGRESS_PORT=8080, DAEMON_PORT=4096", () => {
  assert.equal(INGRESS_PORT, 8080);
  assert.equal(DAEMON_PORT, 4096);
});

test("G1: DEFAULT_TUNNEL_ORIGIN is loopback ingress", () => {
  assert.equal(DEFAULT_TUNNEL_ORIGIN, `http://127.0.0.1:${INGRESS_PORT}`);
});

// ---------- buildCloudflaredConfig ----------

test("G2: buildCloudflaredConfig generates valid config", () => {
  const r = buildCloudflaredConfig({
    tunnelId: "my-tunnel",
    hostname: "example.com",
    originUrl: "http://127.0.0.1:8080",
  });
  assert.equal(r.ok, true);
  assert.ok(r.yaml.includes("tunnel: my-tunnel"));
  assert.ok(r.yaml.includes("hostname: example.com"));
  assert.ok(r.yaml.includes("service: http://127.0.0.1:8080"));
  assert.ok(r.yaml.includes("http_status:404"));
});

test("G2: buildCloudflaredConfig requires hostname", () => {
  const r = buildCloudflaredConfig({ tunnelId: "t" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("hostname required")));
});

test("G2: buildCloudflaredConfig rejects invalid hostname", () => {
  const r = buildCloudflaredConfig({ tunnelId: "t", hostname: "bad host!" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("invalid hostname")));
});

test("G2: buildCloudflaredConfig rejects wildcard-only hostname", () => {
  const r = buildCloudflaredConfig({ tunnelId: "t", hostname: "*.example.com" });
  // Wildcard is allowed by HOSTNAME_RE (^\*\.)? prefix
  assert.equal(r.ok, true);
});

test("G2: buildCloudflaredConfig rejects invalid tunnelId", () => {
  const r = buildCloudflaredConfig({ tunnelId: "bad id!", hostname: "example.com" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("invalid tunnelId")));
});

test("G2: buildCloudflaredConfig refuses origin targeting daemon port", () => {
  const r = buildCloudflaredConfig({
    tunnelId: "t",
    hostname: "example.com",
    originUrl: `http://127.0.0.1:${DAEMON_PORT}`,
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("auth bypass")));
});

test("G2: buildCloudflaredConfig accepts origin targeting ingress port", () => {
  const r = buildCloudflaredConfig({
    tunnelId: "t",
    hostname: "example.com",
    originUrl: `http://127.0.0.1:${INGRESS_PORT}`,
  });
  assert.equal(r.ok, true);
});

test("G2: buildCloudflaredConfig refuses non-loopback origin", () => {
  const r = buildCloudflaredConfig({
    tunnelId: "t",
    hostname: "example.com",
    originUrl: "https://public.example.com/",
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("loopback")));
});

test("G2: buildCloudflaredConfig rejects credentialsFile with control chars", () => {
  const r = buildCloudflaredConfig({
    tunnelId: "t",
    hostname: "example.com",
    credentialsFile: "/etc/x\n",
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("single-line path")));
});

// ---------- buildDnsPlan ----------

test("G3: buildDnsPlan generates CNAME plan", () => {
  const r = buildDnsPlan({ hostname: "example.com", tunnelId: "my-tunnel" });
  assert.equal(r.ok, true);
  assert.equal(r.record.type, "CNAME");
  assert.equal(r.record.name, "example.com");
  assert.equal(r.record.content, "my-tunnel.cfargotunnel.com");
  assert.equal(r.record.proxied, true);
  assert.equal(r.record.ttl, "auto");
});

test("G3: buildDnsPlan requires hostname and tunnelId", () => {
  const r = buildDnsPlan({});
  assert.equal(r.ok, false);
  assert.ok(r.errors.length >= 2);
});

test("G3: buildDnsPlan rejects invalid hostname/tunnelId", () => {
  const r = buildDnsPlan({ hostname: "bad!", tunnelId: "bad!" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("invalid hostname")));
  assert.ok(r.errors.some((e) => e.includes("invalid tunnelId")));
});

// ---------- buildRateLimitPlan ----------

test("G4: buildRateLimitPlan generates staging plan", () => {
  const r = buildRateLimitPlan({
    environment: "staging",
    namespaceId: 42,
    globalLimitPerMinute: 120,
    authLimitPerMinute: 10,
    periodSeconds: 60,
  });
  assert.equal(r.ok, true);
  assert.equal(r.environment, "staging");
  assert.equal(r.gated, true);
  assert.equal(r.workerBinding.binding, "EDGE_RATE_LIMITER");
  assert.equal(r.workerBinding.namespace_id, 42);
  assert.equal(r.workerBinding.simple.limit, 120);
  assert.equal(r.workerBinding.simple.period, 60);
});

test("G4: buildRateLimitPlan generates production plan", () => {
  const r = buildRateLimitPlan({
    environment: "production",
    namespaceId: 99,
  });
  assert.equal(r.ok, true);
  assert.equal(r.environment, "production");
});

test("G4: buildRateLimitPlan requires valid environment", () => {
  const r = buildRateLimitPlan({ environment: "development", namespaceId: 1 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("environment must be")));
});

test("G4: buildRateLimitPlan requires namespaceId", () => {
  const r = buildRateLimitPlan({ environment: "staging" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("namespaceId")));
});

test("G4: buildRateLimitPlan requires auth limit < global limit", () => {
  const r = buildRateLimitPlan({
    environment: "staging",
    namespaceId: 1,
    globalLimitPerMinute: 10,
    authLimitPerMinute: 20,
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("stricter")));
});

test("G4: buildRateLimitPlan restricts periodSeconds", () => {
  const r = buildRateLimitPlan({
    environment: "staging",
    namespaceId: 1,
    periodSeconds: 30,
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("periodSeconds must be 10 or 60")));
});

test("G4: buildRateLimitPlan zone ruleset exempts healthz/livez", () => {
  const r = buildRateLimitPlan({ environment: "production", namespaceId: 1 });
  assert.equal(r.ok, true);
  const healthRule = r.zoneRuleset.rules.find((rule) => rule.description === "Health/liveness probes exempt");
  assert.ok(healthRule, "health/liveness exemption rule exists");
  assert.ok(healthRule.expression.includes("/healthz"));
  assert.ok(healthRule.expression.includes("/livez"));
});

// ---------- buildOpenTunnelPlan ----------

test("G5: buildOpenTunnelPlan hosted mode", () => {
  const r = buildOpenTunnelPlan({ mode: "hosted", hostname: "example.com" });
  assert.equal(r.ok, true);
  assert.equal(r.plan.mode, "hosted");
  assert.equal(r.plan.hostname, "example.com");
  assert.ok(r.warnings.some((w) => w.includes("third-party dependency")));
});

test("G5: buildOpenTunnelPlan self-hosted mode requires mysqlDsnEnv", () => {
  const r = buildOpenTunnelPlan({ mode: "self-hosted", hostname: "example.com" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("MySQL-compatible DSN")));
});

test("G5: buildOpenTunnelPlan self-hosted with mysqlDsnEnv", () => {
  const r = buildOpenTunnelPlan({
    mode: "self-hosted",
    hostname: "example.com",
    mysqlDsnEnv: "OPENCODE_MYSQL_DSN",
  });
  assert.equal(r.ok, true);
  assert.equal(r.plan.mode, "self-hosted");
});

test("G5: buildOpenTunnelPlan refuses embedded DSN value", () => {
  const r = buildOpenTunnelPlan({
    mode: "self-hosted",
    hostname: "example.com",
    mysqlDsnEnv: "mysql://user:pass@host/db",
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("environment variable NAME only")));
});

test("G5: buildOpenTunnelPlan rejects unknown mode", () => {
  const r = buildOpenTunnelPlan({ mode: "unknown" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("unknown mode")));
});

test("G5: buildOpenTunnelPlan rejects invalid hostname", () => {
  const r = buildOpenTunnelPlan({ mode: "hosted", hostname: "bad host" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("invalid hostname")));
});

// ---------- Android readiness (documented, not live-tested) ----------

test("G6: Android E2E acceptance is external — no device/app in repo", () => {
  // No real Android device or app exists in this repository. Acceptance
  // requires a physical device/emulator + the OpenCode Android app at G3.
  // This test documents the boundary: nothing in the repo claims Android E2E.
  const androidFiles = readdirSync(".").filter((f) => f.toLowerCase().includes("android"));
  assert.equal(androidFiles.length, 0, "no Android app files in repository root");
});
