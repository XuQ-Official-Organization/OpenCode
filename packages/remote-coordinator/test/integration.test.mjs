import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Ledger } from "../src/ledger.mjs";
import { createEncryptedBackup, verifyRestore, planRetention, decryptBytes } from "../src/backup.mjs";
import { buildLaunchPlan, createSupervisor } from "../src/supervisor.mjs";
import { validateEndpointConfig, routesIndependent } from "../src/ingress.mjs";

const T = 1_700_000_200_000;

// ---------- supervisor lifecycle (WS-01), spawn is an explicit test double ----------
function fakeChild(pid = 4242) {
  const handlers = {};
  return {
    pid,
    killed: null,
    on(ev, fn) { handlers[ev] = fn; },
    emitExit(code) { handlers.exit?.(code); },
    kill(sig) { this.killed = sig; if (sig === "SIGTERM") this.emitExit(0); },
  };
}

test("supervisor: refuses start when preflight fails; starts/stops/health/crash transitions", async () => {
  const plan = buildLaunchPlan({ binaryPath: "/opt/opencode", port: 4096 });
  const bad = createSupervisor({
    plan, spawnImpl: () => fakeChild(),
    preflightImpl: () => ({ ok: false, reason: "binary-missing" }),
  });
  assert.throws(() => bad.start(), /preflight failed: binary-missing/);
  assert.equal(bad.state, "STOPPED");

  const child = fakeChild();
  const sup = createSupervisor({
    plan,
    spawnImpl: () => child,
    preflightImpl: () => ({ ok: true, reported: "opencode 2.5.1" }),
    healthProbe: async () => ({ ok: true, status: 200 }),
  });
  assert.deepEqual(await sup.health(), { healthy: false, reason: "state:STOPPED" });
  const started = sup.start();
  assert.equal(started.ok, true);
  // audit 6.4: spawned is STARTING, never RUNNING, until readiness is probed
  assert.equal(sup.state, "STARTING");
  assert.equal(sup.ready, false);
  const readyNow = await sup.waitReady({ timeoutMs: 5_000, intervalMs: 10 });
  assert.equal(readyNow.ready, true);
  assert.equal(sup.state, "RUNNING");
  assert.equal(sup.ready, true);
  assert.deepEqual(await sup.health(), { healthy: true, status: 200 });

  // unexpected exit while RUNNING => CRASHED (crash detection), restart allowed from CRASHED
  child.emitExit(1);
  assert.equal(sup.state, "CRASHED");
  assert.ok(sup.events.some((e) => e.event === "process.crashed"));

  const child2 = fakeChild(4243);
  const sup2 = createSupervisor({
    plan, spawnImpl: () => child2,
    preflightImpl: () => ({ ok: true, reported: "opencode 2.5.1" }),
    healthProbe: async () => { throw new Error("connect ECONNREFUSED"); },
    shutdownGraceMs: 100,
  });
  sup2.start();
  assert.equal(sup2.state, "STARTING");
  const h = await sup2.health();
  assert.equal(h.healthy, false);
  assert.match(h.reason, /state:STARTING/);
  // readiness never succeeds -> waitReady times out fail-closed and kills child
  const wr = await sup2.waitReady({ timeoutMs: 60, intervalMs: 10 });
  assert.equal(wr.ready, false);
  assert.equal(wr.reason, "ready-timeout");
  assert.equal(child2.killed, "SIGTERM");
  assert.equal(sup2.state, "CRASHED");
  await sup2.stop();
  assert.equal(sup2.state, "STOPPED");
});

// ---------- retention (WS-13) ----------
test("retention: newest verified never pruned; expired pruned only beyond keepLatest", () => {
  const day = 24 * 60 * 60 * 1000;
  const manifests = [
    { snapshotId: "new", takenAt: T, restoreVerified: true },
    { snapshotId: "mid", takenAt: T - 2 * day, restoreVerified: true },
    { snapshotId: "old", takenAt: T - 60 * day, restoreVerified: true },
    { snapshotId: "ancient-unverified", takenAt: T - 90 * day, restoreVerified: false },
  ];
  const r = planRetention(manifests, { keepLatest: 2, ttlMs: 30 * day, now: T });
  assert.ok(r.keep.includes("new"));
  assert.ok(r.keep.includes("mid"));
  assert.ok(r.prune.includes("old"));
  assert.ok(r.prune.includes("ancient-unverified"));

  // single verified backup, however old, is never pruned
  const solo = planRetention(
    [{ snapshotId: "only", takenAt: T - 365 * day, restoreVerified: true }],
    { keepLatest: 3, ttlMs: day, now: T },
  );
  assert.deepEqual(solo.prune, []);
  assert.deepEqual(solo.keep, ["only"]);

  // Malformed inputs fail safe toward retention: nothing malformed is ever
  // planned for pruning, non-array input plans nothing, invalid keepLatest
  // degrades to keeping 1, invalid ttlMs never expires.
  assert.deepEqual(planRetention(null, { now: T }), { keep: [], prune: [], reasons: {} });
  const mixed = planRetention(
    [null, { snapshotId: "", takenAt: T }, { snapshotId: "bad-date", takenAt: Number.NaN }, ...manifests],
    { keepLatest: 2, ttlMs: 30 * day, now: T },
  );
  assert.ok(!mixed.prune.includes("bad-date"));
  assert.ok(mixed.prune.includes("old"));
  const nanKeep = planRetention(manifests, { keepLatest: Number.NaN, ttlMs: 30 * day, now: T });
  assert.ok(nanKeep.keep.includes("new")); // newest-verified invariant survives malformed keepLatest
  const nanTtl = planRetention(manifests, { keepLatest: 2, ttlMs: Number.NaN, now: T });
  assert.ok(!nanTtl.prune.includes("old")); // invalid TTL never expires anything
});

// ---------- ingress (WS-09) ----------
test("ingress validation: https+auth+loopback required; public/plaintext refused", () => {
  const good = validateEndpointConfig({ scheme: "https", hostname: "tunnel.example", authRequired: true, daemonBind: "loopback", stableDomain: "oc.example.com" });
  assert.equal(good.ok, true);

  const pub = validateEndpointConfig({ scheme: "https", hostname: "h", authRequired: true, daemonBind: "public" });
  assert.equal(pub.ok, false);

  const plain = validateEndpointConfig({ scheme: "http", hostname: "h", authRequired: true, daemonBind: "loopback" });
  assert.equal(plain.ok, false);

  const noauth = validateEndpointConfig({ scheme: "https", hostname: "h", authRequired: false, daemonBind: "loopback" });
  assert.equal(noauth.ok, false);
  assert.ok(noauth.errors.some((e) => e.includes("not authentication")));

  const interim = validateEndpointConfig({ scheme: "wss", hostname: "trycloudflare.com", authRequired: true, daemonBind: "loopback" });
  assert.equal(interim.ok, true);
  assert.ok(interim.warnings.some((w) => w.includes("BLOCKED role 11")));

  // Fail-closed discipline: unspecified daemon bind, malformed hostname/port
  // and unsafe stableDomain are refused (no silent pass on missing fields).
  assert.equal(validateEndpointConfig({ scheme: "https", hostname: "oc.example.com", authRequired: true }).ok, false);
  assert.equal(validateEndpointConfig({ scheme: "https", hostname: "bad host.example.com", authRequired: true, daemonBind: "loopback" }).ok, false);
  assert.equal(validateEndpointConfig({ scheme: "https", hostname: "oc.example.com", authRequired: true, daemonBind: "loopback", port: 70000 }).ok, false);
  assert.equal(validateEndpointConfig({ scheme: "https", hostname: "oc.example.com", authRequired: true, daemonBind: "loopback", port: Number.NaN }).ok, false);
  assert.equal(validateEndpointConfig({ scheme: "https", hostname: "oc.example.com", authRequired: true, daemonBind: "loopback", stableDomain: "https://evil.example.com" }).ok, false);
  assert.equal(validateEndpointConfig({ scheme: "https", hostname: "oc.example.com", authRequired: true, daemonBind: "loopback", port: 8443, stableDomain: "oc.example.com" }).ok, true);
});

test("routes on the same host/provider are not independent failover", () => {
  assert.equal(routesIndependent({ tunnelHostId: "th1", providerId: "p1" }, { tunnelHostId: "th2", providerId: "p2" }), true);
  assert.equal(routesIndependent({ tunnelHostId: "th1" }, { tunnelHostId: "th1" }), false);
  assert.equal(routesIndependent({ computeHostId: "h1" }, { computeHostId: "h1" }), false);
  assert.equal(routesIndependent({ providerId: "p1" }, { providerId: "p1" }), false);
  // Fail-closed: no identity evidence (or whitespace-only ids) never counts
  // as independent failover; trimmed shared ids still collide.
  assert.equal(routesIndependent({}, {}), false);
  assert.equal(routesIndependent({ tunnelHostId: "th1" }, {}), false);
  assert.equal(routesIndependent({ tunnelHostId: "  " }, { tunnelHostId: "th2" }), false);
  assert.equal(routesIndependent(null, { tunnelHostId: "th2" }), false);
  assert.equal(routesIndependent({ tunnelHostId: " th1 " }, { tunnelHostId: "th1" }), false);
  const sameRoute = { tunnelHostId: "th1" };
  assert.equal(routesIndependent(sameRoute, sameRoute), false);
});

// ---------- integration: restart recovery + backup/restore of the real ledger (WS-06/08/13) ----------
test("ledger survives process restart (file-backed reopen) and leased task resumes", () => {
  const dir = mkdtempSync(join(tmpdir(), "coord-restart-"));
  try {
    const dbPath = join(dir, "ledger.db");
    const l1 = new Ledger(dbPath);
    l1.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
    l1.createTask({ taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" }, T);
    l1.validateAndAuthorize("t1", T);
    assert.equal(l1.acquireLease("t1", "w1", "L1", 60_000, T).ok, true);
    l1.close(); // simulate process exit

    const l2 = new Ledger(dbPath); // restart
    const task = l2.getTask("t1");
    assert.equal(task.state, "LEASED");
    assert.equal(task.worker_id, "w1");
    // lease still valid: renew + complete after restart
    assert.equal(l2.renewLease("t1", "L1", "w1", 60_000, T + 1000).ok, true);
    assert.equal(l2.complete("t1", "L1", "w1", "res://after-restart", T + 2000).ok, true);
    assert.equal(l2.getTask("t1").state, "SUCCEEDED");
    l2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("backup -> restore into fresh directory yields a working ledger (DR drill, local)", () => {
  const dirA = mkdtempSync(join(tmpdir(), "coord-dr-a-"));
  const dirB = mkdtempSync(join(tmpdir(), "coord-dr-b-"));
  try {
    const srcPath = join(dirA, "ledger.db");
    const l = new Ledger(srcPath);
    l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
    l.createTask({ taskId: "t9", idempotencyKey: "k9", repoOwner: "o", repoName: "r", branch: "dev", baseCommit: "def", operation: "push" }, T);
    l.validateAndAuthorize("t9", T); // -> PENDING_APPROVAL (sensitive op)
    l.close();

    const key = randomBytes(32);
    const payload = join(dirA, "snap.enc.json");
    const manifest = createEncryptedBackup(srcPath, payload, key, {
      snapshotId: "dr-1", writerWorkerId: "w1", fencingEpoch: 0, now: T,
    });
    assert.equal(manifest.restoreVerified, false);
    assert.equal(verifyRestore(payload, key, manifest), true);

    // restore decrypted bytes into node B and open as a ledger
    const plain = decryptBytes(JSON.parse(readFileSync(payload, "utf8")), key);
    const restoredPath = join(dirB, "ledger.db");
    writeFileSync(restoredPath, plain);
    const l2 = new Ledger(restoredPath);
    const task = l2.getTask("t9");
    assert.equal(task.state, "PENDING_APPROVAL");
    assert.equal(task.operation, "push");
    // approval flow still enforced on the restored copy
    l2.requestApproval("t9", "appr-dr", "coordinator", T + 1);
    assert.equal(l2.decideApproval("appr-dr", "approved", "user", T + 2).ok, true);
    assert.equal(l2.getTask("t9").state, "SCHEDULED");
    l2.close();
  } finally {
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});

test("planRetention: last remaining backup never pruned even when unverified and past TTL (§7 B4)", () => {
  const day = 24 * 60 * 60 * 1000;
  const manifests = [
    { snapshotId: "old-unverified", takenAt: T - 40 * day, restoreVerified: false },
    { snapshotId: "mid-unverified", takenAt: T - 35 * day, restoreVerified: false },
  ];
  const r = planRetention(manifests, { keepLatest: 3, ttlMs: 30 * day, now: T });
  assert.ok(r.keep.includes("mid-unverified"), "newest (only remaining) backup retained");
  assert.equal(r.reasons["mid-unverified"], "last-remaining-backup-never-pruned");
  assert.ok(r.prune.includes("old-unverified"));
});
