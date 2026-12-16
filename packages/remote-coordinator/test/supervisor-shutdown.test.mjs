import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, mkdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { buildLaunchPlan, createSupervisor, launch, validateSupervisorEnv, buildDaemonEnv, DAEMON_ENV_ALLOWLIST, DAEMON_PASSWORD_ENV_NAME, daemonBasicAuthHeader, writeDaemonServiceConfig, attachRedactedDaemonStdio, DAEMON_LOG_LINE_CAP_CHARS } from "../src/supervisor.mjs";
import { validateSupervisorEnv as validateSupervisorEnvFromIndex, buildDaemonEnv as buildDaemonEnvFromIndex, writeDaemonServiceConfig as writeDaemonServiceConfigFromIndex, attachRedactedDaemonStdio as attachRedactedDaemonStdioFromIndex, daemonBasicAuthHeader as daemonBasicAuthHeaderFromIndex } from "../src/index.mjs";
import { encryptBytes, sha256Hex } from "../src/backup.mjs";

// Graceful-shutdown regression tests (master prompt 5D): stop() must await
// real child exit — SIGTERM first, SIGKILL escalation after shutdownGraceMs —
// and must never report STOPPED while the child still runs (snapshot restore
// and the single-writer invariant depend on truthful state).

const plan = buildLaunchPlan({ binaryPath: "/opt/opencode", port: 4096 });
const okPreflight = () => ({ ok: true, reported: "opencode 2.5.1" });
const okProbe = async () => ({ ok: true, status: 200 });

function coopChild(pid = 5050) {
  const handlers = {};
  return {
    pid,
    signals: [],
    on(ev, fn) { handlers[ev] = fn; },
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

async function runningSupervisor(child, graceMs) {
  const sup = createSupervisor({
    plan, spawnImpl: () => child, preflightImpl: okPreflight, healthProbe: okProbe,
    shutdownGraceMs: graceMs,
  });
  sup.start();
  const r = await sup.waitReady({ timeoutMs: 2_000, intervalMs: 5 });
  assert.equal(r.ready, true);
  assert.equal(sup.state, "RUNNING");
  return sup;
}

test("supervisor config: non-finite/negative numeric config refused at wiring (no unlimited-restart NaN trap)", async () => {
  const base = { plan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe };
  assert.throws(() => createSupervisor({ ...base, maxRestarts: Number.NaN }), /maxRestarts/);
  assert.throws(() => createSupervisor({ ...base, maxRestarts: -1 }), /maxRestarts/);
  assert.throws(() => createSupervisor({ ...base, maxRestarts: 1.5 }), /maxRestarts/);
  assert.throws(() => createSupervisor({ ...base, readyTimeoutMs: 0 }), /readyTimeoutMs/);
  assert.throws(() => createSupervisor({ ...base, readyIntervalMs: Number.NaN }), /readyIntervalMs/);
  assert.throws(() => createSupervisor({ ...base, shutdownGraceMs: -5 }), /shutdownGraceMs/);
  assert.throws(() => createSupervisor({ ...base, shutdownGraceMs: Infinity }), /shutdownGraceMs/);
  // Child env: explicit maps are validated; malformed shapes refused.
  assert.throws(() => createSupervisor({ ...base, env: null }), /env/);
  assert.throws(() => createSupervisor({ ...base, env: ["PATH=/usr/bin"] }), /env/);
  assert.throws(() => createSupervisor({ ...base, env: { "BAD-KEY": "x" } }), /env/);
  assert.throws(() => createSupervisor({ ...base, env: { GOOD: 123 } }), /env/);
  assert.throws(() => createSupervisor({ ...base, env: { GOOD: "a\0b" } }), /env/);
  // waitReady per-call overrides are validated the same way (rejects, no loop).
  const sup = createSupervisor(base);
  sup.start();
  await assert.rejects(() => sup.waitReady({ timeoutMs: Number.NaN }), /timeoutMs/);
  await assert.rejects(() => sup.waitReady({ timeoutMs: 1_000, intervalMs: 0 }), /intervalMs/);
  await sup.stop();
});

test("supervisor env: explicit env map replaces inheritance in spawn opts; undefined keeps legacy inherit", async () => {
  let captured = null;
  const sup = createSupervisor({
    plan,
    spawnImpl: (binary, argv, opts) => { captured = opts; return coopChild(); },
    preflightImpl: okPreflight,
    healthProbe: okProbe,
    env: { PATH: "/usr/bin:/bin", HOME: "/var/lib/oc" },
  });
  sup.start();
  assert.deepEqual(captured.env, { PATH: "/usr/bin:/bin", HOME: "/var/lib/oc" });
  await sup.stop();

  let capturedLegacy = null;
  const legacy = createSupervisor({
    plan,
    spawnImpl: (binary, argv, opts) => { capturedLegacy = opts; return coopChild(); },
    preflightImpl: okPreflight,
    healthProbe: okProbe,
  });
  legacy.start();
  assert.equal(capturedLegacy.env, undefined);
  await legacy.stop();
});

test("launch: explicit env reaches spawn opts; undefined omits env; malformed env throws before spawn", () => {
  const calls = [];
  const fakeSpawn = (binary, argv, opts) => { calls.push({ binary, argv, opts }); return { pid: 6000 }; };
  const ok = { ok: true, reported: "opencode 2.5.1" };
  launch(plan, ok, { spawn: fakeSpawn }, { env: { PATH: "/usr/bin:/bin" } });
  assert.deepEqual(calls[0].opts.env, { PATH: "/usr/bin:/bin" });
  assert.deepEqual(calls[0].opts.stdio, ["ignore", "pipe", "pipe"]); // never inherit: child output is piped through redaction
  launch(plan, ok, { spawn: fakeSpawn });
  assert.equal(calls[1].opts.env, undefined);
  assert.deepEqual(calls[1].opts.stdio, ["ignore", "pipe", "pipe"]);
  assert.throws(() => launch(plan, ok, { spawn: fakeSpawn }, { env: { "BAD-KEY": "x" } }), /env/);
  assert.equal(calls.length, 2); // malformed env refused before any spawn
  assert.equal(validateSupervisorEnv(undefined), undefined);
  assert.equal(validateSupervisorEnvFromIndex, validateSupervisorEnv); // index.mjs re-export is the same validator
});

test("buildDaemonEnv: allow-list only (coordinator secrets excluded), validated passthrough, secret-shaped passthrough refused", async () => {
  const source = {
    PATH: "/usr/bin:/bin", HOME: "/home/op", LANG: "en_US.UTF-8", TZ: "UTC",
    INGRESS_TOKEN: "must-not-leak", BASIC_PASSWORD: "must-not-leak",
    OPENCODE_CONFIG_DIR: "/etc/opencode",
  };
  const base = buildDaemonEnv(source);
  assert.deepEqual(Object.keys(base).sort(), ["HOME", "LANG", "PATH", "TZ"]);
  assert.equal(base.INGRESS_TOKEN, undefined);
  assert.equal(base.BASIC_PASSWORD, undefined);
  const withPass = buildDaemonEnv(source, ["OPENCODE_CONFIG_DIR"]);
  assert.equal(withPass.OPENCODE_CONFIG_DIR, "/etc/opencode");
  assert.equal(withPass.INGRESS_TOKEN, undefined);
  assert.throws(() => buildDaemonEnv(source, ["INGRESS_TOKEN"]), /secret-shaped/);
  assert.throws(() => buildDaemonEnv(source, ["BASIC_PASSWORD"]), /secret-shaped/);
  assert.throws(() => buildDaemonEnv(source, ["BAD-KEY"]), /passthrough/);
  assert.throws(() => buildDaemonEnv(source, "OPENCODE_CONFIG_DIR"), /passthrough/);
  assert.throws(() => buildDaemonEnv(null), /sourceEnv/);
  assert.equal(buildDaemonEnvFromIndex, buildDaemonEnv); // index.mjs re-export is the same builder
  assert.ok(DAEMON_ENV_ALLOWLIST.every((n) => !/TOKEN|PASSWORD|SECRET|KEY/.test(n)));
  // Supervisor spawn receives exactly the built env — secrets never reach child opts.
  let captured = null;
  const sup = createSupervisor({
    plan, preflightImpl: okPreflight, healthProbe: okProbe,
    spawnImpl: (binary, argv, opts) => { captured = opts; return coopChild(); },
    env: withPass,
  });
  sup.start();
  assert.deepEqual(Object.keys(captured.env).sort(), ["HOME", "LANG", "OPENCODE_CONFIG_DIR", "PATH", "TZ"]);
  await sup.stop();
});

test("buildDaemonEnv daemonPassword: validate but never pass OPENCODE_PASSWORD to child; service config owns password", () => {
  const daemonPasswordOne = "daemon-password-one-0123456789-ABCDEF";
  const daemonPasswordTwo = "daemon-password-two-0123456789-ABCDEF";
  assert.equal(DAEMON_PASSWORD_ENV_NAME, "OPENCODE_PASSWORD");
  const source = { PATH: "/usr/bin:/bin", INGRESS_TOKEN: "coord-secret", OPENCODE_PASSWORD: "source-must-not-be-read" };
  const env1 = buildDaemonEnv(source, [], { daemonPassword: daemonPasswordOne });
  assert.equal(env1.OPENCODE_PASSWORD, undefined);
  assert.equal(env1.INGRESS_TOKEN, undefined); // coordinator secrets never substituted/forwarded
  assert.equal(buildDaemonEnv(source).OPENCODE_PASSWORD, undefined); // never read implicitly from source env
  assert.throws(() => buildDaemonEnv(source, ["OPENCODE_PASSWORD"]), /secret-shaped/); // passthrough path still refused
  assert.throws(() => buildDaemonEnv(source, [], { daemonPassword: "" }), /daemonPassword/);
  assert.throws(() => buildDaemonEnv(source, [], { daemonPassword: 42 }), /daemonPassword/);
  assert.throws(() => buildDaemonEnv(source, [], { daemonPassword: "a\0b" }), /NUL/);
  // Neither current nor prior daemon password appears in the child environment.
  const env2 = buildDaemonEnv(source, [], { daemonPassword: daemonPasswordTwo });
  assert.equal(env2.OPENCODE_PASSWORD, undefined);
  assert.ok(!JSON.stringify(env2).includes(daemonPasswordOne));
  assert.ok(!JSON.stringify(env2).includes(daemonPasswordTwo));
  // Readiness-probe header: Basic with the daemon's own password.
  const h = daemonBasicAuthHeader(daemonPasswordOne);
  assert.ok(h.startsWith("Basic "));
  assert.equal(Buffer.from(h.slice(6), "base64").toString("utf8"), `opencode:${daemonPasswordOne}`);
  assert.throws(() => daemonBasicAuthHeader(""), /password/);
  assert.throws(() => daemonBasicAuthHeader("x", "bad:user"), /username/);
  assert.equal(daemonBasicAuthHeaderFromIndex, daemonBasicAuthHeader);
});

test("daemon stdio: piped output is line-buffered and secret-redacted before forwarding; tail flushed on exit; oversized lines capped", async () => {
  // logWrite/cap validated at construction (no spawn-then-throw wedge).
  assert.throws(() => createSupervisor({ plan, spawnImpl: () => coopChild(), healthProbe: okProbe, logWrite: "x" }), /logWrite/);
  assert.throws(() => createSupervisor({ plan, spawnImpl: () => coopChild(), healthProbe: okProbe, daemonLogLineCapChars: 0 }), /daemonLogLineCapChars/);
  assert.throws(() => attachRedactedDaemonStdio({ on() {} }, { maxLineChars: -1 }), /maxLineChars/);
  assert.equal(attachRedactedDaemonStdioFromIndex, attachRedactedDaemonStdio); // index.mjs re-export identity
  assert.equal(DAEMON_LOG_LINE_CAP_CHARS, 65_536);

  const child = new EventEmitter();
  child.pid = 6100;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.signals = [];
  child.kill = (sig) => { child.signals.push(sig); child.emit("exit", 0); };
  const out = [];
  let capturedOpts = null;
  const sup = createSupervisor({
    plan, preflightImpl: okPreflight, healthProbe: okProbe,
    logWrite: (s) => out.push(s),
    spawnImpl: (binary, argv, opts) => { capturedOpts = opts; return child; },
  });
  sup.start();
  assert.deepEqual(capturedOpts.stdio, ["ignore", "pipe", "pipe"]);

  // Secret split across pipe chunks within one line: held (nothing forwarded
  // mid-line), then redacted whole once the newline arrives.
  child.stdout.emit("data", Buffer.from("auth Bearer abc123supersecret"));
  assert.equal(out.join(""), "");
  child.stdout.emit("data", Buffer.from("more tail\n"));
  assert.ok(out.join("").includes("[REDACTED]"));
  assert.ok(!out.join("").includes("abc123supersecret"));
  assert.ok(!out.join("").includes("more tail\n".replace("more tail", "supersecretmore")));

  // stderr stream is forwarded through the same redaction.
  child.stderr.emit("data", Buffer.from("password=hunter2secret\n"));
  assert.ok(!out.join("").includes("hunter2secret"));

  // Oversized single line: cap flush emits before any newline arrives.
  const before = out.join("").length;
  child.stdout.emit("data", Buffer.alloc(70_000, 120)); // 'x' * 70000, no newline
  assert.ok(out.join("").length - before >= DAEMON_LOG_LINE_CAP_CHARS);

  // Unterminated tail is flushed on child exit (before stop completes).
  child.stdout.emit("data", Buffer.from("tail-marker"));
  await sup.stop();
  assert.ok(out.join("").includes("tail-marker"));
  assert.ok(!out.join("").includes("abc123supersecret"));
  assert.ok(!out.join("").includes("hunter2secret"));
});

test("stop: cooperative child exits on SIGTERM, forced=false, STOPPED only after exit", async () => {
  const child = coopChild();
  const sup = await runningSupervisor(child, 500);
  const res = await sup.stop();
  assert.deepEqual(child.signals, ["SIGTERM"]);
  assert.equal(res.ok, true);
  assert.equal(res.forced, false);
  assert.equal(sup.state, "STOPPED");
  const ev = sup.events.find((e) => e.event === "process.stopped");
  assert.equal(ev.pid, 5050);
  assert.equal(ev.forced, false);
  // Idempotent: second stop is a no-op success.
  const again = await sup.stop();
  assert.equal(again.alreadyStopped, true);
});

test("stop: child ignoring SIGTERM is escalated to SIGKILL after grace, forced=true", async () => {
  const graceMs = 80;
  const child = stubbornChild();
  const sup = await runningSupervisor(child, graceMs);
  const t0 = Date.now();
  const res = await sup.stop();
  const elapsed = Date.now() - t0;
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(res.forced, true);
  assert.ok(elapsed >= 60, `stop waited for grace before escalating (elapsed=${elapsed}ms)`);
  assert.equal(sup.state, "STOPPED");
  const ev = sup.events.find((e) => e.event === "process.stopped");
  assert.equal(ev.forced, true);
});

// Multi-listener child double: supports several "exit" subscribers (like a
// real ChildProcess), exits only when emitExit is called by the test.
function lateExitChild(pid = 5252) {
  const handlers = {};
  return {
    pid,
    signals: [],
    on(ev, fn) { (handlers[ev] ??= []).push(fn); },
    kill(sig) { this.signals.push(sig); /* never exits on its own */ },
    emitExit(code) { for (const fn of handlers.exit ?? []) fn(code); },
  };
}

test("stop: unconfirmable child fails closed — STOPPING retained, start refused, late-exit retry succeeds", async () => {
  const child = lateExitChild();
  const sup = await runningSupervisor(child, 60);
  const res = await sup.stop();
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(res.ok, false);
  assert.equal(res.forced, true);
  assert.equal(res.exitObserved, false);
  assert.equal(res.reason, "child-exit-unconfirmed");
  assert.equal(sup.state, "STOPPING"); // never falsely STOPPED while child may run
  assert.ok(sup.events.some((e) => e.event === "process.stop_unconfirmed"));
  // Overlapping generation refused while termination is unconfirmed (§7 B1).
  assert.throws(() => sup.start(), /unconfirmed/);
  // Late exit arrives (SIGKILL eventually lands): retry stop() finalizes.
  child.emitExit(137);
  const res2 = await sup.stop();
  assert.equal(res2.ok, true);
  assert.equal(sup.state, "STOPPED");
});

test("stop: concurrent stop() calls share one termination (single signal sequence)", async () => {
  const child = stubbornChild();
  const sup = await runningSupervisor(child, 60);
  const [a, b] = await Promise.all([sup.stop(), sup.stop()]);
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(a.forced, true);
  assert.equal(b.forced, true);
  assert.equal(sup.state, "STOPPED");
});

test("start: concurrent start while RUNNING is refused (no overlapping generations)", async () => {
  const sup = await runningSupervisor(coopChild(), 500);
  assert.throws(() => sup.start(), /cannot start from state RUNNING/);
  await sup.stop();
  assert.equal(sup.state, "STOPPED");
});

test("waitReady: readiness timeout with unconfirmable child fails closed (no unsafe restart)", async () => {
  const child = lateExitChild();
  const sup = createSupervisor({
    plan, spawnImpl: () => child, preflightImpl: okPreflight,
    healthProbe: async () => { throw new Error("connect ECONNREFUSED"); },
    shutdownGraceMs: 60,
  });
  sup.start();
  const r = await sup.waitReady({ timeoutMs: 120, intervalMs: 10 });
  assert.equal(r.ready, false);
  assert.equal(r.reason, "ready-timeout-exit-unconfirmed");
  assert.equal(sup.state, "STOPPING");
  assert.throws(() => sup.start(), /unconfirmed/);
  child.emitExit(1);
  const s = await sup.stop();
  assert.equal(s.ok, true);
  assert.equal(sup.state, "STOPPED");
});

test("spawn error event: child transitions to CRASHED (no unhandled error, no wedged STARTING)", async () => {
  const handlers = {};
  const child = {
    pid: 6060,
    signals: [],
    on(ev, fn) { handlers[ev] = fn; },
    once(ev, fn) { handlers[ev] = fn; },
    kill(sig) { this.signals.push(sig); },
    emitError(err) { handlers.error?.(err); },
  };
  const sup = createSupervisor({ plan, spawnImpl: () => child, preflightImpl: okPreflight, healthProbe: okProbe, shutdownGraceMs: 50 });
  sup.start();
  assert.equal(sup.state, "STARTING");
  child.emitError(new Error("spawn /opt/opencode ENOENT"));
  assert.equal(sup.state, "CRASHED");
  const r = await sup.waitReady({ timeoutMs: 100, intervalMs: 5 });
  assert.equal(r.ready, false);
  const stopped = await sup.stop();
  assert.equal(stopped.ok, true);
  assert.equal(sup.state, "STOPPED");
  assert.deepEqual(child.signals, []); // confirmed non-start: never signalled
});

// ---------- restore safety (prompt §7 B4) ----------
function restoreFixture(dir) {
  const key = randomBytes(32);
  const plain = Buffer.from("SESSION-DB-BYTES-v1");
  const payloadPath = join(dir, "snap.enc.json");
  writeFileSync(payloadPath, JSON.stringify(encryptBytes(plain, key)));
  return {
    key, plain, payloadPath,
    manifest: { snapshotId: "s1", sha256: sha256Hex(plain), size: plain.length },
    targetPath: join(dir, "session.db"),
  };
}

test("restoreSnapshot: refused while STOPPING-unconfirmed (live-writer protection); allowed after confirmed STOPPED", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sup-restore-"));
  try {
    const { key, plain, payloadPath, manifest, targetPath } = restoreFixture(dir);
    const child = lateExitChild();
    const sup = await runningSupervisor(child, 60);
    const res = await sup.stop();
    assert.equal(res.ok, false);
    assert.equal(sup.state, "STOPPING");
    assert.throws(() => sup.restoreSnapshot({ payloadPath, key, manifest, targetPath }), /STOPPING/);
    child.emitExit(137);
    assert.equal((await sup.stop()).ok, true);
    const r = sup.restoreSnapshot({ payloadPath, key, manifest, targetPath });
    assert.equal(r.sha256, manifest.sha256);
    assert.equal(readFileSync(targetPath, "utf8"), plain.toString("utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("restoreSnapshot: failed restore leaves existing DB untouched; successful force-restore replaces (§7 B4)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sup-atomic-"));
  try {
    const { key, plain, payloadPath, manifest, targetPath } = restoreFixture(dir);
    const sup = createSupervisor({ plan, spawnImpl: () => coopChild(), preflightImpl: okPreflight, healthProbe: okProbe });
    writeFileSync(targetPath, "ORIGINAL-SESSION");
    // Wrong key: GCM tag failure before any write — target byte-identical.
    assert.throws(() => sup.restoreSnapshot({ payloadPath, key: randomBytes(32), manifest, targetPath, force: true }));
    assert.equal(readFileSync(targetPath, "utf8"), "ORIGINAL-SESSION");
    // Tampered manifest hash: integrity failure — target survives.
    assert.throws(
      () => sup.restoreSnapshot({ payloadPath, key, manifest: { ...manifest, sha256: "0".repeat(64) }, targetPath, force: true }),
      /sha256/,
    );
    assert.equal(readFileSync(targetPath, "utf8"), "ORIGINAL-SESSION");
    assert.equal(existsSync(targetPath + ".restore.tmp"), false);
    // Successful forced restore replaces content (temp+rename publish).
    sup.restoreSnapshot({ payloadPath, key, manifest, targetPath, force: true });
    assert.equal(readFileSync(targetPath, "utf8"), plain.toString("utf8"));
    assert.equal(existsSync(targetPath + ".restore.tmp"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("writeDaemonServiceConfig: private OpenCode v2 service.json, no env or remote tunnel inheritance", () => {
  const root = mkdtempSync(join(tmpdir(), "opencode-service-config-"));
  try {
    const xdg = join(root, "xdg");
    const configDir = join(xdg, "opencode");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "service.json"), JSON.stringify({
      password: "old-password", remote: { route: "old-tunnel" },
      env: { INGRESS_TOKEN: "must-not-survive" }, cors: ["https://app.example"],
    }));
    const env = buildDaemonEnv({ HOME: root, XDG_CONFIG_HOME: xdg, PATH: "/usr/bin" });
    const password = "daemon-password-".padEnd(48, "x");
    const result = writeDaemonServiceConfig({ env, password, hostname: "127.0.0.1", port: 4096 });
    const config = JSON.parse(readFileSync(result.configPath, "utf8"));
    assert.equal(config.password, password);
    assert.equal(config.hostname, "127.0.0.1");
    assert.equal(config.port, 4096);
    assert.equal(config.remote, undefined);
    assert.equal(config.env, undefined);
    assert.deepEqual(config.cors, ["https://app.example"]);
    assert.equal((statSync(result.configPath).mode & 0o777), 0o600);
    assert.equal((statSync(configDir).mode & 0o777), 0o700);
    assert.equal(result.passwordStored, true);
    assert.equal(writeDaemonServiceConfigFromIndex, writeDaemonServiceConfig);
    assert.throws(() => writeDaemonServiceConfig({ env, password: "short", port: 4096 }), /32 characters/);
    assert.throws(() => writeDaemonServiceConfig({ env, password, hostname: "0.0.0.0", port: 4096 }), /loopback/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
