// OA-9 (owner-approved 2026-12-20): live execution sandbox runners for the
// six-gate pipeline — real local command execution, fail-closed, $0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, symlinkSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLiveRunners, buildRunManifest, manifestFingerprint, checkManifestDrift, removeRetainedWorkdir, scanWorkdirEscapes, probeNetworkIsolation, probeNetworkIsolationMode, probePrlimit } from "../src/v1-live-runners.mjs";
import { openV1MemoryStore, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { enqueueTask, claimNextTask } from "../src/v1-runtime.mjs";
import { runPatchPipeline } from "../src/v1-patch-pipeline.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";

// Synthetic fixture "repo": a tiny ESM package with a real node:test suite.
function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "ioais-lr-"));
  const baseline = join(root, "baseline");
  mkdirSync(join(baseline, "src"), { recursive: true });
  mkdirSync(join(baseline, "test"), { recursive: true });
  writeFileSync(join(baseline, "package.json"), JSON.stringify({ name: "fixture", type: "module" }));
  writeFileSync(join(baseline, "src", "math.mjs"), "export function add(a, b) { return a + b; }\n");
  writeFileSync(join(baseline, "test", "math.test.mjs"),
    'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/math.mjs";\ntest("add works", () => { assert.equal(add(2, 2), 4); });\n');
  return { root, baseline };
}

const baseCommands = {
  typecheck: { command: "node", args: ["--check", "src/math.mjs"] },
  tests: { command: "node", args: ["--test", "test/math.test.mjs"] },
  verifier: { command: "node", args: ["--test", "test/math.test.mjs"] },
};

const goodPatch = { files: [
  { path: "src/math.mjs", content: "export function add(a, b) { return a + b; }\nexport function sub(a, b) { return a - b; }\n" },
  { path: "test/math.test.mjs", content:
    'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add, sub } from "../src/math.mjs";\ntest("add works", () => { assert.equal(add(2, 2), 4); });\ntest("sub works", () => { assert.equal(sub(5, 3), 2); });\n' },
] };

test("live runners: tests gate executes the real suite in a fresh sandbox and passes", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  const out = runners.tests({ taskId: "t1", patch: goodPatch });
  assert.equal(out.passed, true, JSON.stringify(out));
  assert.match(out.output ?? "", /pass 2/);
  rmSync(root, { recursive: true, force: true });
});

test("live runners: a patch that breaks the suite FAILS the gate (real execution, not mocked)", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  const broken = { files: [
    { path: "src/math.mjs", content: "export function add(a, b) { return a + b + 1; }\n" },
    { path: "test/math.test.mjs", content:
      'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/math.mjs";\ntest("add works", () => { assert.equal(add(2, 2), 4); });\n' },
  ] };
  const out = runners.tests({ taskId: "t2", patch: broken });
  assert.equal(out.passed, false);
  assert.equal(out.code, "COMMAND_FAILED");
  rmSync(root, { recursive: true, force: true });
});

test("live runners: typecheck gate runs node --check; syntax errors fail", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  assert.equal(runners.typecheck({ taskId: "t3", patch: goodPatch }).passed, true);
  const badSyntax = { files: [{ path: "src/math.mjs", content: "export function add( {{{ \n" }] };
  const out = runners.typecheck({ taskId: "t3b", patch: badSyntax });
  assert.equal(out.passed, false);
  assert.equal(out.code, "COMMAND_FAILED");
  rmSync(root, { recursive: true, force: true });
});

test("live runners: path escape is refused (sandbox never writes outside the workdir)", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  const evil = { files: [{ path: "../evil.mjs", content: "export const x = 1;" }] };
  const out = runners.tests({ taskId: "t4", patch: evil });
  assert.equal(out.passed, false);
  assert.equal(out.code, "VALIDATION_ERROR");
  assert.equal(existsSync(join(root, "evil.mjs")), false, "no file written outside the sandbox");
  rmSync(root, { recursive: true, force: true });
});

test("live runners: secret-shaped command output never leaves the sandbox", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  const leaky = { files: [{ path: "test/math.test.mjs", content:
    'import test from "node:test";\ntest("leak", () => { console.log("credential sk-1234567890abcdefghij printed"); });\n' }] };
  const out = runners.tests({ taskId: "t5", patch: leaky });
  assert.equal(out.passed, false);
  assert.equal(out.code, "RUNNER_OUTPUT_SECRET");
  assert.ok(!(out.message ?? "").includes("sk-1234567890"), "secret must not appear in the returned message");
  rmSync(root, { recursive: true, force: true });
});

test("live runners: hard timeout kills runaway commands (fail-closed)", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox"), timeoutMs: 300 });
  const slow = { files: [{ path: "test/math.test.mjs", content:
    'import test from "node:test";\ntest("slow", async () => { await new Promise((r) => setTimeout(r, 5000)); });\n' }] };
  const out = runners.tests({ taskId: "t6", patch: slow });
  assert.equal(out.passed, false);
  assert.equal(out.code, "RUNNER_TIMEOUT");
  rmSync(root, { recursive: true, force: true });
});

test("live runners: sandbox env is allowlisted — inherited process secrets do not reach commands", () => {
  const { root, baseline } = makeFixture();
  process.env.IOAIS_LR_LEAK = "leak-me-do-not-run";
  const runners = createLiveRunners({
    baselineDir: baseline,
    commands: { tests: { command: "node", args: ["probe.mjs"] } },
    baseDir: join(root, "sandbox"),
  });
  const probe = { files: [{ path: "probe.mjs", content: "console.log('env says: ' + (process.env.IOAIS_LR_LEAK ?? 'none'));\n" }] };
  const out = runners.tests({ taskId: "t7", patch: probe });
  assert.equal(out.passed, true, JSON.stringify(out));
  assert.match(out.output, /env says: none/);
  assert.ok(!out.output.includes("leak-me-do-not-run"), "inherited env var must be stripped");
  delete process.env.IOAIS_LR_LEAK;
  rmSync(root, { recursive: true, force: true });
});

test("live runners: unconfigured command fails closed (RUNNER_NOT_CONFIGURED)", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: { typecheck: baseCommands.typecheck }, baseDir: join(root, "sandbox") });
  const out = runners.tests({ taskId: "t8", patch: goodPatch });
  assert.equal(out.passed, false);
  assert.equal(out.code, "RUNNER_NOT_CONFIGURED");
  rmSync(root, { recursive: true, force: true });
});

test("live runners: diffs without full content are refused (no guess-application)", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  const diffOnly = { files: [{ path: "src/math.mjs", diff: "--- a\n+++ b\n+export const x = 1;" }] };
  const out = runners.tests({ taskId: "t9", patch: diffOnly });
  assert.equal(out.passed, false);
  assert.equal(out.code, "PATCH_CONTENT_REQUIRED");
  rmSync(root, { recursive: true, force: true });
});

test("live runners: repository tree is never modified by sandboxed runs", () => {
  const { root, baseline } = makeFixture();
  const before = readFileSync(join(baseline, "src", "math.mjs"), "utf8");
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  runners.tests({ taskId: "t10", patch: goodPatch });
  runners.typecheck({ taskId: "t10b", patch: goodPatch });
  assert.equal(readFileSync(join(baseline, "src", "math.mjs"), "utf8"), before, "baseline untouched");
  rmSync(root, { recursive: true, force: true });
});

test("live runners end-to-end: six-gate pipeline COMPLETES with real execution at gates 3/4/6", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox") });
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  enqueueTask(db, { id: "task-live", title: "live pipeline task", capability: "coding", dataClass: "D1_INTERNAL", now: NOW });
  const claim = claimNextTask(db, { workerId: "wrk-live", principalId: "principal-worker", capabilities: ["*"], now: NOW + 1 });
  assert.equal(claim.claimed, true);
  const result = runPatchPipeline(db, {
    taskId: "task-live", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: goodPatch, allowedPaths: ["src/", "test/"], runners,
    verifierPrincipal: "principal-verifier", now: NOW + 2,
  });
  assert.equal(result.status, "completed", JSON.stringify(result));
  const gates = Object.fromEntries(result.gates.map((g) => [g.gate, g]));
  assert.equal(gates.typecheck.passed, true);
  assert.equal(gates.tests.passed, true);
  assert.equal(gates.verifier.passed, true, "verifier re-ran independently in its own sandbox");
  assert.ok(result.evidence_id?.startsWith("evd-"));
  rmSync(root, { recursive: true, force: true });
});

test("live runners end-to-end: a breaking patch DEAD-LETTERS at the tests gate (real failure, real cap)", () => {
  const { root, baseline } = makeFixture();
  const runners = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox"), timeoutMs: 60000 });
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
  enqueueTask(db, { id: "task-live-dl", title: "dead-letter task", capability: "coding", dataClass: "D1_INTERNAL", now: NOW });
  const claim = claimNextTask(db, { workerId: "wrk-live", principalId: "principal-worker", capabilities: ["*"], now: NOW + 1 });
  const broken = { files: [
    { path: "src/math.mjs", content: "export function add(a, b) { return a + b + 1; }\n" },
    { path: "test/math.test.mjs", content:
      'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/math.mjs";\ntest("add works", () => { assert.equal(add(2, 2), 4); });\n' },
  ] };
  const result = runPatchPipeline(db, {
    taskId: "task-live-dl", leaseId: claim.lease.leaseId, fencingEpoch: claim.lease.fencingEpoch,
    patch: broken, allowedPaths: ["src/", "test/"], runners,
    verifierPrincipal: "principal-verifier", maxRetries: 1, now: NOW + 2,
  });
  assert.equal(result.status, "dead_lettered");
  assert.equal(result.failed_gate, "tests");
  assert.ok(result.dead_letter, "dead-letter record created");
  rmSync(root, { recursive: true, force: true });
});

// --- P5 (Batch 1): environment parity manifests ---------------------------

test("P5 manifest: deterministic fingerprint; timeout change flips it", () => {
  const { root, baseline } = makeFixture();
  try {
    const a = buildRunManifest({ cmd: baseCommands.tests, timeoutMs: 120_000, baselineDir: baseline });
    const b = buildRunManifest({ cmd: baseCommands.tests, timeoutMs: 120_000, baselineDir: baseline });
    assert.equal(manifestFingerprint(a), manifestFingerprint(b));
    const c = buildRunManifest({ cmd: baseCommands.tests, timeoutMs: 60_000, baselineDir: baseline });
    assert.notEqual(manifestFingerprint(a), manifestFingerprint(c));
    assert.deepEqual(a.envKeys, ["HOME", "LANG", "NODE_ENV", "PATH"]);
    assert.equal(a.lockfileHash, null, "no lockfile in fixture baseline");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("P5 manifest: secret env VALUES never enter the manifest or fingerprint inputs", () => {
  const { root, baseline } = makeFixture();
  const prev = process.env.OAIS_P5_CANARY_SECRET;
  process.env.OAIS_P5_CANARY_SECRET = "canary-value-must-not-leak-9f3b";
  try {
    const m = buildRunManifest({ cmd: baseCommands.tests, timeoutMs: 1000, baselineDir: baseline });
    assert.ok(!JSON.stringify(m).includes("canary-value-must-not-leak-9f3b"), "value absent from manifest");
    assert.ok(!m.envKeys.includes("OAIS_P5_CANARY_SECRET"), "non-allowlisted key absent");
  } finally {
    if (prev === undefined) delete process.env.OAIS_P5_CANARY_SECRET; else process.env.OAIS_P5_CANARY_SECRET = prev;
    rmSync(root, { recursive: true, force: true });
  }
});

test("P5 manifest: lockfileHash present (64 hex) when package-lock.json exists", () => {
  const { root, baseline } = makeFixture();
  try {
    writeFileSync(join(baseline, "package-lock.json"), "{\"lockfileVersion\":3}\n");
    const m = buildRunManifest({ cmd: baseCommands.tests, timeoutMs: 1000, baselineDir: baseline });
    assert.match(m.lockfileHash ?? "", /^[0-9a-f]{64}$/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("P5 drift: runner results carry manifest+fingerprint; mismatch warns with changedKeys (warn phase, run still executes)", () => {
  const { root, baseline } = makeFixture();
  try {
    const plain = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s1") });
    const out = plain.tests({ taskId: "p5-1", patch: goodPatch });
    assert.equal(out.passed, true);
    assert.ok(out.manifest && out.envFingerprint, "manifest + fingerprint attached");
    assert.equal(manifestFingerprint(out.manifest), out.envFingerprint);

    const drifted = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s2"), timeoutMs: 999_000, expectedEnvFingerprint: out.envFingerprint });
    const out2 = drifted.tests({ taskId: "p5-2", patch: goodPatch });
    assert.equal(out2.passed, true, "warn phase: drift does not fail the run");
    assert.equal(out2.envDrift.drift, true);
    assert.equal(out2.envDrift.expected, out.envFingerprint);

    const same = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s3"), expectedEnvFingerprint: out.manifest });
    const out3 = same.tests({ taskId: "p5-3", patch: goodPatch });
    assert.equal(out3.envDrift.drift, false, "identical manifest → no drift");
    assert.deepEqual(out3.envDrift.changedKeys, []);

    const d = checkManifestDrift(out.manifest, { ...out.manifest, timeoutMs: 1 });
    assert.equal(d.drift, true);
    assert.deepEqual(d.changedKeys, ["timeoutMs"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("P3 worktree retention: failed run retains workdir for forensics (retainOnFailure); passing run cleans up; FINALIZING removal works", () => {
  const { root, baseline } = makeFixture();
  try {
    const retaining = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "sandbox"), retainOnFailure: true });
    const broken = { files: [{ path: "src/math.mjs", content: "export function add(a, b) { return a + b + 1; }\n" }] };
    const failed = retaining.tests({ taskId: "p3-retain", patch: broken });
    assert.equal(failed.passed, false);
    assert.ok(failed.workdirRetained, "failed run retains its workdir");
    assert.ok(existsSync(join(failed.workdirRetained, "src", "math.mjs")), "retained tree exists on disk");
    assert.match(readFileSync(join(failed.workdirRetained, "src", "math.mjs"), "utf8"), /a \+ b \+ 1/, "retained tree carries the failing patch");
    assert.equal(removeRetainedWorkdir(failed.workdirRetained), true, "FINALIZING cleanup");
    assert.equal(existsSync(failed.workdirRetained), false);

    const ok = retaining.tests({ taskId: "p3-clean", patch: goodPatch });
    assert.equal(ok.passed, true);
    assert.equal(ok.workdirRetained, undefined, "passing runs never retain");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// --- P14 (Batch 1): sandbox depth -------------------------------------------

test("P14 escape scan: escaping symlink + setuid flagged; internal symlink and top-level node_modules skipped", () => {
  const root = mkdtempSync(join(tmpdir(), "ioais-p14scan-"));
  try {
    const work = join(root, "work");
    mkdirSync(join(work, "src"), { recursive: true });
    writeFileSync(join(work, "src", "ok.mjs"), "export const x = 1;\n");
    writeFileSync(join(root, "outside.txt"), "secret\n");
    symlinkSync(join(root, "outside.txt"), join(work, "src", "escape.mjs"));
    symlinkSync(join(work, "src", "ok.mjs"), join(work, "src", "inner.mjs"));
    symlinkSync(join(root, "outside.txt"), join(work, "node_modules"), "dir");
    writeFileSync(join(work, "src", "suid.sh"), "#!/bin/sh\n");
    chmodSync(join(work, "src", "suid.sh"), 0o4755);
    const hits = scanWorkdirEscapes(work);
    const kinds = hits.map((h) => `${h.kind}:${h.path}`).sort();
    assert.ok(kinds.some((k) => k.startsWith("symlink_escape:src/escape.mjs")), JSON.stringify(hits));
    assert.ok(kinds.some((k) => k.startsWith("setuid_or_setgid:src/suid.sh")));
    assert.ok(!hits.some((h) => h.path.includes("inner.mjs")), "internal symlink is fine");
    assert.ok(!hits.some((h) => h.path === "node_modules"), "top-level node_modules symlink is the intentional one");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("P14 limits: prlimit wrapper applied and reported; CPU hog is killed by quota (not by host timeout)", () => {
  const { root, baseline } = makeFixture();
  try {
    if (!probePrlimit()) {
      const r = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s0"), limits: { cpuSeconds: 1 } });
      const out = r.tests({ taskId: "p14-nolimit", patch: goodPatch });
      assert.equal(out.code, "SANDBOX_CONTROL_UNAVAILABLE", "requested-but-unavailable limits fail closed");
      return;
    }
    const limited = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s1"), limits: { cpuSeconds: 10 } });
    const ok = limited.tests({ taskId: "p14-ok", patch: goodPatch });
    assert.equal(ok.passed, true, JSON.stringify(ok.message));
    assert.equal(ok.isolation.limitsApplied.cpuSeconds, 10);
    assert.equal(ok.isolation.limitsApplied.wrapper, "prlimit");
    assert.equal(ok.manifest.limits.cpuSeconds, 10, "limits recorded in P5 manifest");

    const hogCmds = { tests: { command: "node", args: ["src/hog.mjs"] } };
    const hogRunners = createLiveRunners({ baselineDir: baseline, commands: hogCmds, baseDir: join(root, "s2"), timeoutMs: 15_000, limits: { cpuSeconds: 1 } });
    const t0 = Date.now();
    const hog = hogRunners.tests({ taskId: "p14-hog", patch: { files: [{ path: "src/hog.mjs", content: "while (true) {}\n" }] } });
    const elapsed = Date.now() - t0;
    assert.equal(hog.passed, false);
    assert.ok(elapsed < 10_000, `CPU quota killed the hog well before the 15s timeout (elapsed ${elapsed}ms)`);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("P14 process isolation: grandchild process dies with the timed-out run (process-group kill)", () => {
  const { root, baseline } = makeFixture();
  const pidPath = join(root, "gc.pid");
  try {
    const gcCmds = { tests: { command: "node", args: ["src/gc.mjs"] } };
    const runners = createLiveRunners({ baselineDir: baseline, commands: gcCmds, baseDir: join(root, "sandbox"), timeoutMs: 900 });
    const script = [
      'import { spawn } from "node:child_process";',
      'import { writeFileSync } from "node:fs";',
      'const gc = spawn("sleep", ["30"], { stdio: "ignore" });',
      `writeFileSync(${JSON.stringify(pidPath)}, String(gc.pid));`,
      "await new Promise((r) => setTimeout(r, 60000));",
      "",
    ].join("\n");
    const out = runners.tests({ taskId: "p14-gc", patch: { files: [{ path: "src/gc.mjs", content: script }] } });
    assert.equal(out.passed, false);
    assert.equal(out.code, "RUNNER_TIMEOUT");
    const pid = Number(readFileSync(pidPath, "utf8"));
    assert.ok(Number.isInteger(pid) && pid > 0);
    // Poll briefly: a killed-but-unreaped zombie still answers kill(pid, 0).
    let alive = true;
    for (let i = 0; i < 20 && alive; i++) {
      try { process.kill(pid, 0); } catch { alive = false; break; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
    if (alive) { try { process.kill(pid, "SIGKILL"); } catch {} }
    assert.equal(alive, false, `grandchild ${pid} must not survive the run`);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("P14 network honesty: required mode enforces or refuses fail-closed; best-effort flags fallback (host-probed, conditional)", () => {
  const { root, baseline } = makeFixture();
  try {
    const available = probeNetworkIsolation();
    const required = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s1"), networkIsolation: "required" });
    const out = required.tests({ taskId: "p14-net", patch: goodPatch });
    if (available) {
      assert.equal(out.passed, true, JSON.stringify(out.message));
      assert.equal(out.isolation.network, "enforced");
      assert.equal(out.isolation.via, probeNetworkIsolationMode(), "enforcement mechanism recorded (plain -n or userns -Urn)");
      assert.equal(out.manifest.network.enforced, true);
      assert.equal(out.manifest.network.via, probeNetworkIsolationMode());
    } else {
      assert.equal(out.passed, false);
      assert.equal(out.code, "SANDBOX_CONTROL_UNAVAILABLE");
      assert.equal(out.isolation.network, "unavailable-fallback");
    }
    const bestEffort = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s2"), networkIsolation: "best-effort" });
    const out2 = bestEffort.tests({ taskId: "p14-net2", patch: goodPatch });
    assert.equal(out2.passed, true);
    assert.equal(out2.isolation.network, available ? "enforced" : "unavailable-fallback", "fallback is flagged, never silent");
    assert.equal(out2.isolation.mode, "best-effort");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("P5 enforce-pin: drift refuses before execution (ENV_DRIFT_REFUSED); matching pin runs", () => {
  const { root, baseline } = makeFixture();
  try {
    const plain = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s1") });
    const ref = plain.tests({ taskId: "pin-ref", patch: goodPatch });
    assert.equal(ref.passed, true, JSON.stringify(ref.message ?? ""));

    const enforcing = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s2"), timeoutMs: 999_000, expectedEnvFingerprint: ref.envFingerprint, enforceEnvPin: true });
    const refused = enforcing.tests({ taskId: "pin-refuse", patch: goodPatch });
    assert.equal(refused.passed, false);
    assert.equal(refused.code, "ENV_DRIFT_REFUSED");
    assert.equal(refused.envDrift.drift, true);

    const pinned = createLiveRunners({ baselineDir: baseline, commands: baseCommands, baseDir: join(root, "s3"), expectedEnvFingerprint: ref.manifest, enforceEnvPin: true });
    const ok = pinned.tests({ taskId: "pin-ok", patch: goodPatch });
    assert.equal(ok.passed, true, JSON.stringify(ok.message ?? ""));
    assert.equal(ok.envDrift.drift, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
