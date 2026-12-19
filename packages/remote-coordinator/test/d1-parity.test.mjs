// §3.5 D1 parity: identical operation sequences driven through the SQLite
// Ledger and the D1Ledger (over a local SQLite-backed D1 double with
// foreign_keys ON, mirroring Ledger's constructor) must produce identical
// observable traces — return values, task rows, and the full audit trail
// (event/actor/task/worker/epoch/detail). This locks the changes()-guarded
// atomic-batch semantics of d1-ledger.mjs to the SQLite reference locally.
// Real-D1 transaction/changes() behavior remains G3-unverified (see the
// header in src/adapters/d1-ledger.mjs); nothing here claims otherwise.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Ledger } from "../src/ledger.mjs";
import { D1Ledger } from "../src/adapters/d1-ledger.mjs";

function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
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
const norm = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));

async function makePair() {
  const sqlite = new Ledger(":memory:");
  const fake = fakeD1();
  const d1 = new D1Ledger(fake);
  await d1.init();
  return { sqlite, d1, sdb: sqlite.db, ddb: fake.db };
}

function auditTrail(db) {
  return db
    .prepare("SELECT event, actor, task_id, worker_id, fencing_epoch, detail_json FROM audit_log ORDER BY seq")
    .all()
    .map((r) => [r.event, r.actor, r.task_id, r.worker_id, r.fencing_epoch, r.detail_json]);
}

function taskRow(db, taskId) {
  return norm(db.prepare("SELECT * FROM tasks WHERE task_id=?").get(taskId) ?? null);
}

// Recorder: every ledger call (sync or async) becomes a trace entry;
// throws are captured by message so error parity is compared too.
function recorder(trace) {
  return async (label, fn) => {
    try {
      trace.push([label, norm(await fn())]);
    } catch (e) {
      trace.push([label, { threw: String(e?.message ?? e) }]);
    }
  };
}

async function assertParity(scenario) {
  const { sqlite, d1, sdb, ddb } = await makePair();
  try {
    const a = await scenario(sqlite, sdb);
    const b = await scenario(d1, ddb);
    assert.deepEqual(b, a);
  } finally {
    sqlite.close();
    ddb.close();
  }
}

const task = (over = {}) => ({
  taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r",
  branch: "main", baseCommit: "abc123", operation: "edit_file", ...over,
});
const enrollBoth = async (r, L) => {
  await r("enroll:w1", () => L.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T }));
  await r("enroll:w2", () => L.enrollWorker({ workerId: "w2", providerId: "node-b", kind: "standby", arch: "x64", now: T }));
};

test("parity: happy path create->validate->lease->run->checkpoint->complete", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await enrollBoth(r, L);
    await r("create", () => L.createTask(task(), T));
    await r("validate", () => L.validateAndAuthorize("t1", T));
    await r("acquire", () => L.acquireLease("t1", "w1", "L1", 60_000, T));
    await r("start", () => L.startRunning("t1", "L1", "w1", T + 1));
    await r("checkpoint", () => L.checkpoint("t1", "L1", "w1", "cp://1", T + 2));
    await r("complete", () => L.complete("t1", "L1", "w1", "res://1", T + 3));
    await r("getTask", () => L.getTask("t1"));
    await r("getEpoch", () => L.getEpoch());
    trace.push(["__task", taskRow(db, "t1")], ["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: sensitive approval flow incl. self-approval, duplicate request, consume boundaries", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await r("enroll", () => L.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T }));
    await r("create", () => L.createTask(task({ operation: "push", repositoryId: 42 }), T));
    await r("validate", () => L.validateAndAuthorize("t1", T));
    await r("request", () => L.requestApproval("t1", "appr1", "alice", T, { environment: "staging", expiresAt: T + 300_000 }));
    await r("request-duplicate", () => L.requestApproval("t1", "appr2", "alice", T + 1, { environment: "staging", expiresAt: T + 300_000 }));
    await r("getApproval:appr2", () => L.getApproval("appr2"));
    await r("self-approve", () => L.decideApproval("appr1", "approved", "alice", T + 2));
    await r("approve", () => L.decideApproval("appr1", "approved", "bob", T + 3));
    await r("getApproval:appr1", () => L.getApproval("appr1"));
    await r("consume-at-expiry", () => L.consumeApproval("appr1", T + 300_000));
    await r("consume-again", () => L.consumeApproval("appr1", T + 300_000));
    await r("acquire", () => L.acquireLease("t1", "w1", "L1", 60_000, T + 300_001));
    await r("complete", () => L.complete("t1", "L1", "w1", "res://x", T + 300_002));
    trace.push(["__task", taskRow(db, "t1")], ["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: lease expiry sweeps reschedule then dead-letter at max_attempts", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await enrollBoth(r, L);
    await r("create", () => L.createTask(task(), T));
    await r("validate", () => L.validateAndAuthorize("t1", T));
    for (let i = 1; i <= 3; i++) {
      const now = T + i * 10_000;
      await r(`acquire:${i}`, () => L.acquireLease("t1", "w1", `L${i}`, 1_000, now));
      await r(`expire:${i}`, () => L.expireLeases(now + 2_000));
      await r(`state:${i}`, async () => (await L.getTask("t1"))?.state ?? null);
    }
    await r("acquire-dead", () => L.acquireLease("t1", "w1", "L4", 60_000, T + 40_000));
    await r("expire-none", () => L.expireLeases(T + 50_000));
    trace.push(["__task", taskRow(db, "t1")], ["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: fencing epoch increment fences stale writer; cancel guards", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await enrollBoth(r, L);
    await r("create", () => L.createTask(task(), T));
    await r("validate", () => L.validateAndAuthorize("t1", T));
    await r("acquire", () => L.acquireLease("t1", "w1", "L-old", 60_000, T));
    await r("epoch++", () => L.incrementEpoch(0, "w2", T + 300_000, T + 1));
    await r("renew-stale", () => L.renewLease("t1", "L-old", "w1", 60_000, T + 2));
    await r("checkpoint-stale", () => L.checkpoint("t1", "L-old", "w1", "cp", T + 3));
    await r("complete-stale", () => L.complete("t1", "L-old", "w1", "res", T + 4));
    await r("start-stale", () => L.startRunning("t1", "L-old", "w1", T + 5));
    await r("epoch-stale-cas", () => L.incrementEpoch(0, "w1", T + 300_000, T + 6));
    await r("getEpoch", () => L.getEpoch());
    await r("cancel", () => L.cancel("t1", T + 7));
    await r("cancel-again", () => L.cancel("t1", T + 8));
    await r("cancel-missing", () => L.cancel("nope", T + 9));
    trace.push(["__task", taskRow(db, "t1")], ["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: quota boundary at exactly 85% refuses lease (rejected audit epoch null); limit 0 ignored", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await enrollBoth(r, L);
    await r("create:t1", () => L.createTask(task(), T));
    await r("validate:t1", () => L.validateAndAuthorize("t1", T));
    await r("quota84", () => L.recordQuota("node-a", "cpu", 84, 100, T));
    await r("acquire:t1@84", () => L.acquireLease("t1", "w1", "L1", 60_000, T));
    await r("create:t2", () => L.createTask(task({ taskId: "t2", idempotencyKey: "k2" }), T));
    await r("validate:t2", () => L.validateAndAuthorize("t2", T));
    await r("quota85", () => L.recordQuota("node-a", "cpu", 85, 100, T));
    await r("acquire:t2@85", () => L.acquireLease("t2", "w1", "L2", 60_000, T));
    await r("quota-zero-limit", () => L.recordQuota("node-a", "cpu", 999, 0, T));
    await r("acquire:t2@limit0", () => L.acquireLease("t2", "w1", "L2", 60_000, T));
    trace.push(["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: idempotency, validation errors, and missing-entity surfaces match", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await enrollBoth(r, L);
    await r("enroll-duplicate", () => L.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T }));
    await r("create", () => L.createTask(task(), T));
    await r("create-duplicate-key", () => L.createTask(task({ taskId: "t-other" }), T));
    await r("create-bad-repo:0", () => L.createTask(task({ taskId: "tx", idempotencyKey: "kx", repositoryId: 0 }), T));
    await r("create-bad-repo:1.5", () => L.createTask(task({ taskId: "ty", idempotencyKey: "ky", repositoryId: 1.5 }), T));
    await r("validate-missing", () => L.validateAndAuthorize("nope", T));
    await r("request-missing-task", () => L.requestApproval("nope", "a1", "alice", T));
    await r("decide-missing-approval", () => L.decideApproval("nope", "approved", "bob", T));
    await r("getApproval-missing", () => L.getApproval("nope"));
    await r("getTask-missing", () => L.getTask("nope"));
    await r("revoke-missing", () => L.revokeWorker("ghost", T));
    trace.push(["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: cancel refuses FAILED / FREE_QUOTA_EXHAUSTED / SUCCEEDED with no audit (exact state list)", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await enrollBoth(r, L);
    for (const id of ["t1", "t2", "t3"]) {
      await r(`create:${id}`, () => L.createTask(task({ taskId: id, idempotencyKey: `k-${id}` }), T));
      await r(`validate:${id}`, () => L.validateAndAuthorize(id, T));
    }
    // Direct-SQL state seeding (no ledger API sets these states).
    db.prepare("UPDATE tasks SET state='FAILED' WHERE task_id='t1'").run();
    db.prepare("UPDATE tasks SET state='FREE_QUOTA_EXHAUSTED' WHERE task_id='t2'").run();
    await r("acquire:t3", () => L.acquireLease("t3", "w1", "L3", 60_000, T));
    await r("complete:t3", () => L.complete("t3", "L3", "w1", "res://3", T + 1));
    await r("cancel:FAILED", () => L.cancel("t1", T + 2));
    await r("cancel:FREE_QUOTA_EXHAUSTED", () => L.cancel("t2", T + 2));
    await r("cancel:SUCCEEDED", () => L.cancel("t3", T + 2));
    await r("state:t1", async () => (await L.getTask("t1"))?.state ?? null);
    await r("state:t2", async () => (await L.getTask("t2"))?.state ?? null);
    trace.push(["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: reconcileDecidedApprovals heals crash-window on both ledgers identically", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await r("enroll", () => L.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T }));
    await r("create", () => L.createTask(task({ operation: "push" }), T));
    await r("validate", () => L.validateAndAuthorize("t1", T));
    await r("request", () => L.requestApproval("t1", "appr1", "alice", T));
    // Crash window: decision persisted, transition never landed.
    db.prepare("UPDATE approvals SET decision='approved', decided_by='bob', decided_at=? WHERE approval_id='appr1'").run(T + 1);
    await r("state-before", async () => (await L.getTask("t1"))?.state ?? null);
    await r("reconcile", () => L.reconcileDecidedApprovals(T + 2));
    await r("state-after", async () => (await L.getTask("t1"))?.state ?? null);
    await r("reconcile-again", () => L.reconcileDecidedApprovals(T + 3));
    trace.push(["__task", taskRow(db, "t1")], ["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: identical-timestamp replays never duplicate success audits on either ledger", async () => {
  await assertParity(async (L, db) => {
    const trace = [];
    const r = recorder(trace);
    await enrollBoth(r, L);
    await r("create", () => L.createTask(task(), T));
    await r("validate", () => L.validateAndAuthorize("t1", T));
    await r("validate-replay", () => L.validateAndAuthorize("t1", T));
    await r("acquire", () => L.acquireLease("t1", "w1", "L1", 60_000, T));
    await r("acquire-replay", () => L.acquireLease("t1", "w1", "L1", 60_000, T));
    await r("checkpoint", () => L.checkpoint("t1", "L1", "w1", "cp://1", T + 10));
    await r("checkpoint-replay", () => L.checkpoint("t1", "L1", "w1", "cp://1", T + 10));
    await r("create:t2", () => L.createTask(task({ taskId: "t2", idempotencyKey: "k2" }), T));
    await r("validate:t2", () => L.validateAndAuthorize("t2", T));
    await r("cancel:t2", () => L.cancel("t2", T + 20));
    await r("cancel:t2-replay", () => L.cancel("t2", T + 20));
    await r("epoch++", () => L.incrementEpoch(0, "w2", T + 300_000, T + 30));
    await r("epoch++-replay", () => L.incrementEpoch(0, "w2", T + 300_000, T + 30));
    await r("revoke", () => L.revokeWorker("w1", T + 40));
    await r("revoke-replay", () => L.revokeWorker("w1", T + 40));
    trace.push(["__audit", auditTrail(db)]);
    return trace;
  });
});

test("parity: incrementEpoch with unenrolled writer fails closed on both (documented surface difference)", async () => {
  const { sqlite, d1 } = await makePair();
  try {
    await sqlite.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
    await d1.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
    // SQLite: FK violation throws, transaction rolls back (epoch unchanged).
    assert.throws(() => sqlite.incrementEpoch(0, "w-ghost", T + 300_000, T + 1));
    // D1: EXISTS guard fails closed as ok:false (no throw) — intentional,
    // documented in d1-ledger.mjs; safety invariant (epoch unchanged, no
    // audit) is identical.
    const res = await d1.incrementEpoch(0, "w-ghost", T + 300_000, T + 1);
    assert.equal(res.ok, false);
    assert.equal(res.changes, 0);
    assert.equal(sqlite.getEpoch().epoch, 0);
    assert.equal((await d1.getEpoch()).epoch, 0);
    assert.equal(sqlite.auditEvents("fencing.increment").length, 0);
    assert.equal((await d1.auditEvents("fencing.increment")).length, 0);
  } finally {
    sqlite.close();
  }
});
