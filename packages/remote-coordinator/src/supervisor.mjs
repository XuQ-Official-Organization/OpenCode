// OpenCode Server runtime supervisor plan/preflight (WS-01).
// Builds and validates a launch plan for the pinned official build. The daemon
// binds LOOPBACK only (ingress is the tunnel's job); a non-loopback hostname
// is refused. Launch happens only after preflight passes (binary present +
// version matches pin). No launch is faked: failures raise/return errors.

import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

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
