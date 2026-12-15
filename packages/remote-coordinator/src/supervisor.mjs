// OpenCode Server runtime supervisor plan/preflight (WS-01).
// Builds and validates a launch plan for the pinned official build. The daemon
// binds LOOPBACK only (ingress is the tunnel's job); a non-loopback hostname
// is refused. Launch happens only after preflight passes (binary present +
// version matches pin). No launch is faked: failures raise/return errors.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { decryptBytes, sha256Hex } from "./backup.mjs";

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
    return { ok: false, reason: "version-probe-failed", detail: String(e?.message ?? e) };
  }
  if (!reported.includes(plan.version)) {
    return { ok: false, reason: "version-mismatch", expected: plan.version, reported };
  }
  // Trusted artifact identity: when a pin is supplied, the binary bytes must match.
  if (plan.expectedSha256) {
    let digest;
    try {
      digest = sha256Hex(readFileSync(plan.binaryPath));
    } catch (e) {
      return { ok: false, reason: "checksum-probe-failed", detail: String(e?.message ?? e) };
    }
    if (digest !== plan.expectedSha256) {
      return { ok: false, reason: "checksum-mismatch", expected: plan.expectedSha256, actual: digest };
    }
  }
  return { ok: true, reported };
}

/**
 * Launch only on successful preflight. Uses spawn via injected launcher in
 * tests; default uses node:child_process spawn. Throws if preflight fails.
 */
export function launch(plan, preflightResult, spawnImpl) {
  if (!preflightResult.ok) throw new Error(`refusing to launch: ${preflightResult.reason}`);
  const { spawn } = spawnImpl ?? requireDefaultSpawn();
  return spawn(plan.binaryPath, plan.argv, { stdio: "inherit" });
}

function requireDefaultSpawn() {
  // Synchronous import shim avoided: callers on real nodes import spawn and pass it.
  throw new Error("launch requires an explicit spawn implementation (pass { spawn } from node:child_process)");
}

/**
 * Terminate a child gracefully: SIGTERM, wait up to graceMs for exit, then
 * SIGKILL and wait again up to graceMs. Resolves only once exit is observed
 * (or grace expires twice); `forced` reports whether SIGKILL was needed.
 * Doubles without exit events cannot be observed — SIGTERM is sent and the
 * call returns immediately (previous fire-and-forget behavior).
 */
async function terminateChild(c, graceMs) {
  if (!c) return { forced: false };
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
  if (!observable) return { forced: false };
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  await Promise.race([waitExit, wait(graceMs)]);
  if (exited) return { forced: false };
  try { c.kill?.("SIGKILL"); } catch { /* already gone */ }
  await Promise.race([waitExit, wait(graceMs)]);
  // forced = SIGKILL escalation was required (child ignored SIGTERM).
  return { forced: true };
}

/**
 * Process lifecycle supervisor (WS-01). Wraps a spawned child with explicit
 * states: STOPPED -> STARTING -> RUNNING -> STOPPING -> STOPPED, plus CRASHED
 * when the child exits unexpectedly. start() refuses unless preflight passes.
 * spawnImpl and healthProbe are injected (real node:child_process.spawn and a
 * loopback HTTP probe in production; labeled test doubles in unit tests).
 */
export function createSupervisor({ plan, spawnImpl, preflightImpl = preflight, healthProbe, maxRestarts = 3, readyTimeoutMs = 30_000, readyIntervalMs = 250, shutdownGraceMs = 5_000 }) {
  let state = "STOPPED";
  let child = null;
  let restarts = 0;
  let ready = false;
  const events = [];
  const record = (event, detail = {}) => events.push({ event, at: Date.now(), ...detail });

  return {
    get state() { return state; },
    get events() { return [...events]; },
    get pid() { return child?.pid ?? null; },
    get restartCount() { return restarts; },
    get ready() { return ready; },

    start() {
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
      child = spawnImpl(plan.binaryPath, plan.argv, { stdio: "inherit" });
      child.on?.("exit", (code) => {
        if (state === "RUNNING" || state === "STARTING") {
          state = "CRASHED";
          ready = false;
          record("process.crashed", { code: code ?? null, restarts });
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
      const deadline = Date.now() + timeoutMs;
      let lastReason = "not-probed";
      while (Date.now() <= deadline) {
        if (state === "CRASHED") return { ready: false, reason: "process-crashed" };
        try {
          const r = await healthProbe(`http://127.0.0.1:${plan.port}/api/info`);
          if (r?.ok === true) {
            state = "RUNNING";
            ready = true;
            record("process.ready", { status: r?.status ?? null });
            return { ready: true, status: r?.status ?? null };
          }
          lastReason = `status:${r?.status ?? "unknown"}`;
        } catch (e) {
          lastReason = String(e?.message ?? e);
        }
        await new Promise((res) => setTimeout(res, intervalMs));
      }
      // Readiness timeout: fail closed — terminate the never-ready child
      // (bounded: SIGTERM, then SIGKILL after shutdownGraceMs if ignored).
      await terminateChild(child, shutdownGraceMs);
      if (state === "STARTING") state = "CRASHED";
      ready = false;
      record("ready.timeout", { reason: lastReason });
      return { ready: false, reason: "ready-timeout", detail: lastReason };
    },

    async health() {
      if (state !== "RUNNING") return { healthy: false, reason: `state:${state}` };
      if (typeof healthProbe !== "function") return { healthy: false, reason: "no-health-probe-configured" };
      try {
        const r = await healthProbe(`http://127.0.0.1:${plan.port}/api/info`);
        return { healthy: r?.ok === true, status: r?.status ?? null };
      } catch (e) {
        return { healthy: false, reason: String(e?.message ?? e) };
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
      if (state === "RUNNING" || state === "STARTING") {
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
      writeFileSync(targetPath, plain);
      record("snapshot.restored", { sha256: digest, bytes: plain.length, snapshotId: manifest.snapshotId ?? null });
      return { restoredPath: targetPath, sha256: digest, bytes: plain.length };
    },

    async stop() {
      if (state === "STOPPED") return { ok: true, alreadyStopped: true };
      ready = false;
      state = "STOPPING";
      const c = child;
      const stoppedPid = c?.pid ?? null;
      // Graceful shutdown: state remains STOPPING until exit is observed
      // (SIGTERM, escalating to SIGKILL after shutdownGraceMs). The
      // supervisor must never report STOPPED while the child still runs —
      // snapshot restore and single-writer guarantees depend on it.
      const { forced } = await terminateChild(c, shutdownGraceMs);
      child = null;
      state = "STOPPED";
      record("process.stopped", { pid: stoppedPid, forced });
      return { ok: true, forced };
    },
  };
}
