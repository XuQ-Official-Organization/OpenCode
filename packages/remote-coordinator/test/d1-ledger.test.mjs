import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { D1Ledger } from "../src/adapters/d1-ledger.mjs";
import { evaluateNodeQualification, canServeRole, planNodeDrain } from "../src/compute.mjs";

// Local D1 transport double for tests: executes the same SQL on a real SQLite
// engine and reports meta.changes like D1. This validates D1Ledger logic/CAS
// flows (LEVEL 2). It is NOT a Cloudflare integration claim (LEVEL 3 = G3).
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const run = (sql, params = []) => {
    const stmt = db.prepare(sql);
    const isRead = /^\s*(SELECT|WITH)/i.test(sql);
    if (isRead) return { results: stmt.all(...params), meta: { changes: 0 } };
    const r = stmt.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  return {
    db,
    capabilities: [],
    async query(sql, params = []) { return run(sql, params); },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const out = statements.map((s) => run(s.sql, s.params ?? []));
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

const T = 1_700_000_300_000;

async function freshD1Ledger() {
  const l = new D1Ledger(fakeD1());
  const init = await l.init();
  assert.equal(init.ok, true);
  await l.enrollWorker({ workerId: "w-primary", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
  await l.enrollWorker({ workerId: "w-standby", providerId: "node-b", kind: "standby", arch: "x64", now: T });
  return l;
}
function mkTask(over = {}) {
  return { taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc123", operation: "edit_file", ...over };
}


test("D1Ledger: writer authority requires a live lease and exactly the enrolled active writer", async () => {
  const l = await freshD1Ledger();
  const expires = T + 60_000;
  await l.d1.query(
    "UPDATE writer_epoch SET epoch=?, writer_worker_id=?, lease_expires_at=?, updated_at=? WHERE id=1",
    [9, "w-primary", expires, T],
  );
  assert.deepEqual(await l.getWriterAuthority(T), {
    writerWorkerId: "w-primary", fencingEpoch: 9, leaseExpiresAt: expires,
  });
  assert.equal(await l.getWriterAuthority(expires), null, "lease expiry boundary is not valid");
  assert.equal(await l.getWriterAuthority(expires + 1), null);
  await l.d1.query("UPDATE workers SET revoked_at=? WHERE worker_id=?", [T + 1, "w-primary"]);
  assert.equal(await l.getWriterAuthority(T + 2), null, "revoked writer cannot authorize restore");
  await l.d1.query("UPDATE workers SET revoked_at=NULL WHERE worker_id=?", ["w-primary"]);
  await l.d1.query("UPDATE writer_epoch SET writer_worker_id=NULL WHERE id=1");
  assert.equal(await l.getWriterAuthority(T + 2), null, "missing writer identity fails closed");
});

test("D1Ledger: idempotent create + exactly one CAS claimant", async () => {
  const l = await freshD1Ledger();
  const a = await l.createTask(mkTask(), T);
  const b = await l.createTask(mkTask({ taskId: "t-other" }), T);
  assert.equal(a.taskId, "t1");
  assert.equal(b.taskId, "t1");
  assert.equal(a.created, true);
  assert.equal(b.created, false);
  assert.equal((await l.auditEvents("task.create")).length, 1, "duplicate idempotency key must not emit a second create audit");
  await l.validateAndAuthorize("t1", T);
  const c1 = await l.acquireLease("t1", "w-primary", "L1", 60_000, T);
  const c2 = await l.acquireLease("t1", "w-standby", "L2", 60_000, T);
  assert.equal(c1.ok, true);
  assert.equal(c2.ok, false);
});

test("D1Ledger: missing worker cannot claim lease (nullable-subquery fail-open regression)", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  // "w-ghost" never enrolled → must fail (old subquery NULL IS NULL → true).
  assert.equal((await l.acquireLease("t1", "w-ghost", "L-ghost", 60_000, T + 2)).ok, false);
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
  assert.equal((await l.getTask("t1")).lease_id, null);
  assert.equal((await l.acquireLease("t1", "w-primary", "L-ok", 60_000, T + 3)).ok, true);
  assert.equal((await l.auditEvents("lease.acquire_rejected")).length, 1);
  assert.equal((await l.auditEvents("lease.acquire")).length, 1);
});

test("D1Ledger: expired lease cannot mutate task without sweep", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  assert.equal((await l.acquireLease("t1", "w-primary", "L1", 1_000, T)).ok, true);
  const expired = T + 2_000; // lease expired at T+1000
  assert.equal((await l.checkpoint("t1", "L1", "w-primary", "cp://late", expired)).ok, false);
  assert.equal((await l.complete("t1", "L1", "w-primary", "res://late", expired)).ok, false);
  assert.equal((await l.getTask("t1")).state, "LEASED");
});

test("D1Ledger: fenced mutation+audit are atomic — audit failure rolls back the transition", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  assert.equal((await l.acquireLease("t1", "w-primary", "L1", 60_000, T)).ok, true);
  const originalBatch = l.d1.batch.bind(l.d1);
  l.d1.batch = async (statements) => {
    if (statements.length > 1 && statements.some((s) => /INSERT INTO audit_log/i.test(s.sql))) {
      throw new Error("simulated audit failure");
    }
    return originalBatch(statements);
  };
  await assert.rejects(() => l.checkpoint("t1", "L1", "w-primary", "cp://atomic", T + 10), /simulated audit failure/);
  assert.equal((await l.getTask("t1")).state, "LEASED");
  assert.equal((await l.getTask("t1")).checkpoint_ref, null);
  l.d1.batch = originalBatch;
});

test("D1Ledger: sensitive op (push) gated by one-time approval", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask({ operation: "push" }), T);
  const v = await l.validateAndAuthorize("t1", T);
  assert.equal(v.state, "PENDING_APPROVAL");
  assert.equal((await l.acquireLease("t1", "w-primary", "L", 60_000, T)).ok, false);
  await l.requestApproval("t1", "appr-1", "coordinator", T);
  assert.equal((await l.decideApproval("appr-1", "approved", "user", T + 1)).ok, true);
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
  assert.equal((await l.decideApproval("appr-1", "rejected", "user", T + 2)).ok, false); // one-time
});

test("D1Ledger: stale-epoch writes fenced after increment; CAS epoch", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  await l.acquireLease("t1", "w-primary", "lease-old", 60_000, T);
  assert.equal((await l.incrementEpoch(0, "w-standby", T + 300_000, T + 1)).ok, true);
  assert.equal((await l.renewLease("t1", "lease-old", "w-primary", 60_000, T + 2)).ok, false);
  assert.equal((await l.checkpoint("t1", "lease-old", "w-primary", "cp", T + 3)).ok, false);
  assert.equal((await l.complete("t1", "lease-old", "w-primary", "res", T + 4)).ok, false);
  assert.equal((await l.incrementEpoch(0, "w-primary", T + 300_000, T + 5)).ok, false);
  assert.ok((await l.auditEvents("fencing.reject")).length >= 2);
});

test("D1Ledger: happy path + lease expiry sweep to DEAD_LETTER", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  await l.acquireLease("t1", "w-primary", "L1", 1_000, T);
  assert.equal((await l.expireLeases(T + 2_000)).changes, 1);
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
  await l.acquireLease("t1", "w-primary", "L2", 60_000, T + 3_000);
  assert.equal((await l.startRunning("t1", "L2", "w-primary", T + 3_001)).ok, true);
  assert.equal((await l.checkpoint("t1", "L2", "w-primary", "cp://1", T + 3_002)).ok, true);
  assert.equal((await l.complete("t1", "L2", "w-primary", "res://1", T + 3_003)).ok, true);
  assert.equal((await l.getTask("t1")).state, "SUCCEEDED");
});

// ---------- compute qualification (WS-04/05) ----------
function node(over = {}) {
  return {
    id: "node-1", providerId: "prov-a", account: "acc-a", region: "eu", hostId: "host-a",
    arch: "arm64", cpuFlags: [], binaryKind: "linux", diskGb: 40, persistentDisk: true,
    daemonAllowed: true, sleepPolicy: "none", freeClass: "A", quotaState: "NORMAL",
    persistenceVerified: true, ...over,
  };
}

test("qualification: measured linux arm64 node qualifies; android binary hard-rejected", () => {
  assert.equal(evaluateNodeQualification(node()).qualified, true);
  const android = evaluateNodeQualification(node({ binaryKind: "android" }));
  assert.equal(android.qualified, false);
  assert.ok(android.failures.some((f) => f.includes("binary kind")));
});

test("qualification: x64 needs SSE4.2/popcnt/AVX/AVX2; unreported flags rejected", () => {
  const full = node({ arch: "x64", cpuFlags: ["sse4_2", "popcnt", "avx", "avx2", "aes"] });
  assert.equal(evaluateNodeQualification(full).qualified, true);
  const missing = evaluateNodeQualification(node({ arch: "x64", cpuFlags: ["sse4_2"] }));
  assert.equal(missing.qualified, false);
  assert.ok(missing.failures.some((f) => f.includes("popcnt")));
  const unreported = evaluateNodeQualification(node({ arch: "x64", cpuFlags: undefined }));
  assert.equal(unreported.qualified, false);
});

test("qualification: sleeping/serverless/ephemeral/too-small nodes rejected", () => {
  assert.equal(evaluateNodeQualification(node({ sleepPolicy: "spin-down-after-idle" })).qualified, false);
  assert.equal(evaluateNodeQualification(node({ daemonAllowed: false })).qualified, false);
  assert.equal(evaluateNodeQualification(node({ persistentDisk: false })).qualified, false);
  assert.equal(evaluateNodeQualification(node({ diskGb: 2 })).qualified, false);
  assert.equal(evaluateNodeQualification(node({ account: undefined })).qualified, false);
  // Finite-measurement discipline: NaN/Infinity never satisfy thresholds,
  // whitespace identities are no evidence, malformed req overrides fail
  // closed instead of throwing or silently lowering the bar.
  assert.equal(evaluateNodeQualification(node({ diskGb: Number.NaN })).qualified, false);
  assert.equal(evaluateNodeQualification(node({ diskGb: Infinity })).qualified, false);
  assert.equal(evaluateNodeQualification(node({ account: "  " })).qualified, false);
  assert.equal(evaluateNodeQualification(node(), { minDiskGb: Number.NaN }).qualified, false);
  assert.equal(evaluateNodeQualification(node(), { allowedArch: "arm64" }).qualified, false);
  assert.equal(evaluateNodeQualification(node({ arch: "x64", cpuFlags: ["sse4_2", "popcnt", "avx", "avx2"] }), { requiredCpuFlagsX64: 42 }).qualified, false);
});

test("qualification: strict-$0 forbidden/unknown free classes and non-assignable quota rejected", () => {
  for (const freeClass of ["E", "G", "H", "I", "Z", undefined]) {
    assert.equal(evaluateNodeQualification(node({ freeClass })).qualified, false, String(freeClass));
  }
  assert.equal(evaluateNodeQualification(node({ freeClass: "G" })).failures.some((f) => f.includes("strict-$0")), true);
  for (const quotaState of ["CRITICAL", "EXHAUSTED", "UNAVAILABLE", "bogus"]) {
    assert.equal(evaluateNodeQualification(node({ quotaState })).qualified, false, quotaState);
  }
  assert.equal(evaluateNodeQualification(node({ quotaState: "WARNING" })).qualified, true);
});

test("writer roles additionally require persistenceVerified (restore-tested lineage)", () => {
  assert.equal(canServeRole(node(), "primary").ok, true);
  const unverified = canServeRole(node({ persistenceVerified: false }), "primary");
  assert.equal(unverified.ok, false);
  assert.match(unverified.reason, /persistenceVerified/);
  assert.equal(canServeRole(node({ persistenceVerified: false }), "worker").ok, true);
});

test("drain: writer never drain-migrated; checkpointed reassigns; uncheckpointed pauses", () => {
  const plan = planNodeDrain([
    { taskId: "srv", kind: "server", state: "RUNNING" },
    { taskId: "w-ok", kind: "worker", state: "RUNNING", checkpointRef: "cp://1" },
    { taskId: "w-nocp", kind: "worker", state: "RUNNING" },
  ]);
  const byId = Object.fromEntries(plan.actions.map((a) => [a.taskId, a.action]));
  assert.equal(byId.srv, "PAUSE_AND_ALERT");
  assert.equal(byId["w-ok"], "REASSIGN_AFTER_CHECKPOINT");
  assert.equal(byId["w-nocp"], "PAUSE");
});

test("D1Ledger: lease renewal after expiry rejected (prompt §7 B3 parity)", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  assert.equal((await l.acquireLease("t1", "w-primary", "lease-x", 1_000, T)).ok, true);
  // Expired (expiry T+1000 < now T+1500): renewal must fail closed.
  assert.equal((await l.renewLease("t1", "lease-x", "w-primary", 1_000, T + 1_500)).ok, false);
  // Unexpired renewal still works.
  assert.equal((await l.renewLease("t1", "lease-x", "w-primary", 1_000, T + 500)).ok, true);
});

test("D1Ledger: self-approval rejected in CAS; distinct approver succeeds (prompt §7 B2 parity)", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask({ operation: "push" }), T);
  await l.validateAndAuthorize("t1", T);
  assert.equal((await l.getTask("t1")).state, "PENDING_APPROVAL");
  await l.requestApproval("t1", "appr-self", "alice", T, { environment: "staging", expiresAt: T + 300_000 });
  const self = await l.decideApproval("appr-self", "approved", "alice", T + 1);
  assert.equal(self.ok, false);
  assert.equal(self.reason, "self-approval");
  assert.equal((await l.getTask("t1")).state, "PENDING_APPROVAL");
  assert.equal((await l.decideApproval("appr-self", "approved", "bob", T + 2)).ok, true);
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
});

test("D1Ledger: recorded CRITICAL quota refuses lease acquisition (prompt §7 B5 parity)", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  await l.recordQuota("node-a", "cpu-hours", 95, 100, T); // CRITICAL for w-primary's provider
  assert.equal((await l.acquireLease("t1", "w-primary", "lease-q", 60_000, T)).ok, false);
  assert.equal((await l.getTask("t1")).state, "SCHEDULED"); // claimable again once quota recovers
  await l.recordQuota("node-a", "cpu-hours", 20, 100, T);
  assert.equal((await l.acquireLease("t1", "w-primary", "lease-q", 60_000, T)).ok, true);
});

test("D1Ledger: reconcileDecidedApprovals heals crash-window stuck tasks (§7 B3 parity)", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask({ operation: "push" }), T);
  await l.validateAndAuthorize("t1", T);
  await l.requestApproval("t1", "appr-rec", "alice", T, { environment: "staging", expiresAt: T + 300_000 });
  // Simulate crash between the approval CAS and the transition batch.
  await l.d1.query("UPDATE approvals SET decision='approved', decided_by='bob', decided_at=? WHERE approval_id='appr-rec'", [T + 1]);
  assert.equal((await l.getTask("t1")).state, "PENDING_APPROVAL");
  assert.deepEqual(await l.reconcileDecidedApprovals(T + 2), { fixed: 1 });
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
  assert.deepEqual(await l.reconcileDecidedApprovals(T + 3), { fixed: 0 }); // idempotent
});

test("D1Ledger: reconcile transition+audit atomic — audit failure rolls back, retry heals", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask({ operation: "push" }), T);
  await l.validateAndAuthorize("t1", T);
  await l.requestApproval("t1", "appr-rec2", "alice", T, { environment: "staging", expiresAt: T + 300_000 });
  await l.d1.query("UPDATE approvals SET decision='approved', decided_by='bob', decided_at=? WHERE approval_id='appr-rec2'", [T + 1]);
  assert.equal((await l.getTask("t1")).state, "PENDING_APPROVAL");
  const originalBatch = l.d1.batch.bind(l.d1);
  l.d1.batch = async (statements) => {
    if (statements.length > 1 && statements.some((s) => /INSERT INTO audit_log/i.test(s.sql))) {
      throw new Error("simulated audit failure");
    }
    return originalBatch(statements);
  };
  await assert.rejects(() => l.reconcileDecidedApprovals(T + 2), /simulated audit failure/);
  assert.equal((await l.getTask("t1")).state, "PENDING_APPROVAL"); // transition rolled back with its audit row
  assert.equal((await l.auditEvents("approval.reconciled")).length, 0);
  l.d1.batch = originalBatch;
  assert.deepEqual(await l.reconcileDecidedApprovals(T + 3), { fixed: 1 }); // retry heals the crash window
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
  assert.equal((await l.auditEvents("approval.reconciled")).length, 1);
});

test("D1Ledger: expireLeases sweep+audit atomic — audit failure rolls back sweep; single computed-count audit", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  assert.equal((await l.acquireLease("t1", "w-primary", "L1", 1_000, T)).ok, true);
  const originalBatch = l.d1.batch.bind(l.d1);
  l.d1.batch = async (statements) => {
    if (statements.length > 1 && statements.some((s) => /INSERT INTO audit_log/i.test(s.sql))) {
      throw new Error("simulated audit failure");
    }
    return originalBatch(statements);
  };
  await assert.rejects(() => l.expireLeases(T + 2_000), /simulated audit failure/);
  const stuck = await l.getTask("t1");
  assert.equal(stuck.state, "LEASED"); // sweep rolled back with its audit row
  assert.equal(stuck.lease_id, "L1");
  assert.equal((await l.auditEvents("lease.expire_sweep")).length, 0);
  l.d1.batch = originalBatch;
  assert.equal((await l.expireLeases(T + 2_000)).changes, 1);
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
  const sweeps = await l.auditEvents("lease.expire_sweep");
  assert.equal(sweeps.length, 1); // exactly one sweep audit row, batch-computed count
  assert.deepEqual(JSON.parse(sweeps[0].detail_json), { count: 1 });
  assert.equal((await l.expireLeases(T + 3_000)).changes, 0); // no candidates -> no new audit row
  assert.equal((await l.auditEvents("lease.expire_sweep")).length, 1);
});

test("D1Ledger: revokeWorker audits exactly the successful revocation", async () => {
  const l = await freshD1Ledger();
  assert.equal((await l.revokeWorker("w-primary", T + 1)).ok, true);
  assert.equal((await l.auditEvents("worker.revoke")).length, 1);
  assert.equal((await l.revokeWorker("w-primary", T + 1)).ok, false); // same timestamp replay must not duplicate audit
  assert.equal((await l.auditEvents("worker.revoke")).length, 1); // no second audit row
});

test("D1Ledger: identical-timestamp replays never duplicate success audits (changes() parity)", async () => {
  const l = await freshD1Ledger();
  // validate replay at the same `now`: second call transitions 0 rows.
  await l.createTask(mkTask(), T);
  assert.equal((await l.validateAndAuthorize("t1", T)).ok, true);
  assert.equal((await l.validateAndAuthorize("t1", T)).ok, false);
  assert.equal((await l.auditEvents("task.authorized")).length, 1);
  // acquire replay with identical lease id/timestamp: 0-row CAS -> rejected audit, no second acquire.
  assert.equal((await l.acquireLease("t1", "w-primary", "L1", 60_000, T)).ok, true);
  assert.equal((await l.acquireLease("t1", "w-primary", "L1", 60_000, T)).ok, false);
  assert.equal((await l.auditEvents("lease.acquire")).length, 1);
  assert.equal((await l.auditEvents("lease.acquire_rejected")).length, 1);
  // fenced checkpoint replay at same `now`: state already CHECKPOINTED, own UPDATE changes 0 -> fencing.reject.
  assert.equal((await l.checkpoint("t1", "L1", "w-primary", "cp://1", T + 10)).ok, true);
  assert.equal((await l.checkpoint("t1", "L1", "w-primary", "cp://1", T + 10)).ok, false);
  assert.equal((await l.auditEvents("task.checkpoint")).length, 1);
  assert.equal((await l.auditEvents("fencing.reject")).length, 1);
  // cancel replay at same `now`: already CANCELLED, 0-row update -> no second task.cancel audit.
  await l.createTask(mkTask({ taskId: "t2", idempotencyKey: "k2" }), T);
  await l.validateAndAuthorize("t2", T);
  assert.equal((await l.cancel("t2", T + 20)).ok, true);
  assert.equal((await l.cancel("t2", T + 20)).ok, false);
  assert.equal((await l.auditEvents("task.cancel")).length, 1);
  // epoch-CAS replay with identical params/timestamp: CAS loses, no duplicate fencing.increment audit.
  assert.equal((await l.incrementEpoch(0, "w-standby", T + 300_000, T + 30)).ok, true);
  assert.equal((await l.incrementEpoch(0, "w-standby", T + 300_000, T + 30)).ok, false);
  assert.equal((await l.auditEvents("fencing.increment")).length, 1);
});

test("D1Ledger: concurrent identical-timestamp double sweep emits exactly one sweep audit", async () => {
  const l = await freshD1Ledger();
  await l.createTask(mkTask(), T);
  await l.validateAndAuthorize("t1", T);
  assert.equal((await l.acquireLease("t1", "w-primary", "L1", 1_000, T)).ok, true);
  const both = await Promise.all([l.expireLeases(T + 2_000), l.expireLeases(T + 2_000)]);
  assert.deepEqual(both.map((r) => r.changes).sort(), [0, 1]); // exactly one winner transitions the row
  const sweeps = await l.auditEvents("lease.expire_sweep");
  assert.equal(sweeps.length, 1); // loser's post-state matches but changes()=0 blocks its audit
  assert.deepEqual(JSON.parse(sweeps[0].detail_json), { count: 1 });
  assert.equal((await l.getTask("t1")).state, "SCHEDULED");
});


test("D1Ledger: provider resolution requires exactly one active enrolled worker", async () => {
  const l = await freshD1Ledger();
  assert.equal((await l.getWorkerForProvider("node-a")).worker_id, "w-primary");
  assert.equal(await l.getWorkerForProvider("missing-provider"), null);
  await l.enrollWorker({ workerId: "w-primary-2", providerId: "node-a", kind: "worker", arch: "x64", now: T + 1 });
  assert.equal(await l.getWorkerForProvider("node-a"), null, "ambiguous active mapping must fail closed");
});
