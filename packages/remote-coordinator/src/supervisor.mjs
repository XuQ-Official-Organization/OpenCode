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

export function buildLaunchPlan({ binaryPath, version = PINNED_OPENCODE_VERSION, port = 4096, hostname = "127.0.0.1", service = true } = {}) {
  const errors = [];
  if (!binaryPath || typeof binaryPath !== "string") errors.push("binaryPath required");
  if (!LOOPBACK.has(hostname)) errors.push(`refusing non-loopback bind: ${hostname} (ingress belongs to the tunnel)`);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push(`invalid port: ${port}`);
  if (!/^\d+\.\d+\.\d+$/.test(version)) errors.push(`invalid pinned version: ${version}`);
  if (errors.length > 0) return { ok: false, errors };
  const argv = ["serve", "--hostname", hostname, "--port", String(port)];
  if (service) argv.push("--service");
  return { ok: true, version, binaryPath, argv, hostname, port };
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
 * Process lifecycle supervisor (WS-01). Wraps a spawned child with explicit
 * states: STOPPED -> STARTING -> RUNNING -> STOPPING -> STOPPED, plus CRASHED
 * when the child exits unexpectedly. start() refuses unless preflight passes.
 * spawnImpl and healthProbe are injected (real node:child_process.spawn and a
 * loopback HTTP probe in production; labeled test doubles in unit tests).
 */
export function createSupervisor({ plan, spawnImpl, preflightImpl = preflight, healthProbe }) {
  let state = "STOPPED";
  let child = null;
  const events = [];
  const record = (event, detail = {}) => events.push({ event, at: Date.now(), ...detail });

  return {
    get state() { return state; },
    get events() { return [...events]; },
    get pid() { return child?.pid ?? null; },

    start() {
      if (state !== "STOPPED" && state !== "CRASHED") throw new Error(`cannot start from state ${state}`);
      const pre = preflightImpl(plan);
      if (!pre.ok) { record("start.refused", { reason: pre.reason }); throw new Error(`preflight failed: ${pre.reason}`); }
      if (typeof spawnImpl !== "function") throw new Error("supervisor requires spawnImpl (node:child_process.spawn on real nodes)");
      state = "STARTING";
      child = spawnImpl(plan.binaryPath, plan.argv, { stdio: "inherit" });
      child.on?.("exit", (code) => {
        if (state === "RUNNING" || state === "STARTING") {
          state = "CRASHED";
          record("process.crashed", { code: code ?? null });
        }
      });
      state = "RUNNING";
      record("process.started", { pid: child.pid ?? null });
      return { ok: true, pid: child.pid ?? null };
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

    stop() {
      if (state === "STOPPED") return { ok: true, alreadyStopped: true };
      state = "STOPPING";
      try { child?.kill?.("SIGTERM"); } catch { /* already gone */ }
      const stoppedPid = child?.pid ?? null;
      child = null;
      state = "STOPPED";
      record("process.stopped", { pid: stoppedPid });
      return { ok: true };
    },
  };
}
