// v1-live-runners.mjs — OA-9 (owner-approved 2026-12-20): LIVE execution
// runners for the six-gate pipeline (typecheck / tests / verifier gates).
//
// Sandbox model (fail-closed throughout; $0 — local execution only):
//   - Every run materializes the patch into a FRESH temp workdir (mkdtemp
//     under the configured baseDir). The repository tree is never modified.
//   - Baseline files are copied from `baselineDir`; node_modules is symlinked
//     when present (read-only use). Patch paths may not escape the workdir.
//   - Only pre-configured whitelisted commands run (argv arrays, shell:false —
//     no shell interpolation, no injection surface).
//   - Environment is allowlisted (PATH/LANG/NODE_ENV + HOME=workdir):
//     inherited secrets never reach the sandboxed command.
//   - Hard timeout; stdout/stderr are secret-scanned and truncated before
//     leaving the sandbox; any unexpected condition fails closed.
//   - P14 (Batch 1): optional prlimit resource limits (fail-closed when
//     requested but unavailable), `unshare -n` network isolation when the
//     host permits (mode "required" refuses fail-closed otherwise; every
//     result carries the isolation honesty matrix), detached process-group
//     execution with group kill (no orphaned grandchildren), and a post-run
//     escape scan (escaping symlinks / setuid files / non-regular entries).
//   - The verifier runner gets its OWN fresh sandbox + execution (independent
//     re-run, never a rubber stamp of the tests gate).
//
// Runner contract matches runInjectableGate: ({taskId, patch, ...}) =>
// { passed: true, output } | { passed: false, code, message }.
import { mkdtempSync, mkdirSync, cpSync, rmSync, existsSync, symlinkSync, writeFileSync, readFileSync, readdirSync, lstatSync, readlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, dirname, resolve, isAbsolute } from "node:path";
import { v1Error, redactSafe, scanSecretsV1, sha256Json } from "./contracts.mjs";

const BASELINE_ENTRIES = ["src", "test", "scripts", "migrations", "package.json", "tsconfig.json"];

// --- P5 environment parity manifests (Batch 1, 2026-12-21; record + warn
// phase — enforcement pinning is a later owner gate). The manifest records
// WHICH environment a run happened in, deterministically hashed into an
// env-fingerprint so drift is visible. Env VALUES are never recorded (keys
// only): secrets cannot leak into evidence through the manifest.
export const MANIFEST_VERSION = 1;
const ENV_KEYS = ["HOME", "LANG", "NODE_ENV", "PATH"];

export function buildRunManifest({ cmd = null, timeoutMs, baselineDir, nodeVersion = process.version, platform = process.platform, arch = process.arch, limits = null, network = null } = {}) {
  let lockfileHash = null;
  if (baselineDir) {
    const lockPath = join(baselineDir, "package-lock.json");
    if (existsSync(lockPath)) {
      try { lockfileHash = createHash("sha256").update(readFileSync(lockPath, "utf8")).digest("hex"); } catch { lockfileHash = null; }
    }
  }
  return {
    manifestVersion: MANIFEST_VERSION,
    runner: "v1-live-runners",
    nodeVersion,
    platform,
    arch,
    envKeys: [...ENV_KEYS],
    command: cmd?.command ?? null,
    args: cmd?.args ?? [],
    timeoutMs: timeoutMs ?? null,
    baselineEntries: baselineDir ? BASELINE_ENTRIES.filter((e) => existsSync(join(baselineDir, e))) : [],
    lockfileHash,
    // P14 controls in effect for this run (honesty matrix, see isolationInfo)
    limits: limits ?? { cpuSeconds: null, fileSizeBytes: null },
    network: network ?? { mode: "required", enforced: false },
  };
}

export function manifestFingerprint(manifest) {
  return sha256Json(manifest);
}

// Drift check (warn phase): expected may be a fingerprint string or a whole
// manifest. changedKeys lists top-level fields that differ (manifest-object
// form only). Never throws — drift is reported, not fatal, in this phase.
export function checkManifestDrift(manifest, expected) {
  const actual = manifestFingerprint(manifest);
  if (expected === null || expected === undefined) return { drift: false, expected: null, actual, changedKeys: [] };
  if (typeof expected === "string") return { drift: expected !== actual, expected, actual, changedKeys: [] };
  const keys = new Set([...Object.keys(manifest ?? {}), ...Object.keys(expected ?? {})]);
  const changedKeys = [...keys].filter((k) => sha256Json(manifest?.[k] ?? null) !== sha256Json(expected?.[k] ?? null)).sort();
  return { drift: changedKeys.length > 0, expected: manifestFingerprint(expected), actual, changedKeys };
}

// --- P14 sandbox depth (Batch 1, owner-approved 2026-12-21) ---------------
// Honesty matrix, probed at runtime — never silently downgraded:
//   resource limits   enforced via prlimit wrapper when requested;
//                     requested-but-unavailable = fail-closed refusal.
//   network isolation enforced via `unshare -n` when the host permits;
//                     mode "required" refuses fail-closed when unavailable,
//                     mode "best-effort" runs with isolation.network =
//                     "unavailable-fallback" loudly flagged in every result.
//   process isolation child runs detached (own process group); after the
//                     run the whole group is SIGKILLed — no orphaned
//                     grandchildren survive a timeout or completion.
//   escape detection  post-run workdir scan: symlinks escaping the workdir,
//                     setuid/setgid files, and non-regular entries fail the run.
let _prlimitOk = null;
let _unshareNetOk = null;

export function probePrlimit() {
  if (_prlimitOk === null) {
    try { _prlimitOk = spawnSync("prlimit", ["--version"], { encoding: "utf8" }).status === 0; }
    catch { _prlimitOk = false; }
  }
  return _prlimitOk;
}

export function probeNetworkIsolation() {
  return probeNetworkIsolationMode() !== null;
}

let _unshareNetMode = undefined;
// Prefer plain `unshare -n` (needs CAP_SYS_ADMIN); fall back to the
// user-namespace form `unshare -Urn` which unprivileged users can use
// (verified live 2026-12-21 on this VM: uid 1000, `-n` denied, `-Urn` OK).
export function probeNetworkIsolationMode() {
  if (_unshareNetMode === undefined) {
    try {
      if (spawnSync("unshare", ["-n", "true"], { encoding: "utf8" }).status === 0) _unshareNetMode = "-n";
      else if (spawnSync("unshare", ["-Urn", "true"], { encoding: "utf8" }).status === 0) _unshareNetMode = "-Urn";
      else _unshareNetMode = null;
    } catch { _unshareNetMode = null; }
  }
  return _unshareNetMode;
}

export function scanWorkdirEscapes(work, { skipTop = ["node_modules"] } = {}) {
  const hits = [];
  if (!work || !existsSync(work)) return hits;
  const root = resolve(work);
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const rel = ent.name;
      const full = join(dir, rel);
      if (depth === 0 && skipTop.includes(rel)) continue; // intentional node_modules symlink
      let st;
      try { st = lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink()) {
        let target = null;
        try { target = resolve(dir, readlinkSync(full)); } catch { target = null; }
        if (target === null || !(target === root || target.startsWith(root + "/"))) {
          hits.push({ path: full.slice(root.length + 1), kind: "symlink_escape" });
        }
        continue; // never descend through symlinks
      }
      if (st.isDirectory()) { walk(full, depth + 1); continue; }
      if (!st.isFile()) { hits.push({ path: full.slice(root.length + 1), kind: "non_regular_entry" }); continue; }
      if ((st.mode & 0o6000) !== 0) hits.push({ path: full.slice(root.length + 1), kind: "setuid_or_setgid" });
      if (hits.length >= 20) return;
    }
  };
  walk(root, 0);
  return hits;
}

function safeWorkPath(workdir, p) {
  const s = String(p ?? "");
  if (!s || isAbsolute(s) || s.split("/").includes("..")) {
    throw v1Error("VALIDATION_ERROR", `unsafe patch path refused: ${s.slice(0, 120)}`);
  }
  const dest = join(workdir, s);
  if (!resolve(dest).startsWith(resolve(workdir) + "/")) {
    throw v1Error("VALIDATION_ERROR", `patch path escapes sandbox: ${s.slice(0, 120)}`);
  }
  return dest;
}

function materialize({ patch, baselineDir, baseDir, nodeModules }) {
  if (!existsSync(baselineDir)) throw v1Error("NOT_CONFIGURED", `baselineDir not found: ${baselineDir}`);
  const work = mkdtempSync(join(baseDir, "run-"));
  for (const entry of BASELINE_ENTRIES) {
    const src = join(baselineDir, entry);
    if (existsSync(src)) cpSync(src, join(work, entry), { recursive: true });
  }
  if (nodeModules) {
    const nm = join(baselineDir, "node_modules");
    if (existsSync(nm)) { try { symlinkSync(nm, join(work, "node_modules"), "dir"); } catch { /* best-effort */ } }
  }
  try {
    for (const file of patch?.files ?? []) {
      // Live execution requires FULL file content; diffs are not applied
      // without a real applier (fail closed rather than run a guess).
      if (file?.content === undefined || file?.content === null) {
        throw v1Error("PATCH_CONTENT_REQUIRED", `patch file ${String(file?.path ?? "?").slice(0, 80)} carries no full content; live runners do not apply diffs`);
      }
      const dest = safeWorkPath(work, file.path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, String(file.content), "utf8");
    }
  } catch (e) {
    rmSync(work, { recursive: true, force: true }); // never leak a half-materialized workdir
    throw e;
  }
  return work;
}

function runInSandbox({ work, cmd, timeoutMs, maxOutputBytes }) {
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    LANG: "C.UTF-8",
    NODE_ENV: "test",
    HOME: work,
  };
  let r;
  try {
    // P14: detached=true puts the child in its own process group so the
    // whole tree (including grandchildren) can be killed after exit/timeout.
    r = spawnSync(cmd.command, cmd.args ?? [], { cwd: work, timeout: timeoutMs, encoding: "utf8", shell: false, env, maxBuffer: maxOutputBytes * 8, detached: true });
  } catch (e) {
    return { passed: false, code: "RUNNER_SPAWN_ERROR", message: redactSafe(String(e.message ?? ""), { maxLen: 200 }) };
  }
  // P14 process isolation: SIGKILL any survivors in the child's group.
  if (r.pid) { try { process.kill(-r.pid, "SIGKILL"); } catch { /* group already gone */ } }
  // P14 escape detection takes precedence over outcome reporting.
  const escapes = scanWorkdirEscapes(work);
  if (escapes.length) {
    return { passed: false, code: "RUNNER_ESCAPE_DETECTED", message: `${escapes.length} escape hit(s) in workdir after run (first: ${escapes[0].kind} ${escapes[0].path}); output withheld` };
  }
  if (r.error || r.signal) {
    const timedOut = r.signal === "SIGTERM" || r.signal === "SIGKILL" || r.error?.code === "ETIMEDOUT";
    return {
      passed: false,
      code: timedOut ? "RUNNER_TIMEOUT" : "RUNNER_SPAWN_ERROR",
      message: redactSafe(timedOut ? `command exceeded ${timeoutMs}ms; killed` : String(r.error?.message ?? r.signal ?? ""), { maxLen: 200 }),
    };
  }
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const hits = scanSecretsV1(out);
  if (hits.length) {
    // Output never leaves the sandbox when it carries secret-shaped content.
    return { passed: false, code: "RUNNER_OUTPUT_SECRET", message: `${hits.length} secret-shaped hit(s) in command output — redacted, not returned` };
  }
  if (r.status !== 0) {
    return { passed: false, code: "COMMAND_FAILED", message: redactSafe(`exit ${r.status}: ${out.slice(-400)}`, { maxLen: 300 }) };
  }
  return { passed: true, output: redactSafe(out.slice(0, maxOutputBytes), { maxLen: maxOutputBytes }) };
}

/**
 * createLiveRunners({ baselineDir, commands, timeoutMs, maxOutputBytes, baseDir, nodeModules, expectedEnvFingerprint, retainOnFailure })
 * commands: { typecheck?: {command, args}, tests?: {command, args}, verifier?: {command, args} }
 * Returns runner functions for runPatchPipeline({ runners }).
 * Every result carries { manifest, envFingerprint } (P5); when
 * expectedEnvFingerprint is set, results also carry envDrift (warn phase).
 * With retainOnFailure (P3), failed runs keep their workdir and the result
 * carries workdirRetained; call removeRetainedWorkdir() at FINALIZING.
 */

// FINALIZING cleanup for a retained workdir (P3). Caller-owned path.
export function removeRetainedWorkdir(workdir) {
  if (!workdir || typeof workdir !== "string") return false;
  rmSync(workdir, { recursive: true, force: true });
  return true;
}
export function createLiveRunners(config = {}) {
  const {
    baselineDir = null,
    commands = {},
    timeoutMs = 120_000,
    maxOutputBytes = 20_000,
    baseDir = "/data/tmp/opencode/ioais-sandbox",
    nodeModules = true,
    expectedEnvFingerprint = null,
    retainOnFailure = false,
    enforceEnvPin = false,
    limits = {},
    // Owner gate (2026-12-21): fail-closed. "required" refuses runs when the
    // host cannot enforce network isolation; "best-effort" opts into the
    // loud unavailable-fallback flag instead (tests/dev hosts).
    networkIsolation = "required",
  } = config;
  if (!baselineDir) throw v1Error("VALIDATION_ERROR", "baselineDir required");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100) throw v1Error("VALIDATION_ERROR", "timeoutMs must be an integer >= 100");
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 100) throw v1Error("VALIDATION_ERROR", "maxOutputBytes must be an integer >= 100");
  if (!["required", "best-effort"].includes(networkIsolation)) throw v1Error("VALIDATION_ERROR", `networkIsolation must be "required" or "best-effort", got ${String(networkIsolation).slice(0, 40)}`);
  mkdirSync(baseDir, { recursive: true });

  // P14 honesty matrix (probed once per runner set, reported on every result)
  const netMode = probeNetworkIsolationMode();
  const netAvailable = netMode !== null;
  const networkEnforced = netAvailable;
  const limitsRequested = limits?.cpuSeconds != null || limits?.fileSizeBytes != null;
  const prlimitOk = limitsRequested ? probePrlimit() : false;
  const isolationInfo = {
    network: networkEnforced ? "enforced" : "unavailable-fallback",
    enforced: networkEnforced,
    via: netMode,
    mode: networkIsolation,
    limitsApplied: {
      cpuSeconds: limits?.cpuSeconds ?? null,
      fileSizeBytes: limits?.fileSizeBytes ?? null,
      wrapper: limitsRequested ? "prlimit" : null,
    },
  };
  const wrapCommand = (cmd) => {
    let eff = { command: cmd.command, args: [...(cmd.args ?? [])] };
    if (limitsRequested) {
      const flags = [];
      if (limits.cpuSeconds != null) flags.push(`--cpu=${limits.cpuSeconds}`);
      if (limits.fileSizeBytes != null) flags.push(`--fsize=${limits.fileSizeBytes}`);
      eff = { command: "prlimit", args: [...flags, eff.command, ...eff.args] };
    }
    if (networkEnforced) eff = { command: "unshare", args: [netMode, eff.command, ...eff.args] };
    return eff;
  };

  const make = (gate) => ({ patch }) => {
    const cmd = commands[gate];
    const manifest = buildRunManifest({ cmd: cmd?.command ? cmd : null, timeoutMs, baselineDir, limits: isolationInfo.limitsApplied, network: { mode: networkIsolation, enforced: networkEnforced, via: netMode } });
    const envFingerprint = manifestFingerprint(manifest);
    const attach = (r) => {
      const out = { ...r, manifest, envFingerprint, isolation: isolationInfo };
      if (expectedEnvFingerprint !== null && expectedEnvFingerprint !== undefined) {
        out.envDrift = checkManifestDrift(manifest, expectedEnvFingerprint);
      }
      return out;
    };
    if (!cmd || !cmd.command || !Array.isArray(cmd.args)) {
      return attach({ passed: false, code: "RUNNER_NOT_CONFIGURED", message: `gate ${gate}: no whitelisted command configured; fail-closed` });
    }
    // P14 fail-closed refusals: a REQUIRED control that the host cannot
    // provide refuses the run instead of silently degrading.
    if (networkIsolation === "required" && !netAvailable) {
      return attach({ passed: false, code: "SANDBOX_CONTROL_UNAVAILABLE", message: "network isolation required but `unshare -n` is unavailable on this host; fail-closed (P14)" });
    }
    if (limitsRequested && !prlimitOk) {
      return attach({ passed: false, code: "SANDBOX_CONTROL_UNAVAILABLE", message: "resource limits requested but prlimit is unavailable; fail-closed (P14)" });
    }
    // P5 enforce-pin phase: drift vs the pinned fingerprint REFUSES the run
    // before anything executes (warn-only remains the default).
    if (enforceEnvPin && expectedEnvFingerprint != null) {
      const drift = checkManifestDrift(manifest, expectedEnvFingerprint);
      if (drift.drift) {
        return attach({ passed: false, code: "ENV_DRIFT_REFUSED", message: `environment drift refused (enforce-pin): expected ${String(drift.expected).slice(0, 12)}… actual ${String(drift.actual).slice(0, 12)}…${drift.changedKeys.length ? ` changedKeys=[${drift.changedKeys.join(",")}]` : ""}` });
      }
    }
    let work = null;
    let retained = false;
    try {
      work = materialize({ patch, baselineDir, baseDir, nodeModules });
      const r = runInSandbox({ work, cmd: wrapCommand(cmd), timeoutMs, maxOutputBytes });
      // P3 worktree-per-task slice: on failure the run's workdir can be
      // RETAINED for forensics/release inspection (workdirRetained) instead
      // of being deleted; FINALIZING cleanup is removeRetainedWorkdir().
      if (!r.passed && retainOnFailure) {
        retained = true;
        return attach({ ...r, workdirRetained: work });
      }
      return attach(r);
    } catch (e) {
      return attach({ passed: false, code: e.code ?? "RUNNER_ERROR", message: redactSafe(String(e.message ?? ""), { maxLen: 200 }) });
    } finally {
      if (work && !retained) { try { rmSync(work, { recursive: true, force: true }); } catch { /* best-effort cleanup */ } }
    }
  };

  return {
    typecheck: make("typecheck"),
    tests: make("tests"),
    verifier: make("verifier"), // own fresh sandbox + own execution — independence by construction
  };
}
