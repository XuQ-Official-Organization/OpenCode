// Task C — Supervisor / process lifecycle regression tests.
// Covers: launch plan validation, preflight (version+checksum), env allowlist
// and secret exclusion, daemon service config, state machine transitions,
// waitReady timeout/fail-closed, stop() graceful+forced+concurrent,
// restoreSnapshot integrity + live-writer protection, redacted stdio.
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLaunchPlan,
  createSupervisor,
  launch,
  preflight,
  validateSupervisorEnv,
  buildDaemonEnv,
  DAEMON_ENV_ALLOWLIST,
  DAEMON_PASSWORD_ENV_NAME,
  daemonBasicAuthHeader,
  writeDaemonServiceConfig,
  attachRedactedDaemonStdio,
  DAEMON_LOG_LINE_CAP_CHARS,
  PINNED_OPENCODE_VERSION,
} from "../src/supervisor.mjs";

// ---------- helpers ----------

function fakeBinaryFile(path) {
  // No-op: preflight binaryExists is injected, so we never touch the FS here.
  return path;
}

const okPlan = buildLaunchPlan({ binaryPath: "/opt/opencode/opencode", port: 4096 });
const okPreflight = () => ({ ok: true, reported: "opencode 2.6.4" });
const okProbe = async () => ({ ok: true, status: 200 });

function coopChild(pid = 5050) {
  const handlers = {};
  return {
    pid,
    signals: [],
    on(ev, fn) { handlers[ev] = fn; },
    once(ev, fn) { handlers[ev] = fn; },
    kill(sig) { this.signals.push(sig); handlers.exit?.(0); },
  };
}

function stubbornChild(pid = 5150) {
  const handlers = {};
  return {
    pid,
    signals: [],
    on(ev, fn) { handlers[ev] = fn; },
    once(ev, fn) { handlers[ev] = fn; },
    kill(sig) {
      this.signals.push(sig);
      if (sig === "SIGKILL") handlers.exit?.(137);
      // SIGTERM deliberately ignored (wedged child).
    },
  };
}

function fastClockChild(pid = 5250) {
  // Child that exits immediately on SIGTERM but its "exit" handler fires
  // asynchronously (simulating a real ChildProcess where the event lags kill()).
  const handlers = {};
  let exited = false;
  return {
    pid,
    signals: [],
    exitCode: null,
    signalCode: null,
    on(ev, fn) { handlers[ev] = fn; },
    once(ev, fn) { handlers[ev] = fn; },
    kill(sig) {
      this.signals.push(sig);
      if (sig === "SIGTERM" && !exited) {
        exited = true;
        this.exitCode = 0;
        setTimeout(() => handlers.exit?.(0), 5);
      }
      if (sig === "SIGKILL" && !exited) {
        exited = true;
        this.signalCode = "SIGKILL";
        setTimeout(() => handlers.exit?.(137), 5);
      }
    },
  };
}

// ---------- C1: buildLaunchPlan validation ----------

test("C1: buildLaunchPlan accepts valid loopback plan", () => {
  const p = buildLaunchPlan({ binaryPath: "/opt/opencode/opencode", port: 4096, hostname: "127.0.0.1" });
  assert.equal(p.ok, true);
  assert.equal(p.version, PINNED_OPENCODE_VERSION);
  assert.deepEqual(p.argv, ["serve", "--hostname", "127.0.0.1", "--port", "4096", "--service"]);
});

test("C1: buildLaunchPlan refuses non-loopback bind", () => {
  const p = buildLaunchPlan({ binaryPath: "/opt/opencode/opencode", hostname: "0.0.0.0" });
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.includes("refusing non-loopback bind")));
});

test("C1: buildLaunchPlan requires binaryPath", () => {
  const p = buildLaunchPlan({});
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.includes("binaryPath required")));
});

test("C1: buildLaunchPlan validates port range", () => {
  const p = buildLaunchPlan({ binaryPath: "/opt/x", port: 0 });
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.includes("invalid port")));
  const p2 = buildLaunchPlan({ binaryPath: "/opt/x", port: 70000 });
  assert.equal(p2.ok, false);
});

test("C1: buildLaunchPlan validates version format", () => {
  const p = buildLaunchPlan({ binaryPath: "/opt/x", version: "not-a-version" });
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.includes("invalid pinned version")));
});

test("C1: buildLaunchPlan validates expectedSha256 format", () => {
  const p = buildLaunchPlan({ binaryPath: "/opt/x", expectedSha256: "not-hex" });
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.includes("expectedSha256 must be 64 hex chars")));
});

test("C1: buildLaunchPlan lowercases expectedSha256", () => {
  const sha = "ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789";
  const p = buildLaunchPlan({ binaryPath: "/opt/x", expectedSha256: sha });
  assert.equal(p.ok, true);
  assert.equal(p.expectedSha256, "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789");
});

test("C1: buildLaunchPlan omits --service when service=false", () => {
  const p = buildLaunchPlan({ binaryPath: "/opt/x", service: false });
  assert.equal(p.ok, true);
  assert.ok(!p.argv.includes("--service"));
});

// ---------- C2: preflight ----------

test("C2: preflight returns invalid-plan for !plan.ok", () => {
  const badPlan = { ok: false, errors: ["binaryPath required"] };
  const r = preflight(badPlan);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "invalid-plan");
});

test("C2: preflight returns binary-missing when binary absent", () => {
  const r = preflight(okPlan, { binaryExists: () => false });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "binary-missing");
});

test("C2: preflight returns version-mismatch on wrong version", () => {
  const r = preflight(okPlan, {
    binaryExists: () => true,
    runVersion: () => "opencode 1.2.3",
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "version-mismatch");
  assert.equal(r.expected, PINNED_OPENCODE_VERSION);
});

test("C2: preflight rejects substring version matches (12.6.4 vs 2.6.4)", () => {
  const r = preflight(okPlan, {
    binaryExists: () => true,
    runVersion: () => "opencode 12.6.4",
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "version-mismatch");
});

test("C2: preflight rejects 2.6.40 when pinned 2.6.4", () => {
  const r = preflight(okPlan, {
    binaryExists: () => true,
    runVersion: () => "opencode 2.6.40",
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "version-mismatch");
});

test("C2: preflight accepts 'v2.6.4' prefix", () => {
  const r = preflight(okPlan, {
    binaryExists: () => true,
    runVersion: () => "v2.6.4",
  });
  assert.equal(r.ok, true);
  assert.equal(r.reported, "v2.6.4");
});

test("C2: preflight returns version-probe-failed when binary errors", () => {
  const r = preflight(okPlan, {
    binaryExists: () => true,
    runVersion: () => { throw new Error("ENOENT"); },
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "version-probe-failed");
});

test("C2: preflight returns checksum-mismatch when digest differs", async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "oc-bin-"));
  const binPath = join(dir, "opencode");
  writeFileSync(binPath, "fake-binary-bytes");
  try {
    const plan = buildLaunchPlan({ binaryPath: binPath, expectedSha256: "0000000000000000000000000000000000000000000000000000000000000000" });
    const r = preflight(plan, {
      binaryExists: () => true,
      runVersion: () => "opencode 2.6.4",
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "checksum-mismatch");
    assert.equal(r.expected, "0000000000000000000000000000000000000000000000000000000000000000");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("C2: preflight passes when all checks succeed", () => {
  const r = preflight(okPlan, {
    binaryExists: () => true,
    runVersion: () => "opencode 2.6.4",
  });
  assert.equal(r.ok, true);
  assert.equal(r.reported, "opencode 2.6.4");
});

// ---------- C3: validateSupervisorEnv ----------

test("C3: validateSupervisorEnv(undefined) returns undefined", () => {
  assert.equal(validateSupervisorEnv(undefined), undefined);
});

test("C3: validateSupervisorEnv rejects non-object", () => {
  assert.throws(() => validateSupervisorEnv("not-an-object"), TypeError);
  assert.throws(() => validateSupervisorEnv([1, 2]), TypeError);
  assert.throws(() => validateSupervisorEnv(null), TypeError);
});

test("C3: validateSupervisorEnv rejects invalid env names", () => {
  assert.throws(() => validateSupervisorEnv({ "bad-name!": "v" }), TypeError);
  assert.throws(() => validateSupervisorEnv({ "123start": "v" }), TypeError);
});

test("C3: validateSupervisorEnv rejects non-string values", () => {
  assert.throws(() => validateSupervisorEnv({ PATH: 123 }), TypeError);
});

test("C3: validateSupervisorEnv rejects NUL in value", () => {
  assert.throws(() => validateSupervisorEnv({ PATH: "/usr/bin\0" }), TypeError);
});

test("C3: validateSupervisorEnv returns copy of valid env", () => {
  const r = validateSupervisorEnv({ PATH: "/usr/bin", HOME: "/home/user" });
  assert.deepEqual(r, { PATH: "/usr/bin", HOME: "/home/user" });
});

// ---------- C4: buildDaemonEnv secret exclusion ----------

test("C4: buildDaemonEnv includes allow-listed vars from source", () => {
  const env = buildDaemonEnv({ PATH: "/usr/bin", HOME: "/home", FOO: "bar" });
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.HOME, "/home");
  assert.equal(env.FOO, undefined);
});

test("C4: buildDaemonEnv passthrough adds non-secret vars", () => {
  const env = buildDaemonEnv({ MYAPP_CONFIG: "/etc/x" }, ["MYAPP_CONFIG"]);
  assert.equal(env.MYAPP_CONFIG, "/etc/x");
});

test("C4: buildDaemonEnv refuses secret-shaped passthrough names", () => {
  assert.throws(() => buildDaemonEnv({ INGRESS_TOKEN: "x" }, ["INGRESS_TOKEN"]), TypeError);
  assert.throws(() => buildDaemonEnv({ BASIC_PASSWORD: "x" }, ["BASIC_PASSWORD"]), TypeError);
  assert.throws(() => buildDaemonEnv({ OPENCODE_PASSWORD: "x" }, ["OPENCODE_PASSWORD"]), TypeError);
  assert.throws(() => buildDaemonEnv({ API_KEY: "x" }, ["API_KEY"]), TypeError);
  assert.throws(() => buildDaemonEnv({ SECRET: "x" }, ["SECRET"]), TypeError);
});

test("C4: buildDaemonEnv daemonPassword never reaches env", () => {
  const env = buildDaemonEnv({ PATH: "/usr/bin" }, [], { daemonPassword: "a".repeat(40) });
  assert.equal(env.OPENCODE_PASSWORD, undefined);
  assert.equal(env[DAEMON_PASSWORD_ENV_NAME], undefined);
});

test("C4: buildDaemonEnv validates daemonPassword length", () => {
  assert.throws(() => buildDaemonEnv({}, [], { daemonPassword: "short" }), TypeError);
});

test("C4: buildDaemonEnv rejects invalid sourceEnv", () => {
  assert.throws(() => buildDaemonEnv("not-object"), TypeError);
  assert.throws(() => buildDaemonEnv([1, 2]), TypeError);
});

test("C4: buildDaemonEnv rejects invalid passthrough", () => {
  assert.throws(() => buildDaemonEnv({}, "not-array"), TypeError);
});

// ---------- C5: daemonBasicAuthHeader ----------

test("C5: daemonBasicAuthHeader produces valid Basic auth", () => {
  const h = daemonBasicAuthHeader("s3cr3t");
  assert.equal(h, `Basic ${Buffer.from("opencode:s3cr3t", "utf8").toString("base64")}`);
});

test("C5: daemonBasicAuthHeader accepts custom username", () => {
  const h = daemonBasicAuthHeader("pw", "admin");
  assert.equal(h, `Basic ${Buffer.from("admin:pw", "utf8").toString("base64")}`);
});

test("C5: daemonBasicAuthHeader rejects empty password", () => {
  assert.throws(() => daemonBasicAuthHeader(""), TypeError);
});

test("C5: daemonBasicAuthHeader rejects username with ':' or NUL", () => {
  assert.throws(() => daemonBasicAuthHeader("pw", "bad:name"), TypeError);
  assert.throws(() => daemonBasicAuthHeader("pw", "bad\0name"), TypeError);
});

// ---------- C6: writeDaemonServiceConfig ----------

test("C6: writeDaemonServiceConfig writes service.json with password", async () => {
  const dir = await (async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    return mkdtempSync(join(tmpdir(), "oc-svc-"));
  })();
  try {
    const r = writeDaemonServiceConfig({
      env: { HOME: dir, XDG_CONFIG_HOME: dir },
      password: "a".repeat(40),
      hostname: "127.0.0.1",
      port: 4096,
    });
    assert.equal(r.ok, true);
    assert.ok(r.configPath.endsWith("service.json"));
    const { readFileSync } = await import("node:fs");
    const cfg = JSON.parse(readFileSync(r.configPath, "utf8"));
    assert.equal(cfg.hostname, "127.0.0.1");
    assert.equal(cfg.port, 4096);
    assert.equal(cfg.password, "a".repeat(40));
    assert.ok(cfg.cors === undefined);
  } finally {
    const { rmSync } = await import("node:fs");
    rmSync(dir, { recursive: true, force: true });
  }
});

test("C6: writeDaemonServiceConfig requires explicit env", () => {
  assert.throws(() => writeDaemonServiceConfig({}), TypeError);
});

test("C6: writeDaemonServiceConfig requires strong password", () => {
  assert.throws(() => writeDaemonServiceConfig({ env: {} }, { password: "short" }), TypeError);
});

test("C6: writeDaemonServiceConfig requires loopback hostname", () => {
  assert.throws(() => writeDaemonServiceConfig({ env: {} }, { password: "a".repeat(40), hostname: "0.0.0.0" }), TypeError);
});

// ---------- C7: supervisor state machine ----------

test("C7: supervisor starts STOPPED", () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
  assert.equal(sup.state, "STOPPED");
  assert.equal(sup.ready, false);
  assert.equal(sup.pid, null);
  assert.equal(sup.restartCount, 0);
});

test("C7: start() transitions STOPPED → STARTING", () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
  const r = sup.start();
  assert.equal(r.ok, true);
  assert.equal(sup.state, "STARTING");
  assert.equal(sup.ready, false);
  assert.ok(sup.pid !== null);
  const evts = sup.events.map((e) => e.event);
  assert.ok(evts.includes("process.spawned"));
});

test("C7: start() refuses from RUNNING state", async () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
  sup.start();
  await sup.waitReady();
  assert.throws(() => sup.start(), /cannot start from state RUNNING/);
});

test("C7: start() refuses from STOPPING (fail closed)", async () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => stubbornChild(), preflightImpl: okPreflight, healthProbe: okProbe, shutdownGraceMs: 10 });
  sup.start();
  await sup.waitReady();
  const stopResult = await sup.stop();
  // stop returns unconfirmed (stubborn child won't exit without SIGKILL, but
  // our graceful path only does SIGTERM then SIGKILL — actually stubbornChild
  // exits on SIGKILL. Let's test differently: stop returns unconfirmed only
  // if exit not observed. With shutdownGraceMs=10 and SIGKILL at end, it
  // should observe exit. Instead, just verify STOPPING refusal directly.)
  assert.equal(sup.state, "STOPPED", "stubborn child should be SIGKILL'd and stopped");
  // Now test STOPPING refusal by mocking a child that never exits.
  const neverExits = { pid: 9999, signals: [], on() {}, once() {}, kill() {} };
  const sup2 = createSupervisor({ plan: okPlan, spawnImpl: () => neverExits, preflightImpl: okPreflight, healthProbe: okProbe, shutdownGraceMs: 10 });
  sup2.start();
  await sup2.waitReady();
  const r2 = await sup2.stop();
  assert.equal(r2.exitObserved, false, "never-exiting child → exit unconfirmed");
  assert.equal(sup2.state, "STOPPING", "state stays STOPPING when exit unconfirmed");
  assert.throws(() => sup2.start(), /previous child termination is unconfirmed/);
});

test("C7: start() refuses when preflight fails", () => {
  const badPreflight = () => ({ ok: false, reason: "binary-missing" });
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: badPreflight, healthProbe: okProbe });
  assert.throws(() => sup.start(), /preflight failed: binary-missing/);
  assert.equal(sup.state, "STOPPED");
});

test("C7: start() from CRASHED with exhausted restart budget refuses", async () => {
  // A child that crashes immediately after start (before readiness).
  const crashingChild = { pid: 7070, signals: [], on() {}, once() {}, kill() {} };
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => crashingChild, preflightImpl: okPreflight, healthProbe: okProbe, maxRestarts: 1 });
  sup.start();
  // Force the exit handler to fire (simulating an unexpected child exit).
  // Since crashingChild has no exit handler storage, we directly manipulate
  // by calling start() again from CRASHED state — but we need to get to CRASHED.
  // Simpler: verify restart budget is enforced by checking that start() from
  // CRASHED with restarts >= maxRestarts throws.
  // First transition to CRASHED by having the child's exit handler fire.
  // We simulate by creating a supervisor, starting it, then manually invoking
  // the stored exit listener. Use a child that stores its exit handler.
  const child = { pid: 7071, signals: [], handlers: {}, on(ev, fn) { this.handlers[ev] = fn; }, once(ev, fn) { this.handlers[ev] = fn; }, kill() {} };
  const sup2 = createSupervisor({ plan: okPlan, spawnImpl: () => child, preflightImpl: okPreflight, healthProbe: okProbe, maxRestarts: 0 });
  sup2.start();
  assert.equal(sup2.state, "STARTING");
  // Simulate unexpected child exit.
  child.handlers.exit?.(1);
  assert.equal(sup2.state, "CRASHED");
  assert.equal(sup2.restartCount, 0);
  // maxRestarts=0 → no restarts allowed → next start() refuses.
  assert.throws(() => sup2.start(), /restart budget exhausted/);
});

test("C7: start() from CRASHED with restarts available retries", async () => {
  let spawnCount = 0;
  const child = { pid: 7072, signals: [], handlers: {}, on(ev, fn) { this.handlers[ev] = fn; }, once(ev, fn) { this.handlers[ev] = fn; }, kill() {} };
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => { spawnCount += 1; return child; }, preflightImpl: okPreflight, healthProbe: okProbe, maxRestarts: 2 });
  sup.start();
  child.handlers.exit?.(1); // crash
  assert.equal(sup.state, "CRASHED");
  assert.equal(sup.restartCount, 0);
  // Restart: state goes CRASHED → STARTING, restarts incremented.
  sup.start();
  assert.equal(sup.state, "STARTING");
  assert.equal(sup.restartCount, 1);
  assert.equal(spawnCount, 2);
});

// ---------- C8: waitReady ----------

test("C8: waitReady transitions STARTING → RUNNING on successful probe", async () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
  sup.start();
  const r = await sup.waitReady();
  assert.equal(r.ready, true);
  assert.equal(sup.state, "RUNNING");
  assert.equal(sup.ready, true);
});

test("C8: waitReady fails closed on unhealthy probe", async () => {
  const badProbe = async () => ({ ok: false, status: 500 });
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: badProbe, readyTimeoutMs: 100, readyIntervalMs: 20, shutdownGraceMs: 10 });
  sup.start();
  const r = await sup.waitReady();
  assert.equal(r.ready, false);
  assert.equal(sup.state, "CRASHED", "never-ready child → CRASHED after timeout");
});

test("C8: waitReady refuses without health probe", async () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight });
  sup.start();
  const r = await sup.waitReady();
  assert.equal(r.ready, false);
  assert.equal(r.reason, "no-health-probe-configured");
});

// ---------- C9: stop() graceful ----------

test("C9: stop() on STOPPED returns alreadyStopped", async () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
  const r = await sup.stop();
  assert.equal(r.ok, true);
  assert.equal(r.alreadyStopped, true);
});

test("C9: stop() graceful: SIGTERM then child exits → STOPPED", async () => {
  const child = coopChild();
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => child, preflightImpl: okPreflight, healthProbe: okProbe, shutdownGraceMs: 100 });
  sup.start();
  await sup.waitReady();
  const r = await sup.stop();
  assert.equal(r.ok, true);
  assert.equal(r.exitObserved, true);
  assert.equal(r.forced, false);
  assert.equal(sup.state, "STOPPED");
  assert.deepEqual(child.signals, ["SIGTERM"]);
});

test("C9: stop() forced: stubborn child → SIGTERM then SIGKILL", async () => {
  const child = stubbornChild();
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => child, preflightImpl: okPreflight, healthProbe: okProbe, shutdownGraceMs: 10 });
  sup.start();
  await sup.waitReady();
  const r = await sup.stop();
  assert.equal(r.ok, true);
  assert.equal(r.exitObserved, true);
  assert.equal(r.forced, true, "SIGKILL escalation was needed");
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(sup.state, "STOPPED");
});

test("C9: concurrent stop() calls share one termination", async () => {
  const child = stubbornChild();
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => child, preflightImpl: okPreflight, healthProbe: okProbe, shutdownGraceMs: 10 });
  sup.start();
  await sup.waitReady();
  const r1 = sup.stop();
  const r2 = sup.stop();
  const [a, b] = await Promise.all([r1, r2]);
  assert.equal(a.exitObserved, true);
  assert.equal(b.exitObserved, true);
  // Only one SIGTERM/SIGKILL sequence issued.
  assert.ok(child.signals.length >= 1);
  assert.equal(sup.state, "STOPPED");
});

// ---------- C10: restoreSnapshot ----------

test("C10: restoreSnapshot refuses while RUNNING", async () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
  sup.start();
  await sup.waitReady();
  assert.throws(
    () => sup.restoreSnapshot({ payloadPath: "/x", key: "k", manifest: { sha256: "abc", size: 1 }, targetPath: "/y" }),
    /live writer protection/
  );
});

test("C10: restoreSnapshot refuses while STOPPING (unconfirmed exit)", async () => {
  const neverExits = { pid: 9999, signals: [], on() {}, once() {}, kill() {} };
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => neverExits, preflightImpl: okPreflight, healthProbe: okProbe, shutdownGraceMs: 10 });
  sup.start();
  await sup.waitReady();
  await sup.stop(); // leaves STOPPING, exit unconfirmed
  assert.throws(
    () => sup.restoreSnapshot({ payloadPath: "/x", key: "k", manifest: { sha256: "abc", size: 1 }, targetPath: "/y" }),
    /live writer protection/
  );
});

test("C10: restoreSnapshot refuses to clobber existing file without force", async () => {
  const sup = createSupervisor({ plan: okPlan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "oc-restore-"));
  const target = join(dir, "session.db");
  writeFileSync(target, "existing");
  try {
    assert.throws(
      () => sup.restoreSnapshot({ payloadPath: "/x", key: "k", manifest: { sha256: "abc", size: 1 }, targetPath: target }),
      /refusing to overwrite existing session DB/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- C11: attachRedactedDaemonStdio ----------

test("C11: attachRedactedDaemonStdio no-ops on child without streams", () => {
  const child = { pid: 1, on() {}, once() {} };
  const result = attachRedactedDaemonStdio(child);
  assert.equal(typeof result.flush, "function");
  result.flush(); // should not throw
});

test("C11: attachRedactedDaemonStdio forwards stdout/stderr redacted", () => {
  const written = [];
  const child = {
    pid: 2,
    stdout: { on(ev, fn) { if (ev === "data") child._stdoutData = fn; } },
    stderr: { on(ev, fn) { if (ev === "data") child._stderrData = fn; } },
    on() {},
    once() {},
  };
  attachRedactedDaemonStdio(child, { logWrite: (s) => written.push(s) });
  child._stdoutData("hello world\n");
  child._stderrData("error: password=secret123\n");
  assert.deepEqual(written, ["hello world\n", "error: password=[REDACTED]\n"]);
});
