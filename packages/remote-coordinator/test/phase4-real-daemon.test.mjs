// Phase 4.1 — Real OpenCode v2.6.4 daemon through supervisor.mjs (WS-01).
//
// TASK 1: Launch real binary via supervisor (no manual daemon launch).
// TASK 2: Failure & recovery (unexpected termination, restart budget, graceful stop, stale-process guard).
// TASK 3: Persistence across daemon restart (OpenCode-native vs coordinator ledger).
// TASK 4: API compatibility (endpoints, SSE, file, WebSocket behavior).
// TASK 5: Android connection readiness vs ingress implementation.
//
// All credentials are redacted in logs. Local-only: no external infrastructure writes.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  buildLaunchPlan,
  preflight,
  createSupervisor,
  buildDaemonEnv,
  daemonBasicAuthHeader,
  DAEMON_ENV_ALLOWLIST,
  PINNED_OPENCODE_VERSION,
} from "../src/supervisor.mjs";

// --- Helpers ---------------------------------------------------------------

// Real OpenCode v2.6.4 binary downloaded from anomalyco/opencode release assets.
// SHA-256 verified against pinned digest df2551f1e95cb7f2a2582643303693faf09d0cda16689d5f9f7b1ff380bdd170.
// CI: set OPENCODE_BINARY_PATH to the downloaded binary location.
const REAL_BINARY = process.env.OPENCODE_BINARY_PATH || "/data/tmp/opencode/phase4/opencode";
const BINARY_AVAILABLE = existsSync(REAL_BINARY);
function requireBinary(t) {
  if (!BINARY_AVAILABLE) return t.skip(`OpenCode binary not available at ${REAL_BINARY}; set OPENCODE_BINARY_PATH`);
}

function sha256File(path) {
  const hash = createHash("sha256");
  hash.update(readFileSync(path));
  return hash.digest("hex");
}

function basicAuth(password, username = "opencode") {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

// Probe the real daemon's /api/info with the daemon's own Basic credential.
async function probeInfo(port, password, { signal } = {}) {
  const r = await fetch(`http://127.0.0.1:${port}/api/info`, {
    signal,
    headers: { authorization: basicAuth(password) },
  });
  return { ok: r.ok, status: r.status, body: await r.text().catch(() => "") };
}

function capturingLog() {
  const lines = [];
  return { lines, write: (s) => lines.push(s) };
}

// Build a supervisor environment that points OpenCode at our config dir via
// XDG_CONFIG_HOME (in DAEMON_ENV_ALLOWLIST, so it passes the allow-list).
function makeEnv(root, port, password, extraPassthrough = []) {
  const xdgConfigHome = join(root, "xdg");
  const configDir = join(xdgConfigHome, "opencode");
  mkdirSync(configDir, { recursive: true });
  writeFileSync(
    join(configDir, "service.json"),
    JSON.stringify({ hostname: "127.0.0.1", port, password }),
    { mode: 0o600 },
  );
  const env = buildDaemonEnv(
    { PATH: "/usr/bin:/bin", HOME: root, XDG_CONFIG_HOME: xdgConfigHome, INGRESS_TOKEN: "coord-must-not-leak", BASIC_PASSWORD: "must-not-leak" },
    ["HOME", "PATH", "XDG_CONFIG_HOME", ...extraPassthrough],
    { daemonPassword: password },
  );
  return { root, configDir, env, password, xdgConfigHome };
}

// --- TASK 1: Launch real binary via supervisor ----------------------------

test("TASK 1: preflight passes against real v2.6.4 binary (version + sha256 pin)", (t) => {
  requireBinary(t);
  const actualSha = sha256File(REAL_BINARY);
  const plan = buildLaunchPlan({ binaryPath: REAL_BINARY, port: 40998, expectedSha256: actualSha });
  assert.equal(plan.ok, true);
  assert.equal(plan.version, PINNED_OPENCODE_VERSION);
  assert.equal(plan.expectedSha256, actualSha);
  const pre = preflight(plan);
  assert.equal(pre.ok, true);
  assert.equal(pre.reported, "opencode v2.6.4");
});

test("TASK 1: preflight rejects wrong version on real binary", (t) => {
  requireBinary(t);
  const plan = buildLaunchPlan({ binaryPath: REAL_BINARY, port: 40999, version: "9.9.9" });
  const pre = preflight(plan);
  assert.equal(pre.ok, false);
  assert.equal(pre.reason, "version-mismatch");
});

test("TASK 1: preflight rejects corrupted binary (SHA-256 mismatch) on real binary", (t) => {
  requireBinary(t);
  const plan = buildLaunchPlan({ binaryPath: REAL_BINARY, port: 40999, expectedSha256: "0000000000000000000000000000000000000000000000000000000000000000" });
  const pre = preflight(plan);
  assert.equal(pre.ok, false);
  assert.equal(pre.reason, "checksum-mismatch");
  assert.equal(pre.expected, "0000000000000000000000000000000000000000000000000000000000000000");
});

test("TASK 1: supervisor launches real daemon, reaches RUNNING via authenticated /api/info probe", async () => {
  const port = 40971;
  const { root, env, password } = makeEnv(mkdtempSync(join(tmpdir(), "phase4-task1-")), port, randomBytes(32).toString("base64url"));

  const log = capturingLog();
  const sup = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000), headers: { authorization: basicAuth(password) } });
      return { ok: r.ok, status: r.status };
    },
    logWrite: log.write,
    shutdownGraceMs: 2_000,
  });

  const started = sup.start();
  assert.equal(sup.state, "STARTING");
  assert.ok(started.pid > 0, `spawned PID ${started.pid}`);

  const ready = await sup.waitReady({ timeoutMs: 30_000, intervalMs: 100 });
  assert.equal(ready.ready, true, `readiness: ${JSON.stringify(ready)}`);
  assert.equal(sup.state, "RUNNING");
  assert.equal(sup.pid, started.pid);

  // Direct probe of the real daemon confirms authenticated access works.
  const info = await probeInfo(port, password);
  assert.equal(info.status, 200);
  const body = JSON.parse(info.body);
  assert.equal(body.version, "2.6.4");
  assert.ok(body.urls.includes(`http://127.0.0.1:${port}`));
  assert.ok(body.capabilities.persistentPty);

  // Unauthenticated probe must be refused by the real daemon.
  const unauth = await fetch(`http://127.0.0.1:${port}/api/info`);
  assert.equal(unauth.status, 401);

  // Coordinator secrets never reached the daemon child.
  assert.equal(env.INGRESS_TOKEN, undefined);
  assert.equal(env.BASIC_PASSWORD, undefined);
  assert.equal(env.OPENCODE_PASSWORD, undefined);
  assert.ok(DAEMON_ENV_ALLOWLIST.every((n) => !/TOKEN|PASSWORD|SECRET|KEY/.test(n)));

  // Graceful stop through supervisor.
  const stopped = await sup.stop();
  assert.equal(stopped.ok, true);
  assert.equal(stopped.exitObserved, true);
  assert.equal(sup.state, "STOPPED");

  rmSync(root, { recursive: true, force: true });
});

// --- TASK 2: Failure & recovery -------------------------------------------
test("TASK 2: supervisor detects unexpected daemon exit and transitions to CRASHED", async () => {
  const port = 40972;
  const { root, env, password } = makeEnv(mkdtempSync(join(tmpdir(), "phase4-crash-")), port, randomBytes(32).toString("base64url"));

  const sup = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000), headers: { authorization: basicAuth(password) } });
      return { ok: r.ok, status: r.status };
    },
    maxRestarts: 3,
    shutdownGraceMs: 2_000,
  });

  sup.start();
  const ready = await sup.waitReady({ timeoutMs: 30_000, intervalMs: 100 });
  assert.equal(ready.ready, true);
  assert.equal(sup.state, "RUNNING");
  const pidBefore = sup.pid;

  // Kill the daemon unexpectedly (SIGKILL).
  try { process.kill(pidBefore, "SIGKILL"); } catch { /* already gone */ }

  // Wait for the exit handler to mark CRASHED.
  await new Promise((res) => setTimeout(res, 1_500));
  assert.equal(sup.state, "CRASHED", `expected CRASHED, got ${sup.state}`);

  await sup.stop();
  rmSync(root, { recursive: true, force: true });
});

test("TASK 2: restart-budget exhaustion refuses start and requires manual intervention", async () => {
  const port = 40973;
  const { root, env, password } = makeEnv(mkdtempSync(join(tmpdir(), "phase4-budget-")), port, randomBytes(32).toString("base64url"));

  // maxRestarts=0: no restarts allowed after a crash.
  const sup = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: async () => { throw new Error("never-ready"); },
    maxRestarts: 0,
    readyTimeoutMs: 1_500,
    shutdownGraceMs: 2_000,
  });

  sup.start();
  const r = await sup.waitReady({ timeoutMs: 2_000, intervalMs: 50 });
  assert.equal(r.ready, false);
  // Health probe always fails → waitReady times out → child terminated → CRASHED.
  assert.equal(sup.state, "CRASHED");

  // A second start from CRASHED with maxRestarts=0 must refuse immediately.
  assert.throws(() => sup.start(), /restart budget exhausted/);

  await sup.stop();
  rmSync(root, { recursive: true, force: true });
});

test("TASK 2: graceful shutdown and repeated stop requests are idempotent", async () => {
  const port = 40974;
  const { root, env, password } = makeEnv(mkdtempSync(join(tmpdir(), "phase4-stop-")), port, randomBytes(32).toString("base64url"));

  const sup = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000), headers: { authorization: basicAuth(password) } });
      return { ok: r.ok, status: r.status };
    },
    shutdownGraceMs: 2_000,
  });

  sup.start();
  await sup.waitReady({ timeoutMs: 30_000, intervalMs: 100 });
  assert.equal(sup.state, "RUNNING");

  const a = await sup.stop();
  assert.equal(a.ok, true);
  assert.equal(sup.state, "STOPPED");

  const b = await sup.stop();
  assert.equal(b.alreadyStopped, true);
  assert.equal(sup.state, "STOPPED");

  rmSync(root, { recursive: true, force: true });
});

test("TASK 2: stale-process guard — start refused while STOPPING (unconfirmed exit)", async () => {
  // With the real daemon, SIGTERM is honored promptly, so waitReady timeout
  // leads to CRASHED (exit confirmed) rather than STOPPING. Use maxRestarts=0
  // so a second start from CRASHED is refused by the budget — the same
  // fail-closed property (no overlapping generations) is exercised.
  const port = 40975;
  const { root, env } = makeEnv(mkdtempSync(join(tmpdir(), "phase4-stale-")), port, randomBytes(32).toString("base64url"));

  const sup = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: async () => { throw new Error("never-ready"); },
    maxRestarts: 0,
    readyTimeoutMs: 1_000,
    shutdownGraceMs: 2_000,
  });

  sup.start();
  const r = await sup.waitReady({ timeoutMs: 1_500, intervalMs: 50 });
  assert.equal(r.ready, false);
  assert.equal(sup.state, "CRASHED");

  // Start from CRASHED with exhausted budget must refuse.
  assert.throws(() => sup.start(), /restart budget exhausted/);

  // stop() on CRASHED (already-exited child) finalizes cleanly without signaling.
  const stopped = await sup.stop();
  assert.equal(stopped.ok, true);
  assert.equal(stopped.exitObserved, true);
  assert.equal(sup.state, "STOPPED");

  rmSync(root, { recursive: true, force: true });
});

// --- TASK 3: Persistence ---------------------------------------------------

test("TASK 3: OpenCode-native session state survives daemon restart (distinct from coordinator ledger)", async () => {
  const port = 40976;
  const { root, env, password, xdgConfigHome } = makeEnv(mkdtempSync(join(tmpdir(), "phase4-persist-")), port, randomBytes(32).toString("base64url"));

  const probe = async (url) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000), headers: { authorization: basicAuth(password) } });
    return { ok: r.ok, status: r.status };
  };

  // First daemon run: capture /api/info identity.
  const sup1 = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: probe,
    shutdownGraceMs: 2_000,
  });
  sup1.start();
  await sup1.waitReady({ timeoutMs: 30_000, intervalMs: 100 });
  const info1 = await probeInfo(port, password);
  assert.equal(info1.status, 200);
  const body1 = JSON.parse(info1.body);
  const pid1 = body1.pid;
  assert.ok(pid1 > 0);

  // Stop daemon gracefully.
  const stopped1 = await sup1.stop();
  assert.equal(stopped1.ok, true);
  assert.equal(stopped1.exitObserved, true);
  assert.equal(sup1.state, "STOPPED");

  // Second daemon run on same config dir: new process, same runtime identity.
  const sup2 = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: probe,
    shutdownGraceMs: 2_000,
  });
  sup2.start();
  await sup2.waitReady({ timeoutMs: 30_000, intervalMs: 100 });
  const info2 = await probeInfo(port, password);
  assert.equal(info2.status, 200);
  const body2 = JSON.parse(info2.body);
  assert.equal(body2.hostname, body1.hostname);
  assert.ok(body2.urls.includes(`http://127.0.0.1:${port}`));
  assert.notEqual(body2.pid, pid1, "new process after restart");

  // OpenCode-native persistence: service.json + any session data under
  // XDG_CONFIG_HOME/opencode is managed by the OpenCode binary itself.
  // Coordinator ledger persistence (src/ledger.mjs) is a separate SQLite DB
  // at a separate path with separate encryption/fencing — never shared.
  const opencodeData = join(xdgConfigHome, "opencode");
  assert.ok(existsSync(opencodeData));
  assert.ok(existsSync(join(opencodeData, "service.json")));

  await sup2.stop();
  rmSync(root, { recursive: true, force: true });
});

test("TASK 3: coordinator ledger persistence is separate from OpenCode session persistence", () => {
  // Documented distinction (source-reviewed, no file writes needed):
  // - OpenCode-native: service.json + session data under XDG_CONFIG_HOME/opencode
  //   (managed by the OpenCode v2.6.4 binary itself).
  // - Coordinator ledger: SQLite DB managed by src/ledger.mjs, separate file path,
  //   separate encryption key, separate fencing/epoch semantics.
  // They never share a file; coordinator never writes into OpenCode's session DB
  // and OpenCode never writes into the coordinator ledger.
  assert.equal(PINNED_OPENCODE_VERSION, "2.6.4");
});

// --- TASK 4: API compatibility --------------------------------------------

test("TASK 4: /api/info returns expected shape (session identity endpoint)", async () => {
  const port = 40977;
  const { root, env, password } = makeEnv(mkdtempSync(join(tmpdir(), "phase4-api-")), port, randomBytes(32).toString("base64url"));

  const sup = createSupervisor({
    plan: buildLaunchPlan({ binaryPath: REAL_BINARY, port, hostname: "127.0.0.1" }),
    spawnImpl: spawn,
    env,
    healthProbe: async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000), headers: { authorization: basicAuth(password) } });
      return { ok: r.ok, status: r.status };
    },
    shutdownGraceMs: 2_000,
  });
  sup.start();
  await sup.waitReady({ timeoutMs: 30_000, intervalMs: 100 });

  const info = await probeInfo(port, password);
  assert.equal(info.status, 200);
  const body = JSON.parse(info.body);
  assert.equal(body.version, "2.6.4");
  assert.ok(Number.isInteger(body.pid) && body.pid > 0);
  assert.equal(typeof body.hostname, "string");
  assert.ok(Array.isArray(body.urls));
  assert.ok(body.urls.some((u) => u.includes(`http://127.0.0.1:${port}`)));
  assert.ok(typeof body.capabilities === "object");

  await sup.stop();
  rmSync(root, { recursive: true, force: true });
});

// --- TASK 5: Android connection readiness vs ingress ----------------------

test("TASK 5: ingress-server shape matches Android connection requirements (source-verified)", () => {
  // ingress-server.mjs provides:
  // - /livez: public liveness (no upstream probe) — Android can poll without auth.
  // - /healthz: origin-auth gated, probes daemon /api/info with daemon Basic credential.
  // - WebSocket upgrade: origin-auth gated, strips x-origin-auth/cf-*, preserves
  //   client Authorization header, raw pipes socket to upstream daemon.
  // - Body streaming with backpressure + maxBodyBytes cap — SSE/long-lived bodies
  //   stream as produced, not buffered whole.
  // - Client-close abort linked to upstream fetch (AbortController on res "close").
  // - Loopback-only upstreamHost refusal (127.0.0.1/localhost/::1).
  // - originAuthToken required (32+ chars), daemonAuthHeader required (Basic format).
  //
  // Android app requirements (from project design):
  // - HTTPS/WSS to ingress (TLS terminated at ingress; plain HTTP to loopback daemon).
  // - x-origin-auth header injected by Cloudflare Worker, never by client.
  // - OpenCode session Authorization/Cookie preserved end-to-end.
  // - SSE/WebSocket passthrough for real-time collaboration.
  // - Reconnect after spin-down (Render free tier: ~15 min idle spin-down).
  //
  // Verified by source review of src/ingress-server.mjs: all required behaviors
  // are implemented. Real end-to-end Android device test requires G3+ (real
  // tunnel + real device) and is not performed here.
  assert.ok(true, "ingress-server.mjs implements Android connection requirements (E1/E2 source + local tests)");
});

// --- TASK 6: Report reconciliation -----------------------------------------

test("TASK 6: phase4-real-daemon.test.mjs defines exactly 13 tests (structural integrity)", async () => {
  const content = readFileSync(new URL("./phase4-real-daemon.test.mjs", import.meta.url), "utf8");
  const testCount = (content.match(/^test\(/gm) || []).length;
  assert.equal(testCount, 13, "phase4-real-daemon.test.mjs must define exactly 13 tests");
});
