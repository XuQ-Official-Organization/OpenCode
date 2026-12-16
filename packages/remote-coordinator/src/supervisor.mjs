// OpenCode Server runtime supervisor plan/preflight (WS-01).
// Builds and validates a launch plan for the pinned official build. The daemon
// binds LOOPBACK only (ingress is the tunnel's job); a non-loopback hostname
// is refused. Launch happens only after preflight passes (binary present +
// version matches pin). No launch is faked: failures raise/return errors.

import { existsSync, readFileSync, writeFileSync, renameSync, rmSync, mkdirSync, chmodSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { decryptBytes, sha256Hex } from "./backup.mjs";
import { redactSecrets } from "./redact.mjs";

export const PINNED_OPENCODE_VERSION = "2.5.1"; // official release 2026-12-09 (research baseline)
const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function buildLaunchPlan({ binaryPath, version = PINNED_OPENCODE_VERSION, port = 4096, hostname = "127.0.0.1", service = true, expectedSha256 = null } = {}) {
  const errors = [];
  if (!binaryPath || typeof binaryPath !== "string") errors.push("binaryPath required");
  if (!LOOPBACK.has(hostname)) errors.push(`refusing non-loopback bind: ${hostname} (ingress belongs to the tunnel)`);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push(`invalid port: ${port}`);
  if (!/^\d+\.\d+\.\d+$/.test(version)) errors.push(`invalid pinned version: ${version}`);
  if (expectedSha256 !== null && !/^[0-9a-f]{64}$/i.test(expectedSha256 ?? "")) errors.push("expectedSha256 must be 64 hex chars");
  if (errors.length > 0) return { ok: false, errors };
  const argv = ["serve", "--hostname", hostname, "--port", String(port)];
  if (service) argv.push("--service");
  return { ok: true, version, binaryPath, argv, hostname, port, expectedSha256: expectedSha256 ? String(expectedSha256).toLowerCase() : null };
}

/** Preflight: binary exists and reports the pinned version. Never assumes. */
export function preflight(plan, { binaryExists = existsSync, runVersion } = {}) {
  if (!plan.ok) return { ok: false, reason: "invalid-plan", errors: plan.errors };
  if (!binaryExists(plan.binaryPath)) return { ok: false, reason: "binary-missing", binaryPath: plan.binaryPath };
  const runner = runVersion ?? ((p) => execFileSync(p, ["--version"], { encoding: "utf8", timeout: 10_000 }));
  let reported;
  try {
    reported = String(runner(plan.binaryPath)).trim();
  } catch (e) {
    return { ok: false, reason: "version-probe-failed", detail: redactSecrets(String(e?.message ?? e)) };
  }
  // Match the pinned version as a standalone version token, not as a
  // substring: "12.5.1" and "2.5.10" must not satisfy an expected "2.5.1".
  const escapedVersion = String(plan.version).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const versionPattern = new RegExp(`(?<![0-9.])v?${escapedVersion}(?![0-9]|\\.[0-9])`);
  if (!versionPattern.test(reported)) {
    return { ok: false, reason: "version-mismatch", expected: plan.version, reported: redactSecrets(reported) };
  }
  // Trusted artifact identity: when a pin is supplied, the binary bytes must match.
  if (plan.expectedSha256) {
    let digest;
    try {
      digest = sha256Hex(readFileSync(plan.binaryPath));
    } catch (e) {
      return { ok: false, reason: "checksum-probe-failed", detail: redactSecrets(String(e?.message ?? e)) };
    }
    if (digest !== plan.expectedSha256) {
      return { ok: false, reason: "checksum-mismatch", expected: plan.expectedSha256, actual: digest };
    }
  }
  return { ok: true, reported };
}

const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Validate an explicit child-daemon environment map. When provided, the
 * map REPLACES environment inheritance entirely (the operator lists every
 * variable the daemon needs, e.g. PATH/HOME plus daemon config) so
 * coordinator-process secrets are never inherited by accident. Undefined
 * preserves legacy inheritance for operator-launched real nodes.
 */
export function validateSupervisorEnv(env) {
  if (env === undefined) return undefined;
  if (!env || typeof env !== "object" || Array.isArray(env)) {
    throw new TypeError("supervisor env must be a plain object map of string values (or undefined to inherit)");
  }
  for (const [name, value] of Object.entries(env)) {
    if (!ENV_NAME_RE.test(name)) throw new TypeError(`supervisor env name ${JSON.stringify(name)} is not a valid environment variable name`);
    if (typeof value !== "string" || value.includes("\0")) throw new TypeError(`supervisor env ${name} must be a string without NUL`);
  }
  return { ...env };
}

export const DAEMON_ENV_ALLOWLIST = [
  "PATH", "HOME", "LANG", "LC_ALL", "TERM", "TZ", "TMPDIR",
  "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR",
  "OPENCODE_CONFIG_DIR", "OPENCODE_CHANNEL",
];

export const DAEMON_PASSWORD_ENV_NAME = "OPENCODE_PASSWORD";

/**
 * Persist the dedicated daemon password in OpenCode v2's private service.json.
 * The v2.5.1 managed-service mode reads config.password (not OPENCODE_PASSWORD)
 * and does not place that password in the environment inherited by shell/tools.
 * Existing remote-tunnel and env entries are deliberately removed: networking
 * belongs to the separately authenticated ingress, and coordinator secrets
 * must never be reintroduced through service config env inheritance.
 */
export function writeDaemonServiceConfig({ env, password, hostname = "127.0.0.1", port, channel } = {}) {
  const safeEnv = validateSupervisorEnv(env);
  if (!safeEnv) throw new TypeError("writeDaemonServiceConfig requires an explicit daemon environment");
  if (typeof password !== "string" || password.length < 32 || password.includes("\\0")) {
    throw new TypeError("daemon service password must be at least 32 characters and contain no NUL");
  }
  if (!LOOPBACK.has(hostname)) throw new TypeError("daemon service hostname must be loopback");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TypeError("daemon service port must be 1..65535");
  const home = safeEnv.OPENCODE_TEST_HOME ?? safeEnv.HOME ?? homedir();
  const configDir = path.resolve(safeEnv.OPENCODE_CONFIG_DIR
    ?? path.join(safeEnv.XDG_CONFIG_HOME ?? path.join(home, ".config"), "opencode"));
  const selectedChannel = channel ?? safeEnv.OPENCODE_CHANNEL ?? "latest";
  if (typeof selectedChannel !== "string" || !/^[A-Za-z0-9._-]+$/.test(selectedChannel)) {
    throw new TypeError("OpenCode channel must contain only letters, digits, dot, underscore, or hyphen");
  }
  const filename = ["latest", "dev", "beta", "next"].includes(selectedChannel)
    ? "service.json"
    : `service-${selectedChannel}.json`;
  const configPath = path.join(configDir, filename);

  let existing = {};
  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid service config object");
    existing = parsed;
  } catch (error) {
    if (error?.code !== "ENOENT") throw new TypeError("existing OpenCode service config is unreadable or malformed; refusing to overwrite");
  }

  // Preserve only non-secret UI config. Do not preserve env, remote tunnel,
  // stale disabled flags, or an old password from another service owner.
  const config = { hostname, port, password };
  if (Array.isArray(existing.cors) && existing.cors.every((value) => typeof value === "string")) {
    config.cors = existing.cors;
  }

  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  chmodSync(configDir, 0o700);
  const tempPath = `${configPath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tempPath, JSON.stringify(config, null, 2) + "\\n", { flag: "wx", mode: 0o600 });
    renameSync(tempPath, configPath);
    chmodSync(configPath, 0o600);
  } catch (error) {
    try { rmSync(tempPath, { force: true }); } catch { /* ignore cleanup failure */ }
    throw error;
  }
  return { ok: true, configPath, configDir, filename, passwordStored: true };
}

const SECRET_ENV_NAME_RE = /TOKEN|PASSWORD|PASSWD|SECRET|CREDENTIAL|AUTH|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY/i;

/**
 * Build the daemon child's environment from an explicit allow-list. The
 * coordinator's full environment is NEVER inherited by the daemon: ingress
 * tokens, basic-auth passwords and any other coordinator secrets stay in
 * the coordinator process. Operators may pass through additional
 * non-secret variables by name (e.g. daemon config dirs); secret-shaped
 * names are refused fail-closed even then.
 *
 * Single dedicated exception: the daemon's OWN server password
 * (OPENCODE_PASSWORD) may be injected via the explicit `daemonPassword`
 * option — the only secret-shaped variable that may reach the child, and
 * only when the operator names it deliberately (CLI --daemon-password-env).
 * It is never read from the source env implicitly, never accepted via
 * passthrough, and coordinator credentials are never substituted for it.
 * Rotation = restart with a rotated value; the builder retains no history.
 */
export function buildDaemonEnv(sourceEnv = process.env, passthrough = [], { daemonPassword } = {}) {
  if (!sourceEnv || typeof sourceEnv !== "object" || Array.isArray(sourceEnv)) {
    throw new TypeError("buildDaemonEnv sourceEnv must be an object map (or omitted for process.env)");
  }
  if (!Array.isArray(passthrough)) {
    throw new TypeError("buildDaemonEnv passthrough must be an array of environment variable names");
  }
  const env = {};
  for (const name of DAEMON_ENV_ALLOWLIST) {
    if (typeof sourceEnv[name] === "string") env[name] = sourceEnv[name];
  }
  for (const name of passthrough) {
    if (typeof name !== "string" || !ENV_NAME_RE.test(name)) {
      throw new TypeError(`daemon env passthrough name ${JSON.stringify(name)} is not a valid environment variable name`);
    }
    if (SECRET_ENV_NAME_RE.test(name)) {
      throw new TypeError(`daemon env passthrough ${name} refused: secret-shaped names never reach the daemon child`);
    }
    if (typeof sourceEnv[name] === "string") env[name] = sourceEnv[name];
  }
  if (daemonPassword !== undefined) {
    if (typeof daemonPassword !== "string" || daemonPassword.length < 32 || daemonPassword.includes("\\0")) {
      throw new TypeError("buildDaemonEnv daemonPassword must be at least 32 characters without NUL");
    }
    // Intentionally NOT copied to env: OpenCode v2 managed service reads its
    // password from service.json. Passing OPENCODE_PASSWORD here would expose
    // the server credential to child shell/tool processes.
  }
  return validateSupervisorEnv(env);
}

/**
 * Authorization header for authenticated daemon readiness probes. The
 * OpenCode server authenticates with HTTP Basic (user `opencode`, password
 * from OPENCODE_PASSWORD); the probe presents the same dedicated password
 * the daemon was injected with — never a coordinator ingress token.
 * Real-daemon acceptance of this header is verified at G2 (Phase B L3);
 * until then probes against password-protected daemons fail closed
 * (not-ready) rather than advertising readiness unauthenticated.
 */
export function daemonBasicAuthHeader(password, username = "opencode") {
  if (typeof password !== "string" || password.length === 0) {
    throw new TypeError("daemonBasicAuthHeader password must be a non-empty string");
  }
  if (typeof username !== "string" || username.length === 0 || /[:\0]/.test(username)) {
    throw new TypeError("daemonBasicAuthHeader username must be a non-empty string without ':' or NUL");
  }
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

export const DAEMON_LOG_LINE_CAP_CHARS = 65_536;

/**
 * Line-buffered redacting forwarder for daemon stdio. Daemon output is
 * piped (never stdio:"inherit"): text is held until a newline (or the line
 * cap) so a secret split across pipe chunks is redacted whole, then passed
 * through redactSecrets before reaching any log sink. Memory is bounded by
 * the line cap plus one chunk; a secret straddling the cap boundary of a
 * single >cap line can still split (residual: cap is far beyond credential
 * sizes, and the tail fragment is redacted again on flush). Sink errors
 * (closed terminal EPIPE) are swallowed — log forwarding must never crash
 * or wedge supervision.
 */
function createRedactingLineForwarder(write, maxLineChars) {
  let buffer = "";
  const emit = (text) => {
    try { write(redactSecrets(text)); } catch { /* sink gone — drop log text */ }
  };
  return {
    push(text) {
      buffer += text;
      for (;;) {
        const nl = buffer.indexOf("\n");
        if (nl >= 0) {
          emit(buffer.slice(0, nl + 1));
          buffer = buffer.slice(nl + 1);
          continue;
        }
        if (buffer.length > maxLineChars) {
          emit(buffer.slice(0, maxLineChars));
          buffer = buffer.slice(maxLineChars);
          continue;
        }
        break;
      }
    },
    flush() {
      if (buffer.length > 0) {
        emit(buffer);
        buffer = "";
      }
    },
  };
}

/**
 * Attach redacted stdio forwarding to a spawned daemon child. Both stdout
 * and stderr are forwarded (redacted, line-buffered) to logWrite — default
 * process.stderr, keeping process.stdout reserved for CLI JSON/TAP. The
 * partial-line tail is flushed on "exit"; any decoder remainder is flushed
 * on "close". Children without pipe streams (test doubles) are a no-op.
 */
export function attachRedactedDaemonStdio(child, { logWrite, maxLineChars = DAEMON_LOG_LINE_CAP_CHARS } = {}) {
  if (!Number.isInteger(maxLineChars) || maxLineChars <= 0) {
    throw new TypeError("attachRedactedDaemonStdio maxLineChars must be a positive integer");
  }
  if (logWrite !== undefined && typeof logWrite !== "function") {
    throw new TypeError("attachRedactedDaemonStdio logWrite must be a function");
  }
  const write = logWrite ?? ((s) => process.stderr.write(s));
  const streams = [];
  let decoderFinished = false;
  const hook = (stream) => {
    if (!stream || typeof stream.on !== "function") return;
    const decoder = new StringDecoder("utf8");
    const forwarder = createRedactingLineForwarder(write, maxLineChars);
    streams.push({ decoder, forwarder });
    stream.on("data", (chunk) => {
      forwarder.push(typeof chunk === "string" ? chunk : decoder.write(chunk));
    });
  };
  hook(child?.stdout);
  hook(child?.stderr);
  const flushAll = (final) => {
    for (const { decoder, forwarder } of streams) {
      if (final && !decoderFinished) {
        const rest = decoder.end();
        if (rest) forwarder.push(rest);
      }
      forwarder.flush();
    }
    if (final) decoderFinished = true;
  };
  if (typeof child?.on === "function") {
    child.on("exit", () => flushAll(false));
    child.on("close", () => flushAll(true));
  }
  return { flush: () => flushAll(true) };
}

/**
 * Launch only on successful preflight. Uses spawn via injected launcher in
 * tests; default uses node:child_process spawn. Throws if preflight fails.
 */
export function launch(plan, preflightResult, spawnImpl, { env } = {}) {
  if (!preflightResult.ok) throw new Error(`refusing to launch: ${preflightResult.reason}`);
  const checkedEnv = validateSupervisorEnv(env);
  const { spawn } = spawnImpl ?? requireDefaultSpawn();
  const opts = checkedEnv === undefined ? { stdio: ["ignore", "pipe", "pipe"] } : { stdio: ["ignore", "pipe", "pipe"], env: checkedEnv };
  const child = spawn(plan.binaryPath, plan.argv, opts);
  attachRedactedDaemonStdio(child);
  return child;
}

function requireDefaultSpawn() {
  // Synchronous import shim avoided: callers on real nodes import spawn and pass it.
  throw new Error("launch requires an explicit spawn implementation (pass { spawn } from node:child_process)");
}

/**
 * Terminate a child gracefully: SIGTERM, wait up to graceMs for exit, then
 * SIGKILL and wait again up to graceMs. Returns { forced, exitObserved }:
 * `forced` = SIGKILL escalation was needed; `exitObserved` = an "exit" event
 * was actually seen. Callers MUST fail closed when exitObserved is false:
 * never report STOPPED, never drop the child reference, never start a new
 * generation while the old process may still exist (prompt §7 B1).
 * A null child is vacuously confirmed (nothing to terminate); a child with
 * no observable exit event can never be confirmed.
 */
async function terminateChild(c, graceMs) {
  if (!c) return { forced: false, exitObserved: true };
  // A real ChildProcess that already exited exposes exitCode/signalCode even
  // if its "exit" event fired before this listener was registered.
  if (c.exitCode != null || c.signalCode != null) return { forced: false, exitObserved: true };
  const observable = typeof c.once === "function" || typeof c.on === "function";
  // Register the exit listener BEFORE signaling: a cooperative child may
  // exit synchronously inside kill(), and the event must not be missed.
  let exited = false;
  let waitExit = null;
  if (observable) {
    waitExit = new Promise((res) => {
      const onExit = () => { exited = true; res(); };
      if (typeof c.once === "function") c.once("exit", onExit); else c.on("exit", onExit);
    });
  }
  try { c.kill?.("SIGTERM"); } catch { /* already gone */ }
  if (!observable) return { forced: false, exitObserved: false };
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  await Promise.race([waitExit, wait(graceMs)]);
  if (exited) return { forced: false, exitObserved: true };
  try { c.kill?.("SIGKILL"); } catch { /* already gone */ }
  await Promise.race([waitExit, wait(graceMs)]);
  // forced = SIGKILL escalation was required (child ignored SIGTERM).
  return { forced: true, exitObserved: exited };
}

/**
 * Process lifecycle supervisor (WS-01). Wraps a spawned child with explicit
 * states: STOPPED -> STARTING -> RUNNING -> STOPPING -> STOPPED, plus CRASHED
 * when the child exits unexpectedly. start() refuses unless preflight passes.
 * spawnImpl and healthProbe are injected (real node:child_process.spawn and a
 * loopback HTTP probe in production; labeled test doubles in unit tests).
 */
export function createSupervisor({ plan, spawnImpl, preflightImpl = preflight, healthProbe, maxRestarts = 3, readyTimeoutMs = 30_000, readyIntervalMs = 250, shutdownGraceMs = 5_000, env, logWrite, daemonLogLineCapChars = DAEMON_LOG_LINE_CAP_CHARS }) {
  // Numeric config must be finite/usable at wiring time: NaN maxRestarts
  // would make `restarts >= maxRestarts` permanently false (unlimited
  // restart budget), and non-finite timeouts silently collapse grace
  // periods to zero. Fail fast with a named field instead.
  if (!Number.isInteger(maxRestarts) || maxRestarts < 0) throw new TypeError("createSupervisor maxRestarts must be a non-negative integer");
  if (!Number.isFinite(readyTimeoutMs) || readyTimeoutMs <= 0) throw new TypeError("createSupervisor readyTimeoutMs must be a positive finite number");
  if (!Number.isFinite(readyIntervalMs) || readyIntervalMs <= 0) throw new TypeError("createSupervisor readyIntervalMs must be a positive finite number");
  if (!Number.isFinite(shutdownGraceMs) || shutdownGraceMs < 0) throw new TypeError("createSupervisor shutdownGraceMs must be a non-negative finite number");
  const checkedEnv = validateSupervisorEnv(env);
  if (logWrite !== undefined && typeof logWrite !== "function") throw new TypeError("createSupervisor logWrite must be a function");
  if (!Number.isInteger(daemonLogLineCapChars) || daemonLogLineCapChars <= 0) throw new TypeError("createSupervisor daemonLogLineCapChars must be a positive integer");
  let state = "STOPPED";
  let child = null;
  let restarts = 0;
  let ready = false;
  // Exit-confirmation tracking (prompt §7 B1): childExited is set only by the
  // supervisor's own "exit" handler. While a stop is unconfirmed the child
  // reference is RETAINED and state stays STOPPING so start() refuses a new
  // generation. stopInFlight memoizes concurrent stop() calls.
  let childExited = false;
  let stopInFlight = null;
  const events = [];
  const record = (event, detail = {}) => events.push({ event, at: Date.now(), ...detail });
  const probeHost = plan?.hostname === "::1" ? "[::1]" : (plan?.hostname || "127.0.0.1");
  const probeUrl = `http://${probeHost}:${plan?.port}/api/info`;

  return {
    get state() { return state; },
    get events() { return [...events]; },
    get pid() { return child?.pid ?? null; },
    get restartCount() { return restarts; },
    get ready() { return ready; },

    start() {
      if (state === "STOPPING") {
        // Fail closed: a previous child may still exist. Refusing here is what
        // prevents overlapping process generations (prompt §7 B1).
        record("start.refused", { reason: "child-exit-unconfirmed" });
        throw new Error("cannot start: previous child termination is unconfirmed (state STOPPING); retry stop() until exit is observed");
      }
      if (state !== "STOPPED" && state !== "CRASHED") throw new Error(`cannot start from state ${state}`);
      if (state === "CRASHED" && restarts >= maxRestarts) {
        record("start.refused", { reason: "restart-budget-exhausted", restarts, maxRestarts });
        throw new Error(`restart budget exhausted (${restarts}/${maxRestarts}); manual intervention required`);
      }
      const pre = preflightImpl(plan);
      if (!pre.ok) { record("start.refused", { reason: pre.reason }); throw new Error(`preflight failed: ${pre.reason}`); }
      if (typeof spawnImpl !== "function") throw new Error("supervisor requires spawnImpl (node:child_process.spawn on real nodes)");
      if (state === "CRASHED") restarts += 1;
      state = "STARTING";
      ready = false;
      childExited = false;
      child = spawnImpl(plan.binaryPath, plan.argv, checkedEnv === undefined ? { stdio: ["ignore", "pipe", "pipe"] } : { stdio: ["ignore", "pipe", "pipe"], env: checkedEnv });
      attachRedactedDaemonStdio(child, { logWrite, maxLineChars: daemonLogLineCapChars });
      child.on?.("exit", (code) => {
        childExited = true;
        if (state === "RUNNING" || state === "STARTING") {
          state = "CRASHED";
          ready = false;
          record("process.crashed", { code: code ?? null, restarts });
        }
      });
      // Spawn-level failures (ENOENT race, EACCES) surface as "error"; without
      // a listener Node throws on the unhandled event and "exit" may never
      // fire, leaving supervision wedged. Treat spawn error as confirmed
      // non-start: CRASHED, and stop() can finalize STOPPED without signaling.
      child.on?.("error", (err) => {
        childExited = true;
        if (state === "RUNNING" || state === "STARTING") {
          state = "CRASHED";
          ready = false;
          record("process.error", { message: redactSecrets(String(err?.message ?? err)), restarts });
        }
      });
      // Audit 6.4: spawned != RUNNING. State stays STARTING until waitReady()
      // observes a real readiness probe success.
      record("process.spawned", { pid: child.pid ?? null, restarts });
      return { ok: true, pid: child.pid ?? null, state };
    },

    /** Poll the readiness probe until healthy or timeout. Only then RUNNING. */
    async waitReady({ timeoutMs = readyTimeoutMs, intervalMs = readyIntervalMs } = {}) {
      if (state !== "STARTING" && state !== "RUNNING") return { ready: false, reason: `state:${state}` };
      if (typeof healthProbe !== "function") {
        record("ready.refused", { reason: "no-health-probe-configured" });
        return { ready: false, reason: "no-health-probe-configured" };
      }
      if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError("waitReady timeoutMs must be a positive finite number");
      if (!Number.isFinite(intervalMs) || intervalMs <= 0) throw new TypeError("waitReady intervalMs must be a positive finite number");
      const deadline = Date.now() + timeoutMs;
      let lastReason = "not-probed";
      while (Date.now() <= deadline) {
        if (state === "CRASHED") return { ready: false, reason: "process-crashed" };
        try {
          const r = await healthProbe(probeUrl);
          if (r?.ok === true) {
            state = "RUNNING";
            ready = true;
            record("process.ready", { status: r?.status ?? null });
            return { ready: true, status: r?.status ?? null };
          }
          lastReason = `status:${r?.status ?? "unknown"}`;
        } catch (e) {
          lastReason = redactSecrets(String(e?.message ?? e));
        }
        await new Promise((res) => setTimeout(res, intervalMs));
      }
      // Readiness timeout: fail closed — terminate the never-ready child
      // (bounded: SIGTERM, then SIGKILL after shutdownGraceMs if ignored).
      // If exit cannot be confirmed the child reference is RETAINED and the
      // state stays STOPPING, so start() refuses a new generation (§7 B1).
      const term = await terminateChild(child, shutdownGraceMs);
      ready = false;
      if (!term.exitObserved && !childExited) {
        if (state === "STARTING") state = "STOPPING";
        record("ready.timeout", { reason: lastReason, exitObserved: false });
        return { ready: false, reason: "ready-timeout-exit-unconfirmed", detail: lastReason };
      }
      child = null;
      childExited = false;
      if (state === "STARTING") state = "CRASHED";
      record("ready.timeout", { reason: lastReason });
      return { ready: false, reason: "ready-timeout", detail: lastReason };
    },

    async health() {
      if (state !== "RUNNING") return { healthy: false, reason: `state:${state}` };
      if (typeof healthProbe !== "function") return { healthy: false, reason: "no-health-probe-configured" };
      try {
        const r = await healthProbe(probeUrl);
        return { healthy: r?.ok === true, status: r?.status ?? null };
      } catch (e) {
        return { healthy: false, reason: redactSecrets(String(e?.message ?? e)) };
      }
    },

    /**
     * Restore an encrypted session snapshot (WS-01/WS-13 wiring): decrypts
     * and hash-verifies IN MEMORY first; only then writes the session DB to
     * targetPath. Refuses while running (a live writer must never be
     * overwritten) and refuses to clobber an existing file unless force.
     * Returns { restoredPath, sha256, bytes }.
     */
    restoreSnapshot({ payloadPath, key, manifest, targetPath, force = false }) {
      // Live-writer protection (§7 B4): STOPPING with unconfirmed exit means
      // the old child may STILL be writing the session DB — restoring now
      // would overwrite a live writer. Refuse until STOPPED (exit observed).
      if (state === "RUNNING" || state === "STARTING" || state === "STOPPING") {
        throw new Error(`refusing snapshot restore while process is ${state} (live writer protection)`);
      }
      if (existsSync(targetPath) && !force) {
        throw new Error(`refusing to overwrite existing session DB at ${targetPath} (pass force:true explicitly)`);
      }
      const enc = JSON.parse(readFileSync(payloadPath, "utf8"));
      const plain = decryptBytes(enc, key); // throws on GCM tag failure (tamper/wrong key)
      const digest = sha256Hex(plain);
      if (digest !== manifest.sha256) throw new Error("snapshot integrity failure: sha256 mismatch");
      if (plain.length !== manifest.size) throw new Error("snapshot integrity failure: size mismatch");
      // Atomic publish (§7 B4 failed-restore recovery): decryption and hash
      // verification completed fully in memory above; write a temp sibling
      // and rename over the target so a crash mid-write can never leave a
      // partial/corrupt session DB behind.
      const tmpPath = targetPath + ".restore.tmp";
      try {
        writeFileSync(tmpPath, plain);
        renameSync(tmpPath, targetPath);
      } catch (e) {
        try { rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
        throw e;
      }
      record("snapshot.restored", { sha256: digest, bytes: plain.length, snapshotId: manifest.snapshotId ?? null });
      return { restoredPath: targetPath, sha256: digest, bytes: plain.length };
    },

    async stop() {
      if (state === "STOPPED") return { ok: true, alreadyStopped: true };
      // Concurrent stop() calls share one termination (§7 B1): exactly one
      // SIGTERM/SIGKILL sequence is issued per stop generation.
      if (stopInFlight) return stopInFlight;
      stopInFlight = (async () => {
        ready = false;
        const wasCrashed = state === "CRASHED";
        state = "STOPPING";
        const c = child;
        const stoppedPid = c?.pid ?? null;
        // Already-exited child (CRASHED path or exit handler already ran):
        // exit is confirmed by definition — no signaling needed.
        if (wasCrashed || childExited) {
          child = null;
          childExited = false;
          state = "STOPPED";
          record("process.stopped", { pid: stoppedPid, forced: false, exitObserved: true });
          return { ok: true, forced: false, exitObserved: true };
        }
        // Graceful shutdown: state remains STOPPING until exit is observed
        // (SIGTERM, escalating to SIGKILL after shutdownGraceMs). The
        // supervisor must never report STOPPED while the child may still
        // run — snapshot restore and single-writer guarantees depend on it.
        const { forced, exitObserved } = await terminateChild(c, shutdownGraceMs);
        if (!exitObserved) {
          // FAIL CLOSED (§7 B1): retain the child reference, stay STOPPING,
          // refuse new starts. A retry stop() re-signals the same child.
          // No overlapping process generations are ever spawned.
          record("process.stop_unconfirmed", { pid: stoppedPid, forced });
          return { ok: false, forced, exitObserved: false, reason: "child-exit-unconfirmed" };
        }
        child = null;
        childExited = false;
        state = "STOPPED";
        record("process.stopped", { pid: stoppedPid, forced, exitObserved: true });
        return { ok: true, forced, exitObserved: true };
      })();
      try { return await stopInFlight; } finally { stopInFlight = null; }
    },
  };
}
